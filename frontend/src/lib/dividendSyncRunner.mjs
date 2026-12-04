import { recordDividendSyncRun } from './dividendMonitor.mjs';

export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_BASE_BACKOFF_MS = 2000;
export const DEFAULT_ATTEMPT_TIMEOUT_MS = 45000;

function extractMetricsFromResult(res) {
  const safeObj = res && typeof res === 'object' ? res : {};
  const recordsProcessed = Math.max(
    0,
    Math.round(Number(safeObj.recordsProcessed ?? safeObj.auditedCount ?? safeObj.extracted ?? safeObj.audited) || 0)
  );
  const recordsUpserted = Math.max(
    0,
    Math.round(Number(safeObj.recordsUpserted ?? safeObj.upsertedCount ?? safeObj.upserted ?? safeObj.audited) || 0)
  );
  const recordsSkipped = Math.max(
    0,
    Math.round(Number(safeObj.recordsSkipped ?? safeObj.skippedCount ?? safeObj.skipped ?? safeObj.skippedCatalog) || 0)
  );
  const errorsLen = Array.isArray(safeObj.errors) ? safeObj.errors.length : undefined;
  const recordsFailed = Math.max(
    0,
    Math.round(Number(safeObj.recordsFailed ?? errorsLen ?? safeObj.errorCount ?? safeObj.failed) || 0)
  );
  const reviewFlaggedCount = Math.max(
    0,
    Math.round(Number(safeObj.reviewFlaggedCount ?? safeObj.reviewFlagged) || 0)
  );
  const sourceBreakdown =
    safeObj.sourceBreakdown && typeof safeObj.sourceBreakdown === 'object' ? safeObj.sourceBreakdown : {};
  const sourceTelemetry =
    safeObj.sourceTelemetry && typeof safeObj.sourceTelemetry === 'object' ? safeObj.sourceTelemetry : {};
  const sourceHealth = safeObj.sourceHealth || null;
  const errorSummary =
    Array.isArray(safeObj.errors) && safeObj.errors.length > 0
      ? safeObj.errors.slice(0, 5).join('; ')
      : safeObj.errorSummary || null;

  return {
    recordsProcessed,
    recordsUpserted,
    recordsSkipped,
    recordsFailed,
    reviewFlaggedCount,
    sourceBreakdown,
    sourceTelemetry,
    sourceHealth,
    errorSummary,
  };
}

async function runWithTimeout(promiseFactory, timeoutMs, attempt) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return promiseFactory();
  }
  let timer = null;
  try {
    return await Promise.race([
      promiseFactory(),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Sync attempt ${attempt} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Executes a dividend sync function with exponential backoff retry (3x default)
 * and persists every attempt (`RETRYING`, `SUCCESS`, `PARTIAL`, `FAILED`) to `dividend_sync_runs`.
 */
export async function runSyncWithRetry({
  executeAttempt,
  supabase = null,
  triggerSource = 'manual',
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  baseBackoffMs = DEFAULT_BASE_BACKOFF_MS,
  attemptTimeoutMs = DEFAULT_ATTEMPT_TIMEOUT_MS,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  recordRun = recordDividendSyncRun,
  logger = console,
} = {}) {
  if (typeof executeAttempt !== 'function') {
    throw new Error('runSyncWithRetry requires an executeAttempt function.');
  }

  const safeMaxAttempts = Math.max(1, Math.round(Number(maxAttempts) || DEFAULT_MAX_ATTEMPTS));
  const safeBackoffMs = Math.max(0, Number(baseBackoffMs) || 0);

  let parentRunId = null;
  const attempts = [];

  for (let attempt = 1; attempt <= safeMaxAttempts; attempt++) {
    const attemptStartedAt = new Date().toISOString();
    const t0 = Date.now();

    try {
      const result = await runWithTimeout(
        () => executeAttempt({ attempt, maxAttempts: safeMaxAttempts, parentRunId }),
        attemptTimeoutMs,
        attempt
      );

      const finishedAt = new Date().toISOString();
      const durationMs = Math.max(0, Number(result?.durationMs) || (Date.now() - t0));
      const metrics = extractMetricsFromResult(result);

      if (metrics.recordsFailed > 0 && metrics.recordsUpserted === 0 && !result?.noRetry) {
        const err = new Error(metrics.errorSummary || 'All sync records failed during attempt');
        err.partialMetrics = metrics;
        throw err;
      }

      const terminalStatus =
        metrics.recordsFailed > 0 && metrics.recordsUpserted === 0
          ? 'FAILED'
          : metrics.recordsFailed > 0
          ? 'PARTIAL'
          : 'SUCCESS';

      const recorded = await recordRun(supabase, {
        triggerSource,
        status: terminalStatus,
        auditedCount: metrics.recordsProcessed,
        upsertedCount: metrics.recordsUpserted,
        reviewFlaggedCount: metrics.reviewFlaggedCount,
        errorCount: metrics.recordsFailed,
        recordsProcessed: metrics.recordsProcessed,
        recordsUpserted: metrics.recordsUpserted,
        recordsSkipped: metrics.recordsSkipped,
        recordsFailed: metrics.recordsFailed,
        attemptNumber: attempt,
        maxAttempts: safeMaxAttempts,
        parentRunId,
        durationMs,
        sourceBreakdown: metrics.sourceBreakdown,
        sourceHealth: metrics.sourceHealth,
        sourceTelemetry: metrics.sourceTelemetry,
        errorSummary: metrics.errorSummary,
        startedAt: attemptStartedAt,
        completedAt: finishedAt,
        finishedAt,
      });

      const runId = recorded?.run?.id || null;
      if (!parentRunId && runId) parentRunId = runId;

      attempts.push({
        attempt,
        status: terminalStatus,
        durationMs,
        runId,
        ...metrics,
      });

      return {
        ok: terminalStatus !== 'FAILED',
        status: terminalStatus,
        attemptsUsed: attempt,
        maxAttempts: safeMaxAttempts,
        parentRunId,
        run: recorded?.run || null,
        result,
        metrics,
        attempts,
      };
    } catch (err) {
      const finishedAt = new Date().toISOString();
      const durationMs = Math.max(0, Date.now() - t0);
      const errMsg = err instanceof Error ? err.message : String(err);
      const partial = err && typeof err === 'object' && err.partialMetrics ? err.partialMetrics : {};
      const recordsProcessed = Math.max(0, Math.round(Number(partial.recordsProcessed) || 0));
      const recordsUpserted = Math.max(0, Math.round(Number(partial.recordsUpserted) || 0));
      const recordsSkipped = Math.max(0, Math.round(Number(partial.recordsSkipped) || 0));
      const recordsFailed = Math.max(1, Math.round(Number(partial.recordsFailed) || 1));
      const reviewFlaggedCount = Math.max(0, Math.round(Number(partial.reviewFlaggedCount) || 0));
      const sourceBreakdown =
        partial.sourceBreakdown && typeof partial.sourceBreakdown === 'object' ? partial.sourceBreakdown : {};
      const sourceTelemetry =
        partial.sourceTelemetry && typeof partial.sourceTelemetry === 'object' ? partial.sourceTelemetry : {};
      const sourceHealth = partial.sourceHealth || null;

      const hasMoreAttempts = attempt < safeMaxAttempts;
      const attemptStatus = hasMoreAttempts ? 'RETRYING' : 'FAILED';

      const recorded = await recordRun(supabase, {
        triggerSource,
        status: attemptStatus,
        auditedCount: recordsProcessed,
        upsertedCount: recordsUpserted,
        reviewFlaggedCount,
        errorCount: recordsFailed,
        recordsProcessed,
        recordsUpserted,
        recordsSkipped,
        recordsFailed,
        attemptNumber: attempt,
        maxAttempts: safeMaxAttempts,
        parentRunId,
        durationMs,
        sourceBreakdown,
        sourceHealth,
        sourceTelemetry,
        errorSummary: errMsg,
        startedAt: attemptStartedAt,
        completedAt: finishedAt,
        finishedAt,
      });

      const runId = recorded?.run?.id || null;
      if (!parentRunId && runId) {
        parentRunId = runId;
      }

      attempts.push({
        attempt,
        status: attemptStatus,
        durationMs,
        runId,
        error: errMsg,
        recordsProcessed,
        recordsUpserted,
        recordsSkipped,
        recordsFailed,
      });

      if (hasMoreAttempts) {
        const delayMs = safeBackoffMs * Math.pow(2, attempt - 1);
        logger?.warn?.(
          `[DividendSyncRunner] Attempt ${attempt}/${safeMaxAttempts} failed (${errMsg}). Retrying in ${delayMs}ms...`
        );
        if (delayMs > 0) {
          await sleep(delayMs);
        }
      } else {
        logger?.error?.(
          `[DividendSyncRunner] Exhausted all ${safeMaxAttempts} sync attempts. Final error: ${errMsg}`
        );
        return {
          ok: false,
          status: 'FAILED',
          attemptsUsed: attempt,
          maxAttempts: safeMaxAttempts,
          parentRunId,
          run: recorded?.run || null,
          error: errMsg,
          attempts,
        };
      }
    }
  }

  return {
    ok: false,
    status: 'FAILED',
    attemptsUsed: safeMaxAttempts,
    maxAttempts: safeMaxAttempts,
    parentRunId,
    run: null,
    error: 'Unexpected end of retry loop',
    attempts,
  };
}
