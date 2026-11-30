import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PENDING_DEPOSITS_STORAGE_KEY,
  PENDING_SERVER_CONFIRMATION,
  PENDING_DEPOSIT_REJECTED,
  getPendingDeposits,
  addPendingDeposit,
  removePendingDeposit,
  removePendingDeposits,
  withDerivedStatus,
  pendingDepositToTransfer,
  reconcileOrphanedPendingDeposits,
} from '../pendingDeposits.mjs';
import { createPortfolioMutationController } from '../portfolioMutationCore.mjs';
import {
  getOfflineMutationQueue,
  saveOfflineMutationQueue,
  getFailedMutationList,
  saveFailedMutationList,
} from '../portfolioMutationStorage.mjs';

class MemoryStorage {
  constructor() { this.store = new Map(); }
  getItem(k) { return this.store.get(k) ?? null; }
  setItem(k, v) { this.store.set(k, String(v)); }
  removeItem(k) { this.store.delete(k); }
  clear() { this.store.clear(); }
}
const memoryStorage = new MemoryStorage();
globalThis.localStorage = memoryStorage;
globalThis.window = { localStorage: memoryStorage };

const transfer = (amount = 1000) => ({ transferType: 'DEPOSIT', amount, currency: 'TRY', transferDate: '2026-11-30', notes: 'test' });

test('add/get: entries are persisted, user-scoped, and tagged PENDING_SERVER_CONFIRMATION', () => {
  memoryStorage.clear();
  addPendingDeposit({ clientOrderId: 'a1', userId: 'u1', transfer: transfer(500) });
  addPendingDeposit({ clientOrderId: 'b1', userId: 'u2', transfer: transfer(900) });

  const u1 = getPendingDeposits('u1');
  assert.equal(u1.length, 1);
  assert.equal(u1[0].clientOrderId, 'a1');
  assert.equal(u1[0].status, PENDING_SERVER_CONFIRMATION);
  assert.deepEqual(getPendingDeposits('u2').map((e) => e.clientOrderId), ['b1']);
  assert.ok(memoryStorage.getItem(PENDING_DEPOSITS_STORAGE_KEY), 'survives reload: lives in localStorage');
});

test('add rejects invalid amounts and non-deposit types', () => {
  memoryStorage.clear();
  assert.equal(addPendingDeposit({ clientOrderId: 'x', userId: 'u1', transfer: transfer(0) }), null);
  assert.equal(addPendingDeposit({ clientOrderId: 'y', userId: 'u1', transfer: transfer(-5) }), null);
  assert.equal(getPendingDeposits('u1').length, 0);
});

test('corrupt storage is ignored, not thrown', () => {
  memoryStorage.clear();
  memoryStorage.setItem(PENDING_DEPOSITS_STORAGE_KEY, '{not json');
  assert.deepEqual(getPendingDeposits('u1'), []);
  memoryStorage.setItem(PENDING_DEPOSITS_STORAGE_KEY, JSON.stringify([{ nope: true }, null, 3]));
  assert.deepEqual(getPendingDeposits('u1'), []);
});

test('derived status: failed-list membership => REJECTED, otherwise PENDING_SERVER_CONFIRMATION', () => {
  memoryStorage.clear();
  addPendingDeposit({ clientOrderId: 'ok1', userId: 'u1', transfer: transfer() });
  addPendingDeposit({ clientOrderId: 'bad1', userId: 'u1', transfer: transfer() });
  const view = withDerivedStatus(getPendingDeposits('u1'), ['bad1']);
  const byId = Object.fromEntries(view.map((e) => [e.clientOrderId, e.status]));
  assert.equal(byId.ok1, PENDING_SERVER_CONFIRMATION);
  assert.equal(byId.bad1, PENDING_DEPOSIT_REJECTED);
});

test('remove by clientOrderId only removes the matching entry', () => {
  memoryStorage.clear();
  addPendingDeposit({ clientOrderId: 'r1', userId: 'u1', transfer: transfer() });
  addPendingDeposit({ clientOrderId: 'r2', userId: 'u1', transfer: transfer() });
  addPendingDeposit({ clientOrderId: 'r3', userId: 'u1', transfer: transfer() });
  removePendingDeposit('r2');
  assert.deepEqual(getPendingDeposits('u1').map((e) => e.clientOrderId).sort(), ['r1', 'r3']);
  removePendingDeposits(['r1', 'r3']);
  assert.equal(getPendingDeposits('u1').length, 0);
  assert.equal(memoryStorage.getItem(PENDING_DEPOSITS_STORAGE_KEY), null, 'empty store key is removed');
});

test('ledger row id cannot collide with server transfer ids', () => {
  const row = pendingDepositToTransfer({ clientOrderId: 'c9', userId: 'u1', transfer: transfer(), status: PENDING_SERVER_CONFIRMATION });
  assert.equal(row.id, 'pending-c9');
});

test('orphan recovery re-enqueues with the SAME clientOrderId exactly once and skips known entries', () => {
  memoryStorage.clear();
  addPendingDeposit({ clientOrderId: 'orphan', userId: 'u1', transfer: transfer(250) });
  addPendingDeposit({ clientOrderId: 'queued', userId: 'u1', transfer: transfer(1) });
  addPendingDeposit({ clientOrderId: 'failed', userId: 'u1', transfer: transfer(2) });
  addPendingDeposit({ clientOrderId: 'other-user', userId: 'u2', transfer: transfer(3) });
  saveOfflineMutationQueue([
    { id: 'm', clientOrderId: 'queued', type: 'DEPOSIT', body: {}, createdAt: new Date().toISOString() },
  ]);
  saveFailedMutationList([
    { id: 'f', clientOrderId: 'failed', type: 'DEPOSIT', body: {}, createdAt: new Date().toISOString(), status: 'FAILED' },
  ]);

  assert.equal(reconcileOrphanedPendingDeposits('u1'), 1);
  assert.equal(reconcileOrphanedPendingDeposits('u1'), 0, 'idempotent: second call re-enqueues nothing');

  const queue = getOfflineMutationQueue();
  assert.deepEqual(queue.map((m) => m.clientOrderId).sort(), ['orphan', 'queued']);
  const recovered = queue.find((m) => m.clientOrderId === 'orphan');
  assert.equal(recovered.type, 'DEPOSIT');
  assert.equal(recovered.body.amount, 250);
  assert.equal(recovered.body.transferType, 'DEPOSIT');
  assert.ok(!queue.some((m) => m.clientOrderId === 'other-user'), "another account's entries are never touched");
});

test('lifecycle: orphan -> recovered -> drained => callback receives the mutation and the entry can be cleared', async () => {
  memoryStorage.clear();
  addPendingDeposit({ clientOrderId: 'life-1', userId: 'u1', transfer: transfer(777) });
  reconcileOrphanedPendingDeposits('u1');

  const confirmed = [];
  let sent = 0;
  const controller = createPortfolioMutationController({
    sendRequestToServer: async (m) => {
      sent++;
      assert.equal(m.clientOrderId, 'life-1', 'same idempotency key as the original attempt');
      return { ok: true, status: 200, data: { duplicate: true } };
    },
    onReconciliationSuccess: (_data, mutation) => {
      confirmed.push(mutation.clientOrderId);
      removePendingDeposit(mutation.clientOrderId);
    },
  });

  await controller.drainQueue();
  assert.equal(sent, 1);
  assert.deepEqual(confirmed, ['life-1']);
  assert.equal(getPendingDeposits('u1').length, 0, 'confirmed => provisional entry removed');
  assert.equal(getOfflineMutationQueue().length, 0);
});

test('lifecycle: deterministic rejection keeps the entry (REJECTED, non-spendable) until the user discards', async () => {
  memoryStorage.clear();
  addPendingDeposit({ clientOrderId: 'life-2', userId: 'u1', transfer: transfer(10) });
  const confirmed = [];
  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: false, status: 400, error: 'Invalid currency' }),
    onReconciliationSuccess: (_d, m) => confirmed.push(m.clientOrderId),
  });

  const res = await controller.executeMutation({
    type: 'DEPOSIT',
    clientOrderId: 'life-2',
    body: { amount: 10, currency: 'XXX' },
  });
  assert.equal(res.status, 'FAILED');
  assert.deepEqual(confirmed, []);

  const failedIds = getFailedMutationList().map((m) => m.clientOrderId);
  const view = withDerivedStatus(getPendingDeposits('u1'), failedIds);
  assert.equal(view.length, 1, 'rejected deposit stays visible (never silently deleted)');
  assert.equal(view[0].status, PENDING_DEPOSIT_REJECTED);

  // User discards -> both the failed action and the ledger row go away
  await controller.discardAction('life-2');
  removePendingDeposit('life-2');
  assert.equal(getPendingDeposits('u1').length, 0);
  assert.equal(getFailedMutationList().length, 0);
});

test('onReconciliationSuccess fires on execute, retry, and drain success (each with its mutation)', async () => {
  memoryStorage.clear();
  const seen = [];
  const controller = createPortfolioMutationController({
    sendRequestToServer: async () => ({ ok: true, status: 201 }),
    onReconciliationSuccess: (_d, m) => seen.push(`${m.clientOrderId}`),
  });

  await controller.executeMutation({ type: 'DEPOSIT', clientOrderId: 'e1', body: { amount: 1 } });

  saveFailedMutationList([
    { id: 'f', clientOrderId: 'r1', type: 'DEPOSIT', body: { amount: 2 }, createdAt: new Date().toISOString(), status: 'FAILED' },
  ]);
  await controller.retryAction('r1');

  saveOfflineMutationQueue([
    { id: 'q', clientOrderId: 'd1', type: 'DEPOSIT', body: { amount: 3 }, createdAt: new Date().toISOString(), status: 'RETRYABLE' },
  ]);
  await controller.drainQueue();

  assert.deepEqual(seen, ['e1', 'r1', 'd1']);
});
