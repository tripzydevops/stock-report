import {
  ADMIN_ROLES as _ADMIN_ROLES,
  ROLE_RANK as _ROLE_RANK,
  normalizeRole as _normalizeRole,
  hasRequiredRole as _hasRequiredRole,
  resolveAdminActor as _resolveAdminActor,
  recordAdminAuditLog as _recordAdminAuditLog,
} from './adminAuth.mjs';

export type AdminRole = 'USER' | 'SUPPORT' | 'DATA_ADMIN' | 'SUPER_ADMIN';

export interface AdminActorResolution {
  ok: boolean;
  status?: number;
  error?: string;
  user?: unknown;
  actorUserId?: string | null;
  actorEmail?: string;
  actorRole?: AdminRole;
}

export const ADMIN_ROLES = _ADMIN_ROLES as readonly AdminRole[];
export const ROLE_RANK = _ROLE_RANK as Record<AdminRole, number>;

export function normalizeRole(rawRole: unknown): AdminRole {
  return _normalizeRole(rawRole) as AdminRole;
}

export function hasRequiredRole(role: unknown, minRole: AdminRole = 'SUPPORT'): boolean {
  return _hasRequiredRole(role, minRole);
}

export async function resolveAdminActor(params: {
  authClient: unknown;
  adminSupabase?: unknown;
  minRole?: AdminRole;
}): Promise<AdminActorResolution> {
  return _resolveAdminActor(params as any) as Promise<AdminActorResolution>;
}

export async function recordAdminAuditLog(
  adminSupabase: unknown,
  entry: {
    actorUserId?: string | null;
    actorEmail: string;
    actorRole?: AdminRole;
    action: string;
    targetType: string;
    targetId?: string | null;
    beforeState?: unknown;
    afterState?: unknown;
    reason?: string | null;
  }
): Promise<{ recorded: boolean; log?: Record<string, unknown>; error?: string }> {
  return _recordAdminAuditLog(adminSupabase as any, entry as any) as Promise<{
    recorded: boolean;
    log?: Record<string, unknown>;
    error?: string;
  }>;
}
