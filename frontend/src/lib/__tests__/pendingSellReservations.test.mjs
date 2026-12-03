import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PENDING_SELL_RESERVATION_ORPHAN_GRACE_MS,
  reconcilePendingSellReservations,
  getPendingSellSharesForPosition,
  getAvailableSharesForPosition,
  canReserveSellShares,
  hasActivePendingSellsForPosition,
} from '../pendingSellReservations.mjs';
import {
  addPendingSell,
  removePendingSell,
  readRawPendingSells,
  writeRawPendingSells,
} from '../pendingSells.mjs';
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

const POS_TCELL = '11111111-1111-4111-8111-111111111111';
const POS_THYAO = '22222222-2222-4222-8222-222222222222';

test('One pending SELL of 10 shares reduces available shares from 22 to 12 and blocks second SELL exceeding availability', () => {
  setupMockWindow();
  saveOfflineMutationQueue([]);
  saveFailedMutationList([]);

  addPendingSell({
    clientOrderId: 'sell-tcell-1',
    userId: 'user-1',
    order: {
      positionId: POS_TCELL,
      symbol: 'TCELL',
      name: 'Turkcell',
      market: 'BIST',
      shares: 10,
      sellPrice: 95,
      currency: 'TRY',
      orderDate: '2026-12-03',
    },
  });
  enqueueOfflineMutationItem({
    clientOrderId: 'sell-tcell-1',
    type: 'SELL',
    body: { positionId: POS_TCELL, symbol: 'TCELL', shares: 10 },
    createdAt: new Date().toISOString(),
  });

  assert.equal(getPendingSellSharesForPosition('user-1', POS_TCELL), 10);
  assert.equal(getAvailableSharesForPosition('user-1', POS_TCELL, 22), 12);
  assert.equal(hasActivePendingSellsForPosition('user-1', POS_TCELL), true);

  const blocked = canReserveSellShares('user-1', POS_TCELL, 13, 22);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'INSUFFICIENT_AVAILABLE_SHARES');
  assert.equal(blocked.availableShares, 12);
  assert.equal(blocked.pendingSellShares, 10);

  const allowedExact = canReserveSellShares('user-1', POS_TCELL, 12, 22);
  assert.equal(allowedExact.allowed, true);
  assert.equal(allowedExact.availableShares, 12);

  // Isolated by positionId: another position keeps full availability
  assert.equal(getPendingSellSharesForPosition('user-1', POS_THYAO), 0);
  assert.equal(getAvailableSharesForPosition('user-1', POS_THYAO, 50), 50);
});

test('Reconciliation excludes REJECTED, completed, and expired orphans, while preserving offline reload entries', () => {
  setupMockWindow();
  saveOfflineMutationQueue([]);
  saveFailedMutationList([]);

  const baseTime = Date.now();
  writeRawPendingSells([
    {
      clientOrderId: 'sell-offline',
      userId: 'user-1',
      order: { positionId: POS_TCELL, symbol: 'TCELL', shares: 5, sellPrice: 95 },
      createdAt: new Date(baseTime - 300_000).toISOString(),
      status: 'PENDING_SERVER_CONFIRMATION',
    },
    {
      clientOrderId: 'sell-failed',
      userId: 'user-1',
      order: { positionId: POS_TCELL, symbol: 'TCELL', shares: 7, sellPrice: 95 },
      createdAt: new Date(baseTime - 5_000).toISOString(),
      status: 'PENDING_SERVER_CONFIRMATION',
    },
    {
      clientOrderId: 'sell-orphan-fresh',
      userId: 'user-1',
      order: { positionId: POS_TCELL, symbol: 'TCELL', shares: 3, sellPrice: 95 },
      createdAt: new Date(baseTime - 10_000).toISOString(),
      status: 'PENDING_SERVER_CONFIRMATION',
    },
    {
      clientOrderId: 'sell-orphan-expired',
      userId: 'user-1',
      order: { positionId: POS_TCELL, symbol: 'TCELL', shares: 4, sellPrice: 95 },
      createdAt: new Date(baseTime - (PENDING_SELL_RESERVATION_ORPHAN_GRACE_MS + 5_000)).toISOString(),
      status: 'PENDING_SERVER_CONFIRMATION',
    },
  ]);

  enqueueOfflineMutationItem({
    clientOrderId: 'sell-offline',
    type: 'SELL',
    body: { positionId: POS_TCELL, symbol: 'TCELL', shares: 5 },
    createdAt: new Date(baseTime - 300_000).toISOString(),
  });
  recordFailedMutationItem(
    {
      clientOrderId: 'sell-failed',
      type: 'SELL',
      body: { positionId: POS_TCELL, symbol: 'TCELL', shares: 7 },
      createdAt: new Date(baseTime - 5_000).toISOString(),
    },
    'Deterministic 4xx'
  );

  // Within grace period: sell-offline (5) + sell-orphan-fresh (3) = 8; failed (7) -> REJECTED; orphan-expired (4) pruned
  const pending = getPendingSellSharesForPosition('user-1', POS_TCELL, { nowMs: baseTime });
  assert.equal(pending, 8);
  assert.equal(getAvailableSharesForPosition('user-1', POS_TCELL, 20, { nowMs: baseTime }), 12);

  // After completedClientOrderIds removes sell-offline, only sell-orphan-fresh (3) remains
  const afterComplete = getPendingSellSharesForPosition('user-1', POS_TCELL, {
    nowMs: baseTime,
    completedClientOrderIds: ['sell-offline'],
  });
  assert.equal(afterComplete, 3);
  assert.equal(
    readRawPendingSells().some((e) => e.clientOrderId === 'sell-orphan-expired'),
    false
  );
});

test('Retry preserves clientOrderId without double-counting and removal releases reservation', () => {
  setupMockWindow();
  saveOfflineMutationQueue([]);
  saveFailedMutationList([]);

  addPendingSell({
    clientOrderId: 'sell-retry-1',
    userId: 'user-1',
    order: { positionId: POS_TCELL, symbol: 'TCELL', shares: 8, sellPrice: 95 },
  });
  // Calling addPendingSell again with same clientOrderId deduplicates cleanly
  addPendingSell({
    clientOrderId: 'sell-retry-1',
    userId: 'user-1',
    order: { positionId: POS_TCELL, symbol: 'TCELL', shares: 8, sellPrice: 95 },
  });
  enqueueOfflineMutationItem({
    clientOrderId: 'sell-retry-1',
    type: 'SELL',
    body: { positionId: POS_TCELL, symbol: 'TCELL', shares: 8 },
    createdAt: new Date().toISOString(),
  });

  // Normal check counts 8 once -> 12 available out of 20
  assert.equal(getPendingSellSharesForPosition('user-1', POS_TCELL), 8);

  // Retry check with excludeClientOrderId: 'sell-retry-1' does not count itself -> full 20 available
  const retryCheck = canReserveSellShares('user-1', POS_TCELL, 8, 20, {
    excludeClientOrderId: 'sell-retry-1',
  });
  assert.equal(retryCheck.allowed, true);
  assert.equal(retryCheck.pendingSellShares, 0);
  assert.equal(retryCheck.availableShares, 20);

  // Deterministic 4xx / reconciliation removes reservation immediately
  removePendingSell('sell-retry-1');
  assert.equal(hasActivePendingSellsForPosition('user-1', POS_TCELL), false);
  assert.equal(getAvailableSharesForPosition('user-1', POS_TCELL, 20), 20);
});
