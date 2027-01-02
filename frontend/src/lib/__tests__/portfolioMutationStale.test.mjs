import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STALE_MUTATION_CONFIRM_AGE_MS,
  isMutationStale,
  saveOfflineMutationQueue,
  getOfflineMutationQueue,
} from '../portfolioMutationStorage.mjs';
import { createPortfolioMutationController } from '../portfolioMutationCore.mjs';

function makeLocalStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

test('isMutationStale marks entries >= 24h as stale and < 24h as fresh', () => {
  const now = Date.parse('2027-01-01T12:00:00Z');
  assert.equal(STALE_MUTATION_CONFIRM_AGE_MS, 24 * 60 * 60 * 1000);
  assert.equal(isMutationStale({ createdAt: new Date(now - 23 * 3600_000).toISOString() }, now), false);
  assert.equal(isMutationStale({ createdAt: new Date(now - 24 * 3600_000).toISOString() }, now), true);
  assert.equal(isMutationStale({ createdAt: new Date(now - 48 * 3600_000).toISOString() }, now), true);
});

test('drainQueue skips stale (>= 24h) mutations but replays fresh ones and suppresses tombstoned success', async () => {
  globalThis.localStorage = makeLocalStorage();
  const now = Date.now();
  const freshId = 'ORD-FRESH-1';
  const staleId = 'ORD-STALE-1';
  const tombId = 'ORD-TOMB-1';
  const blockedSellId = 'ORD-BLOCKED-SELL-1';

  saveOfflineMutationQueue([
    { clientOrderId: staleId, type: 'BUY', body: { symbol: 'ASELS', shares: 3, price: 338.25 }, createdAt: new Date(now - 25 * 3600_000).toISOString() },
    { clientOrderId: blockedSellId, type: 'SELL', body: { symbol: 'ASELS', shares: 3, price: 390 }, createdAt: new Date(now - 10 * 60_000).toISOString() },
    { clientOrderId: freshId, type: 'BUY', body: { symbol: 'TUPRS', shares: 1, price: 360 }, createdAt: new Date(now - 5 * 60_000).toISOString() },
    { clientOrderId: tombId, type: 'BUY', body: { symbol: 'ISCTR', shares: 10, price: 13.5 }, createdAt: new Date(now - 2 * 60_000).toISOString() },
  ]);

  const sentIds = [];
  const successIds = [];

  const controller = createPortfolioMutationController({
    sendRequestToServer: async (m) => {
      sentIds.push(m.clientOrderId);
      if (m.clientOrderId === tombId) {
        return { ok: true, data: { success: true, deduplicated: true, tombstoned: true } };
      }
      return { ok: true, data: { success: true } };
    },
    onReconciliationSuccess: (_data, m) => successIds.push(m.clientOrderId),
  });

  await controller.drainQueue();

  assert.deepEqual(sentIds, [freshId, tombId]);
  assert.deepEqual(successIds, [freshId]);
  const remaining = getOfflineMutationQueue();
  assert.deepEqual(remaining.map((m) => m.clientOrderId), [staleId, blockedSellId]);
});

test('retryAction keeps item queued on thrown network error, deduplicates double-click, and suppresses tombstoned success', async () => {
  globalThis.localStorage = makeLocalStorage();
  const id = 'ORD-RETRY-SAFE-1';
  saveOfflineMutationQueue([
    { clientOrderId: id, type: 'BUY', body: { symbol: 'AGNC', shares: 5, price: 8.0 }, createdAt: new Date(Date.now() - 30 * 3600_000).toISOString() },
  ]);

  let calls = 0;
  const controllerThrow = createPortfolioMutationController({
    sendRequestToServer: async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 15));
      throw new Error('Connection dropped');
    },
  });

  // Concurrent double-click only sends once
  await Promise.all([controllerThrow.retryAction(id), controllerThrow.retryAction(id)]);
  assert.equal(calls, 1);
  // Item remains safely in queue after network throw
  assert.deepEqual(getOfflineMutationQueue().map((m) => m.clientOrderId), [id]);

  // Tombstoned replay removes item without firing success callback
  let successCalled = false;
  const controllerTomb = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: true, data: { success: true, deduplicated: true, tombstoned: true } }),
    onReconciliationSuccess: () => { successCalled = true; },
  });
  await controllerTomb.retryAction(id);
  assert.equal(successCalled, false);
  assert.deepEqual(getOfflineMutationQueue(), []);
});
