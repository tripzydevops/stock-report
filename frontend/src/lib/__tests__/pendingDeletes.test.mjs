import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  PENDING_DELETES_STORAGE_KEY,
  PENDING_DELETE_ORPHAN_GRACE_MS,
  addPendingDelete,
  getPendingDeletes,
  isPositionPendingDelete,
  removePendingDelete,
  clearPendingDeletes,
  reconcilePendingDeletesWithMutationQueues,
} from '../pendingDeletes.mjs';
import {
  saveOfflineMutationQueue,
  saveFailedMutationList,
} from '../portfolioMutationStorage.mjs';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

describe('pendingDeletes', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    globalThis.localStorage = storage;
    global.window = {
      localStorage: storage,
      dispatchEvent: () => {},
    };
  });

  it('adds, queries by positionId, removes, and clears provisional deletes', () => {
    const added = addPendingDelete({
      clientOrderId: 'del-1',
      userId: 'user-a',
      target: {
        positionId: '11111111-1111-4111-8111-111111111111',
        symbol: 'TCELL.IS',
        shares: 22,
      },
    });

    assert.ok(added);
    assert.equal(added.status, 'PENDING_SERVER_CONFIRMATION');
    assert.equal(added.target.symbol, 'TCELL');
    assert.equal(added.target.positionId, '11111111-1111-4111-8111-111111111111');
    assert.equal(isPositionPendingDelete('user-a', '11111111-1111-4111-8111-111111111111'), true);
    assert.equal(isPositionPendingDelete('user-a', '22222222-2222-4222-8222-222222222222'), false);
    assert.equal(getPendingDeletes('user-a').length, 1);

    removePendingDelete('del-1');
    assert.equal(getPendingDeletes('user-a').length, 0);
    assert.equal(isPositionPendingDelete('user-a', '11111111-1111-4111-8111-111111111111'), false);

    addPendingDelete({
      clientOrderId: 'del-2',
      userId: 'user-a',
      target: { positionId: '11111111-1111-4111-8111-111111111111', symbol: 'THYAO', shares: 10 },
    });
    clearPendingDeletes('user-a');
    assert.equal(getPendingDeletes('user-a').length, 0);
  });

  it('rejects adding a pending delete without an explicit positionId', () => {
    const res = addPendingDelete({
      clientOrderId: 'del-missing-id',
      userId: 'user-a',
      target: { symbol: 'TCELL', shares: 10 },
    });
    assert.equal(res, null);
    assert.equal(getPendingDeletes('user-a').length, 0);
  });

  it('reconciles with offline/failed queues and respects grace period for orphans', () => {
    const baseNow = Date.now();
    const raw = [
      {
        clientOrderId: 'queued-del',
        userId: 'user-a',
        target: { positionId: 'pos-1', symbol: 'TCELL', shares: 10 },
        createdAt: new Date(baseNow - PENDING_DELETE_ORPHAN_GRACE_MS - 10_000).toISOString(),
        status: 'PENDING_SERVER_CONFIRMATION',
      },
      {
        clientOrderId: 'failed-del',
        userId: 'user-a',
        target: { positionId: 'pos-2', symbol: 'THYAO', shares: 5 },
        createdAt: new Date(baseNow - 1000).toISOString(),
        status: 'PENDING_SERVER_CONFIRMATION',
      },
      {
        clientOrderId: 'fresh-orphan',
        userId: 'user-a',
        target: { positionId: 'pos-3', symbol: 'GARAN', shares: 8 },
        createdAt: new Date(baseNow - 5_000).toISOString(),
        status: 'PENDING_SERVER_CONFIRMATION',
      },
      {
        clientOrderId: 'stale-orphan',
        userId: 'user-a',
        target: { positionId: 'pos-4', symbol: 'AKBNK', shares: 12 },
        createdAt: new Date(baseNow - PENDING_DELETE_ORPHAN_GRACE_MS - 5_000).toISOString(),
        status: 'PENDING_SERVER_CONFIRMATION',
      },
    ];
    global.window.localStorage.setItem(PENDING_DELETES_STORAGE_KEY, JSON.stringify(raw));

    saveOfflineMutationQueue([
      {
        clientOrderId: 'queued-del',
        type: 'DELETE_POSITION',
        body: { positionId: 'pos-1' },
        createdAt: new Date(baseNow - 1000).toISOString(),
      },
    ]);
    saveFailedMutationList([
      {
        clientOrderId: 'failed-del',
        type: 'DELETE_POSITION',
        body: { positionId: 'pos-2' },
        error: 'Not found',
        createdAt: new Date(baseNow - 1000).toISOString(),
      },
    ]);

    const reconciled = reconcilePendingDeletesWithMutationQueues('user-a', baseNow);
    const byId = Object.fromEntries(reconciled.map((e) => [e.clientOrderId, e]));

    assert.equal(byId['queued-del']?.status, 'PENDING_SERVER_CONFIRMATION');
    assert.equal(byId['failed-del']?.status, 'REJECTED');
    assert.equal(byId['fresh-orphan']?.status, 'PENDING_SERVER_CONFIRMATION');
    assert.equal(byId['stale-orphan'], undefined);
  });
});
