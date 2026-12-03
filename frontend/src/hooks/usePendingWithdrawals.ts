'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  PENDING_WITHDRAWALS_STORAGE_KEY,
  PendingWithdrawalEntry,
  PendingWithdrawalTransfer,
  addPendingWithdrawal as addPendingWithdrawalStorage,
  removePendingWithdrawal as removePendingWithdrawalStorage,
  clearPendingWithdrawals as clearPendingWithdrawalsStorage,
  reconcilePendingWithdrawalReservations,
} from '../lib/pendingWithdrawals';

export function usePendingWithdrawals(userId: string | null | undefined) {
  const [pendingWithdrawals, setPendingWithdrawals] = useState<PendingWithdrawalEntry[]>([]);

  const refresh = useCallback(() => {
    if (!userId) {
      setPendingWithdrawals([]);
      return;
    }
    setPendingWithdrawals(reconcilePendingWithdrawalReservations(userId));
  }, [userId]);

  useEffect(() => {
    refresh();
    if (typeof window === 'undefined') return;
    const onStorage = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === PENDING_WITHDRAWALS_STORAGE_KEY ||
        e.key.includes('portfolio.mutations')
      ) {
        refresh();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [refresh]);

  const addPendingWithdrawal = useCallback(
    (params: { clientOrderId: string; userId: string; transfer: PendingWithdrawalTransfer }) => {
      const entry = addPendingWithdrawalStorage(params);
      refresh();
      return entry;
    },
    [refresh]
  );

  const removePendingWithdrawal = useCallback(
    (clientOrderId: string) => {
      removePendingWithdrawalStorage(clientOrderId);
      refresh();
    },
    [refresh]
  );

  const clearPendingWithdrawals = useCallback(() => {
    if (userId) clearPendingWithdrawalsStorage(userId);
    refresh();
  }, [userId, refresh]);

  return {
    pendingWithdrawals,
    addPendingWithdrawal,
    removePendingWithdrawal,
    clearPendingWithdrawals,
    refreshPendingWithdrawals: refresh,
  };
}
