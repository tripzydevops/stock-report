/**
 * Local client-side persistence for provisional DELETE_POSITION requests awaiting server confirmation.
 *
 * Financial-integrity policy (mirrors pendingDeposits.mjs, pendingBuys.mjs, pendingSells.mjs):
 * - Provisional deletes NEVER remove confirmed holdings, historical orders, or transfers optimistically.
 * - They survive page reloads via `portfolio.pendingDeletes.v1`.
 * - On deterministic 4xx failure, DELETE_POSITION rolls back immediately (removing the provisional entry).
 * - On server confirmation (execute, retry, or queue drain), the matching entry is removed by `clientOrderId`.
 */

import { getOfflineMutationQueue, getFailedMutationList } from './portfolioMutationStorage.mjs';

export const PENDING_DELETES_STORAGE_KEY = 'portfolio.pendingDeletes.v1';
export const PENDING_DELETE_ORPHAN_GRACE_MS = 300_000;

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

export function readRawPendingDeletes() {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(PENDING_DELETES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeRawPendingDeletes(list) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(PENDING_DELETES_STORAGE_KEY, JSON.stringify(list));
    dispatchLocalStorageUpdate(PENDING_DELETES_STORAGE_KEY);
  } catch {}
}

export function getPendingDeletes(userId) {
  const all = readRawPendingDeletes();
  if (!userId) return all;
  return all.filter((entry) => entry && entry.userId === userId);
}

export function isPositionPendingDelete(userId, positionId) {
  if (!positionId) return false;
  return getPendingDeletes(userId).some(
    (e) => e.status === 'PENDING_SERVER_CONFIRMATION' && e.target?.positionId === positionId
  );
}

export function addPendingDelete({ clientOrderId, userId, target }) {
  if (!clientOrderId || !userId || !target || !target.positionId) return null;
  const entry = {
    clientOrderId,
    userId,
    target: {
      positionId: String(target.positionId).trim(),
      symbol: String(target.symbol || '').replace(/\.IS$/i, '').trim().toUpperCase(),
      name: target.name || target.symbol || '',
      market: target.market || 'BIST',
      shares: Number(target.shares) || 0,
    },
    createdAt: new Date().toISOString(),
    status: 'PENDING_SERVER_CONFIRMATION',
  };
  const current = readRawPendingDeletes().filter((e) => e.clientOrderId !== clientOrderId);
  writeRawPendingDeletes([entry, ...current]);
  return entry;
}

export function removePendingDelete(clientOrderId) {
  if (!clientOrderId) return;
  const current = readRawPendingDeletes();
  const next = current.filter((e) => e.clientOrderId !== clientOrderId);
  if (next.length !== current.length) {
    writeRawPendingDeletes(next);
  }
}

export function clearPendingDeletes(userId) {
  if (!userId) {
    writeRawPendingDeletes([]);
    return;
  }
  const current = readRawPendingDeletes();
  const next = current.filter((e) => e.userId !== userId);
  if (next.length !== current.length) {
    writeRawPendingDeletes(next);
  }
}

export function reconcilePendingDeletesWithMutationQueues(userId, nowMs = Date.now()) {
  const queuedIds = new Set(getOfflineMutationQueue().map((m) => m.clientOrderId));
  const failedIds = new Set(getFailedMutationList().map((m) => m.clientOrderId));
  const all = readRawPendingDeletes();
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
    if (failedIds.has(entry.clientOrderId)) {
      if (entry.status !== 'REJECTED') {
        changed = true;
        nextAll.push({ ...entry, status: 'REJECTED' });
      } else {
        nextAll.push(entry);
      }
      continue;
    }
    if (queuedIds.has(entry.clientOrderId)) {
      if (entry.status !== 'PENDING_SERVER_CONFIRMATION') {
        changed = true;
        nextAll.push({ ...entry, status: 'PENDING_SERVER_CONFIRMATION' });
      } else {
        nextAll.push(entry);
      }
      continue;
    }
    const createdMs = Date.parse(entry.createdAt || '');
    const ageMs = Number.isFinite(createdMs) ? nowMs - createdMs : PENDING_DELETE_ORPHAN_GRACE_MS + 1;
    if (ageMs > PENDING_DELETE_ORPHAN_GRACE_MS) {
      changed = true;
      continue;
    }
    nextAll.push(entry);
  }

  if (changed) {
    writeRawPendingDeletes(nextAll);
  }

  return userId ? nextAll.filter((e) => e.userId === userId) : nextAll;
}
