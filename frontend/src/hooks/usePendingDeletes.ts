'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  PENDING_DELETES_STORAGE_KEY,
  PendingDeletePosition,
  PendingDeleteTarget,
  addPendingDelete as addPendingDeleteRaw,
  removePendingDelete as removePendingDeleteRaw,
  clearPendingDeletes as clearPendingDeletesRaw,
  reconcilePendingDeletesWithMutationQueues,
} from '@/lib/pendingDeletes';
import {
  PORTFOLIO_MUTATIONS_STORAGE_KEY,
  PORTFOLIO_FAILED_STORAGE_KEY,
} from '@/lib/portfolioMutationStorage';

export function usePendingDeletes(userId: string | null | undefined) {
  const [pendingDeletes, setPendingDeletes] = useState<PendingDeletePosition[]>([]);

  const refresh = useCallback(() => {
    if (!userId) {
      setPendingDeletes([]);
      return;
    }
    const list = reconcilePendingDeletesWithMutationQueues(userId) as PendingDeletePosition[];
    setPendingDeletes(list);
  }, [userId]);

  useEffect(() => {
    refresh();
    if (typeof window === 'undefined') return;
    const onStorage = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === PENDING_DELETES_STORAGE_KEY ||
        e.key === PORTFOLIO_MUTATIONS_STORAGE_KEY ||
        e.key === PORTFOLIO_FAILED_STORAGE_KEY
      ) {
        refresh();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [refresh]);

  const addPendingDelete = useCallback(
    (params: { clientOrderId: string; userId: string; target: PendingDeleteTarget }) => {
      const entry = addPendingDeleteRaw(params) as PendingDeletePosition | null;
      refresh();
      return entry;
    },
    [refresh]
  );

  const removePendingDelete = useCallback(
    (clientOrderId: string) => {
      removePendingDeleteRaw(clientOrderId);
      refresh();
    },
    [refresh]
  );

  const clearPendingDeletes = useCallback(() => {
    if (!userId) return;
    clearPendingDeletesRaw(userId);
    refresh();
  }, [userId, refresh]);

  return {
    pendingDeletes,
    addPendingDelete,
    removePendingDelete,
    clearPendingDeletes,
    refreshPendingDeletes: refresh,
  };
}
