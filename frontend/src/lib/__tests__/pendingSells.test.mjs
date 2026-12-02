import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PENDING_SELLS_STORAGE_KEY,
  addPendingSell,
  getPendingSells,
  getPendingSellSharesForSymbol,
  removePendingSell,
  clearPendingSells,
  reconcilePendingSellsWithMutationQueues,
} from '../pendingSells.mjs';
import { createPortfolioMutationController } from '../portfolioMutationCore.mjs';
import {
  saveOfflineMutationQueue,
  saveFailedMutationList,
  getOfflineMutationQueue,
  getFailedMutationList,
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

test('addPendingSell persists user-scoped PENDING_SERVER_CONFIRMATION entry', () => {
  setupMockWindow();
  addPendingSell({
    clientOrderId: 'sell-1',
    userId: 'user-a',
    order: { symbol: 'TCELL.IS', name: 'Turkcell', market: 'BIST', shares: 11, sellPrice: 95, currency: 'TRY', orderDate: '2026-12-01' },
  });
  addPendingSell({
    clientOrderId: 'sell-2',
    userId: 'user-b',
    order: { symbol: 'AAPL', name: 'Apple', market: 'US', shares: 2, sellPrice: 210, currency: 'USD', orderDate: '2026-12-01' },
  });

  const userASells = getPendingSells('user-a');
  assert.equal(userASells.length, 1);
  assert.equal(userASells[0].order.symbol, 'TCELL');
  assert.equal(userASells[0].status, 'PENDING_SERVER_CONFIRMATION');
  assert.ok(globalThis.window.localStorage.getItem(PENDING_SELLS_STORAGE_KEY));
  clearPendingSells('user-a');
  assert.equal(getPendingSells('user-a').length, 0);
  assert.equal(getPendingSells('user-b').length, 1);
});

test('SELL deterministic 4xx failure rolls back provisional sell immediately', async () => {
  setupMockWindow();
  saveOfflineMutationQueue([]);
  saveFailedMutationList([]);

  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: false, status: 400, error: 'Insufficient shares' }),
    isOffline: () => false,
  });

  addPendingSell({
    clientOrderId: 'sell-4xx',
    userId: 'user-a',
    order: { symbol: 'TCELL', name: 'Turkcell', market: 'BIST', shares: 50, sellPrice: 95, currency: 'TRY', orderDate: '2026-12-01' },
  });

  const res = await controller.executeMutation({
    type: 'SELL',
    clientOrderId: 'sell-4xx',
    body: { symbol: 'TCELL', shares: 50, price: 95, side: 'SELL', status: 'Filled' },
    optimisticRollback: () => removePendingSell('sell-4xx'),
  });

  assert.equal(res.status, 'FAILED');
  assert.equal(getPendingSells('user-a').length, 0);
  const failed = getFailedMutationList();
  assert.equal(failed.length, 1);
  assert.equal(failed[0].rollbackApplied, true);
});

test('SELL offline retains provisional entry across reload and reconciles on drain', async () => {
  setupMockWindow();
  saveOfflineMutationQueue([]);
  saveFailedMutationList([]);

  let offline = true;
  let reconciledIds = [];
  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: true, status: 201, data: { success: true } }),
    onReconciliationSuccess: (_data, mutation) => {
      reconciledIds.push(mutation.clientOrderId);
      removePendingSell(mutation.clientOrderId);
    },
    isOffline: () => offline,
  });

  addPendingSell({
    clientOrderId: 'sell-off-1',
    userId: 'user-a',
    order: { symbol: 'THYAO', name: 'THY', market: 'BIST', shares: 5, sellPrice: 310, currency: 'TRY', orderDate: '2026-12-01' },
  });

  const res = await controller.executeMutation({
    type: 'SELL',
    clientOrderId: 'sell-off-1',
    body: { symbol: 'THYAO', shares: 5, price: 310, side: 'SELL', status: 'Filled' },
    optimisticRollback: () => removePendingSell('sell-off-1'),
  });

  assert.equal(res.status, 'OFFLINE');
  assert.equal(getOfflineMutationQueue().length, 1);

  const afterReload = reconcilePendingSellsWithMutationQueues('user-a');
  assert.equal(afterReload.length, 1);
  assert.equal(afterReload[0].status, 'PENDING_SERVER_CONFIRMATION');

  offline = false;
  await controller.drainQueue();
  assert.deepEqual(reconciledIds, ['sell-off-1']);
  assert.equal(getPendingSells('user-a').length, 0);
  assert.equal(getOfflineMutationQueue().length, 0);
});

test('getPendingSellSharesForSymbol sums reserved shares for oversell protection', () => {
  setupMockWindow();
  addPendingSell({
    clientOrderId: 'sell-r1',
    userId: 'user-a',
    order: { symbol: 'TCELL', name: 'Turkcell', market: 'BIST', shares: 6, sellPrice: 95, currency: 'TRY', orderDate: '2026-12-01' },
  });
  addPendingSell({
    clientOrderId: 'sell-r2',
    userId: 'user-a',
    order: { symbol: 'TCELL.IS', name: 'Turkcell', market: 'BIST', shares: 4, sellPrice: 96, currency: 'TRY', orderDate: '2026-12-01' },
  });
  addPendingSell({
    clientOrderId: 'sell-other',
    userId: 'user-a',
    order: { symbol: 'THYAO', name: 'THY', market: 'BIST', shares: 10, sellPrice: 300, currency: 'TRY', orderDate: '2026-12-01' },
  });

  assert.equal(getPendingSellSharesForSymbol('user-a', 'TCELL'), 10);
  assert.equal(getPendingSellSharesForSymbol('user-a', 'THYAO'), 10);
  assert.equal(getPendingSellSharesForSymbol('user-b', 'TCELL'), 0);
});

test('reconcilePendingSellsWithMutationQueues keeps fresh entries in grace period and prunes stale orphans', () => {
  setupMockWindow();
  saveOfflineMutationQueue([]);
  saveFailedMutationList([]);

  const entry = addPendingSell({
    clientOrderId: 'sell-orphan',
    userId: 'user-a',
    order: { positionId: 'pos-1', symbol: 'TCELL', name: 'Turkcell', market: 'BIST', shares: 5, sellPrice: 95, currency: 'TRY', orderDate: '2026-12-01' },
  });
  assert.equal(entry.order.positionId, 'pos-1');

  const now = Date.now();
  // Within grace period -> retained
  assert.equal(reconcilePendingSellsWithMutationQueues('user-a', now + 5_000).length, 1);
  // Past 60s grace period and neither queued nor failed -> pruned
  assert.equal(reconcilePendingSellsWithMutationQueues('user-a', now + 120_000).length, 0);
});
