import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SYNC_HEALTH_STATUS,
  evaluateDividendSyncHealth,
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
