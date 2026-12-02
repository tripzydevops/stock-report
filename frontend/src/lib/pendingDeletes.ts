export interface PendingDeleteTarget {
  positionId: string;
  symbol: string;
  name?: string;
  market?: string;
  shares?: number;
}

export interface PendingDeletePosition {
  clientOrderId: string;
  userId: string;
  target: PendingDeleteTarget;
  createdAt: string;
  status: 'PENDING_SERVER_CONFIRMATION' | 'REJECTED';
}

export {
  PENDING_DELETES_STORAGE_KEY,
  PENDING_DELETE_ORPHAN_GRACE_MS,
  readRawPendingDeletes,
  writeRawPendingDeletes,
  getPendingDeletes,
  isPositionPendingDelete,
  addPendingDelete,
  removePendingDelete,
  clearPendingDeletes,
  reconcilePendingDeletesWithMutationQueues,
  // @ts-ignore
} from './pendingDeletes.mjs';
