import {
  UUID_REGEX as _UUID_REGEX,
  validateSellPositionAvailability as _validateSellPositionAvailability,
  mapSellRpcConflictError as _mapSellRpcConflictError,
} from './portfolioSellValidation.mjs';

export const UUID_REGEX: RegExp = _UUID_REGEX;

export interface SellValidationResult {
  ok: boolean;
  status?: number;
  body?: Record<string, unknown>;
  bypassedForHistoricalImport?: boolean;
  position?: {
    id: string;
    user_id: string;
    quantity: number;
    is_open: boolean;
    asset_id: string;
  };
  confirmedQuantity?: number;
  pendingSellQuantity?: number;
  availableQuantity?: number;
}

export async function validateSellPositionAvailability(params: {
  authSupabase: unknown;
  userId: string;
  positionId: unknown;
  cleanSym: string;
  requestedShares: number;
  idempotencyKey?: string | null;
  isHistoricalImport?: boolean;
}): Promise<SellValidationResult> {
  return _validateSellPositionAvailability(params as any) as Promise<SellValidationResult>;
}

export function mapSellRpcConflictError(params: {
  rpcErrorMessage?: string | null;
  positionId?: string | null;
  requestedShares: number;
  currentAvailableQuantity?: number | null;
}): { status: number; body: Record<string, unknown> } | null {
  return _mapSellRpcConflictError(params as any) as { status: number; body: Record<string, unknown> } | null;
}
