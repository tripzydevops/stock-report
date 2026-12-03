import test from 'node:test';
import assert from 'node:assert/strict';

import { runSyncWithRetry } from '../dividendSyncRunner.mjs';

test('runSyncWithRetry records immediate SUCCESS on attempt 1 without backoff', async () => {
  const recordedPayloads = [];
  const delays = [];

  const outcome = await runSyncWithRetry({
    triggerSource: 'manual_test',
    maxAttempts: 3,
    baseBackoffMs: 500,
    sleep: async (ms) => {
      delays.push(ms);
    },
    recordRun: async (_sb, payload) => {
      recordedPayloads.push(payload);
      return { recorded: true, run: { id: `run-${recordedPayloads.length}`, status: payload.status } };
    },
    executeAttempt: async ({ attempt }) => {
      assert.equal(attempt, 1);
      return {
        auditedCount: 25,
        upsertedCount: 10,
        skippedCount: 15,
        errors: [],
        durationMs: 1200,
        sourceBreakdown: { KAP: { extracted: 10, upserted: 10, skipped: 0, failed: 0 } },
      };
    },
  });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.status, 'SUCCESS');
  assert.equal(outcome.attemptsUsed, 1);
  assert.equal(delays.length, 0);
  assert.equal(recordedPayloads.length, 1);
  assert.equal(recordedPayloads[0].status, 'SUCCESS');
  assert.equal(recordedPayloads[0].attemptNumber, 1);
  assert.equal(recordedPayloads[0].maxAttempts, 3);
  assert.equal(recordedPayloads[0].recordsProcessed, 25);
  assert.equal(recordedPayloads[0].recordsUpserted, 10);
  assert.equal(recordedPayloads[0].recordsSkipped, 15);
  assert.equal(recordedPayloads[0].recordsFailed, 0);
});

test('runSyncWithRetry retries transient failures with exponential backoff and links parentRunId', async () => {
  const recordedPayloads = [];
  const delays = [];
  let calls = 0;

  const outcome = await runSyncWithRetry({
    triggerSource: 'github_actions',
    maxAttempts: 3,
    baseBackoffMs: 250,
    sleep: async (ms) => {
      delays.push(ms);
    },
    logger: { warn: () => {}, error: () => {} },
    recordRun: async (_sb, payload) => {
      recordedPayloads.push(payload);
      return { recorded: true, run: { id: `run-${recordedPayloads.length}`, status: payload.status } };
    },
    executeAttempt: async ({ attempt }) => {
      calls += 1;
      if (attempt < 3) {
        throw new Error(`Transient HTTP 503 on attempt ${attempt}`);
      }
      return {
        extracted: 40,
        audited: 38,
        upserted: 12,
        skipped: 26,
        failed: 0,
        reviewFlagged: 2,
      };
    },
  });

  assert.equal(calls, 3);
  assert.equal(outcome.ok, true);
  assert.equal(outcome.status, 'SUCCESS');
  assert.equal(outcome.attemptsUsed, 3);
  assert.deepEqual(delays, [250, 500]);

  assert.equal(recordedPayloads.length, 3);
  assert.equal(recordedPayloads[0].status, 'RETRYING');
  assert.equal(recordedPayloads[0].parentRunId, null);
  assert.equal(recordedPayloads[1].status, 'RETRYING');
  assert.equal(recordedPayloads[1].parentRunId, 'run-1');
  assert.equal(recordedPayloads[2].status, 'SUCCESS');
  assert.equal(recordedPayloads[2].parentRunId, 'run-1');
  assert.equal(recordedPayloads[2].reviewFlaggedCount, 2);
});

test('runSyncWithRetry preserves partialMetrics when retries are exhausted and logs final FAILED', async () => {
  const recordedPayloads = [];
  const delays = [];

  const outcome = await runSyncWithRetry({
    triggerSource: 'scheduled_cron',
    maxAttempts: 3,
    baseBackoffMs: 100,
    sleep: async (ms) => {
      delays.push(ms);
    },
    logger: { warn: () => {}, error: () => {} },
    recordRun: async (_sb, payload) => {
      recordedPayloads.push(payload);
      return { recorded: true, run: { id: `fail-${recordedPayloads.length}`, status: payload.status } };
    },
    executeAttempt: async () => {
      const err = new Error('DB write rejected');
      err.partialMetrics = {
        recordsProcessed: 18,
        recordsUpserted: 4,
        recordsSkipped: 2,
        recordsFailed: 12,
        reviewFlaggedCount: 1,
        sourceBreakdown: { FINTABLES: { extracted: 18, upserted: 4, skipped: 2, failed: 12 } },
      };
      throw err;
    },
  });

  assert.equal(outcome.ok, false);
  assert.equal(outcome.status, 'FAILED');
  assert.equal(outcome.attemptsUsed, 3);
  assert.deepEqual(delays, [100, 200]);

  assert.equal(recordedPayloads.length, 3);
  assert.equal(recordedPayloads[0].status, 'RETRYING');
  assert.equal(recordedPayloads[1].status, 'RETRYING');
  assert.equal(recordedPayloads[2].status, 'FAILED');
  assert.equal(recordedPayloads[2].recordsProcessed, 18);
  assert.equal(recordedPayloads[2].recordsUpserted, 4);
  assert.equal(recordedPayloads[2].recordsSkipped, 2);
  assert.equal(recordedPayloads[2].recordsFailed, 12);
  assert.equal(recordedPayloads[2].reviewFlaggedCount, 1);
  assert.equal(recordedPayloads[2].parentRunId, 'fail-1');
});

test('runSyncWithRetry enforces per-attempt timeout guard', async () => {
  const recordedPayloads = [];
  let attemptCount = 0;

  const outcome = await runSyncWithRetry({
    triggerSource: 'timeout_test',
    maxAttempts: 2,
    baseBackoffMs: 1,
    attemptTimeoutMs: 25,
    logger: { warn: () => {}, error: () => {} },
    recordRun: async (_sb, payload) => {
      recordedPayloads.push(payload);
      return { recorded: true, run: { id: `to-${recordedPayloads.length}`, status: payload.status } };
    },
    executeAttempt: async () => {
      attemptCount += 1;
      if (attemptCount === 1) {
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
      return { auditedCount: 5, upsertedCount: 5, errors: [] };
    },
  });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.attemptsUsed, 2);
  assert.equal(recordedPayloads[0].status, 'RETRYING');
  assert.match(recordedPayloads[0].errorSummary, /timed out/i);
  assert.equal(recordedPayloads[1].status, 'SUCCESS');
});
