import {
  PENDING_SELL_RESERVATION_ORPHAN_GRACE_MS as _GRACE_MS,
  reconcilePendingSellReservations as _reconcile,
  getPendingSellSharesForPosition as _getReserved,
  getAvailableSharesForPosition as _getAvailable,
  canReserveSellShares as _canReserve,
  hasActivePendingSellsForPosition as _hasActive,
} from './pendingSellReservations.mjs';
import type { PendingSellEntry } from './pendingSells';

export const PENDING_SELL_RESERVATION_ORPHAN_GRACE_MS: number = _GRACE_MS;

export interface PendingSellReservationOptions {
  symbol?: string;
  excludeClientOrderId?: string;
  nowMs?: number;
  graceMs?: number;
  completedClientOrderIds?: string[];
}

export type SellReservationRejectionReason =
  | 'INVALID_QUANTITY'
  | 'INVALID_CONFIRMED_SHARES'
  | 'INSUFFICIENT_AVAILABLE_SHARES';

export interface SellReservationCheck {
  allowed: boolean;
  requestedShares: number;
  confirmedShares: number;
  pendingSellShares: number;
  availableShares: number;
  reason: SellReservationRejectionReason | null;
}

export function reconcilePendingSellReservations(
  userId?: string,
  options?: PendingSellReservationOptions
): PendingSellEntry[] {
  return _reconcile(userId, options) as PendingSellEntry[];
}

export function getPendingSellSharesForPosition(
  userId: string | undefined,
  positionId: string | undefined,
  options?: PendingSellReservationOptions
): number {
  return _getReserved(userId, positionId, options) as number;
}

export function getAvailableSharesForPosition(
  userId: string | undefined,
  positionId: string | undefined,
  confirmedShares: number,
  options?: PendingSellReservationOptions
): number {
  return _getAvailable(userId, positionId, confirmedShares, options) as number;
}

export function canReserveSellShares(
  userId: string | undefined,
  positionId: string | undefined,
  requestedShares: number,
  confirmedShares: number,
  options?: PendingSellReservationOptions
): SellReservationCheck {
  return _canReserve(
    userId,
    positionId,
    requestedShares,
    confirmedShares,
    options
  ) as SellReservationCheck;
}

export function hasActivePendingSellsForPosition(
  userId: string | undefined,
  positionId: string | undefined,
  options?: PendingSellReservationOptions
): boolean {
  return _hasActive(userId, positionId, options) as boolean;
}
