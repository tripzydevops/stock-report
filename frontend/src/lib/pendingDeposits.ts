import {
  PENDING_DEPOSITS_STORAGE_KEY,
  PENDING_SERVER_CONFIRMATION,
  PENDING_DEPOSIT_REJECTED,
  getPendingDeposits as getPending,
  addPendingDeposit as addPending,
  removePendingDeposit,
  removePendingDeposits,
  withDerivedStatus as deriveStatus,
  pendingDepositToTransfer as toTransfer,
  reconcileOrphanedPendingDeposits,
} from './pendingDeposits.mjs';

export type PendingDepositStatus = 'PENDING_SERVER_CONFIRMATION' | 'REJECTED';

export interface PendingDepositTransfer {
  transferType: 'DEPOSIT';
  amount: number;
  currency: string;
  transferDate: string;
  notes?: string;
}

export interface PendingDepositEntry {
  clientOrderId: string;
  userId: string;
  transfer: PendingDepositTransfer;
  createdAt: string;
  status: PendingDepositStatus;
}

export const getPendingDeposits = getPending as (userId: string) => PendingDepositEntry[];

export const addPendingDeposit = addPending as (input: {
  clientOrderId: string;
  userId: string;
  transfer: Omit<PendingDepositTransfer, 'transferType'> & { transferType?: 'DEPOSIT' };
  createdAt?: string;
}) => PendingDepositEntry | null;

export const withDerivedStatus = deriveStatus as (
  entries: PendingDepositEntry[],
  failedClientOrderIds: string[]
) => PendingDepositEntry[];

export const pendingDepositToTransfer = toTransfer as (
  entry: PendingDepositEntry
) => PendingDepositTransfer & { id: string };

export {
  PENDING_DEPOSITS_STORAGE_KEY,
  PENDING_SERVER_CONFIRMATION,
  PENDING_DEPOSIT_REJECTED,
  removePendingDeposit,
  removePendingDeposits,
  reconcileOrphanedPendingDeposits,
};
