import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SYNC_HEALTH_STATUS,
  evaluateDividendSyncHealth,
  computeSourceCoverage,
  mergeYahooCoverageCounts,
} from '../dividendMonitor.mjs';

const NOW = 1_765_000_000_000;

test('evaluateDividendSyncHealth reports HEALTHY for recent successful run with low review queue', () => {
  const twoHoursAgo = new Date(NOW - 2 * 3_600_000).toISOString();
  const res = evaluateDividendSyncHealth({
    runs: [
      {
        id: 'run-1',
        trigger_source: 'github_actions',
        status: 'SUCCESS',
        audited_count: 46,
        upserted_count: 15,
        review_flagged_count: 1,
        error_count: 0,
        duration_ms: 4200,
        completed_at: twoHoursAgo,
      },
    ],
    reviewCount: 1,
    nowMs: NOW,
  });

  assert.equal(res.healthStatus, SYNC_HEALTH_STATUS.HEALTHY);
  assert.equal(res.consecutiveFailures, 0);
  assert.equal(res.ageHours, 2);
  assert.equal(res.reviewQueueCount, 1);
  assert.equal(res.alerts.length, 1);
  assert.equal(res.alerts[0].code, 'GROSS_EQUALS_NET_REVIEW_PENDING');
});

test('evaluateDividendSyncHealth escalates stale syncs (>36h DEGRADED, >72h CRITICAL) and consecutive failures', () => {
  const fortyHoursAgo = new Date(NOW - 40 * 3_600_000).toISOString();
  const staleDegraded = evaluateDividendSyncHealth({
    runs: [{ status: 'SUCCESS', completed_at: fortyHoursAgo }],
    nowMs: NOW,
  });
  assert.equal(staleDegraded.healthStatus, SYNC_HEALTH_STATUS.DEGRADED);
  assert.ok(staleDegraded.alerts.some((a) => a.code === 'STALE_DIVIDEND_SYNC'));

  const eightyHoursAgo = new Date(NOW - 80 * 3_600_000).toISOString();
  const staleCritical = evaluateDividendSyncHealth({
    runs: [{ status: 'SUCCESS', completed_at: eightyHoursAgo }],
    nowMs: NOW,
  });
  assert.equal(staleCritical.healthStatus, SYNC_HEALTH_STATUS.CRITICAL);

  const failedCritical = evaluateDividendSyncHealth({
    runs: [
      { status: 'FAILED', completed_at: new Date(NOW - 1_000_000).toISOString() },
      { status: 'FAILED', completed_at: new Date(NOW - 2_000_000).toISOString() },
      { status: 'SUCCESS', completed_at: new Date(NOW - 3_000_000).toISOString() },
    ],
    nowMs: NOW,
  });
  assert.equal(failedCritical.healthStatus, SYNC_HEALTH_STATUS.CRITICAL);
  assert.equal(failedCritical.consecutiveFailures, 2);
  assert.ok(failedCritical.alerts.some((a) => a.code === 'CONSECUTIVE_SYNC_FAILURES'));
});

test('evaluateDividendSyncHealth flags empty history as DEGRADED', () => {
  const empty = evaluateDividendSyncHealth({ runs: [], reviewCount: 0, nowMs: NOW });
  assert.equal(empty.healthStatus, SYNC_HEALTH_STATUS.DEGRADED);
  assert.ok(empty.alerts.some((a) => a.code === 'NO_SYNC_HISTORY'));
});

test('evaluateDividendSyncHealth ignores RETRYING runs in consecutiveFailures and tracks failedRuns7d', () => {
  const recentFail = new Date(NOW - 2 * 3_600_000).toISOString();
  const retrying1 = new Date(NOW - 3 * 3_600_000).toISOString();
  const retrying2 = new Date(NOW - 4 * 3_600_000).toISOString();
  const olderSuccess = new Date(NOW - 10 * 3_600_000).toISOString();
  const nineDaysAgoFail = new Date(NOW - 9 * 24 * 3_600_000).toISOString();

  const summary = evaluateDividendSyncHealth({
    runs: [
      { status: 'FAILED', completed_at: recentFail },
      { status: 'RETRYING', completed_at: retrying1 },
      { status: 'RETRYING', completed_at: retrying2 },
      { status: 'SUCCESS', completed_at: olderSuccess },
      { status: 'FAILED', completed_at: nineDaysAgoFail },
    ],
    nowMs: NOW,
  });

  // Only 1 terminal FAILED since olderSuccess (two RETRYING rows must not push consecutiveFailures to 3)
  assert.equal(summary.consecutiveFailures, 1);
  assert.equal(summary.healthStatus, SYNC_HEALTH_STATUS.DEGRADED);
  assert.equal(summary.failedRuns7d, 1);
});

test('computeSourceCoverage and mergeYahooCoverageCounts aggregate BIST and Yahoo totals accurately', () => {
  const base = computeSourceCoverage([
    { source: 'KAP_OFFICIAL_DISCLOSURE', is_confirmed: true, review_status: null },
    { source: 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED', is_confirmed: false, review_status: null },
    { source: 'FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW', is_confirmed: false, review_status: 'PENDING' },
  ]);

  assert.equal(base.totalRows, 3);
  assert.equal(base.confirmedRows, 1);
  assert.equal(base.pendingReviewRows, 1);

  const merged = mergeYahooCoverageCounts(base, 95, 2);
  assert.equal(merged.totalRows, 100);
  assert.equal(merged.confirmedRows, 96);
  assert.equal(merged.unconfirmedRows, 4);

  const kap = merged.byFamily.find((f) => f.family === 'KAP_OFFICIAL');
  const inferred = merged.byFamily.find((f) => f.family === 'FINTABLES_NET_INFERRED');
  const yahoo = merged.byFamily.find((f) => f.family === 'YAHOO_PROXY');
  assert.equal(kap.count, 1);
  assert.equal(inferred.count, 1);
  assert.equal(yahoo.count, 97);
  assert.equal(yahoo.sharePct, 97);
});
