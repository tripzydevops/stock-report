/**
 * Pure operational monitoring & health evaluation engine for scheduled dividend sync runs.
 * Compatibility: pure ES module (.mjs) for direct execution under Node test runner and CLI scripts.
 */

export const DEFAULT_STALE_THRESHOLD_HOURS = 36;
export const DEFAULT_MAX_CONSECUTIVE_FAILURES = 2;
export const DEFAULT_MAX_REVIEW_QUEUE = 10;

export const SYNC_HEALTH_STATUS = {
  HEALTHY: 'HEALTHY',
  DEGRADED: 'DEGRADED',
  CRITICAL: 'CRITICAL',
};

/**
 * Evaluates recent dividend_sync_runs rows and unresolved gross===net review queue count.
 */
export function evaluateDividendSyncHealth({
  runs = [],
  reviewCount = 0,
  staleThresholdHours = DEFAULT_STALE_THRESHOLD_HOURS,
  maxConsecutiveFailures = DEFAULT_MAX_CONSECUTIVE_FAILURES,
  maxReviewQueue = DEFAULT_MAX_REVIEW_QUEUE,
  nowMs = Date.now(),
} = {}) {
  const sortedRuns = [...(Array.isArray(runs) ? runs : [])].sort((a, b) => {
    const tA = Date.parse(a?.completed_at || a?.created_at || a?.started_at || '') || 0;
    const tB = Date.parse(b?.completed_at || b?.created_at || b?.started_at || '') || 0;
    return tB - tA;
  });

  const lastRun = sortedRuns[0] || null;
  const lastSuccess = sortedRuns.find((r) => r?.status === 'SUCCESS' || r?.status === 'PARTIAL') || null;
  const lastSuccessAt = lastSuccess
    ? lastSuccess.completed_at || lastSuccess.created_at || lastSuccess.started_at || null
    : null;

  let consecutiveFailures = 0;
  for (const run of sortedRuns) {
    if (run?.status === 'FAILED') {
      consecutiveFailures += 1;
    } else {
      break;
    }
  }

  let ageHours = null;
  if (lastSuccessAt) {
    const parsedMs = Date.parse(lastSuccessAt);
    if (Number.isFinite(parsedMs)) {
      ageHours = Number(Math.max(0, (nowMs - parsedMs) / 3_600_000).toFixed(2));
    }
  }

  const normalizedReviewCount = Math.max(0, Number(reviewCount) || 0);
  const alerts = [];
  let healthStatus = SYNC_HEALTH_STATUS.HEALTHY;

  const escalate = (nextStatus) => {
    if (nextStatus === SYNC_HEALTH_STATUS.CRITICAL) {
      healthStatus = SYNC_HEALTH_STATUS.CRITICAL;
    } else if (
      nextStatus === SYNC_HEALTH_STATUS.DEGRADED &&
      healthStatus !== SYNC_HEALTH_STATUS.CRITICAL
    ) {
      healthStatus = SYNC_HEALTH_STATUS.DEGRADED;
    }
  };

  if (sortedRuns.length === 0) {
    escalate(SYNC_HEALTH_STATUS.DEGRADED);
    alerts.push({
      severity: 'warning',
      code: 'NO_SYNC_HISTORY',
      message: 'No dividend sync runs have been recorded yet.',
    });
  } else {
    if (consecutiveFailures >= maxConsecutiveFailures) {
      escalate(SYNC_HEALTH_STATUS.CRITICAL);
      alerts.push({
        severity: 'critical',
        code: 'CONSECUTIVE_SYNC_FAILURES',
        message: `${consecutiveFailures} consecutive dividend sync runs failed (threshold: ${maxConsecutiveFailures}).`,
      });
    } else if (consecutiveFailures > 0) {
      escalate(SYNC_HEALTH_STATUS.DEGRADED);
      alerts.push({
        severity: 'warning',
        code: 'RECENT_SYNC_FAILURE',
        message: `Latest dividend sync run failed; monitoring retry (${consecutiveFailures}/${maxConsecutiveFailures}).`,
      });
    }

    if (ageHours === null) {
      escalate(SYNC_HEALTH_STATUS.CRITICAL);
      alerts.push({
        severity: 'critical',
        code: 'NO_SUCCESSFUL_SYNC',
        message: 'No successful dividend sync timestamp found in recent history.',
      });
    } else if (ageHours > staleThresholdHours * 2) {
      escalate(SYNC_HEALTH_STATUS.CRITICAL);
      alerts.push({
        severity: 'critical',
        code: 'STALE_DIVIDEND_SYNC',
        message: `Last successful dividend sync was ${ageHours}h ago (critical > ${staleThresholdHours * 2}h).`,
      });
    } else if (ageHours > staleThresholdHours) {
      escalate(SYNC_HEALTH_STATUS.DEGRADED);
      alerts.push({
        severity: 'warning',
        code: 'STALE_DIVIDEND_SYNC',
        message: `Last successful dividend sync was ${ageHours}h ago (stale > ${staleThresholdHours}h).`,
      });
    }
  }

  if (normalizedReviewCount > maxReviewQueue) {
    escalate(SYNC_HEALTH_STATUS.DEGRADED);
    alerts.push({
      severity: 'warning',
      code: 'GROSS_EQUALS_NET_REVIEW_PENDING',
      message: `${normalizedReviewCount} unverified gross=net dividend records exceed review queue threshold (${maxReviewQueue}).`,
    });
  } else if (normalizedReviewCount > 0) {
    alerts.push({
      severity: 'warning',
      code: 'GROSS_EQUALS_NET_REVIEW_PENDING',
      message: `${normalizedReviewCount} unverified gross=net dividend record(s) awaiting KAP net verification.`,
    });
  }

  return {
    healthStatus,
    lastRun,
    lastSuccessAt,
    ageHours,
    consecutiveFailures,
    reviewQueueCount: normalizedReviewCount,
    alerts,
  };
}

/**
 * Persists a dividend sync execution summary into public.dividend_sync_runs cleanly.
 * Never throws so primary sync responses are never disrupted by logging failures.
 */
export async function recordDividendSyncRun(supabase, payload) {
  if (!supabase || typeof supabase.from !== 'function') {
    return { recorded: false, error: 'Supabase client unavailable' };
  }
  try {
    const row = {
      trigger_source: String(payload?.triggerSource || 'api').slice(0, 64),
      status: ['SUCCESS', 'PARTIAL', 'FAILED'].includes(payload?.status) ? payload.status : 'FAILED',
      audited_count: Math.max(0, Math.round(Number(payload?.auditedCount) || 0)),
      upserted_count: Math.max(0, Math.round(Number(payload?.upsertedCount) || 0)),
      review_flagged_count: Math.max(0, Math.round(Number(payload?.reviewFlaggedCount) || 0)),
      error_count: Math.max(0, Math.round(Number(payload?.errorCount) || 0)),
      duration_ms: Math.max(0, Math.round(Number(payload?.durationMs) || 0)),
      source_breakdown: payload?.sourceBreakdown && typeof payload.sourceBreakdown === 'object'
        ? payload.sourceBreakdown
        : {},
      error_summary: payload?.errorSummary ? String(payload.errorSummary).slice(0, 1000) : null,
      started_at: payload?.startedAt || new Date().toISOString(),
      completed_at: payload?.completedAt || new Date().toISOString(),
    };
    const { data, error } = await supabase
      .from('dividend_sync_runs')
      .insert([row])
      .select('id, status, completed_at')
      .maybeSingle();

    if (error) {
      return { recorded: false, error: error.message };
    }
    return { recorded: true, run: data };
  } catch (err) {
    return { recorded: false, error: err instanceof Error ? err.message : String(err) };
  }
}
