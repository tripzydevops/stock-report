/**
 * Pure transition logic for portfolio mutations.
 * Independent of React DOM lifecycle, enabling direct testing under node:test.
 * This is the SINGLE implementation of the mutation state machine; the React
 * hook (usePortfolioMutation) is only an adapter around it.
 */

import {
  MAX_MUTATION_RETRIES,
  getOfflineMutationQueue,
  saveOfflineMutationQueue,
  getFailedMutationList,
  saveFailedMutationList,
  recordFailedMutationItem,
  enqueueOfflineMutationItem,
  removeOfflineMutationItem,
  removeFailedMutationItem,
  computeNextBackoffMs,
  generateClientOrderId,
  isMutationStale,
} from './portfolioMutationStorage.mjs';

export function shouldRollbackOnDeterministicFailure(type, explicitOverride) {
  if (typeof explicitOverride === 'boolean') {
    return explicitOverride;
  }
  // DEPOSIT keeps optimistic state provisional by default (user can retry or discard)
  // WITHDRAW, BUY, SELL, DELETE_POSITION roll back immediately on deterministic 4xx to prevent phantom cash/holdings
  return type !== 'DEPOSIT';
}

export function resolveEndpointForMutation(mutation) {
  switch (mutation.type) {
    case 'BUY':
    case 'SELL':
      return { url: '/api/portfolio/positions', method: 'POST' };
    case 'DELETE_POSITION': {
      const posId =
        mutation.body?.positionId ||
        (typeof mutation.body?.id === 'string' ? mutation.body.id : undefined);
      const url = posId ? `/api/portfolio/positions?positionId=${encodeURIComponent(posId)}` : '/api/portfolio/positions';
      return { url, method: 'DELETE' };
    }
    case 'DEPOSIT':
    case 'WITHDRAW':
      return { url: '/api/portfolio/transfers', method: 'POST' };
    default:
      return { url: '/api/portfolio/positions', method: 'POST' };
  }
}

function isDeterministicRejection(response) {
  return (
    response.status >= 400 &&
    response.status < 500 &&
    response.status !== 401 &&
    response.status !== 429
  );
}

/**
 * Replaces a queued item in FRESH storage only if it is still queued.
 * Never writes back a stale snapshot, so items enqueued/retried/discarded
 * while a drain is in flight are preserved.
 */
function replaceQueuedItem(updated) {
  const current = getOfflineMutationQueue();
  if (!current.some((m) => m.clientOrderId === updated.clientOrderId)) return;
  saveOfflineMutationQueue(
    current.map((m) => (m.clientOrderId === updated.clientOrderId ? updated : m))
  );
}

/**
 * Creates an instance of the portfolio mutation state machine backed by pure storage and sender function.
 * `isOffline` may be a boolean or a getter evaluated at call time.
 */
export function createPortfolioMutationController({
  sendRequestToServer,
  onReconciliationSuccess,
  refreshAuthSession,
  isOffline = false,
  rollbackRegistry = new Map(),
}) {
  let status = 'IDLE';
  let activeAction = null;
  let drainPromise = null;
  let refreshPromise = null;
  const inFlightRetryIds = new Set();
  const listeners = new Set();

  const readOffline = () => (typeof isOffline === 'function' ? Boolean(isOffline()) : Boolean(isOffline));

  async function refreshSessionShared() {
    if (!refreshAuthSession) return false;
    if (!refreshPromise) {
      refreshPromise = Promise.resolve()
        .then(() => refreshAuthSession())
        .then((ok) => Boolean(ok))
        .catch(() => false)
        .finally(() => {
          refreshPromise = null;
        });
    }
    return refreshPromise;
  }

  async function sendWithAuthRetry(mutation) {
    const first = await sendRequestToServer(mutation);
    if (first.ok || first.status !== 401) {
      return first;
    }
    const refreshed = await refreshSessionShared();
    if (!refreshed) {
      return {
        ...first,
        error: 'Session expired — sign in to sync',
      };
    }
    const second = await sendRequestToServer(mutation);
    if (!second.ok && second.status === 401) {
      return {
        ...second,
        error: 'Session expired — sign in to sync',
      };
    }
    return second;
  }

  function emit() {
    for (const listener of [...listeners]) {
      try {
        listener({ status, activeAction });
      } catch (err) {
        console.warn('Mutation listener exception:', err);
      }
    }
  }

  function setState(nextStatus, nextActive = activeAction) {
    status = nextStatus;
    activeAction = nextActive;
    emit();
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  async function executeMutation(request) {
    const clientOrderId = request.clientOrderId || generateClientOrderId();
    const mutation = {
      id: `mut-${Date.now()}`,
      clientOrderId,
      type: request.type,
      body: request.body,
      createdAt: new Date().toISOString(),
      retryCount: 0,
      status: 'PENDING',
    };

    if (request.optimisticRollback) {
      rollbackRegistry.set(clientOrderId, request.optimisticRollback);
    }

    setState('PENDING', mutation);

    // Fast-path: Offline
    if (readOffline()) {
      const offlineItem = {
        ...mutation,
        status: 'PENDING',
        lastError: 'Saved offline — client offline',
      };
      enqueueOfflineMutationItem(offlineItem);
      setState('OFFLINE', null);
      return {
        success: true,
        status: 'OFFLINE',
        clientOrderId,
        error: 'Action queued offline',
      };
    }

    const response = await sendWithAuthRetry(mutation);

    if (response.ok) {
      rollbackRegistry.delete(clientOrderId);
      setState('IDLE', null);
      if (onReconciliationSuccess) {
        onReconciliationSuccess(response.data, mutation);
      }
      return {
        success: true,
        status: 'IDLE',
        clientOrderId,
        data: response.data,
      };
    }

    // Deterministic 4xx: FAILED
    if (isDeterministicRejection(response)) {
      const failReason = response.error || `Validation error (${response.status})`;
      const shouldRollback = shouldRollbackOnDeterministicFailure(
        mutation.type,
        request.rollbackOnDeterministicFailure
      );

      let rollbackApplied = false;
      if (shouldRollback) {
        const rollback = rollbackRegistry.get(clientOrderId);
        if (rollback) {
          try {
            rollback();
          } catch (err) {
            console.warn('Rollback exception:', err);
          }
          rollbackRegistry.delete(clientOrderId);
        }
        rollbackApplied = true;
      }

      const failedMutation = {
        ...mutation,
        rollbackApplied,
      };

      recordFailedMutationItem(failedMutation, failReason);
      setState('FAILED', null);
      return {
        success: false,
        status: 'FAILED',
        clientOrderId,
        error: failReason,
      };
    }

    // Transient failure: RETRYABLE
    const backoffMs = response.retryAfterMs ?? computeNextBackoffMs(0);
    const retryableItem = {
      ...mutation,
      status: 'RETRYABLE',
      lastError: response.error,
      nextRetryAt: Date.now() + backoffMs,
    };
    enqueueOfflineMutationItem(retryableItem);
    setState('RETRYABLE', null);

    return {
      success: false,
      status: 'RETRYABLE',
      clientOrderId,
      error: response.error,
    };
  }

  async function retryAction(clientOrderId) {
    if (inFlightRetryIds.has(clientOrderId)) return;
    const failed = getFailedMutationList();
    const queue = getOfflineMutationQueue();
    const target = failed.find((m) => m.clientOrderId === clientOrderId) ||
                   queue.find((m) => m.clientOrderId === clientOrderId);
    if (!target) return;

    // Keep item in storage until the server responds so a tab close or dropped
    // connection mid-Apply can never silently lose a queued trade.
    inFlightRetryIds.add(clientOrderId);
    setState('PENDING', target);

    let response;
    try {
      response = await sendRequestToServer(target);
    } catch (err) {
      inFlightRetryIds.delete(clientOrderId);
      setState('RETRYABLE', null);
      return {
        ok: false,
        status: 'RETRYABLE',
        clientOrderId,
        error: err instanceof Error ? err.message : 'Network error during retry',
      };
    }

    inFlightRetryIds.delete(clientOrderId);

    if (response.ok) {
      removeFailedMutationItem(clientOrderId);
      removeOfflineMutationItem(clientOrderId);
      rollbackRegistry.delete(clientOrderId);
      setState('IDLE', null);
      if (onReconciliationSuccess && !response.data?.tombstoned) {
        onReconciliationSuccess(response.data, target);
      }
    } else if (isDeterministicRejection(response)) {
      removeFailedMutationItem(clientOrderId);
      removeOfflineMutationItem(clientOrderId);
      const shouldRollback = shouldRollbackOnDeterministicFailure(target.type);
      let rollbackApplied = Boolean(target.rollbackApplied);
      if (shouldRollback && !rollbackApplied) {
        const rollback = rollbackRegistry.get(clientOrderId);
        if (rollback) {
          try {
            rollback();
          } catch {}
          rollbackRegistry.delete(clientOrderId);
        }
        rollbackApplied = true;
      }
      recordFailedMutationItem({ ...target, rollbackApplied }, response.error || 'Server rejected retry');
      setState('FAILED', null);
    } else {
      removeFailedMutationItem(clientOrderId);
      removeOfflineMutationItem(clientOrderId);
      const nextCount = (target.retryCount || 0) + 1;
      const backoffMs = response.retryAfterMs ?? computeNextBackoffMs(nextCount);
      const retryableItem = {
        ...target,
        retryCount: nextCount,
        status: 'RETRYABLE',
        lastError: response.error,
        nextRetryAt: Date.now() + backoffMs,
      };
      if (nextCount >= MAX_MUTATION_RETRIES) {
        recordFailedMutationItem(
          target,
          `Exceeded maximum retries (${MAX_MUTATION_RETRIES}): ${response.error || 'Connection error'}`
        );
        setState('FAILED', null);
      } else {
        enqueueOfflineMutationItem(retryableItem);
        setState('RETRYABLE', null);
      }
    }
  }

  async function discardAction(clientOrderId) {
    const failed = getFailedMutationList();
    const queue = getOfflineMutationQueue();
    const target = failed.find((m) => m.clientOrderId === clientOrderId) ||
                   queue.find((m) => m.clientOrderId === clientOrderId);

    if (!target?.rollbackApplied) {
      const rollback = rollbackRegistry.get(clientOrderId);
      if (rollback) {
        try {
          rollback();
        } catch (err) {
          console.warn('Rollback exception:', err);
        }
      }
    }
    rollbackRegistry.delete(clientOrderId);

    removeFailedMutationItem(clientOrderId);
    removeOfflineMutationItem(clientOrderId);

    if (activeAction?.clientOrderId === clientOrderId) {
      setState('IDLE', null);
    } else {
      emit();
    }
  }

  async function discardAllFailedActions() {
    const failed = getFailedMutationList();
    for (const item of failed) {
      if (!item.rollbackApplied) {
        const rollback = rollbackRegistry.get(item.clientOrderId);
        if (rollback) {
          try {
            rollback();
          } catch {}
        }
      }
      rollbackRegistry.delete(item.clientOrderId);
    }
    saveFailedMutationList([]);
    setState('IDLE');
  }

  async function runDrain() {
    const queue = getOfflineMutationQueue();
    if (queue.length === 0) return;

    const now = Date.now();
    // Never auto-replay mutations >= 24h old; also hold back later queued items
    // for the same symbol so a newer SELL can never jump ahead of a skipped stale BUY.
    const blockedSymbols = new Set();
    for (const qItem of queue) {
      if (isMutationStale(qItem, now)) {
        const sym = String(qItem.body?.symbol || '').replace(/\.IS$/i, '').trim().toUpperCase();
        if (sym) blockedSymbols.add(sym);
      }
    }
    const dueQueue = queue.filter((item) => {
      if (isMutationStale(item, now)) return false;
      const sym = String(item.body?.symbol || '').replace(/\.IS$/i, '').trim().toUpperCase();
      if (sym && blockedSymbols.has(sym)) return false;
      return !item.nextRetryAt || item.nextRetryAt <= now;
    });

    if (dueQueue.length === 0) {
      // All remaining items are either deferred in backoff or awaiting manual confirmation
      setState('RETRYABLE');
      return;
    }

    setState('PENDING');

    for (const dueItem of dueQueue) {
      // Skip items discarded/retried while an earlier item was in flight
      const item = getOfflineMutationQueue().find((m) => m.clientOrderId === dueItem.clientOrderId);
      if (!item) continue;

      const response = await sendRequestToServer(item);
      if (response.ok) {
        rollbackRegistry.delete(item.clientOrderId);
        removeOfflineMutationItem(item.clientOrderId);
        // Tombstoned replay: clear silently without firing a "purchase completed" callback.
        if (onReconciliationSuccess && !response.data?.tombstoned) {
          onReconciliationSuccess(response.data, item);
        }
        continue;
      }

      // Deterministic 4xx on drain: move to failed list
      if (isDeterministicRejection(response)) {
        const shouldRollback = shouldRollbackOnDeterministicFailure(item.type);
        let rollbackApplied = Boolean(item.rollbackApplied);
        if (shouldRollback && !rollbackApplied) {
          const rollback = rollbackRegistry.get(item.clientOrderId);
          if (rollback) {
            try {
              rollback();
            } catch {}
            rollbackRegistry.delete(item.clientOrderId);
          }
          rollbackApplied = true;
        }
        removeOfflineMutationItem(item.clientOrderId);
        recordFailedMutationItem({ ...item, rollbackApplied }, response.error || 'Validation error during sync drain');
        continue;
      }

      // Transient failure: increment retry count up to max
      const currentRetries = (item.retryCount || 0) + 1;
      if (currentRetries >= MAX_MUTATION_RETRIES) {
        removeOfflineMutationItem(item.clientOrderId);
        recordFailedMutationItem(
          item,
          `Exceeded maximum retries (${MAX_MUTATION_RETRIES}): ${response.error || 'Server unavailable'}`
        );
      } else {
        const backoffMs = response.retryAfterMs ?? computeNextBackoffMs(currentRetries);
        replaceQueuedItem({
          ...item,
          retryCount: currentRetries,
          status: 'RETRYABLE',
          lastError: response.error,
          nextRetryAt: Date.now() + backoffMs,
        });
      }
    }

    setState(getOfflineMutationQueue().length > 0 ? 'RETRYABLE' : 'IDLE');
  }

  /**
   * Drains the offline/retryable queue FIFO, respecting nextRetryAt.
   * Single-flight: concurrent callers share the in-flight drain so no item is sent twice.
   */
  function drainQueue() {
    if (drainPromise) return drainPromise;
    drainPromise = runDrain().finally(() => {
      drainPromise = null;
    });
    return drainPromise;
  }

  return {
    getStatus: () => status,
    getActiveAction: () => activeAction,
    subscribe,
    executeMutation,
    retryAction,
    discardAction,
    discardAllFailedActions,
    drainQueue,
  };
}
