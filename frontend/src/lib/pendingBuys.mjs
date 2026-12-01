/**
 * Local client-side persistence for provisional BUY orders awaiting server confirmation.
 *
 * Financial-integrity policy (mirrors pendingDeposits.mjs):
 * - Provisional buys are NEVER merged into confirmed `portfolio` holdings or total portfolio value.
 * - They are non-tradable (no Sell / Delete actions) until the server confirms them.
 * - They survive page reloads via `portfolio.pendingBuys.v1`.
 * - On deterministic 4xx failure, BUY rolls back immediately (removing the provisional entry).
 * - On server confirmation (execute, retry, or queue drain), the matching entry is removed by `clientOrderId`.
 */

import {
  getOfflineMutationQueue,
  getFailedMutationList,
} from './portfolioMutationStorage.mjs';

export const PENDING_BUYS_STORAGE_KEY = 'portfolio.pendingBuys.v1';

function dispatchLocalStorageUpdate(key) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new StorageEvent('storage', { key }));
  } catch {
    try {
      window.dispatchEvent(new Event('storage'));
    } catch {}
  }
}

export function readRawPendingBuys() {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(PENDING_BUYS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeRawPendingBuys(list) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(PENDING_BUYS_STORAGE_KEY, JSON.stringify(list));
    dispatchLocalStorageUpdate(PENDING_BUYS_STORAGE_KEY);
  } catch {}
}

export function getPendingBuys(userId) {
  const all = readRawPendingBuys();
  if (!userId) return all;
  return all.filter((entry) => entry && entry.userId === userId);
}

export function addPendingBuy({ clientOrderId, userId, holding }) {
  if (!clientOrderId || !userId || !holding) return null;
  const entry = {
    clientOrderId,
    userId,
    holding: {
      symbol: String(holding.symbol || '').replace(/\.IS$/i, '').trim().toUpperCase(),
      name: holding.name || holding.symbol || '',
      market: holding.market || 'BIST',
      shares: Number(holding.shares),
      entryPrice: Number(holding.entryPrice),
      currency: holding.currency || (holding.market === 'US' ? 'USD' : 'TRY'),
      entryDate: holding.entryDate || new Date().toISOString().slice(0, 10),
      stopLoss: holding.stopLoss ?? null,
      targetPrice: holding.targetPrice ?? null,
      notes: holding.notes || '',
    },
    createdAt: new Date().toISOString(),
    status: 'PENDING_SERVER_CONFIRMATION',
  };
  const current = readRawPendingBuys().filter((e) => e.clientOrderId !== clientOrderId);
  writeRawPendingBuys([entry, ...current]);
  return entry;
}

export function removePendingBuy(clientOrderId) {
  if (!clientOrderId) return;
  const current = readRawPendingBuys();
  const next = current.filter((e) => e.clientOrderId !== clientOrderId);
  if (next.length !== current.length) {
    writeRawPendingBuys(next);
  }
}

export function clearPendingBuys(userId) {
  if (!userId) {
    writeRawPendingBuys([]);
    return;
  }
  const current = readRawPendingBuys();
  const next = current.filter((e) => e.userId !== userId);
  if (next.length !== current.length) {
    writeRawPendingBuys(next);
  }
}

/**
 * Derives live status for each provisional buy from the mutation queues and drops
 * any orphaned entries that are neither queued nor failed (e.g., confirmed in another tab).
 */
export function reconcilePendingBuysWithMutationQueues(userId, inFlightIds = new Set()) {
  const queuedIds = new Set(getOfflineMutationQueue().map((m) => m.clientOrderId));
  const failedIds = new Set(getFailedMutationList().map((m) => m.clientOrderId));

  const all = readRawPendingBuys();
  let changed = false;
  const nextAll = [];

  for (const entry of all) {
    if (!entry || !entry.clientOrderId) {
      changed = true;
      continue;
    }
    if (userId && entry.userId !== userId) {
      nextAll.push(entry);
      continue;
    }
    if (inFlightIds.has(entry.clientOrderId) || queuedIds.has(entry.clientOrderId)) {
      const updated =
        entry.status === 'PENDING_SERVER_CONFIRMATION'
          ? entry
          : ((changed = true), { ...entry, status: 'PENDING_SERVER_CONFIRMATION' });
      nextAll.push(updated);
    } else if (failedIds.has(entry.clientOrderId)) {
      const updated =
        entry.status === 'REJECTED'
          ? entry
          : ((changed = true), { ...entry, status: 'REJECTED' });
      nextAll.push(updated);
    } else {
      // Orphaned: neither in-flight, queued, nor failed -> drop
      changed = true;
    }
  }

  if (changed) {
    writeRawPendingBuys(nextAll);
  }

  return userId ? nextAll.filter((e) => e.userId === userId) : nextAll;
}
