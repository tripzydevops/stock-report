/**
 * Explicit SELL share reservation boundary to prevent combined oversells across
 * in-flight, queued, and multi-tab pending sell orders.
 *
 * Invariant:
 *   availableShares = max(0, confirmedShares - pendingSellShares)
 *
 * Only entries with status === 'PENDING_SERVER_CONFIRMATION' (still queued or
 * within the short orphan grace period) reserve shares. Rejected, discarded,
 * and reconciled entries never reserve shares.
 */

import {
  PENDING_SELL_ORPHAN_GRACE_MS,
  readRawPendingSells,
  writeRawPendingSells,
} from './pendingSells.mjs';
import {
  getOfflineMutationQueue,
  getFailedMutationList,
} from './portfolioMutationStorage.mjs';

export const PENDING_SELL_RESERVATION_ORPHAN_GRACE_MS = PENDING_SELL_ORPHAN_GRACE_MS;

function normalizeSymbol(symbol) {
  return String(symbol || '').replace(/\.IS$/i, '').trim().toUpperCase();
}

function normalizePositionId(positionId) {
  return typeof positionId === 'string' ? positionId.trim() : '';
}

function matchesPosition(entry, positionId, symbol) {
  const targetPosId = normalizePositionId(positionId);
  const entryPosId = normalizePositionId(entry?.order?.positionId);
  if (targetPosId && entryPosId) {
    return entryPosId === targetPosId;
  }
  const cleanSym = normalizeSymbol(symbol);
  if (cleanSym && entry?.order?.symbol) {
    return normalizeSymbol(entry.order.symbol) === cleanSym;
  }
  return false;
}

/**
 * Reconciles pending sell entries against offline, failed, and completed mutation queues.
 * Keeps entries in offline queue as PENDING_SERVER_CONFIRMATION, marks failed entries as REJECTED,
 * removes completed entries immediately, and prunes orphaned entries after graceMs.
 */
export function reconcilePendingSellReservations(userId, options = {}) {
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const graceMs = Number.isFinite(options.graceMs)
    ? options.graceMs
    : PENDING_SELL_RESERVATION_ORPHAN_GRACE_MS;
  const completedSet = new Set(options.completedClientOrderIds || []);
  const queuedIds = new Set(getOfflineMutationQueue().map((m) => m.clientOrderId));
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
    if (completedSet.has(entry.clientOrderId)) {
      changed = true;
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
    const ageMs = Number.isFinite(createdMs) ? nowMs - createdMs : graceMs + 1;
    if (ageMs > graceMs) {
      changed = true;
      continue;
    }
    nextAll.push(entry);
  }

  if (changed) {
    writeRawPendingSells(nextAll);
  }

  return nextAll.filter(
    (e) =>
      (!userId || e.userId === userId) &&
      e.status === 'PENDING_SERVER_CONFIRMATION'
  );
}

/**
 * Returns total shares currently reserved by PENDING_SERVER_CONFIRMATION sells
 * for a given positionId (with symbol fallback only for legacy entries lacking positionId).
 */
export function getPendingSellSharesForPosition(userId, positionId, options = {}) {
  const cleanPosId = normalizePositionId(positionId);
  const cleanSym = normalizeSymbol(options.symbol);
  if (!cleanPosId && !cleanSym) return 0;

  const excludeId = options.excludeClientOrderId ? String(options.excludeClientOrderId) : '';
  const activeEntries = reconcilePendingSellReservations(userId, options);

  const total = activeEntries
    .filter((entry) => {
      if (excludeId && entry.clientOrderId === excludeId) return false;
      return matchesPosition(entry, cleanPosId, cleanSym);
    })
    .reduce((sum, entry) => {
      const qty = Number(entry.order?.shares);
      return Number.isFinite(qty) && qty > 0 ? sum + qty : sum;
    }, 0);

  return Number(total.toFixed(8));
}

/**
 * Computes available shares for selling: max(0, confirmedShares - pendingSellShares).
 */
export function getAvailableSharesForPosition(userId, positionId, confirmedShares, options = {}) {
  const rawConfirmed = Number(confirmedShares);
  const confirmed = Number.isFinite(rawConfirmed) ? Math.max(0, rawConfirmed) : 0;
  const pendingSellShares = getPendingSellSharesForPosition(userId, positionId, options);
  return Math.max(0, Number((confirmed - pendingSellShares).toFixed(8)));
}

/**
 * Validates whether requestedShares can be reserved for a SELL against confirmedShares.
 */
export function canReserveSellShares(
  userId,
  positionId,
  requestedShares,
  confirmedShares,
  options = {}
) {
  const req = Number(requestedShares);
  const confirmed = Number(confirmedShares);
  const cleanPosId = normalizePositionId(positionId);

  if (!Number.isFinite(req) || req <= 0) {
    return {
      allowed: false,
      requestedShares: req,
      confirmedShares: Number.isFinite(confirmed) ? Math.max(0, confirmed) : 0,
      pendingSellShares: getPendingSellSharesForPosition(userId, cleanPosId, options),
      availableShares: getAvailableSharesForPosition(userId, cleanPosId, confirmedShares, options),
      reason: 'INVALID_QUANTITY',
    };
  }

  if (!Number.isFinite(confirmed) || confirmed < 0) {
    return {
      allowed: false,
      requestedShares: req,
      confirmedShares: 0,
      pendingSellShares: getPendingSellSharesForPosition(userId, cleanPosId, options),
      availableShares: 0,
      reason: 'INVALID_CONFIRMED_SHARES',
    };
  }

  const pendingSellShares = getPendingSellSharesForPosition(userId, cleanPosId, options);
  const availableShares = Math.max(0, Number((confirmed - pendingSellShares).toFixed(8)));

  if (req > availableShares + 1e-9) {
    return {
      allowed: false,
      requestedShares: req,
      confirmedShares: confirmed,
      pendingSellShares,
      availableShares,
      reason: 'INSUFFICIENT_AVAILABLE_SHARES',
    };
  }

  return {
    allowed: true,
    requestedShares: req,
    confirmedShares: confirmed,
    pendingSellShares,
    availableShares,
    reason: null,
  };
}

/**
 * Returns true when at least one active pending sell reservation exists for the position.
 */
export function hasActivePendingSellsForPosition(userId, positionId, options = {}) {
  return getPendingSellSharesForPosition(userId, positionId, options) > 0;
}
