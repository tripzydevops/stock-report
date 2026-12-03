import {
  VALID_REVIEW_STATUSES as _VALID_STATUSES,
  ADMIN_EMAIL_ALLOWLIST as _ALLOWLIST,
  isAdminUser as _isAdminUser,
  validateReviewPatchPayload as _validatePatch,
  resolveAdminSession as _resolveSession,
  handleReviewQueueGet as _handleGet,
  handleReviewQueuePatch as _handlePatch,
  handleDividendReviewRequest as _handleRequest,
} from './dividendReviewHandler.mjs';

export const VALID_REVIEW_STATUSES = _VALID_STATUSES as unknown as readonly ['PENDING', 'RESOLVED', 'IGNORED'];
export const ADMIN_EMAIL_ALLOWLIST = _ALLOWLIST as readonly string[];

export interface DividendReviewItem {
  id: string;
  symbol: string;
  ex_date: string;
  payment_date: string | null;
  amount: number;
  net_amount: number | null;
  gross_amount: number | null;
  currency: string | null;
  is_confirmed: boolean;
  source: string;
  review_status: 'PENDING' | 'RESOLVED' | 'IGNORED' | null;
  review_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  resolution_notes: string | null;
  updated_at?: string | null;
}

export function isAdminUser(user: unknown): boolean {
  return _isAdminUser(user as any);
}

export function validateReviewPatchPayload(body: unknown) {
  return _validatePatch(body as any);
}

export async function resolveAdminSession(authClient: unknown) {
  return _resolveSession(authClient as any);
}

export async function handleReviewQueueGet(params: {
  supabase: unknown;
  statusFilter?: string;
  limit?: number;
}) {
  return _handleGet(params as any);
}

export async function handleReviewQueuePatch(params: {
  supabase: unknown;
  actorEmail: string;
  body: unknown;
}) {
  return _handlePatch(params as any);
}

export async function handleDividendReviewRequest(params: {
  method: 'GET' | 'PATCH';
  authClient: unknown;
  adminSupabase: unknown;
  queryStatus?: string;
  queryLimit?: number;
  body?: unknown;
}) {
  return _handleRequest(params as any);
}
