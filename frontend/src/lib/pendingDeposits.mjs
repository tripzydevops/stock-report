/**
 * Local-only store for deposits the server has not yet confirmed.
 *
 * Policy (financial integrity):
 *  - A provisional deposit is PENDING_SERVER_CONFIRMATION and is NEVER part of the
 *    confirmed `transfers` list, so it can never count toward spendable cash and
 *    a server reload (loadData) can never silently delete it.
 *  - It is removed only by: server confirmation, or explicit user Discard.
 *  - Display status is DERIVED from the mutation failed-list (single source of truth):
 *    in the failed list => REJECTED, otherwise PENDING_SERVER_CONFIRMATION.
 *  - Entries are scoped by userId so another account on the same browser never sees them.
 *
 * Pure .mjs so it runs under node:test without transpilation.
 */

import {
  getOfflineMutationQueue,
  getFailedMutationList,
  enqueueOfflineMutationItem,
  notifyStorageChange,
} from './portfolioMutationStorage.mjs';

export const PENDING_DEPOSITS_STORAGE_KEY = 'portfolio.pendingDeposits.v1';
export const PENDING_SERVER_CONFIRMATION = 'PENDING_SERVER_CONFIRMATION';
export const PENDING_DEPOSIT_REJECTED = 'REJECTED';
export const MAX_PENDING_DEPOSITS = 50;

function isValidEntry(e) {
  return Boolean(
    e &&
      typeof e === 'object' &&
      typeof e.clientOrderId === 'string' &&
      e.clientOrderId &&
      typeof e.userId === 'string' &&
      e.transfer &&
      e.transfer.transferType === 'DEPOSIT' &&
      Number.isFinite(Number(e.transfer.amount)) &&
      Number(e.transfer.amount) > 0
  );
}

function readAll() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PENDING_DEPOSITS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidEntry) : [];
  } catch {
    return [];
  }
}

function writeAll(list) {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!list || list.length === 0) {
      localStorage.removeItem(PENDING_DEPOSITS_STORAGE_KEY);
    } else {
      localStorage.setItem(
        PENDING_DEPOSITS_STORAGE_KEY,
        JSON.stringify(list.slice(0, MAX_PENDING_DEPOSITS))
      );
    }
  } catch {}
  notifyStorageChange(PENDING_DEPOSITS_STORAGE_KEY);
}

/** Pending deposits for one user, newest first. */
export function getPendingDeposits(userId) {
  return readAll().filter((e) => e.userId === userId);
}

export function addPendingDeposit({ clientOrderId, userId, transfer, createdAt }) {
  const entry = {
    clientOrderId,
    userId,
    transfer: {
      transferType: 'DEPOSIT',
      amount: Number(transfer.amount),
      currency: transfer.currency || 'TRY',
      transferDate: transfer.transferDate,
      notes: transfer.notes,
    },
    createdAt: createdAt || new Date().toISOString(),
    status: PENDING_SERVER_CONFIRMATION,
  };
  if (!isValidEntry(entry)) return null;
  const rest = readAll().filter((e) => e.clientOrderId !== clientOrderId);
  writeAll([entry, ...rest]);
  return entry;
}

export function removePendingDeposit(clientOrderId) {
  const all = readAll();
  if (!all.some((e) => e.clientOrderId === clientOrderId)) return;
  writeAll(all.filter((e) => e.clientOrderId !== clientOrderId));
}

export function removePendingDeposits(clientOrderIds) {
  const ids = new Set(clientOrderIds);
  if (ids.size === 0) return;
  const all = readAll();
  const next = all.filter((e) => !ids.has(e.clientOrderId));
  if (next.length !== all.length) writeAll(next);
}

/** Attach the derived display status to each entry. */
export function withDerivedStatus(entries, failedClientOrderIds) {
  const failed = new Set(failedClientOrderIds);
  return entries.map((e) => ({
    ...e,
    status: failed.has(e.clientOrderId) ? PENDING_DEPOSIT_REJECTED : PENDING_SERVER_CONFIRMATION,
  }));
}

/** Shape used by the ledger UI; id is stable and cannot collide with server transfer ids. */
export function pendingDepositToTransfer(entry) {
  return {
    id: `pending-${entry.clientOrderId}`,
    ...entry.transfer,
  };
}

/**
 * Entries with no corresponding queued or failed mutation (e.g. the tab was closed
 * mid-request, or the queue entry expired) are re-enqueued with the SAME clientOrderId.
 * The server treats clientOrderId as an idempotency key, so re-sending is safe: if it
 * already applied, the duplicate response is a success and the entry is then removed.
 * Call once on mount, when no request of this session can be in flight.
 * Returns the number of entries re-enqueued.
 */
export function reconcileOrphanedPendingDeposits(userId) {
  const entries = getPendingDeposits(userId);
  if (entries.length === 0) return 0;
  const known = new Set([
    ...getOfflineMutationQueue().map((m) => m.clientOrderId),
    ...getFailedMutationList().map((m) => m.clientOrderId),
  ]);
  let requeued = 0;
  for (const entry of entries) {
    if (known.has(entry.clientOrderId)) continue;
    enqueueOfflineMutationItem({
      id: `mut-recovered-${entry.clientOrderId}`,
      clientOrderId: entry.clientOrderId,
      type: 'DEPOSIT',
      body: {
        transferType: 'DEPOSIT',
        amount: entry.transfer.amount,
        currency: entry.transfer.currency,
        transferDate: entry.transfer.transferDate,
        notes: entry.transfer.notes,
      },
      // Fresh timestamp: the 7-day queue expiry must not immediately drop a recovered item
      createdAt: new Date().toISOString(),
      retryCount: 0,
      status: 'PENDING',
      lastError: 'Recovered after reload — awaiting server confirmation',
    });
    requeued++;
  }
  return requeued;
}
