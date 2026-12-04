import {
  DEFAULT_SYSTEM_SETTINGS,
  evaluateAiAccessAndRecordUsage as _evaluateAiAccess,
  handleAdminUsersRequest as _handleAdminUsers,
  handleAdminSystemRequest as _handleAdminSystem,
  handlePublicSystemStatusRequest as _handlePublicStatus,
} from './saasControls.mjs';

export { DEFAULT_SYSTEM_SETTINGS };

export interface SystemSettingsState {
  maintenance_mode: boolean;
  maintenance_message: string;
  signups_enabled: boolean;
  ai_copilot_enabled: boolean;
  ai_daily_limit_free: number;
  ai_daily_limit_pro: number;
  ai_daily_limit_pro_plus: number;
}

export interface AdminUserItem {
  user_id: string;
  email: string | null;
  display_name: string | null;
  role: 'USER' | 'SUPPORT' | 'DATA_ADMIN' | 'SUPER_ADMIN';
  plan_tier: 'FREE' | 'PRO' | 'PRO_PLUS';
  account_status: 'ACTIVE' | 'SUSPENDED';
  billing_provider: string | null;
  billing_asset: string | null;
  plan_expires_at: string | null;
  created_at: string;
  aiCallsToday: number;
  aiCalls7d: number;
}

export interface AiAccessResult {
  allowed: boolean;
  status?: number;
  code?: string;
  error?: string;
  usedToday: number;
  dailyLimit: number;
  planTier: string;
  bypassed?: boolean;
}

export async function evaluateAiAccessAndRecordUsage(params: {
  authClient?: unknown;
  adminSupabase?: unknown;
  endpoint: string;
  clientKey?: string;
}): Promise<AiAccessResult> {
  return _evaluateAiAccess(params as any) as Promise<AiAccessResult>;
}

export async function handleAdminUsersRequest(params: {
  method: 'GET' | 'PATCH';
  authClient: unknown;
  adminSupabase: unknown;
  query?: Record<string, string | undefined>;
  body?: unknown;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  return _handleAdminUsers(params as any) as Promise<{ status: number; body: Record<string, unknown> }>;
}

export async function handleAdminSystemRequest(params: {
  method: 'GET' | 'PATCH';
  authClient: unknown;
  adminSupabase: unknown;
  body?: unknown;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  return _handleAdminSystem(params as any) as Promise<{ status: number; body: Record<string, unknown> }>;
}

export async function handlePublicSystemStatusRequest(params: {
  adminSupabase?: unknown;
}): Promise<{ status: number; body: SystemSettingsState }> {
  return _handlePublicStatus(params as any) as Promise<{ status: number; body: SystemSettingsState }>;
}
