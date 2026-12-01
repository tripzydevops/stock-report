'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  PENDING_SELLS_STORAGE_KEY,
  PendingSellEntry,
  PendingSellOrder,
  addPendingSell as addPendingSellStorage,
  removePendingSell as removePendingSellStorage,
  clearPendingSells as clearPendingSellsStorage,
  reconcilePendingSellsWithMutationQueues,
} from '../lib/pendingSells';

export function usePendingSells(userId: string | null | undefined) {
  const [pendingSells, setPendingSells] = useState<PendingSellEntry[]>([]);

  const refresh = useCallback(() => {
    if (!userId) {
      setPendingSells([]);
      return;
    }
    setPendingSells(reconcilePendingSellsWithMutationQueues(userId));
  }, [userId]);

  useEffect(() => {
    refresh();
    if (typeof window === 'undefined') return;
    const onStorage = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === PENDING_SELLS_STORAGE_KEY ||
        e.key.includes('portfolio.mutations')
      ) {
        refresh();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [refresh]);

  const addPendingSell = useCallback(
    (params: { clientOrderId: string; userId: string; order: PendingSellOrder }) => {
      const entry = addPendingSellStorage(params);
      refresh();
      return entry;
    },
    [refresh]
  );

  const removePendingSell = useCallback(
    (clientOrderId: string) => {
      removePendingSellStorage(clientOrderId);
      refresh();
    },
    [refresh]
  );

  const clearPendingSells = useCallback(() => {
    if (userId) clearPendingSellsStorage(userId);
    refresh();
  }, [userId, refresh]);

  return {
    pendingSells,
    addPendingSell,
    removePendingSell,
    clearPendingSells,
    refreshPendingSells: refresh,
  };
}
