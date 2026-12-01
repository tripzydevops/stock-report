'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  PENDING_BUYS_STORAGE_KEY,
  PendingBuyEntry,
  PendingBuyHolding,
  addPendingBuy as addPendingBuyStorage,
  removePendingBuy as removePendingBuyStorage,
  clearPendingBuys as clearPendingBuysStorage,
  reconcilePendingBuysWithMutationQueues,
} from '../lib/pendingBuys';

export function usePendingBuys(userId: string | null | undefined, activeClientOrderId?: string | null) {
  const [pendingBuys, setPendingBuys] = useState<PendingBuyEntry[]>([]);
  const activeIdRef = useRef<string | null | undefined>(activeClientOrderId);
  activeIdRef.current = activeClientOrderId;

  const refresh = useCallback(() => {
    if (!userId) {
      setPendingBuys([]);
      return;
    }
    const inFlight = new Set<string>();
    if (activeIdRef.current) inFlight.add(activeIdRef.current);
    setPendingBuys(reconcilePendingBuysWithMutationQueues(userId, inFlight));
  }, [userId]);

  useEffect(() => {
    refresh();
    if (typeof window === 'undefined') return;
    const onStorage = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === PENDING_BUYS_STORAGE_KEY ||
        e.key.includes('portfolio.mutations')
      ) {
        refresh();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [refresh, activeClientOrderId]);

  const addPendingBuy = useCallback(
    (params: { clientOrderId: string; userId: string; holding: PendingBuyHolding }) => {
      const entry = addPendingBuyStorage(params);
      refresh();
      return entry;
    },
    [refresh]
  );

  const removePendingBuy = useCallback(
    (clientOrderId: string) => {
      removePendingBuyStorage(clientOrderId);
      refresh();
    },
    [refresh]
  );

  const clearPendingBuys = useCallback(() => {
    if (userId) clearPendingBuysStorage(userId);
    refresh();
  }, [userId, refresh]);

  return {
    pendingBuys,
    addPendingBuy,
    removePendingBuy,
    clearPendingBuys,
    refreshPendingBuys: refresh,
  };
}
