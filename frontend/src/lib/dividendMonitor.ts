import {
  DEFAULT_STALE_THRESHOLD_HOURS as _STALE_HOURS,
  DEFAULT_MAX_CONSECUTIVE_FAILURES as _MAX_FAILS,
  DEFAULT_MAX_REVIEW_QUEUE as _MAX_REVIEW,
  SYNC_HEALTH_STATUS as _STATUS,
  evaluateDividendSyncHealth as _eval,
  computeSourceCoverage as _coverage,
  mergeYahooCoverageCounts as _mergeYahooCoverage,
  classifyCoverageSourceFamily as _classifyFamily,
  recordDividendSyncRun as _record,
} from './dividendMonitor.mjs';
import type { IndividualSourceHealth, SourceHealthStatus, SourceTelemetryMap } from './dividendSourceResilience';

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
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'RETRYING';
  audited_count: number;
  upserted_count: number;
  review_flagged_count: number;
  error_count: number;
  records_processed?: number;
  records_upserted?: number;
  records_skipped?: number;
  records_failed?: number;
  attempt_number?: number;
  max_attempts?: number;
  parent_run_id?: string | null;
  duration_ms: number;
  source_breakdown?: Record<string, unknown>;
  source_health?: SourceHealthStatus | null;
  source_telemetry?: SourceTelemetryMap;
  error_summary?: string | null;
  started_at?: string;
  completed_at?: string;
  finished_at?: string | null;
  created_at?: string;
}

export interface DividendSyncAlert {
  severity: 'warning' | 'critical';
  code: string;
  message: string;
}

export interface DividendSyncHealthSummary {
  healthStatus: DividendSyncHealthStatus;
  sourceHealth: SourceHealthStatus;
  perSourceHealth?: Record<string, IndividualSourceHealth>;
  fintablesConsecutiveBlocks: number;
  fintablesRepeatedlyBlocked: boolean;
  latestSourceTelemetry: SourceTelemetryMap | null;
  lastRun: DividendSyncRunRecord | null;
  lastSuccessAt: string | null;
  ageHours: number | null;
  consecutiveFailures: number;
  failedRuns7d: number;
  reviewQueueCount: number;
  alerts: DividendSyncAlert[];
}

export interface SourceCoverageFamilyStat {
  family: string;
  label: string;
  count: number;
  confirmedCount: number;
  unconfirmedCount: number;
  sharePct: number;
}

export interface SourceCoverageSummary {
  totalRows: number;
  confirmedRows: number;
  unconfirmedRows: number;
  pendingReviewRows: number;
  byFamily: SourceCoverageFamilyStat[];
  bySource: Record<string, { count: number; confirmedCount: number; unconfirmedCount: number }>;
}

export function evaluateDividendSyncHealth(params: {
  runs?: DividendSyncRunRecord[];
  reviewCount?: number;
  staleThresholdHours?: number;
  maxConsecutiveFailures?: number;
  maxReviewQueue?: number;
  fintablesBlockedThreshold?: number;
  nowMs?: number;
}): DividendSyncHealthSummary {
  return _eval(params as any) as DividendSyncHealthSummary;
}

export function classifyCoverageSourceFamily(source: string | null | undefined, reviewStatus?: string | null): string {
  return _classifyFamily(source as any, reviewStatus as any) as string;
}

export function computeSourceCoverage(dividendRows: Array<Record<string, unknown>> = []): SourceCoverageSummary {
  return _coverage(dividendRows as any) as SourceCoverageSummary;
}

export function mergeYahooCoverageCounts(
  coverage: SourceCoverageSummary,
  yahooConfirmedCount = 0,
  yahooUnconfirmedCount = 0
): SourceCoverageSummary {
  return _mergeYahooCoverage(coverage as any, yahooConfirmedCount, yahooUnconfirmedCount) as SourceCoverageSummary;
}

export async function recordDividendSyncRun(
  supabase: unknown,
  payload: {
    triggerSource: string;
    status: 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'RETRYING';
    auditedCount?: number;
    upsertedCount?: number;
    reviewFlaggedCount?: number;
    errorCount?: number;
    recordsProcessed?: number;
    recordsUpserted?: number;
    recordsSkipped?: number;
    recordsFailed?: number;
    attemptNumber?: number;
    maxAttempts?: number;
    parentRunId?: string | null;
    durationMs?: number;
    sourceBreakdown?: Record<string, unknown>;
    sourceHealth?: SourceHealthStatus | null;
    sourceTelemetry?: SourceTelemetryMap;
    errorSummary?: string | null;
    startedAt?: string;
    completedAt?: string;
    finishedAt?: string;
  }
): Promise<{ recorded: boolean; run?: { id?: string; status?: string; completed_at?: string }; error?: string }> {
  return _record(supabase, payload as any) as Promise<{
    recorded: boolean;
    run?: { id?: string; status?: string; completed_at?: string };
    error?: string;
  }>;
}
