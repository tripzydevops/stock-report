import {
  PENDING_SELLS_STORAGE_KEY as _KEY,
  getPendingSells as _get,
  getPendingSellSharesForSymbol as _getReservedShares,
  addPendingSell as _add,
  removePendingSell as _remove,
  clearPendingSells as _clear,
  reconcilePendingSellsWithMutationQueues as _reconcile,
} from './pendingSells.mjs';

export type PendingSellStatus = 'PENDING_SERVER_CONFIRMATION' | 'REJECTED';

export interface PendingSellOrder {
  positionId?: string;
  symbol: string;
  name: string;
  market: string;
  shares: number;
  sellPrice: number;
  currency: string;
  orderDate: string;
  notes?: string;
}

export interface PendingSellEntry {
  clientOrderId: string;
  userId: string;
  order: PendingSellOrder;
  createdAt: string;
  status: PendingSellStatus;
}

export const PENDING_SELLS_STORAGE_KEY: string = _KEY;

export function getPendingSells(userId?: string): PendingSellEntry[] {
  return _get(userId) as PendingSellEntry[];
}

export function getPendingSellSharesForSymbol(userId: string | undefined, symbol: string): number {
  return _getReservedShares(userId, symbol) as number;
}

export function addPendingSell(params: {
  clientOrderId: string;
  userId: string;
  order: PendingSellOrder;
}): PendingSellEntry | null {
  return _add(params) as PendingSellEntry | null;
}

export function removePendingSell(clientOrderId: string): void {
  _remove(clientOrderId);
}

export function clearPendingSells(userId?: string): void {
  _clear(userId);
}

export function reconcilePendingSellsWithMutationQueues(userId?: string): PendingSellEntry[] {
  return _reconcile(userId) as PendingSellEntry[];
}
