'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  PENDING_DEPOSITS_STORAGE_KEY,
  PendingDepositEntry,
  getPendingDeposits,
  withDerivedStatus,
  reconcileOrphanedPendingDeposits,
} from '../lib/pendingDeposits';

/**
 * React view of the local pending-deposit store for one user.
 * - Recovers orphaned entries (re-enqueued idempotently) once per user on mount.
 * - Re-reads on every storage change (same-tab events are dispatched by the store).
 * - Derives REJECTED vs PENDING_SERVER_CONFIRMATION from the mutation failed list.
 */
export function usePendingDeposits(
  userId: string | null | undefined,
  failedClientOrderIds: string[]
): { pendingDeposits: PendingDepositEntry[]; refresh: () => void } {
  const [entries, setEntries] = useState<PendingDepositEntry[]>([]);

  const refresh = useCallback(() => {
    setEntries(userId ? getPendingDeposits(userId) : []);
  }, [userId]);

  useEffect(() => {
    if (userId) {
      reconcileOrphanedPendingDeposits(userId);
    }
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key.includes('pendingDeposits')) refresh();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [userId, refresh]);

  const failedKey = failedClientOrderIds.join('|');
  const pendingDeposits = useMemo(
    () => withDerivedStatus(entries, failedClientOrderIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entries, failedKey]
  );

  return { pendingDeposits, refresh };
}

export { PENDING_DEPOSITS_STORAGE_KEY };
