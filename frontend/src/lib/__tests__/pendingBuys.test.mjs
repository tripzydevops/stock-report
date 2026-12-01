import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PENDING_BUYS_STORAGE_KEY,
  addPendingBuy,
  getPendingBuys,
  removePendingBuy,
  clearPendingBuys,
  reconcilePendingBuysWithMutationQueues,
} from '../pendingBuys.mjs';
import {
  createPortfolioMutationController,
} from '../portfolioMutationCore.mjs';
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

test('addPendingBuy persists user-scoped PENDING_SERVER_CONFIRMATION entry', () => {
  setupMockWindow();
  addPendingBuy({
    clientOrderId: 'buy-1',
    userId: 'user-a',
    holding: { symbol: 'THYAO.IS', name: 'THY', market: 'BIST', shares: 10, entryPrice: 300, currency: 'TRY', entryDate: '2026-01-15' },
  });
  addPendingBuy({
    clientOrderId: 'buy-2',
    userId: 'user-b',
    holding: { symbol: 'AAPL', name: 'Apple', market: 'US', shares: 2, entryPrice: 200, currency: 'USD', entryDate: '2026-01-15' },
  });

  const userABuys = getPendingBuys('user-a');
  assert.equal(userABuys.length, 1);
  assert.equal(userABuys[0].holding.symbol, 'THYAO');
  assert.equal(userABuys[0].status, 'PENDING_SERVER_CONFIRMATION');
  assert.ok(globalThis.window.localStorage.getItem(PENDING_BUYS_STORAGE_KEY));
  clearPendingBuys('user-a');
  assert.equal(getPendingBuys('user-a').length, 0);
  assert.equal(getPendingBuys('user-b').length, 1);
});

test('BUY deterministic 4xx failure rolls back provisional buy immediately', async () => {
  setupMockWindow();
  saveOfflineMutationQueue([]);
  saveFailedMutationList([]);

  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: false, status: 400, error: 'Insufficient cash' }),
    isOffline: () => false,
  });

  addPendingBuy({
    clientOrderId: 'buy-4xx',
    userId: 'user-a',
    holding: { symbol: 'GARAN', name: 'Garanti', market: 'BIST', shares: 5, entryPrice: 120, currency: 'TRY', entryDate: '2026-01-15' },
  });

  const res = await controller.executeMutation({
    type: 'BUY',
    clientOrderId: 'buy-4xx',
    body: { symbol: 'GARAN', shares: 5, price: 120, side: 'BUY', status: 'Filled' },
    optimisticRollback: () => removePendingBuy('buy-4xx'),
  });

  assert.equal(res.status, 'FAILED');
  assert.equal(getPendingBuys('user-a').length, 0);
  const failed = getFailedMutationList();
  assert.equal(failed.length, 1);
  assert.equal(failed[0].rollbackApplied, true);
});

test('BUY offline/retryable retains provisional entry across reload and reconciles on drain', async () => {
  setupMockWindow();
  saveOfflineMutationQueue([]);
  saveFailedMutationList([]);

  let offline = true;
  let reconciledIds = [];
  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: true, status: 201, data: { success: true } }),
    onReconciliationSuccess: (_data, mutation) => {
      reconciledIds.push(mutation.clientOrderId);
      removePendingBuy(mutation.clientOrderId);
    },
    isOffline: () => offline,
  });

  addPendingBuy({
    clientOrderId: 'buy-off-1',
    userId: 'user-a',
    holding: { symbol: 'ASELS', name: 'Aselsan', market: 'BIST', shares: 20, entryPrice: 75, currency: 'TRY', entryDate: '2026-01-15' },
  });

  const res = await controller.executeMutation({
    type: 'BUY',
    clientOrderId: 'buy-off-1',
    body: { symbol: 'ASELS', shares: 20, price: 75, side: 'BUY', status: 'Filled' },
    optimisticRollback: () => removePendingBuy('buy-off-1'),
  });

  assert.equal(res.status, 'OFFLINE');
  assert.equal(getOfflineMutationQueue().length, 1);

  // Simulate reload: reconcilePendingBuysWithMutationQueues preserves queued entry
  const afterReload = reconcilePendingBuysWithMutationQueues('user-a');
  assert.equal(afterReload.length, 1);
  assert.equal(afterReload[0].status, 'PENDING_SERVER_CONFIRMATION');

  // Reconnect & drain
  offline = false;
  await controller.drainQueue();
  assert.deepEqual(reconciledIds, ['buy-off-1']);
  assert.equal(getPendingBuys('user-a').length, 0);
  assert.equal(getOfflineMutationQueue().length, 0);
});

test('reconcilePendingBuysWithMutationQueues derives REJECTED vs PENDING_SERVER_CONFIRMATION without pruning freshly added entries', () => {
  setupMockWindow();
  saveOfflineMutationQueue([]);
  saveFailedMutationList([]);

  addPendingBuy({
    clientOrderId: 'buy-fresh',
    userId: 'user-a',
    holding: { symbol: 'BIMAS', name: 'BIM', market: 'BIST', shares: 1, entryPrice: 500, currency: 'TRY', entryDate: '2026-01-15' },
  });

  const kept = reconcilePendingBuysWithMutationQueues('user-a');
  assert.equal(kept.length, 1);
  assert.equal(kept[0].status, 'PENDING_SERVER_CONFIRMATION');

  saveFailedMutationList([{ id: 'f1', clientOrderId: 'buy-fresh', type: 'BUY', body: {}, createdAt: new Date().toISOString(), status: 'FAILED', lastError: 'err' }]);
  const rejected = reconcilePendingBuysWithMutationQueues('user-a');
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].status, 'REJECTED');
});
