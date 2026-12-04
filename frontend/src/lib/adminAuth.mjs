/**
 * Shared RBAC & immutable admin audit logger for MarketPulse /admin and /api/admin/* endpoints.
 * Pure ESM so both Next.js routes and Node unit tests can exercise all checks without HTTP coupling.
 */

export const ADMIN_ROLES = ['USER', 'SUPPORT', 'DATA_ADMIN', 'SUPER_ADMIN'];

export const ROLE_RANK = {
  USER: 0,
  SUPPORT: 1,
  DATA_ADMIN: 2,
  SUPER_ADMIN: 3,
};

export const ADMIN_EMAIL_ALLOWLIST = ['successofmentors@gmail.com'];
export const SUPER_ADMIN_USER_IDS = ['b509e10d-863a-4d3a-9b1d-c1ec13e49dcb'];

export function normalizeRole(rawRole) {
  const upper = String(rawRole || '').trim().toUpperCase();
  if (upper === 'ADMIN') return 'SUPER_ADMIN';
  if (ADMIN_ROLES.includes(upper)) return upper;
  return 'USER';
}

export function hasRequiredRole(role, minRole = 'SUPPORT') {
  const actual = ROLE_RANK[normalizeRole(role)] ?? 0;
  const required = ROLE_RANK[normalizeRole(minRole)] ?? 1;
  return actual >= required;
}

/**
 * Resolves the authenticated caller's effective RBAC role and account status.
 * Checks `public.user_profiles` first when adminSupabase is available, falling back
 * cleanly to JWT metadata / allowlist for backward compatibility & mocked unit tests.
 */
export async function resolveAdminActor({
  authClient,
  adminSupabase = null,
  minRole = 'DATA_ADMIN',
} = {}) {
  if (!authClient || !authClient.auth || typeof authClient.auth.getUser !== 'function') {
    return { ok: false, status: 401, error: 'Authentication client unavailable.' };
  }

  let user = null;
  try {
    const { data, error } = await authClient.auth.getUser();
    user = data?.user || null;
    if (error || !user) {
      return { ok: false, status: 401, error: 'Unauthorized: authenticated session required.' };
    }
  } catch (err) {
    return {
      ok: false,
      status: 401,
      error: err instanceof Error ? err.message : 'Unauthorized',
    };
  }

  const email = String(user.email || '').trim().toLowerCase();
  const metaRole = normalizeRole(user.app_metadata?.role || user.user_metadata?.role);
  const allowlisted =
    ADMIN_EMAIL_ALLOWLIST.includes(email) || SUPER_ADMIN_USER_IDS.includes(String(user.id || ''));

  let effectiveRole = metaRole !== 'USER' ? metaRole : allowlisted ? 'SUPER_ADMIN' : 'USER';
  let accountStatus = 'ACTIVE';

  if (adminSupabase && typeof adminSupabase.from === 'function') {
    try {
      const { data: profile, error: profErr } = await adminSupabase
        .from('user_profiles')
        .select('role, account_status')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!profErr && profile) {
        if (profile.account_status) {
          accountStatus = String(profile.account_status).trim().toUpperCase();
        }
        if (profile.role) {
          const dbRole = normalizeRole(profile.role);
          // Preserve allowlisted SUPER_ADMIN even if profile row defaulted to USER before backfill
          if (allowlisted && dbRole === 'USER') {
            effectiveRole = 'SUPER_ADMIN';
          } else {
            effectiveRole = dbRole;
          }
        }
      }
    } catch {
      // Non-fatal: mock DBs or environments without user_profiles fall back to JWT/allowlist
    }
  }

  if (accountStatus === 'SUSPENDED') {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: account is suspended.',
    };
  }

  if (!hasRequiredRole(effectiveRole, minRole)) {
    return {
      ok: false,
      status: 403,
      error: `Forbidden: ${normalizeRole(minRole)} privileges required (current role: ${effectiveRole}).`,
    };
  }

  return {
    ok: true,
    user,
    actorUserId: user.id || null,
    actorEmail: String(user.email || user.id || 'admin'),
    actorRole: effectiveRole,
  };
}

/**
 * Appends an immutable entry to public.admin_audit_logs.
 * Never throws so primary admin mutations are never crashed by mock DBs lacking the audit table.
 */
export async function recordAdminAuditLog(
  adminSupabase,
  {
    actorUserId = null,
    actorEmail,
    actorRole = 'SUPER_ADMIN',
    action,
    targetType,
    targetId = null,
    beforeState = null,
    afterState = null,
    reason = null,
    requestId = null,
  } = {}
) {
  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { recorded: false, error: 'Database client unavailable.' };
  }

  let resolvedRequestId = requestId ? String(requestId).slice(0, 80) : null;
  if (!resolvedRequestId && typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    resolvedRequestId = crypto.randomUUID();
  }

  try {
    const row = {
      actor_user_id: actorUserId || null,
      actor_email: String(actorEmail || 'system').slice(0, 200),
      actor_role: normalizeRole(actorRole),
      action: String(action || 'UNKNOWN').slice(0, 120),
      target_type: String(targetType || 'system').slice(0, 80),
      target_id: targetId !== null && targetId !== undefined ? String(targetId).slice(0, 120) : null,
      before_state: beforeState ?? null,
      after_state: afterState ?? null,
      reason: reason ? String(reason).slice(0, 500) : null,
      request_id: resolvedRequestId,
    };

    const { data, error } = await adminSupabase
      .from('admin_audit_logs')
      .insert([row])
      .select('id, action, created_at')
      .maybeSingle();

    if (error) {
      return { recorded: false, error: error.message };
    }
    return { recorded: true, log: data || row };
  } catch (err) {
    return { recorded: false, error: err instanceof Error ? err.message : String(err) };
  }
}
