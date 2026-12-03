/**
 * Local client-side persistence & reservation boundary for provisional WITHDRAWAL
 * requests awaiting server confirmation.
 *
 * Financial-integrity policy:
 * - Provisional withdrawals NEVER mutate confirmed transfers or spendable cash optimistically.
 * - Available withdrawal cash per currency = max(0, confirmedCash - pendingWithdrawalAmount).
 * - Only entries with status === 'PENDING_SERVER_CONFIRMATION' (queued or within orphan grace) reserve cash.
 * - Deterministic 4xx/409 failures roll back and remove the reservation immediately.
 */

import { getOfflineMutationQueue, getFailedMutationList } from './portfolioMutationStorage.mjs';

export const PENDING_WITHDRAWALS_STORAGE_KEY = 'portfolio.pendingWithdrawals.v1';
export const PENDING_WITHDRAWAL_ORPHAN_GRACE_MS = 60_000;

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

function normalizeCurrency(currency) {
  return String(currency || 'TRY').trim().toUpperCase() === 'USD' ? 'USD' : 'TRY';
}

export function readRawPendingWithdrawals() {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(PENDING_WITHDRAWALS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeRawPendingWithdrawals(list) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(PENDING_WITHDRAWALS_STORAGE_KEY, JSON.stringify(list));
    dispatchLocalStorageUpdate(PENDING_WITHDRAWALS_STORAGE_KEY);
  } catch {}
}

export function getPendingWithdrawals(userId) {
  const all = readRawPendingWithdrawals();
  if (!userId) return all;
  return all.filter((entry) => entry && entry.userId === userId);
}

export function addPendingWithdrawal({ clientOrderId, userId, transfer, createdAt }) {
  if (!clientOrderId || !userId || !transfer) return null;
  const entry = {
    clientOrderId,
    userId,
    transfer: {
      transferType: 'WITHDRAWAL',
      amount: Number(transfer.amount),
      currency: normalizeCurrency(transfer.currency),
      transferDate: transfer.transferDate || new Date().toISOString().slice(0, 10),
      notes: transfer.notes || '',
    },
    createdAt: createdAt || new Date().toISOString(),
    status: 'PENDING_SERVER_CONFIRMATION',
  };
  const current = readRawPendingWithdrawals().filter((e) => e.clientOrderId !== clientOrderId);
  writeRawPendingWithdrawals([entry, ...current]);
  return entry;
}

export function removePendingWithdrawal(clientOrderId) {
  if (!clientOrderId) return;
  const current = readRawPendingWithdrawals();
  const next = current.filter((e) => e.clientOrderId !== clientOrderId);
  if (next.length !== current.length) {
    writeRawPendingWithdrawals(next);
  }
}

export function clearPendingWithdrawals(userId) {
  if (!userId) {
    writeRawPendingWithdrawals([]);
    return;
  }
  const current = readRawPendingWithdrawals();
  const next = current.filter((e) => e.userId !== userId);
  if (next.length !== current.length) {
    writeRawPendingWithdrawals(next);
  }
}

export function reconcilePendingWithdrawalReservations(userId, options = {}) {
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const graceMs = Number.isFinite(options.graceMs)
    ? options.graceMs
    : PENDING_WITHDRAWAL_ORPHAN_GRACE_MS;
  const completedSet = new Set(options.completedClientOrderIds || []);
  const queuedIds = new Set(getOfflineMutationQueue().map((m) => m.clientOrderId));
  const failedIds = new Set(getFailedMutationList().map((m) => m.clientOrderId));

  const all = readRawPendingWithdrawals();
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
    writeRawPendingWithdrawals(nextAll);
  }

  return nextAll.filter(
    (e) =>
      (!userId || e.userId === userId) &&
      e.status === 'PENDING_SERVER_CONFIRMATION'
  );
}

export function getPendingWithdrawalAmountForCurrency(userId, currency, options = {}) {
  const targetCurrency = normalizeCurrency(currency);
  const excludeId = options.excludeClientOrderId ? String(options.excludeClientOrderId) : '';
  const activeEntries = reconcilePendingWithdrawalReservations(userId, options);

  const total = activeEntries
    .filter((entry) => {
      if (excludeId && entry.clientOrderId === excludeId) return false;
      return normalizeCurrency(entry.transfer?.currency) === targetCurrency;
    })
    .reduce((sum, entry) => {
      const amt = Number(entry.transfer?.amount);
      return Number.isFinite(amt) && amt > 0 ? sum + amt : sum;
    }, 0);

  return Number(total.toFixed(6));
}

export function getAvailableWithdrawalCash(userId, currency, confirmedCash, options = {}) {
  const rawConfirmed = Number(confirmedCash);
  const confirmed = Number.isFinite(rawConfirmed) ? Math.max(0, rawConfirmed) : 0;
  const reserved = getPendingWithdrawalAmountForCurrency(userId, currency, options);
  return Math.max(0, Number((confirmed - reserved).toFixed(6)));
}

export function canReserveWithdrawal(userId, currency, requestedAmount, confirmedCash, options = {}) {
  const req = Number(requestedAmount);
  const confirmed = Number(confirmedCash);
  const targetCurrency = normalizeCurrency(currency);

  if (!Number.isFinite(req) || req <= 0) {
    return {
      allowed: false,
      currency: targetCurrency,
      requestedAmount: req,
      confirmedCash: Number.isFinite(confirmed) ? Math.max(0, confirmed) : 0,
      pendingWithdrawalAmount: getPendingWithdrawalAmountForCurrency(userId, targetCurrency, options),
      availableCash: getAvailableWithdrawalCash(userId, targetCurrency, confirmedCash, options),
      reason: 'INVALID_AMOUNT',
    };
  }

  if (!Number.isFinite(confirmed) || confirmed < 0) {
    return {
      allowed: false,
      currency: targetCurrency,
      requestedAmount: req,
      confirmedCash: 0,
      pendingWithdrawalAmount: getPendingWithdrawalAmountForCurrency(userId, targetCurrency, options),
      availableCash: 0,
      reason: 'INVALID_CONFIRMED_CASH',
    };
  }

  const pendingWithdrawalAmount = getPendingWithdrawalAmountForCurrency(userId, targetCurrency, options);
  const availableCash = Math.max(0, Number((confirmed - pendingWithdrawalAmount).toFixed(6)));

  if (req > availableCash + 1e-6) {
    return {
      allowed: false,
      currency: targetCurrency,
      requestedAmount: req,
      confirmedCash: confirmed,
      pendingWithdrawalAmount,
      availableCash,
      reason: 'INSUFFICIENT_AVAILABLE_CASH',
    };
  }

  return {
    allowed: true,
    currency: targetCurrency,
    requestedAmount: req,
    confirmedCash: confirmed,
    pendingWithdrawalAmount,
    availableCash,
    reason: null,
  };
}
