import {
  PENDING_BUYS_STORAGE_KEY as _KEY,
  getPendingBuys as _get,
  addPendingBuy as _add,
  removePendingBuy as _remove,
  clearPendingBuys as _clear,
  reconcilePendingBuysWithMutationQueues as _reconcile,
} from './pendingBuys.mjs';

export type PendingBuyStatus = 'PENDING_SERVER_CONFIRMATION' | 'REJECTED';

export interface PendingBuyHolding {
  symbol: string;
  name: string;
  market: string;
  shares: number;
  entryPrice: number;
  currency: string;
  entryDate: string;
  stopLoss?: number | null;
  targetPrice?: number | null;
  notes?: string;
}

export interface PendingBuyEntry {
  clientOrderId: string;
  userId: string;
  holding: PendingBuyHolding;
  createdAt: string;
  status: PendingBuyStatus;
}

export const PENDING_BUYS_STORAGE_KEY: string = _KEY;

export function getPendingBuys(userId?: string): PendingBuyEntry[] {
  return _get(userId) as PendingBuyEntry[];
}

export function addPendingBuy(params: {
  clientOrderId: string;
  userId: string;
  holding: PendingBuyHolding;
}): PendingBuyEntry | null {
  return _add(params) as PendingBuyEntry | null;
}

export function removePendingBuy(clientOrderId: string): void {
  _remove(clientOrderId);
}

export function clearPendingBuys(userId?: string): void {
  _clear(userId);
}

export function reconcilePendingBuysWithMutationQueues(
  userId?: string,
  inFlightIds?: Set<string>
): PendingBuyEntry[] {
  return _reconcile(userId, inFlightIds) as PendingBuyEntry[];
}
