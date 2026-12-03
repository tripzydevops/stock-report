import {
  PENDING_WITHDRAWALS_STORAGE_KEY as _KEY,
  PENDING_WITHDRAWAL_ORPHAN_GRACE_MS as _GRACE_MS,
  readRawPendingWithdrawals as _readRaw,
  writeRawPendingWithdrawals as _writeRaw,
  getPendingWithdrawals as _get,
  addPendingWithdrawal as _add,
  removePendingWithdrawal as _remove,
  clearPendingWithdrawals as _clear,
  reconcilePendingWithdrawalReservations as _reconcile,
  getPendingWithdrawalAmountForCurrency as _getReserved,
  getAvailableWithdrawalCash as _getAvailable,
  canReserveWithdrawal as _canReserve,
} from './pendingWithdrawals.mjs';

export type PendingWithdrawalStatus = 'PENDING_SERVER_CONFIRMATION' | 'REJECTED';

export interface PendingWithdrawalTransfer {
  transferType: 'WITHDRAWAL';
  amount: number;
  currency: string;
  transferDate: string;
  notes?: string;
}

export interface PendingWithdrawalEntry {
  clientOrderId: string;
  userId: string;
  transfer: PendingWithdrawalTransfer;
  createdAt: string;
  status: PendingWithdrawalStatus;
}

export interface PendingWithdrawalReservationOptions {
  excludeClientOrderId?: string;
  nowMs?: number;
  graceMs?: number;
  completedClientOrderIds?: string[];
}

export type WithdrawalReservationRejectionReason =
  | 'INVALID_AMOUNT'
  | 'INVALID_CONFIRMED_CASH'
  | 'INSUFFICIENT_AVAILABLE_CASH';

export interface WithdrawalReservationCheck {
  allowed: boolean;
  currency: string;
  requestedAmount: number;
  confirmedCash: number;
  pendingWithdrawalAmount: number;
  availableCash: number;
  reason: WithdrawalReservationRejectionReason | null;
}

export const PENDING_WITHDRAWALS_STORAGE_KEY: string = _KEY;
export const PENDING_WITHDRAWAL_ORPHAN_GRACE_MS: number = _GRACE_MS;

export function readRawPendingWithdrawals(): PendingWithdrawalEntry[] {
  return _readRaw() as PendingWithdrawalEntry[];
}

export function writeRawPendingWithdrawals(list: PendingWithdrawalEntry[]): void {
  _writeRaw(list);
}

export function getPendingWithdrawals(userId?: string): PendingWithdrawalEntry[] {
  return _get(userId) as PendingWithdrawalEntry[];
}

export function addPendingWithdrawal(params: {
  clientOrderId: string;
  userId: string;
  transfer: PendingWithdrawalTransfer;
  createdAt?: string;
}): PendingWithdrawalEntry | null {
  return _add(params as any) as PendingWithdrawalEntry | null;
}

export function removePendingWithdrawal(clientOrderId: string): void {
  _remove(clientOrderId);
}

export function clearPendingWithdrawals(userId?: string): void {
  _clear(userId);
}

export function reconcilePendingWithdrawalReservations(
  userId?: string,
  options?: PendingWithdrawalReservationOptions
): PendingWithdrawalEntry[] {
  return _reconcile(userId, options) as PendingWithdrawalEntry[];
}

export function getPendingWithdrawalAmountForCurrency(
  userId: string | undefined,
  currency: string,
  options?: PendingWithdrawalReservationOptions
): number {
  return _getReserved(userId, currency, options) as number;
}

export function getAvailableWithdrawalCash(
  userId: string | undefined,
  currency: string,
  confirmedCash: number,
  options?: PendingWithdrawalReservationOptions
): number {
  return _getAvailable(userId, currency, confirmedCash, options) as number;
}

export function canReserveWithdrawal(
  userId: string | undefined,
  currency: string,
  requestedAmount: number,
  confirmedCash: number,
  options?: PendingWithdrawalReservationOptions
): WithdrawalReservationCheck {
  return _canReserve(
    userId,
    currency,
    requestedAmount,
    confirmedCash,
    options
  ) as WithdrawalReservationCheck;
}
