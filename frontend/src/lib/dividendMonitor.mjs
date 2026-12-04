/**
 * Pure operational monitoring & health evaluation engine for scheduled dividend sync runs.
 * Compatibility: pure ES module (.mjs) for direct execution under Node test runner and CLI scripts.
 */

import {
  DEFAULT_FINTABLES_BLOCKED_THRESHOLD,
  SOURCE_HEALTH_STATUS,
  evaluateSourceHealthFromRuns,
} from './dividendSourceResilience.mjs';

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
  fintablesBlockedThreshold = DEFAULT_FINTABLES_BLOCKED_THRESHOLD,
  nowMs = Date.now(),
} = {}) {
  const sortedRuns = [...(Array.isArray(runs) ? runs : [])].sort((a, b) => {
    const tA = Date.parse(a?.finished_at || a?.completed_at || a?.created_at || a?.started_at || '') || 0;
    const tB = Date.parse(b?.finished_at || b?.completed_at || b?.created_at || b?.started_at || '') || 0;
    return tB - tA;
  });

  const lastRun = sortedRuns.find((r) => r?.status !== 'RETRYING') || sortedRuns[0] || null;
  const lastSuccess = sortedRuns.find((r) => r?.status === 'SUCCESS' || r?.status === 'PARTIAL') || null;
  const lastSuccessAt = lastSuccess
    ? lastSuccess.finished_at || lastSuccess.completed_at || lastSuccess.created_at || lastSuccess.started_at || null
    : null;

  let consecutiveFailures = 0;
  for (const run of sortedRuns) {
    if (run?.status === 'RETRYING') {
      continue;
    }
    if (run?.status === 'FAILED') {
      consecutiveFailures += 1;
    } else {
      break;
    }
  }

  const sevenDaysAgoMs = nowMs - 7 * 24 * 3_600_000;
  const failedRuns7d = sortedRuns.filter((run) => {
    if (run?.status !== 'FAILED') return false;
    const ts = Date.parse(run?.finished_at || run?.completed_at || run?.created_at || run?.started_at || '');
    return Number.isFinite(ts) && ts >= sevenDaysAgoMs;
  }).length;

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

  const sourceSummary = evaluateSourceHealthFromRuns(sortedRuns, {
    fintablesBlockedThreshold,
  });

  const mergedAlerts = [...alerts, ...(sourceSummary.sourceAlerts || [])];

  return {
    healthStatus,
    sourceHealth: sourceSummary.sourceHealth,
    perSourceHealth: sourceSummary.perSourceHealth || {},
    fintablesConsecutiveBlocks: sourceSummary.fintablesConsecutiveBlocks,
    fintablesRepeatedlyBlocked: sourceSummary.fintablesRepeatedlyBlocked,
    latestSourceTelemetry: sourceSummary.latestSourceTelemetry,
    lastRun,
    lastSuccessAt,
    ageHours,
    consecutiveFailures,
    failedRuns7d,
    reviewQueueCount: normalizedReviewCount,
    alerts: mergedAlerts,
  };
}

const SOURCE_FAMILY_ORDER = [
  { key: 'KAP_OFFICIAL', label: 'KAP Official' },
  { key: 'FINTABLES_CONFIRMED', label: 'Fintables Verified' },
  { key: 'FINTABLES_NET_INFERRED', label: 'Fintables / Inferred' },
  { key: 'GROSS_ONLY_UNCONFIRMED', label: 'Gross-Only / Unconfirmed' },
  { key: 'REVIEW_FLAGGED', label: 'Gross=Net Review Flagged' },
  { key: 'YAHOO_PROXY', label: 'Yahoo Legacy Proxy' },
  { key: 'OTHER', label: 'Other / Legacy' },
];

export function classifyCoverageSourceFamily(source, reviewStatus = null) {
  const src = String(source || '').trim().toUpperCase();
  const rev = String(reviewStatus || '').trim().toUpperCase();
  if (rev === 'PENDING' || src.includes('GROSS_EQUALS_NET_REVIEW')) {
    return 'REVIEW_FLAGGED';
  }
  if (src.startsWith('KAP')) {
    return 'KAP_OFFICIAL';
  }
  if (src === 'FINTABLES_DIVIDEND_CALENDAR') {
    return 'FINTABLES_CONFIRMED';
  }
  if (src.includes('NET_INFERRED') || src.includes('PAY_DATE_INFERRED') || src.startsWith('TEMETTU_HISSELERI')) {
    return 'FINTABLES_NET_INFERRED';
  }
  if (src.includes('GROSS_ONLY') || src === 'ISYATIRIM_CORPORATE_ACTIONS') {
    return 'GROSS_ONLY_UNCONFIRMED';
  }
  if (src.startsWith('YAHOO') || src.includes('YAHOO')) {
    return 'YAHOO_PROXY';
  }
  return 'OTHER';
}

/**
 * Computes source coverage breakdown across asset_dividends rows.
 */
export function computeSourceCoverage(dividendRows = []) {
  const rows = Array.isArray(dividendRows) ? dividendRows : [];
  const familyBuckets = new Map(
    SOURCE_FAMILY_ORDER.map((item) => [
      item.key,
      {
        family: item.key,
        label: item.label,
        count: 0,
        confirmedCount: 0,
        unconfirmedCount: 0,
        sharePct: 0,
      },
    ])
  );
  const bySource = {};
  let confirmedRows = 0;
  let pendingReviewRows = 0;

  for (const row of rows) {
    const src = String(row?.source || 'UNKNOWN').trim().toUpperCase() || 'UNKNOWN';
    const isConfirmed = row?.is_confirmed === true;
    const rev = String(row?.review_status || '').trim().toUpperCase();
    if (isConfirmed) confirmedRows += 1;
    if (rev === 'PENDING' || (!rev && src.includes('GROSS_EQUALS_NET_REVIEW'))) {
      pendingReviewRows += 1;
    }

    if (!bySource[src]) {
      bySource[src] = { count: 0, confirmedCount: 0, unconfirmedCount: 0 };
    }
    bySource[src].count += 1;
    if (isConfirmed) bySource[src].confirmedCount += 1;
    else bySource[src].unconfirmedCount += 1;

    const familyKey = classifyCoverageSourceFamily(src, rev);
    const bucket = familyBuckets.get(familyKey);
    if (bucket) {
      bucket.count += 1;
      if (isConfirmed) bucket.confirmedCount += 1;
      else bucket.unconfirmedCount += 1;
    }
  }

  const totalRows = rows.length;
  const byFamily = Array.from(familyBuckets.values()).map((bucket) => ({
    ...bucket,
    sharePct: totalRows > 0 ? Number(((bucket.count / totalRows) * 100).toFixed(1)) : 0,
  }));

  return {
    totalRows,
    confirmedRows,
    unconfirmedRows: Math.max(0, totalRows - confirmedRows),
    pendingReviewRows,
    byFamily,
    bySource,
  };
}

/**
 * Merges exact aggregated YAHOO% row counts (via SQL/PostgREST exact count queries)
 * into a base non-Yahoo coverage summary so PostgREST 1000-row limits never truncate metrics.
 */
export function mergeYahooCoverageCounts(coverage, yahooConfirmedCount = 0, yahooUnconfirmedCount = 0) {
  const base = coverage || computeSourceCoverage([]);
  const yConf = Math.max(0, Math.round(Number(yahooConfirmedCount) || 0));
  const yUnconf = Math.max(0, Math.round(Number(yahooUnconfirmedCount) || 0));
  const yTotal = yConf + yUnconf;

  if (yTotal === 0) {
    return base;
  }

  const nextTotal = (base.totalRows || 0) + yTotal;
  const nextConfirmed = (base.confirmedRows || 0) + yConf;
  const nextUnconfirmed = Math.max(0, nextTotal - nextConfirmed);

  const bySource = { ...(base.bySource || {}) };
  const prevYahooSrc = bySource.YAHOO_PROXY_AGG || { count: 0, confirmedCount: 0, unconfirmedCount: 0 };
  bySource.YAHOO_PROXY_AGG = {
    count: prevYahooSrc.count + yTotal,
    confirmedCount: prevYahooSrc.confirmedCount + yConf,
    unconfirmedCount: prevYahooSrc.unconfirmedCount + yUnconf,
  };

  const byFamily = (base.byFamily || []).map((bucket) => {
    const nextCount = bucket.family === 'YAHOO_PROXY' ? bucket.count + yTotal : bucket.count;
    const nextConf = bucket.family === 'YAHOO_PROXY' ? bucket.confirmedCount + yConf : bucket.confirmedCount;
    const nextUnconf = bucket.family === 'YAHOO_PROXY' ? bucket.unconfirmedCount + yUnconf : bucket.unconfirmedCount;
    return {
      ...bucket,
      count: nextCount,
      confirmedCount: nextConf,
      unconfirmedCount: nextUnconf,
      sharePct: nextTotal > 0 ? Number(((nextCount / nextTotal) * 100).toFixed(1)) : 0,
    };
  });

  return {
    ...base,
    totalRows: nextTotal,
    confirmedRows: nextConfirmed,
    unconfirmedRows: nextUnconfirmed,
    byFamily,
    bySource,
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
    const completedAt = payload?.completedAt || payload?.finishedAt || new Date().toISOString();
    const recordsProcessed = Math.max(0, Math.round(Number(payload?.recordsProcessed ?? payload?.auditedCount) || 0));
    const recordsUpserted = Math.max(0, Math.round(Number(payload?.recordsUpserted ?? payload?.upsertedCount) || 0));
    const recordsSkipped = Math.max(0, Math.round(Number(payload?.recordsSkipped) || 0));
    const recordsFailed = Math.max(0, Math.round(Number(payload?.recordsFailed ?? payload?.errorCount) || 0));

    const row = {
      trigger_source: String(payload?.triggerSource || 'api').slice(0, 64),
      status: ['SUCCESS', 'PARTIAL', 'FAILED', 'RETRYING'].includes(payload?.status) ? payload.status : 'FAILED',
      audited_count: recordsProcessed,
      upserted_count: recordsUpserted,
      review_flagged_count: Math.max(0, Math.round(Number(payload?.reviewFlaggedCount) || 0)),
      error_count: recordsFailed,
      records_processed: recordsProcessed,
      records_upserted: recordsUpserted,
      records_skipped: recordsSkipped,
      records_failed: recordsFailed,
      attempt_number: Math.max(1, Math.round(Number(payload?.attemptNumber) || 1)),
      max_attempts: Math.max(1, Math.round(Number(payload?.maxAttempts) || 3)),
      parent_run_id: payload?.parentRunId || null,
      duration_ms: Math.max(0, Math.round(Number(payload?.durationMs) || 0)),
      source_breakdown: payload?.sourceBreakdown && typeof payload.sourceBreakdown === 'object'
        ? payload.sourceBreakdown
        : {},
      source_health: Object.values(SOURCE_HEALTH_STATUS).includes(payload?.sourceHealth)
        ? payload.sourceHealth
        : null,
      source_telemetry: payload?.sourceTelemetry && typeof payload.sourceTelemetry === 'object'
        ? payload.sourceTelemetry
        : {},
      error_summary: payload?.errorSummary ? String(payload.errorSummary).slice(0, 1000) : null,
      started_at: payload?.startedAt || new Date().toISOString(),
      completed_at: completedAt,
      finished_at: payload?.finishedAt || completedAt,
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
