import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPortfolioMutationController,
  resolveEndpointForMutation,
} from '../portfolioMutationCore.mjs';
import {
  getOfflineMutationQueue,
  saveOfflineMutationQueue,
  getFailedMutationList,
  saveFailedMutationList,
} from '../portfolioMutationStorage.mjs';

// Setup Mock in-memory localStorage
class MemoryStorage {
  constructor() {
    this.store = new Map();
  }
  getItem(key) {
    return this.store.get(key) || null;
  }
  setItem(key, value) {
    this.store.set(key, String(value));
  }
  removeItem(key) {
    this.store.delete(key);
  }
  clear() {
    this.store.clear();
  }
}

const memoryStorage = new MemoryStorage();
globalThis.localStorage = memoryStorage;
globalThis.window = { localStorage: memoryStorage };

test('resolveEndpointForMutation maps actions to correct endpoints and HTTP methods', () => {
  assert.deepEqual(resolveEndpointForMutation({ type: 'BUY', body: {} }), {
    url: '/api/portfolio/positions',
    method: 'POST',
  });
  assert.deepEqual(resolveEndpointForMutation({ type: 'SELL', body: {} }), {
    url: '/api/portfolio/positions',
    method: 'POST',
  });
  assert.deepEqual(resolveEndpointForMutation({ type: 'DEPOSIT', body: { amount: 5000 } }), {
    url: '/api/portfolio/transfers',
    method: 'POST',
  });
  assert.deepEqual(resolveEndpointForMutation({ type: 'WITHDRAW', body: { amount: 1000 } }), {
    url: '/api/portfolio/transfers',
    method: 'POST',
  });
  assert.deepEqual(resolveEndpointForMutation({ type: 'DELETE_POSITION', body: { positionId: 'pos-123-uuid' } }), {
    url: '/api/portfolio/positions?positionId=pos-123-uuid',
    method: 'DELETE',
  });
});

test('State Transition: Successful mutation transitions PENDING -> IDLE and clears rollback registry', async () => {
  memoryStorage.clear();
  let rollbackInvoked = false;
  const rollbackRegistry = new Map();

  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: true, status: 201, data: { success: true } }),
    rollbackRegistry,
  });

  const res = await controller.executeMutation({
    type: 'BUY',
    body: { symbol: 'FROTO', shares: 10, price: 1100 },
    clientOrderId: 'cl-success-1',
    optimisticRollback: () => {
      rollbackInvoked = true;
    },
  });

  assert.equal(res.success, true);
  assert.equal(res.status, 'IDLE');
  assert.equal(controller.getStatus(), 'IDLE');
  assert.equal(rollbackRegistry.has('cl-success-1'), false, 'Rollback entry should be deleted on success');
  assert.equal(rollbackInvoked, false);
});

test('State Transition: Deterministic 4xx records FAILED and preserves payload for review', async () => {
  memoryStorage.clear();
  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: false, status: 400, error: 'Insufficient balance' }),
  });

  const res = await controller.executeMutation({
    type: 'BUY',
    body: { symbol: 'KCHOL', shares: 50, price: 240 },
    clientOrderId: 'cl-fail-400',
  });

  assert.equal(res.success, false);
  assert.equal(res.status, 'FAILED');
  assert.equal(controller.getStatus(), 'FAILED');

  const failed = getFailedMutationList();
  assert.equal(failed.length, 1);
  assert.equal(failed[0].clientOrderId, 'cl-fail-400');
  assert.equal(failed[0].lastError, 'Insufficient balance');
});

test('State Transition: Network failure / timeout records RETRYABLE and enqueues offline', async () => {
  memoryStorage.clear();
  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: false, status: 0, error: 'Network timed out' }),
  });

  const res = await controller.executeMutation({
    type: 'DEPOSIT',
    body: { amount: 10000, currency: 'TRY' },
    clientOrderId: 'cl-retryable-net',
  });

  assert.equal(res.success, false);
  assert.equal(res.status, 'RETRYABLE');
  assert.equal(controller.getStatus(), 'RETRYABLE');

  const queue = getOfflineMutationQueue();
  assert.equal(queue.length, 1);
  assert.equal(queue[0].clientOrderId, 'cl-retryable-net');
  assert.ok(queue[0].nextRetryAt > Date.now());
});

test('Retry preserves clientOrderId and increments retry count on transient failure', async () => {
  memoryStorage.clear();
  let attempts = 0;
  const controller = createPortfolioMutationController({
    sendRequestToServer: async (mutation) => {
      attempts++;
      assert.equal(mutation.clientOrderId, 'cl-retry-test');
      return { ok: false, status: 503, error: 'Service Unavailable' };
    },
  });

  // Seed into offline queue
  saveOfflineMutationQueue([
    {
      id: 'mut-ret',
      clientOrderId: 'cl-retry-test',
      type: 'BUY',
      body: { symbol: 'SISE', shares: 100, price: 46 },
      createdAt: new Date().toISOString(),
      retryCount: 0,
      status: 'RETRYABLE',
    },
  ]);

  await controller.retryAction('cl-retry-test');
  assert.equal(attempts, 1);
  assert.equal(controller.getStatus(), 'RETRYABLE');

  const queue = getOfflineMutationQueue();
  assert.equal(queue.length, 1);
  assert.equal(queue[0].retryCount, 1);
  assert.ok(queue[0].nextRetryAt > Date.now());
});

test('Discard removes action and triggers registered rollback callback exactly once', async () => {
  memoryStorage.clear();
  let rollbackCount = 0;
  const rollbackRegistry = new Map();
  rollbackRegistry.set('cl-discard-test', () => {
    rollbackCount++;
  });

  saveFailedMutationList([
    {
      id: 'mut-f',
      clientOrderId: 'cl-discard-test',
      type: 'SELL',
      body: { symbol: 'THYAO', shares: 20, price: 320 },
      createdAt: new Date().toISOString(),
      status: 'FAILED',
    },
  ]);

  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: true, status: 200 }),
    rollbackRegistry,
  });

  await controller.discardAction('cl-discard-test');
  assert.equal(rollbackCount, 1, 'Rollback callback must be invoked on discard');
  assert.equal(rollbackRegistry.has('cl-discard-test'), false);
  assert.equal(getFailedMutationList().length, 0);
});

test('drainQueue respects nextRetryAt backoff and leaves status in RETRYABLE if items remain', async () => {
  memoryStorage.clear();
  const futureTimestamp = Date.now() + 60000;
  let sentCount = 0;

  // Queue with one due item and one deferred item
  saveOfflineMutationQueue([
    {
      id: 'mut-due',
      clientOrderId: 'cl-due',
      type: 'DEPOSIT',
      body: { amount: 500 },
      createdAt: new Date().toISOString(),
      nextRetryAt: Date.now() - 1000, // Due now
      status: 'RETRYABLE',
    },
    {
      id: 'mut-deferred',
      clientOrderId: 'cl-deferred',
      type: 'DEPOSIT',
      body: { amount: 1500 },
      createdAt: new Date().toISOString(),
      nextRetryAt: futureTimestamp, // Not due yet
      status: 'RETRYABLE',
    },
  ]);

  const controller = createPortfolioMutationController({
    sendRequestToServer: async (mutation) => {
      sentCount++;
      assert.equal(mutation.clientOrderId, 'cl-due');
      return { ok: true, status: 201 };
    },
  });

  await controller.drainQueue();
  assert.equal(sentCount, 1, 'Only due item should be dispatched');
  assert.equal(controller.getStatus(), 'RETRYABLE', 'Status must stay RETRYABLE because deferred item remains');

  const remaining = getOfflineMutationQueue();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].clientOrderId, 'cl-deferred');
});

test('Rollback Semantics: DEPOSIT retains provisional optimistic state on 4xx, rolls back on Discard', async () => {
  memoryStorage.clear();
  let rollbackCalls = 0;
  const rollbackRegistry = new Map();

  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: false, status: 400, error: 'Malformed deposit payload' }),
    rollbackRegistry,
  });

  const res = await controller.executeMutation({
    type: 'DEPOSIT',
    body: { amount: 5000, currency: 'TRY' },
    clientOrderId: 'cl-deposit-fail',
    optimisticRollback: () => {
      rollbackCalls++;
    },
  });

  assert.equal(res.success, false);
  assert.equal(res.status, 'FAILED');
  assert.equal(rollbackCalls, 0, 'DEPOSIT should not roll back immediately on deterministic failure');

  const failed = getFailedMutationList();
  assert.equal(failed.length, 1);
  assert.equal(failed[0].rollbackApplied, false, 'DEPOSIT should mark rollbackApplied: false');

  // Discarding the provisional deposit MUST trigger rollback
  await controller.discardAction('cl-deposit-fail');
  assert.equal(rollbackCalls, 1, 'Discarding provisional deposit must trigger rollback');
  assert.equal(rollbackRegistry.has('cl-deposit-fail'), false);
});

test('Rollback Semantics: WITHDRAW rolls back immediately on 4xx, discard does NOT double rollback', async () => {
  memoryStorage.clear();
  let rollbackCalls = 0;
  const rollbackRegistry = new Map();

  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: false, status: 400, error: 'INSUFFICIENT_CASH' }),
    rollbackRegistry,
  });

  const res = await controller.executeMutation({
    type: 'WITHDRAW',
    body: { amount: 50000, currency: 'TRY' },
    clientOrderId: 'cl-withdraw-fail',
    optimisticRollback: () => {
      rollbackCalls++;
    },
  });

  assert.equal(res.success, false);
  assert.equal(res.status, 'FAILED');
  assert.equal(rollbackCalls, 1, 'WITHDRAW must roll back immediately on deterministic failure');

  const failed = getFailedMutationList();
  assert.equal(failed.length, 1);
  assert.equal(failed[0].rollbackApplied, true, 'WITHDRAW should mark rollbackApplied: true');

  // Discarding MUST NOT trigger rollback a second time
  await controller.discardAction('cl-withdraw-fail');
  assert.equal(rollbackCalls, 1, 'Discard must not invoke rollback if already applied');
  assert.equal(rollbackRegistry.has('cl-withdraw-fail'), false);
});

test('Rollback Semantics: Explicit override rollbackOnDeterministicFailure: false disables immediate rollback on BUY', async () => {
  memoryStorage.clear();
  let rollbackCalls = 0;
  const rollbackRegistry = new Map();

  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: false, status: 400, error: 'Symbol invalid' }),
    rollbackRegistry,
  });

  await controller.executeMutation({
    type: 'BUY',
    body: { symbol: 'INVALID', shares: 10, price: 100 },
    clientOrderId: 'cl-buy-override',
    rollbackOnDeterministicFailure: false,
    optimisticRollback: () => {
      rollbackCalls++;
    },
  });

  assert.equal(rollbackCalls, 0, 'Explicit override must prevent immediate rollback');
  const failed = getFailedMutationList();
  assert.equal(failed[0].rollbackApplied, false);
});


test('Lifecycle: deterministic deposit rejection keeps provisional state, records failure, Discard rolls back once', async () => {
  memoryStorage.clear();
  let rollbackCalls = 0;
  const rollbackRegistry = new Map();
  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: false, status: 400, error: 'Invalid currency' }),
    rollbackRegistry,
  });

  const res = await controller.executeMutation({
    type: 'DEPOSIT',
    body: { amount: 1000, currency: 'XXX' },
    clientOrderId: 'cl-lifecycle-reject',
    optimisticRollback: () => { rollbackCalls++; },
  });

  assert.equal(res.status, 'FAILED');
  assert.equal(res.error, 'Invalid currency');
  assert.equal(rollbackCalls, 0, 'optimistic transfer must be retained');
  const failed = getFailedMutationList();
  assert.equal(failed.length, 1);
  assert.equal(failed[0].rollbackApplied, false);
  assert.equal(getOfflineMutationQueue().length, 0, 'rejected action must not be queued for retry');

  await controller.discardAction('cl-lifecycle-reject');
  assert.equal(rollbackCalls, 1);
  assert.equal(getFailedMutationList().length, 0);
});

test('Lifecycle: offline deposit is queued, then reconnect drain sends it exactly once', async () => {
  memoryStorage.clear();
  let sent = 0;
  const sendRequestToServer = async (m) => {
    sent++;
    assert.equal(m.clientOrderId, 'cl-lifecycle-offline');
    return { ok: true, status: 201 };
  };

  const offlineController = createPortfolioMutationController({ sendRequestToServer, isOffline: true });
  const res = await offlineController.executeMutation({
    type: 'DEPOSIT',
    body: { amount: 2500, currency: 'TRY' },
    clientOrderId: 'cl-lifecycle-offline',
  });
  assert.equal(res.status, 'OFFLINE');
  assert.equal(sent, 0, 'nothing sent while offline');
  assert.equal(getOfflineMutationQueue().length, 1);

  const onlineController = createPortfolioMutationController({ sendRequestToServer, isOffline: false });
  await onlineController.drainQueue();
  await onlineController.drainQueue(); // second drain must be a no-op
  assert.equal(sent, 1, 'queued deposit must be sent exactly once');
  assert.equal(getOfflineMutationQueue().length, 0);
  assert.equal(getFailedMutationList().length, 0);
});

test('Drain guard: concurrent drainQueue() calls send each due action exactly once', async () => {
  memoryStorage.clear();
  let sent = 0;
  saveOfflineMutationQueue([
    { id: 'm1', clientOrderId: 'cl-g1', type: 'DEPOSIT', body: { amount: 1 }, createdAt: new Date().toISOString(), status: 'RETRYABLE' },
    { id: 'm2', clientOrderId: 'cl-g2', type: 'DEPOSIT', body: { amount: 2 }, createdAt: new Date().toISOString(), status: 'RETRYABLE' },
  ]);
  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => {
      sent++;
      await new Promise((r) => setTimeout(r, 10));
      return { ok: true, status: 201 };
    },
  });

  await Promise.all([controller.drainQueue(), controller.drainQueue(), controller.drainQueue()]);
  assert.equal(sent, 2, 'two queued items, each sent once despite three concurrent drains');
  assert.equal(getOfflineMutationQueue().length, 0);
  assert.equal(controller.getStatus(), 'IDLE');
});

test('Drain does not overwrite items enqueued while it is in flight (no lost update)', async () => {
  memoryStorage.clear();
  saveOfflineMutationQueue([
    { id: 'm1', clientOrderId: 'cl-inflight', type: 'DEPOSIT', body: { amount: 1 }, createdAt: new Date().toISOString(), status: 'RETRYABLE' },
  ]);
  let controller;
  controller = createPortfolioMutationController({
    sendRequestToServer: async (m) => {
      if (m.clientOrderId === 'cl-inflight') {
        // A new offline action arrives mid-drain
        saveOfflineMutationQueue([
          ...getOfflineMutationQueue(),
          { id: 'm2', clientOrderId: 'cl-arrived', type: 'DEPOSIT', body: { amount: 2 }, createdAt: new Date().toISOString(), status: 'PENDING' },
        ]);
        return { ok: false, status: 503, error: 'down' };
      }
      return { ok: true, status: 201 };
    },
  });

  await controller.drainQueue();
  const ids = getOfflineMutationQueue().map((m) => m.clientOrderId).sort();
  assert.deepEqual(ids, ['cl-arrived', 'cl-inflight'], 'mid-drain arrival must survive; failed item kept with backoff');
  const retried = getOfflineMutationQueue().find((m) => m.clientOrderId === 'cl-inflight');
  assert.equal(retried.retryCount, 1);
});

test('Drain does not resurrect an item discarded while it is in flight', async () => {
  memoryStorage.clear();
  saveOfflineMutationQueue([
    { id: 'm1', clientOrderId: 'cl-a', type: 'DEPOSIT', body: { amount: 1 }, createdAt: new Date().toISOString(), status: 'RETRYABLE' },
    { id: 'm2', clientOrderId: 'cl-b', type: 'DEPOSIT', body: { amount: 2 }, createdAt: new Date().toISOString(), status: 'RETRYABLE' },
  ]);
  const sentIds = [];
  const controller = createPortfolioMutationController({
    sendRequestToServer: async (m) => {
      sentIds.push(m.clientOrderId);
      if (m.clientOrderId === 'cl-a') {
        await controller.discardAction('cl-b'); // user discards the next item mid-drain
      }
      return { ok: false, status: 503, error: 'down' };
    },
  });

  await controller.drainQueue();
  assert.deepEqual(sentIds, ['cl-a'], 'discarded item must not be sent');
  assert.deepEqual(getOfflineMutationQueue().map((m) => m.clientOrderId), ['cl-a']);
});

test('isOffline getter is evaluated live and subscribe() reports transitions', async () => {
  memoryStorage.clear();
  let offline = true;
  let sent = 0;
  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => { sent++; return { ok: true, status: 201 }; },
    isOffline: () => offline,
  });
  const seen = [];
  const unsubscribe = controller.subscribe(({ status }) => seen.push(status));

  const first = await controller.executeMutation({ type: 'DEPOSIT', body: { amount: 5 }, clientOrderId: 'cl-live-1' });
  assert.equal(first.status, 'OFFLINE');
  assert.equal(sent, 0);

  offline = false; // same controller instance now sees connectivity
  const second = await controller.executeMutation({ type: 'DEPOSIT', body: { amount: 6 }, clientOrderId: 'cl-live-2' });
  assert.equal(second.status, 'IDLE');
  assert.equal(sent, 1);

  assert.ok(seen.includes('PENDING') && seen.includes('OFFLINE') && seen.includes('IDLE'));
  unsubscribe();
  const before = seen.length;
  await controller.discardAction('cl-live-1');
  assert.equal(seen.length, before, 'no notifications after unsubscribe');
});

test('Auth 401: refreshes session once, retries with identical clientOrderId, and reconciles without duplicate', async () => {
  memoryStorage.clear();
  let attempts = 0;
  let refreshCalls = 0;
  const seenKeys = [];

  const controller = createPortfolioMutationController({
    refreshAuthSession: async () => {
      refreshCalls++;
      return true;
    },
    sendRequestToServer: async (mutation) => {
      attempts++;
      seenKeys.push(mutation.clientOrderId);
      if (attempts === 1) {
        return { ok: false, status: 401, error: 'Authentication required' };
      }
      return { ok: true, status: 200, data: { orderId: 'ord-1' } };
    },
  });

  const res = await controller.executeMutation({
    type: 'BUY',
    body: { symbol: 'ISDMR', shares: 20, price: 51.55 },
    clientOrderId: 'cl-isdmr-401-ok',
  });

  assert.equal(res.success, true);
  assert.equal(res.status, 'IDLE');
  assert.equal(refreshCalls, 1);
  assert.equal(attempts, 2);
  assert.deepEqual(seenKeys, ['cl-isdmr-401-ok', 'cl-isdmr-401-ok']);
  assert.equal(getFailedMutationList().length, 0);
});

test('Auth 401: failed refresh keeps action queued as RETRYABLE (never REJECTED/FAILED and no rollback)', async () => {
  memoryStorage.clear();
  let rollbackCalls = 0;
  const rollbackRegistry = new Map();

  const controller = createPortfolioMutationController({
    refreshAuthSession: async () => false,
    sendRequestToServer: async () => ({ ok: false, status: 401, error: 'Authentication required' }),
    rollbackRegistry,
  });

  const res = await controller.executeMutation({
    type: 'BUY',
    body: { symbol: 'ISDMR', shares: 20, price: 51.55 },
    clientOrderId: 'cl-isdmr-401-queued',
    optimisticRollback: () => {
      rollbackCalls++;
    },
  });

  assert.equal(res.status, 'RETRYABLE');
  assert.equal(rollbackCalls, 0, '401 must not trigger deterministic rollback');
  assert.equal(getFailedMutationList().length, 0, '401 must never be recorded as FAILED/REJECTED');
  const queued = getOfflineMutationQueue();
  assert.equal(queued.length, 1);
  assert.equal(queued[0].clientOrderId, 'cl-isdmr-401-queued');
});
