import {
  DEFAULT_MAX_ATTEMPTS as _MAX_ATTEMPTS,
  DEFAULT_BASE_BACKOFF_MS as _BASE_BACKOFF_MS,
  DEFAULT_ATTEMPT_TIMEOUT_MS as _ATTEMPT_TIMEOUT_MS,
  runSyncWithRetry as _runSyncWithRetry,
} from './dividendSyncRunner.mjs';

export const DEFAULT_MAX_ATTEMPTS: number = _MAX_ATTEMPTS;
export const DEFAULT_BASE_BACKOFF_MS: number = _BASE_BACKOFF_MS;
export const DEFAULT_ATTEMPT_TIMEOUT_MS: number = _ATTEMPT_TIMEOUT_MS;

export interface SyncAttemptTrace {
  attempt: number;
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'RETRYING';
  durationMs: number;
  runId: string | null;
  error?: string;
  recordsProcessed?: number;
  recordsUpserted?: number;
  recordsSkipped?: number;
  recordsFailed?: number;
}

export interface RunSyncWithRetryResult<T = unknown> {
  ok: boolean;
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED';
  attemptsUsed: number;
  maxAttempts: number;
  parentRunId: string | null;
  run: { id?: string; status?: string; completed_at?: string } | null;
  result?: T;
  error?: string;
  attempts: SyncAttemptTrace[];
}

export async function runSyncWithRetry<T = unknown>(params: {
  executeAttempt: (ctx: { attempt: number; maxAttempts: number; parentRunId: string | null }) => Promise<T>;
  supabase?: unknown;
  triggerSource?: string;
  maxAttempts?: number;
  baseBackoffMs?: number;
  attemptTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  logger?: Pick<Console, 'log' | 'warn' | 'error'>;
}): Promise<RunSyncWithRetryResult<T>> {
  return _runSyncWithRetry(params as any) as Promise<RunSyncWithRetryResult<T>>;
}
