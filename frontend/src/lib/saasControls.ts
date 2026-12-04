import {
  DEFAULT_PLANS,
  DEFAULT_SYSTEM_SETTINGS,
  evaluateAiAccessAndRecordUsage as _evaluateAiAccess,
  recordAllowedAiUsage as _recordAllowedAiUsage,
  evaluateWriteAccessAndEntitlement as _evaluateWriteAccess,
  loadSystemSettingsSafe as _loadSystemSettingsSafe,
  loadPlansSafe as _loadPlansSafe,
  handleAdminUsersRequest as _handleAdminUsers,
  handleAdminPlansRequest as _handleAdminPlans,
  handleAdminSystemRequest as _handleAdminSystem,
  handlePublicSystemStatusRequest as _handlePublicStatus,
  handleUserEntitlementsRequest as _handleUserEntitlements,
} from './saasControls.mjs';

export { DEFAULT_PLANS, DEFAULT_SYSTEM_SETTINGS };

export interface PlanEntitlement {
  tier: 'FREE' | 'PRO' | 'PRO_PLUS';
  display_name: string;
  portfolio_limit: number | null;
  watchlist_limit: number | null;
  ai_monthly_limit: number;
  ai_daily_limit: number;
  data_refresh_cadence: string;
  support_tier: string;
  monthly_price_usd: number;
  yearly_price_usd: number;
  features: string[];
}

export interface SystemSettingsState {
  maintenance_mode: boolean;
  maintenance_message: string;
  signups_enabled: boolean;
  ai_copilot_enabled: boolean;
  ai_daily_limit_free: number;
  ai_daily_limit_pro: number;
  ai_daily_limit_pro_plus: number;
  crypto_checkout_enabled: boolean;
  dividend_sync_enabled: boolean;
  new_feature_cashflow_strategy: boolean;
}

export interface AdminUserInvoiceSummary {
  id: string;
  plan_tier: string;
  billing_cycle: string;
  expected_amount: number;
  coin: string;
  network: string;
  status: string;
  tx_hash: string | null;
  created_at: string;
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
  ai_usage_reset_at?: string | null;
  last_seen_at?: string | null;
  created_at: string;
  aiCallsToday: number;
  aiCalls7d: number;
  aiCallsMonth?: number;
  recentInvoices?: AdminUserInvoiceSummary[];
}

export interface AiAccessResult {
  allowed: boolean;
  status?: number;
  code?: string;
  error?: string;
  usedToday: number;
  dailyLimit: number;
  usedThisPeriod: number;
  monthlyLimit: number;
  remaining: number;
  resetAt: string;
  planTier: string;
  bypassed?: boolean;
}

export interface WriteEntitlementResult {
  allowed: boolean;
  status?: number;
  code?: string;
  error?: string;
  planTier: string;
  limit?: number | null;
  currentCount?: number;
}

export async function loadSystemSettingsSafe(adminSupabase?: unknown): Promise<SystemSettingsState> {
  return _loadSystemSettingsSafe(adminSupabase as any) as Promise<SystemSettingsState>;
}

export async function loadPlansSafe(adminSupabase?: unknown): Promise<Record<'FREE' | 'PRO' | 'PRO_PLUS', PlanEntitlement>> {
  return _loadPlansSafe(adminSupabase as any) as Promise<Record<'FREE' | 'PRO' | 'PRO_PLUS', PlanEntitlement>>;
}

export async function evaluateAiAccessAndRecordUsage(params: {
  authClient?: unknown;
  adminSupabase?: unknown;
  endpoint: string;
  clientKey?: string;
  recordOnAllow?: boolean;
}): Promise<AiAccessResult> {
  return _evaluateAiAccess(params as any) as Promise<AiAccessResult>;
}

export async function recordAllowedAiUsage(params: {
  adminSupabase?: unknown;
  endpoint: string;
  access: AiAccessResult;
}): Promise<{ used: number; limit: number; remaining: number; resetAt: string }> {
  return _recordAllowedAiUsage(params as any) as Promise<{
    used: number;
    limit: number;
    remaining: number;
    resetAt: string;
  }>;
}

export async function evaluateWriteAccessAndEntitlement(params: {
  authClient?: unknown;
  adminSupabase?: unknown;
  resource?: 'portfolio' | 'watchlist' | 'general_write';
  currentCount?: number;
}): Promise<WriteEntitlementResult> {
  return _evaluateWriteAccess(params as any) as Promise<WriteEntitlementResult>;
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

export async function handleAdminPlansRequest(params: {
  method: 'GET' | 'PATCH';
  authClient: unknown;
  adminSupabase: unknown;
  body?: unknown;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  return _handleAdminPlans(params as any) as Promise<{ status: number; body: Record<string, unknown> }>;
}

export async function handleAdminSystemRequest(params: {
  method: 'GET' | 'PATCH';
  authClient: unknown;
  adminSupabase: unknown;
  body?: unknown;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  return _handleAdminSystem(params as any) as Promise<{ status: number; body: Record<string, unknown> }>;
}

export interface UserEntitlementsResponse {
  authenticated: boolean;
  plan: {
    tier: 'FREE' | 'PRO' | 'PRO_PLUS';
    assignedTier: 'FREE' | 'PRO' | 'PRO_PLUS';
    displayName: string;
    expiresAt: string | null;
    isExpired: boolean;
    isAdmin: boolean;
    billingProvider: string | null;
    billingAsset: string | null;
    accountStatus: string;
  };
  usage: {
    portfolio: { used: number; limit: number | null };
    watchlist: { used: number; limit: number | null };
    ai: { used: number; limit: number; remaining: number; resetAt: string };
  };
  flags: {
    maintenance_mode: boolean;
    maintenance_message: string;
    ai_copilot_enabled: boolean;
    crypto_checkout_enabled: boolean;
  };
}

export async function handlePublicSystemStatusRequest(params: {
  adminSupabase?: unknown;
}): Promise<{ status: number; body: SystemSettingsState & { plans: PlanEntitlement[] } }> {
  return _handlePublicStatus(params as any) as Promise<{ status: number; body: SystemSettingsState & { plans: PlanEntitlement[] } }>;
}

export async function handleUserEntitlementsRequest(params: {
  authClient?: unknown;
  adminSupabase?: unknown;
}): Promise<{ status: number; body: UserEntitlementsResponse }> {
  return _handleUserEntitlements(params as any) as Promise<{ status: number; body: UserEntitlementsResponse }>;
}
