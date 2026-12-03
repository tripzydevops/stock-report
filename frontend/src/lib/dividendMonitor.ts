import {
  DEFAULT_STALE_THRESHOLD_HOURS as _STALE_HOURS,
  DEFAULT_MAX_CONSECUTIVE_FAILURES as _MAX_FAILS,
  DEFAULT_MAX_REVIEW_QUEUE as _MAX_REVIEW,
  SYNC_HEALTH_STATUS as _STATUS,
  evaluateDividendSyncHealth as _eval,
  recordDividendSyncRun as _record,
} from './dividendMonitor.mjs';

export const DEFAULT_STALE_THRESHOLD_HOURS: number = _STALE_HOURS;
export const DEFAULT_MAX_CONSECUTIVE_FAILURES: number = _MAX_FAILS;
export const DEFAULT_MAX_REVIEW_QUEUE: number = _MAX_REVIEW;
export const SYNC_HEALTH_STATUS = _STATUS as {
  HEALTHY: 'HEALTHY';
  DEGRADED: 'DEGRADED';
  CRITICAL: 'CRITICAL';
};

export type DividendSyncHealthStatus = 'HEALTHY' | 'DEGRADED' | 'CRITICAL';

export interface DividendSyncRunRecord {
  id?: string;
  trigger_source: string;
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED';
  audited_count: number;
  upserted_count: number;
  review_flagged_count: number;
  error_count: number;
  duration_ms: number;
  source_breakdown?: Record<string, unknown>;
  error_summary?: string | null;
  started_at?: string;
  completed_at?: string;
  created_at?: string;
}

export interface DividendSyncAlert {
  severity: 'warning' | 'critical';
  code: string;
  message: string;
}

export interface DividendSyncHealthSummary {
  healthStatus: DividendSyncHealthStatus;
  lastRun: DividendSyncRunRecord | null;
  lastSuccessAt: string | null;
  ageHours: number | null;
  consecutiveFailures: number;
  reviewQueueCount: number;
  alerts: DividendSyncAlert[];
}

export function evaluateDividendSyncHealth(params: {
  runs?: DividendSyncRunRecord[];
  reviewCount?: number;
  staleThresholdHours?: number;
  maxConsecutiveFailures?: number;
  maxReviewQueue?: number;
  nowMs?: number;
}): DividendSyncHealthSummary {
  return _eval(params as any) as DividendSyncHealthSummary;
}

export async function recordDividendSyncRun(
  supabase: unknown,
  payload: {
    triggerSource: string;
    status: 'SUCCESS' | 'PARTIAL' | 'FAILED';
    auditedCount?: number;
    upsertedCount?: number;
    reviewFlaggedCount?: number;
    errorCount?: number;
    durationMs?: number;
    sourceBreakdown?: Record<string, unknown>;
    errorSummary?: string | null;
    startedAt?: string;
    completedAt?: string;
  }
): Promise<{ recorded: boolean; run?: unknown; error?: string }> {
  return _record(supabase, payload as any) as Promise<{
    recorded: boolean;
    run?: unknown;
    error?: string;
  }>;
}
