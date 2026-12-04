/**
 * Admin Panel Phase 2: SaaS Users Management, Per-Plan AI Quotas, and System Feature Flags.
 * Pure ESM so both Next.js App Router endpoints and Node.js unit tests share exact behavior.
 */

import { ADMIN_ROLES, normalizeRole, resolveAdminActor, recordAdminAuditLog } from './adminAuth.mjs';

export const VALID_PLAN_TIERS = ['FREE', 'PRO', 'PRO_PLUS'];
export const VALID_ACCOUNT_STATUSES = ['ACTIVE', 'SUSPENDED'];
export const VALID_BILLING_PROVIDERS = [
  'manual',
  'nowpayments',
  'coinbase_commerce',
  'btcpay',
  'x402',
  'stripe',
  'paddle',
  'direct_crypto',
];

export const DEFAULT_SYSTEM_SETTINGS = {
  maintenance_mode: false,
  maintenance_message: '',
  signups_enabled: true,
  ai_copilot_enabled: true,
  ai_daily_limit_free: 15,
  ai_daily_limit_pro: 150,
  ai_daily_limit_pro_plus: 500,
};

const SETTING_DESCRIPTIONS = {
  maintenance_mode: 'Show global maintenance banner to platform users',
  maintenance_message: 'Optional maintenance notice message shown in banner',
  signups_enabled: 'Allow new user signups in AuthModal',
  ai_copilot_enabled: 'Global kill switch for AI Copilot endpoints',
  ai_daily_limit_free: 'Daily AI Copilot request quota for FREE tier',
  ai_daily_limit_pro: 'Daily AI Copilot request quota for PRO tier',
  ai_daily_limit_pro_plus: 'Daily AI Copilot request quota for PRO_PLUS tier',
};

function coerceBoolean(val, fallback) {
  if (typeof val === 'boolean') return val;
  if (val === 'true') return true;
  if (val === 'false') return false;
  return fallback;
}

function coerceLimit(val, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(10000, Math.round(num)));
}

export function parseSystemSettingsRows(rows = []) {
  const next = { ...DEFAULT_SYSTEM_SETTINGS };
  if (!Array.isArray(rows)) return next;

  const map = new Map();
  for (const row of rows) {
    if (row?.key) map.set(String(row.key), row.value);
  }

  if (map.has('maintenance_mode')) {
    next.maintenance_mode = coerceBoolean(map.get('maintenance_mode'), next.maintenance_mode);
  }
  if (map.has('maintenance_message')) {
    const rawMsg = map.get('maintenance_message');
    next.maintenance_message =
      rawMsg === null || rawMsg === undefined ? '' : String(rawMsg).trim().slice(0, 240);
  }
  if (map.has('signups_enabled')) {
    next.signups_enabled = coerceBoolean(map.get('signups_enabled'), next.signups_enabled);
  }
  if (map.has('ai_copilot_enabled')) {
    next.ai_copilot_enabled = coerceBoolean(map.get('ai_copilot_enabled'), next.ai_copilot_enabled);
  }
  if (map.has('ai_daily_limit_free')) {
    next.ai_daily_limit_free = coerceLimit(map.get('ai_daily_limit_free'), next.ai_daily_limit_free);
  }
  if (map.has('ai_daily_limit_pro')) {
    next.ai_daily_limit_pro = coerceLimit(map.get('ai_daily_limit_pro'), next.ai_daily_limit_pro);
  }
  if (map.has('ai_daily_limit_pro_plus')) {
    next.ai_daily_limit_pro_plus = coerceLimit(
      map.get('ai_daily_limit_pro_plus'),
      next.ai_daily_limit_pro_plus
    );
  }

  return next;
}

export function normalizeSystemSettingsPatch(payload, current = DEFAULT_SYSTEM_SETTINGS) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'Request payload must be a JSON object.' };
  }

  const next = { ...DEFAULT_SYSTEM_SETTINGS, ...current };

  if (payload.maintenance_mode !== undefined) {
    if (typeof payload.maintenance_mode !== 'boolean') {
      return { ok: false, error: 'maintenance_mode must be a boolean.' };
    }
    next.maintenance_mode = payload.maintenance_mode;
  }

  if (payload.maintenance_message !== undefined) {
    const msg = payload.maintenance_message === null ? '' : String(payload.maintenance_message).trim();
    next.maintenance_message = msg.slice(0, 240);
  }

  if (payload.signups_enabled !== undefined) {
    if (typeof payload.signups_enabled !== 'boolean') {
      return { ok: false, error: 'signups_enabled must be a boolean.' };
    }
    next.signups_enabled = payload.signups_enabled;
  }

  if (payload.ai_copilot_enabled !== undefined) {
    if (typeof payload.ai_copilot_enabled !== 'boolean') {
      return { ok: false, error: 'ai_copilot_enabled must be a boolean.' };
    }
    next.ai_copilot_enabled = payload.ai_copilot_enabled;
  }

  for (const field of ['ai_daily_limit_free', 'ai_daily_limit_pro', 'ai_daily_limit_pro_plus']) {
    if (payload[field] !== undefined) {
      const n = Number(payload[field]);
      if (!Number.isInteger(n) || n < 0 || n > 10000) {
        return { ok: false, error: `${field} must be an integer between 0 and 10000.` };
      }
      next[field] = n;
    }
  }

  return { ok: true, value: next };
}

export function resolveEffectivePlanTier(profile, now = new Date()) {
  if (!profile || typeof profile !== 'object') {
    return 'FREE';
  }
  const rawTier = String(profile.plan_tier || 'FREE').trim().toUpperCase();
  const tier = VALID_PLAN_TIERS.includes(rawTier) ? rawTier : 'FREE';
  const role = normalizeRole(profile.role);

  if (role !== 'USER') {
    return tier;
  }

  if (tier !== 'FREE' && profile.plan_expires_at) {
    const expiresMs = new Date(profile.plan_expires_at).getTime();
    const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
    if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
      return 'FREE';
    }
  }

  return tier;
}

export function getDailyAiLimitForTier(planTier, settings = DEFAULT_SYSTEM_SETTINGS) {
  const tier = String(planTier || 'FREE').trim().toUpperCase();
  if (tier === 'PRO_PLUS') return settings.ai_daily_limit_pro_plus ?? DEFAULT_SYSTEM_SETTINGS.ai_daily_limit_pro_plus;
  if (tier === 'PRO') return settings.ai_daily_limit_pro ?? DEFAULT_SYSTEM_SETTINGS.ai_daily_limit_pro;
  return settings.ai_daily_limit_free ?? DEFAULT_SYSTEM_SETTINGS.ai_daily_limit_free;
}

async function loadSystemSettingsSafe(adminSupabase) {
  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { ...DEFAULT_SYSTEM_SETTINGS };
  }
  try {
    const { data, error } = await adminSupabase
      .from('system_settings')
      .select('key, value');
    if (error || !Array.isArray(data)) {
      return { ...DEFAULT_SYSTEM_SETTINGS };
    }
    return parseSystemSettingsRows(data);
  } catch {
    return { ...DEFAULT_SYSTEM_SETTINGS };
  }
}

async function insertAiUsageLogSafe(adminSupabase, row) {
  if (!adminSupabase || typeof adminSupabase.from !== 'function') return;
  try {
    await adminSupabase.from('ai_usage_logs').insert([row]);
  } catch {
    // Telemetry logging must not crash user AI requests
  }
}

/**
 * Evaluates AI feature flag, account suspension, and per-plan daily quota,
 * and records each attempt into public.ai_usage_logs.
 */
export async function evaluateAiAccessAndRecordUsage({
  authClient = null,
  adminSupabase = null,
  endpoint = '/api/assistant/chat',
  clientKey = 'anonymous',
  now = new Date(),
} = {}) {
  const safeClientKey = String(clientKey || 'anonymous').slice(0, 120);

  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return {
      allowed: true,
      usedToday: 0,
      dailyLimit: DEFAULT_SYSTEM_SETTINGS.ai_daily_limit_free,
      planTier: 'FREE',
      bypassed: false,
    };
  }

  const settings = await loadSystemSettingsSafe(adminSupabase);

  let user = null;
  if (authClient?.auth && typeof authClient.auth.getUser === 'function') {
    try {
      const { data } = await authClient.auth.getUser();
      user = data?.user || null;
    } catch {
      user = null;
    }
  }

  let profile = null;
  if (user?.id) {
    try {
      const { data } = await adminSupabase
        .from('user_profiles')
        .select('user_id, email, role, plan_tier, account_status, plan_expires_at')
        .eq('user_id', user.id)
        .maybeSingle();
      profile = data || null;
    } catch {
      profile = null;
    }
  }

  const role = normalizeRole(profile?.role || user?.app_metadata?.role || user?.user_metadata?.role);
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const accountStatus = String(profile?.account_status || 'ACTIVE').trim().toUpperCase();
  const effectivePlan = resolveEffectivePlanTier(profile, now);
  const dailyLimit = getDailyAiLimitForTier(effectivePlan, settings);
  const userEmail = profile?.email || user?.email || null;
  const nowIso = now.toISOString();

  if (accountStatus === 'SUSPENDED') {
    await insertAiUsageLogSafe(adminSupabase, {
      user_id: user?.id || null,
      user_email: userEmail,
      client_key: user?.id ? null : safeClientKey,
      endpoint,
      plan_tier: effectivePlan,
      outcome: 'SUSPENDED',
      meta: { role },
      created_at: nowIso,
    });
    return {
      allowed: false,
      status: 403,
      code: 'ACCOUNT_SUSPENDED',
      error: 'Account is suspended. Contact support for assistance.',
      usedToday: 0,
      dailyLimit,
      planTier: effectivePlan,
    };
  }

  if (!settings.ai_copilot_enabled && !isSuperAdmin) {
    await insertAiUsageLogSafe(adminSupabase, {
      user_id: user?.id || null,
      user_email: userEmail,
      client_key: user?.id ? null : safeClientKey,
      endpoint,
      plan_tier: effectivePlan,
      outcome: 'DISABLED',
      meta: { role },
      created_at: nowIso,
    });
    return {
      allowed: false,
      status: 503,
      code: 'AI_DISABLED',
      error: 'AI Copilot is temporarily paused by administrator.',
      usedToday: 0,
      dailyLimit,
      planTier: effectivePlan,
    };
  }

  const utcStartIso = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
  ).toISOString();

  let usedToday = 0;
  try {
    let qb = adminSupabase
      .from('ai_usage_logs')
      .select('id', { count: 'exact', head: true })
      .eq('outcome', 'ALLOWED')
      .gte('created_at', utcStartIso);

    if (user?.id) {
      qb = qb.eq('user_id', user.id);
    } else {
      qb = qb.eq('client_key', safeClientKey);
    }

    const res = await qb;
    if (typeof res?.count === 'number') {
      usedToday = res.count;
    } else if (Array.isArray(res?.data)) {
      usedToday = res.data.length;
    }
  } catch {
    usedToday = 0;
  }

  if (!isSuperAdmin && usedToday >= dailyLimit) {
    await insertAiUsageLogSafe(adminSupabase, {
      user_id: user?.id || null,
      user_email: userEmail,
      client_key: user?.id ? null : safeClientKey,
      endpoint,
      plan_tier: effectivePlan,
      outcome: 'QUOTA_EXCEEDED',
      meta: { usedToday, dailyLimit },
      created_at: nowIso,
    });
    return {
      allowed: false,
      status: 429,
      code: 'AI_QUOTA_EXCEEDED',
      error: `Daily AI Copilot limit reached (${usedToday}/${dailyLimit}) for ${effectivePlan} plan. Upgrade at /billing for higher limits.`,
      usedToday,
      dailyLimit,
      planTier: effectivePlan,
    };
  }

  await insertAiUsageLogSafe(adminSupabase, {
    user_id: user?.id || null,
    user_email: userEmail,
    client_key: user?.id ? null : safeClientKey,
    endpoint,
    plan_tier: effectivePlan,
    outcome: 'ALLOWED',
    meta: { bypassed: isSuperAdmin },
    created_at: nowIso,
  });

  return {
    allowed: true,
    usedToday: usedToday + 1,
    dailyLimit,
    planTier: effectivePlan,
    bypassed: isSuperAdmin,
  };
}

/**
 * Admin handler: list/search users & update RBAC role, subscription tier, expiry, or suspension status.
 */
export async function handleAdminUsersRequest({
  method,
  authClient,
  adminSupabase,
  query = {},
  body = null,
} = {}) {
  const minRole = method === 'GET' ? 'SUPPORT' : 'SUPER_ADMIN';
  const actor = await resolveAdminActor({
    authClient,
    adminSupabase,
    minRole,
  });
  if (!actor.ok) {
    return { status: actor.status, body: { error: actor.error } };
  }

  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  if (method === 'GET') {
    const now = new Date();
    const utcStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
    const sevenDaysAgoIso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const [profilesRes, aiLogsRes] = await Promise.all([
      adminSupabase
        .from('user_profiles')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500),
      adminSupabase
        .from('ai_usage_logs')
        .select('user_id, outcome, created_at')
        .eq('outcome', 'ALLOWED')
        .gte('created_at', sevenDaysAgoIso)
        .limit(5000),
    ]);

    if (profilesRes.error) {
      return { status: 500, body: { error: profilesRes.error.message } };
    }

    const allProfiles = profilesRes.data || [];
    const usageByUser = new Map();
    for (const log of aiLogsRes.data || []) {
      if (!log?.user_id) continue;
      const uid = String(log.user_id);
      const entry = usageByUser.get(uid) || { aiCallsToday: 0, aiCalls7d: 0 };
      entry.aiCalls7d += 1;
      const ts = log.created_at ? new Date(log.created_at).getTime() : 0;
      if (ts >= utcStartMs) {
        entry.aiCallsToday += 1;
      }
      usageByUser.set(uid, entry);
    }

    const summary = {
      totalUsers: allProfiles.length,
      activeUsers: allProfiles.filter((u) => String(u.account_status || 'ACTIVE').toUpperCase() === 'ACTIVE').length,
      suspendedUsers: allProfiles.filter((u) => String(u.account_status || '').toUpperCase() === 'SUSPENDED').length,
      paidUsers: allProfiles.filter((u) => ['PRO', 'PRO_PLUS'].includes(String(u.plan_tier || '').toUpperCase())).length,
      byTier: {
        FREE: allProfiles.filter((u) => String(u.plan_tier || 'FREE').toUpperCase() === 'FREE').length,
        PRO: allProfiles.filter((u) => String(u.plan_tier || '').toUpperCase() === 'PRO').length,
        PRO_PLUS: allProfiles.filter((u) => String(u.plan_tier || '').toUpperCase() === 'PRO_PLUS').length,
      },
    };

    const search = String(query.q || '').trim().toLowerCase();
    const roleFilter = String(query.role || '').trim().toUpperCase();
    const planFilter = String(query.plan_tier || '').trim().toUpperCase();
    const statusFilter = String(query.account_status || '').trim().toUpperCase();

    const filtered = allProfiles
      .filter((u) => {
        if (roleFilter && roleFilter !== 'ALL' && normalizeRole(u.role) !== roleFilter) return false;
        if (planFilter && planFilter !== 'ALL' && String(u.plan_tier || 'FREE').toUpperCase() !== planFilter) return false;
        if (
          statusFilter &&
          statusFilter !== 'ALL' &&
          String(u.account_status || 'ACTIVE').toUpperCase() !== statusFilter
        ) {
          return false;
        }
        if (search) {
          const hay = `${u.email || ''} ${u.display_name || ''} ${u.user_id || ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .map((u) => {
        const usage = usageByUser.get(String(u.user_id)) || { aiCallsToday: 0, aiCalls7d: 0 };
        return {
          ...u,
          aiCallsToday: usage.aiCallsToday,
          aiCalls7d: usage.aiCalls7d,
        };
      });

    return {
      status: 200,
      body: {
        items: filtered,
        count: filtered.length,
        summary,
      },
    };
  }

  if (method === 'PATCH') {
    if (!body || typeof body !== 'object') {
      return { status: 400, body: { error: 'Request body must be a JSON object.' } };
    }

    const userId = body.user_id ? String(body.user_id).trim() : null;
    if (!userId) {
      return { status: 400, body: { error: 'user_id is required.' } };
    }

    const { data: existing, error: fetchErr } = await adminSupabase
      .from('user_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (fetchErr) {
      return { status: 500, body: { error: fetchErr.message } };
    }
    if (!existing) {
      return { status: 404, body: { error: `User profile ${userId} not found.` } };
    }

    const isSelf = actor.actorUserId && String(actor.actorUserId) === String(userId);
    const updates = { updated_at: new Date().toISOString() };
    let hasField = false;

    if (body.role !== undefined) {
      const nextRole = String(body.role || '').trim().toUpperCase();
      if (!ADMIN_ROLES.includes(nextRole)) {
        return { status: 400, body: { error: `Invalid role "${body.role}".` } };
      }
      if (isSelf && nextRole !== 'SUPER_ADMIN') {
        return { status: 400, body: { error: 'Cannot demote your own SUPER_ADMIN account.' } };
      }
      updates.role = nextRole;
      hasField = true;
    }

    if (body.plan_tier !== undefined) {
      const nextPlan = String(body.plan_tier || '').trim().toUpperCase();
      if (!VALID_PLAN_TIERS.includes(nextPlan)) {
        return { status: 400, body: { error: `Invalid plan_tier "${body.plan_tier}".` } };
      }
      updates.plan_tier = nextPlan;
      hasField = true;
    }

    if (body.account_status !== undefined) {
      const nextStatus = String(body.account_status || '').trim().toUpperCase();
      if (!VALID_ACCOUNT_STATUSES.includes(nextStatus)) {
        return { status: 400, body: { error: `Invalid account_status "${body.account_status}".` } };
      }
      if (isSelf && nextStatus === 'SUSPENDED') {
        return { status: 400, body: { error: 'Cannot suspend your own active admin account.' } };
      }
      updates.account_status = nextStatus;
      hasField = true;
    }

    if (body.plan_expires_at !== undefined) {
      if (body.plan_expires_at === null || String(body.plan_expires_at).trim() === '') {
        updates.plan_expires_at = null;
      } else {
        const parsed = new Date(body.plan_expires_at);
        if (Number.isNaN(parsed.getTime())) {
          return { status: 400, body: { error: 'Invalid plan_expires_at timestamp.' } };
        }
        updates.plan_expires_at = parsed.toISOString();
      }
      hasField = true;
    }

    if (body.billing_provider !== undefined) {
      if (body.billing_provider === null || String(body.billing_provider).trim() === '') {
        updates.billing_provider = null;
      } else {
        const prov = String(body.billing_provider).trim().toLowerCase();
        if (!VALID_BILLING_PROVIDERS.includes(prov)) {
          return { status: 400, body: { error: `Invalid billing_provider "${body.billing_provider}".` } };
        }
        updates.billing_provider = prov;
      }
      hasField = true;
    }

    if (body.billing_asset !== undefined) {
      const rawAsset = body.billing_asset === null ? null : String(body.billing_asset).trim();
      updates.billing_asset = rawAsset ? rawAsset.slice(0, 60) : null;
      hasField = true;
    }

    if (!hasField) {
      return {
        status: 400,
        body: { error: 'Provide at least one field to update (role, plan_tier, account_status, plan_expires_at).' },
      };
    }

    const { data: updated, error: updErr } = await adminSupabase
      .from('user_profiles')
      .update(updates)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();

    if (updErr) {
      return { status: 500, body: { error: updErr.message } };
    }

    await recordAdminAuditLog(adminSupabase, {
      actorUserId: actor.actorUserId,
      actorEmail: actor.actorEmail,
      actorRole: actor.actorRole,
      action: 'ADMIN_USER_UPDATE',
      targetType: 'user_profiles',
      targetId: userId,
      beforeState: {
        role: existing.role,
        plan_tier: existing.plan_tier,
        account_status: existing.account_status,
        plan_expires_at: existing.plan_expires_at,
      },
      afterState: {
        role: updated?.role,
        plan_tier: updated?.plan_tier,
        account_status: updated?.account_status,
        plan_expires_at: updated?.plan_expires_at,
      },
      reason: body.reason || `Updated user ${existing.email || userId}`,
    });

    return { status: 200, body: { user: updated } };
  }

  return { status: 405, body: { error: `Method ${method} not allowed.` } };
}

/**
 * Admin handler: read/update feature flags & AI daily quotas + view 7-day AI usage telemetry.
 */
export async function handleAdminSystemRequest({
  method,
  authClient,
  adminSupabase,
  body = null,
} = {}) {
  const minRole = method === 'GET' ? 'SUPPORT' : 'SUPER_ADMIN';
  const actor = await resolveAdminActor({
    authClient,
    adminSupabase,
    minRole,
  });
  if (!actor.ok) {
    return { status: actor.status, body: { error: actor.error } };
  }

  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  if (method === 'GET') {
    const now = new Date();
    const utcStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
    const sevenDaysAgoIso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const [settings, logsRes] = await Promise.all([
      loadSystemSettingsSafe(adminSupabase),
      adminSupabase
        .from('ai_usage_logs')
        .select('*')
        .gte('created_at', sevenDaysAgoIso)
        .order('created_at', { ascending: false })
        .limit(500),
    ]);

    const logs = Array.isArray(logsRes.data) ? logsRes.data : [];
    const byEndpoint = {};
    const byPlan = {};
    const activeActors = new Set();
    let callsToday = 0;
    let calls7d = 0;
    let blocked7d = 0;

    for (const log of logs) {
      const outcome = String(log.outcome || 'ALLOWED').toUpperCase();
      const ts = log.created_at ? new Date(log.created_at).getTime() : 0;
      const endpoint = log.endpoint || 'unknown';
      const plan = log.plan_tier || 'FREE';

      if (outcome === 'ALLOWED') {
        calls7d += 1;
        if (ts >= utcStartMs) callsToday += 1;
        byEndpoint[endpoint] = (byEndpoint[endpoint] || 0) + 1;
        byPlan[plan] = (byPlan[plan] || 0) + 1;
        if (log.user_id) activeActors.add(`u:${log.user_id}`);
        else if (log.client_key) activeActors.add(`c:${log.client_key}`);
      } else {
        blocked7d += 1;
      }
    }

    return {
      status: 200,
      body: {
        settings,
        aiUsage: {
          callsToday,
          calls7d,
          blocked7d,
          activeUsers7d: activeActors.size,
          byEndpoint,
          byPlan,
          recentLogs: logs.slice(0, 40),
        },
      },
    };
  }

  if (method === 'PATCH') {
    const current = await loadSystemSettingsSafe(adminSupabase);
    const normalized = normalizeSystemSettingsPatch(body, current);
    if (!normalized.ok) {
      return { status: 400, body: { error: normalized.error } };
    }

    const next = normalized.value;
    const nowIso = new Date().toISOString();
    const keys = Object.keys(DEFAULT_SYSTEM_SETTINGS);
    const rowsToUpsert = [];

    for (const key of keys) {
      if (current[key] !== next[key]) {
        rowsToUpsert.push({
          key,
          value: next[key],
          description: SETTING_DESCRIPTIONS[key] || null,
          updated_by: actor.actorEmail,
          updated_at: nowIso,
        });
      }
    }

    if (rowsToUpsert.length > 0) {
      const { error: upsertErr } = await adminSupabase
        .from('system_settings')
        .upsert(rowsToUpsert, { onConflict: 'key' });

      if (upsertErr) {
        return { status: 500, body: { error: upsertErr.message } };
      }

      await recordAdminAuditLog(adminSupabase, {
        actorUserId: actor.actorUserId,
        actorEmail: actor.actorEmail,
        actorRole: actor.actorRole,
        action: 'ADMIN_SYSTEM_SETTINGS_UPDATE',
        targetType: 'system_settings',
        targetId: rowsToUpsert.map((r) => r.key).join(','),
        beforeState: current,
        afterState: next,
        reason: body?.reason || 'Updated platform feature flags / AI quotas',
      });
    }

    return { status: 200, body: { settings: next } };
  }

  return { status: 405, body: { error: `Method ${method} not allowed.` } };
}

/**
 * Public status handler for maintenance banner, signup toggle, and AI feature flag.
 */
export async function handlePublicSystemStatusRequest({ adminSupabase = null } = {}) {
  const settings = await loadSystemSettingsSafe(adminSupabase);
  return {
    status: 200,
    body: settings,
  };
}
