import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PENDING_WITHDRAWALS_STORAGE_KEY,
  PENDING_WITHDRAWAL_ORPHAN_GRACE_MS,
  addPendingWithdrawal,
  getPendingWithdrawals,
  getPendingWithdrawalAmountForCurrency,
  getAvailableWithdrawalCash,
  canReserveWithdrawal,
  removePendingWithdrawal,
  writeRawPendingWithdrawals,
  readRawPendingWithdrawals,
} from '../pendingWithdrawals.mjs';
import {
  saveOfflineMutationQueue,
  saveFailedMutationList,
  enqueueOfflineMutationItem,
  recordFailedMutationItem,
} from '../portfolioMutationStorage.mjs';

function setupMockWindow() {
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  globalThis.localStorage = storage;
  globalThis.window = {
    localStorage: storage,
    dispatchEvent: () => true,
  };
  return store;
}

test('Pending WITHDRAWAL reserves cash per currency and blocks combined over-withdrawal', () => {
  setupMockWindow();
  saveOfflineMutationQueue([]);
  saveFailedMutationList([]);

  addPendingWithdrawal({
    clientOrderId: 'w-try-1',
    userId: 'user-a',
    transfer: { transferType: 'WITHDRAWAL', amount: 6000, currency: 'TRY', transferDate: '2026-12-03' },
  });
  enqueueOfflineMutationItem({
    clientOrderId: 'w-try-1',
    type: 'WITHDRAW',
    body: { transferType: 'WITHDRAWAL', amount: 6000, currency: 'TRY' },
    createdAt: new Date().toISOString(),
  });

  assert.equal(getPendingWithdrawals('user-a').length, 1);
  assert.ok(globalThis.window.localStorage.getItem(PENDING_WITHDRAWALS_STORAGE_KEY));
  assert.equal(getPendingWithdrawalAmountForCurrency('user-a', 'TRY'), 6000);
  assert.equal(getAvailableWithdrawalCash('user-a', 'TRY', 10000), 4000);
  // Currency isolation: USD remains untouched
  assert.equal(getAvailableWithdrawalCash('user-a', 'USD', 500), 500);

  const blocked = canReserveWithdrawal('user-a', 'TRY', 5000, 10000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'INSUFFICIENT_AVAILABLE_CASH');
  assert.equal(blocked.availableCash, 4000);
  assert.equal(blocked.pendingWithdrawalAmount, 6000);

  const allowedExact = canReserveWithdrawal('user-a', 'TRY', 4000, 10000);
  assert.equal(allowedExact.allowed, true);
  assert.equal(allowedExact.availableCash, 4000);
});

test('Withdrawal reconciliation excludes REJECTED, completed, and expired orphans, while preserving offline items and retries', () => {
  setupMockWindow();
  saveOfflineMutationQueue([]);
  saveFailedMutationList([]);

  const baseTime = Date.now();
  writeRawPendingWithdrawals([
    {
      clientOrderId: 'w-offline',
      userId: 'user-a',
      transfer: { transferType: 'WITHDRAWAL', amount: 2500, currency: 'TRY' },
      createdAt: new Date(baseTime - 120_000).toISOString(),
      status: 'PENDING_SERVER_CONFIRMATION',
    },
    {
      clientOrderId: 'w-failed',
      userId: 'user-a',
      transfer: { transferType: 'WITHDRAWAL', amount: 4000, currency: 'TRY' },
      createdAt: new Date(baseTime - 5_000).toISOString(),
      status: 'PENDING_SERVER_CONFIRMATION',
    },
    {
      clientOrderId: 'w-orphan-fresh',
      userId: 'user-a',
      transfer: { transferType: 'WITHDRAWAL', amount: 1500, currency: 'TRY' },
      createdAt: new Date(baseTime - 10_000).toISOString(),
      status: 'PENDING_SERVER_CONFIRMATION',
    },
    {
      clientOrderId: 'w-orphan-expired',
      userId: 'user-a',
      transfer: { transferType: 'WITHDRAWAL', amount: 1000, currency: 'TRY' },
      createdAt: new Date(baseTime - (PENDING_WITHDRAWAL_ORPHAN_GRACE_MS + 5_000)).toISOString(),
      status: 'PENDING_SERVER_CONFIRMATION',
    },
  ]);

  enqueueOfflineMutationItem({
    clientOrderId: 'w-offline',
    type: 'WITHDRAW',
    body: { transferType: 'WITHDRAWAL', amount: 2500, currency: 'TRY' },
    createdAt: new Date(baseTime - 120_000).toISOString(),
  });
  recordFailedMutationItem(
    {
      clientOrderId: 'w-failed',
      type: 'WITHDRAW',
      body: { transferType: 'WITHDRAWAL', amount: 4000, currency: 'TRY' },
      createdAt: new Date(baseTime - 5_000).toISOString(),
    },
    '409 INSUFFICIENT_CASH'
  );

  // Within grace: w-offline (2500) + w-orphan-fresh (1500) = 4000
  assert.equal(getPendingWithdrawalAmountForCurrency('user-a', 'TRY', { nowMs: baseTime }), 4000);
  assert.equal(
    readRawPendingWithdrawals().some((e) => e.clientOrderId === 'w-orphan-expired'),
    false
  );

  // Retry check with excludeClientOrderId: 'w-offline' does not double-count itself
  const retryCheck = canReserveWithdrawal('user-a', 'TRY', 2500, 10000, {
    nowMs: baseTime,
    excludeClientOrderId: 'w-offline',
  });
  assert.equal(retryCheck.allowed, true);
  assert.equal(retryCheck.pendingWithdrawalAmount, 1500);

  removePendingWithdrawal('w-offline');
  assert.equal(getPendingWithdrawalAmountForCurrency('user-a', 'TRY', { nowMs: baseTime }), 1500);
});
