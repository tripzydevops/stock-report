/**
 * Local client-side persistence for provisional SELL orders awaiting server confirmation.
 *
 * Financial-integrity policy (mirrors pendingDeposits.mjs & pendingBuys.mjs):
 * - Provisional sells NEVER mutate confirmed holdings, spendable cash, or realized P&L optimistically.
 * - They survive page reloads via `portfolio.pendingSells.v1`.
 * - On deterministic 4xx failure, SELL rolls back immediately (removing the provisional entry).
 * - On server confirmation (execute, retry, or queue drain), the matching entry is removed by `clientOrderId`.
 */

import { getFailedMutationList } from './portfolioMutationStorage.mjs';

export const PENDING_SELLS_STORAGE_KEY = 'portfolio.pendingSells.v1';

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

export function readRawPendingSells() {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(PENDING_SELLS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeRawPendingSells(list) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(PENDING_SELLS_STORAGE_KEY, JSON.stringify(list));
    dispatchLocalStorageUpdate(PENDING_SELLS_STORAGE_KEY);
  } catch {}
}

export function getPendingSells(userId) {
  const all = readRawPendingSells();
  if (!userId) return all;
  return all.filter((entry) => entry && entry.userId === userId);
}

/**
 * Sums shares reserved by in-flight / queued SELL orders for a symbol so a second
 * sell cannot oversell confirmed holdings while a prior sell is pending confirmation.
 */
export function getPendingSellSharesForSymbol(userId, symbol) {
  const cleanSym = String(symbol || '').replace(/\.IS$/i, '').trim().toUpperCase();
  if (!cleanSym) return 0;
  return getPendingSells(userId)
    .filter((e) => e.status === 'PENDING_SERVER_CONFIRMATION' && e.order?.symbol === cleanSym)
    .reduce((sum, e) => sum + (Number(e.order?.shares) || 0), 0);
}

export function addPendingSell({ clientOrderId, userId, order }) {
  if (!clientOrderId || !userId || !order) return null;
  const entry = {
    clientOrderId,
    userId,
    order: {
      symbol: String(order.symbol || '').replace(/\.IS$/i, '').trim().toUpperCase(),
      name: order.name || order.symbol || '',
      market: order.market || 'BIST',
      shares: Number(order.shares),
      sellPrice: Number(order.sellPrice),
      currency: order.currency || (order.market === 'US' ? 'USD' : 'TRY'),
      orderDate: order.orderDate || new Date().toISOString().slice(0, 10),
      notes: order.notes || '',
    },
    createdAt: new Date().toISOString(),
    status: 'PENDING_SERVER_CONFIRMATION',
  };
  const current = readRawPendingSells().filter((e) => e.clientOrderId !== clientOrderId);
  writeRawPendingSells([entry, ...current]);
  return entry;
}

export function removePendingSell(clientOrderId) {
  if (!clientOrderId) return;
  const current = readRawPendingSells();
  const next = current.filter((e) => e.clientOrderId !== clientOrderId);
  if (next.length !== current.length) {
    writeRawPendingSells(next);
  }
}

export function clearPendingSells(userId) {
  if (!userId) {
    writeRawPendingSells([]);
    return;
  }
  const current = readRawPendingSells();
  const next = current.filter((e) => e.userId !== userId);
  if (next.length !== current.length) {
    writeRawPendingSells(next);
  }
}

export function reconcilePendingSellsWithMutationQueues(userId) {
  const failedIds = new Set(getFailedMutationList().map((m) => m.clientOrderId));
  const all = readRawPendingSells();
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
    const desiredStatus = failedIds.has(entry.clientOrderId)
      ? 'REJECTED'
      : 'PENDING_SERVER_CONFIRMATION';
    if (entry.status !== desiredStatus) {
      changed = true;
      nextAll.push({ ...entry, status: desiredStatus });
    } else {
      nextAll.push(entry);
    }
  }

  if (changed) {
    writeRawPendingSells(nextAll);
  }

  return userId ? nextAll.filter((e) => e.userId === userId) : nextAll;
}
