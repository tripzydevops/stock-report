import test from 'node:test';
import assert from 'node:assert/strict';

import {
  detectChallengePage,
  classifySourceOutcome,
  getIndividualSourceHealth,
  evaluateMultiSourceRun,
  evaluateSourceHealthFromRuns,
} from '../dividendSourceResilience.mjs';
import { evaluateDividendSyncHealth } from '../dividendMonitor.mjs';
import { runMultiSourceSmokeGuard } from '../../../scripts/smoke_live_scraper.mjs';
import { runNonProductionSourceProbe } from '../../../scripts/probe_dividend_sources.mjs';

test('detectChallengePage and classifySourceOutcome separate WAF challenges from HTTP 200 parser regressions', () => {
  const cfUrl = detectChallengePage({
    status: 403,
    url: 'https://fintables.com/sermaye-artirimlari/temettuler?__cf_chl_rt_tk=abc123',
    htmlSnippet: '<html><title>Just a moment...</title></html>',
  });
  assert.equal(cfUrl.challenged, true);
  assert.equal(
    classifySourceOutcome({ httpStatus: 403, challenged: cfUrl.challenged, parsedCount: 0 }),
    'CHALLENGED'
  );

  const okNoRows = detectChallengePage({
    status: 200,
    url: 'https://fintables.com/sermaye-artirimlari/temettuler',
    htmlSnippet: '<html><body><div>Protected by Cloudflare</div><table></table></body></html>',
  });
  assert.equal(okNoRows.challenged, false);
  assert.equal(
    classifySourceOutcome({ httpStatus: 200, challenged: okNoRows.challenged, parsedCount: 0 }),
    'PARSER_REGRESSION'
  );

  assert.equal(
    classifySourceOutcome({ httpStatus: 200, challenged: false, parsedCount: 46 }),
    'SUCCESS'
  );
});

test('runMultiSourceSmokeGuard passes when primary Fintables succeeds', async () => {
  const result = await runMultiSourceSmokeGuard({
    fetchFintables: async () => ({
      records: [
        {
          symbol: 'FROTO',
          exDate: '2026-11-26',
          payDate: '2026-11-30',
          hasDeclaredPayDate: true,
          grossDps: 3.61,
          netDps: 3.07,
          hasDeclaredNet: true,
          source: 'FINTABLES_DIVIDEND_CALENDAR',
        },
      ],
      telemetry: {
        source: 'fintables',
        httpStatus: 200,
        challenged: false,
        parsedCount: 1,
        outcome: 'SUCCESS',
        fallbackUsed: false,
      },
    }),
    fetchTemettuHisseleri: async () => ({
      records: [],
      telemetry: {
        source: 'temettuhisseleri',
        httpStatus: 200,
        challenged: false,
        parsedCount: 0,
        outcome: 'PARSER_REGRESSION',
        fallbackUsed: false,
      },
    }),
  });

  assert.equal(result.passed, true);
  assert.equal(result.verdict, 'PASS');
  assert.equal(result.evaluation.sourceHealth, 'HEALTHY');
  assert.equal(result.summary.upserted, 1);
  assert.equal(result.summary.failed, 0);
});

test('runMultiSourceSmokeGuard passes with warning when Fintables returns 403 challenge and TemettuHisseleri succeeds', async () => {
  const result = await runMultiSourceSmokeGuard({
    fetchFintables: async () => ({
      records: [],
      telemetry: {
        source: 'fintables',
        httpStatus: 403,
        challenged: true,
        challengeReason: 'url_marker:__cf_chl_rt_tk',
        parsedCount: 0,
        outcome: 'CHALLENGED',
        fallbackUsed: false,
      },
    }),
    fetchTemettuHisseleri: async () => ({
      records: [
        {
          symbol: 'TCELL',
          exDate: '2026-12-09',
          payDate: '2026-12-11',
          hasDeclaredPayDate: false,
          grossDps: null,
          netDps: 3.4,
          hasDeclaredNet: true,
          source: 'TEMETTUHISSELERI_DIVIDEND_CALENDAR',
        },
      ],
      telemetry: {
        source: 'temettuhisseleri',
        httpStatus: 200,
        challenged: false,
        parsedCount: 1,
        outcome: 'SUCCESS',
        fallbackUsed: true,
      },
    }),
  });

  assert.equal(result.passed, true);
  assert.equal(result.verdict, 'PASS_WITH_WARNING');
  assert.equal(result.evaluation.sourceHealth, 'DEGRADED');
  assert.equal(result.evaluation.usedFallback, true);
  assert.match(result.evaluation.warning, /fintables/i);
  assert.equal(result.summary.upserted, 1);
});

test('runMultiSourceSmokeGuard passes with warning when Fintables & TemettuHisseleri fail and IsYatirim succeeds', async () => {
  const result = await runMultiSourceSmokeGuard({
    fetchFintables: async () => ({
      records: [],
      telemetry: { source: 'fintables', httpStatus: 403, challenged: true, parsedCount: 0, outcome: 'CHALLENGED', fallbackUsed: false },
    }),
    fetchTemettuHisseleri: async () => ({
      records: [],
      telemetry: { source: 'temettuhisseleri', httpStatus: 503, challenged: false, parsedCount: 0, outcome: 'ERROR', fallbackUsed: true },
    }),
    fetchIsYatirim: async () => ({
      records: [
        {
          symbol: 'TUPRS',
          exDate: '2026-12-10',
          payDate: '2026-12-14',
          hasDeclaredPayDate: false,
          grossDps: 8.5,
          netDps: null,
          hasDeclaredNet: false,
          source: 'ISYATIRIM_CORPORATE_ACTIONS',
        },
      ],
      telemetry: { source: 'isyatirim', httpStatus: 200, challenged: false, parsedCount: 1, outcome: 'SUCCESS', fallbackUsed: true },
    }),
  });

  assert.equal(result.passed, true);
  assert.equal(result.verdict, 'PASS_WITH_WARNING');
  assert.equal(result.evaluation.sourceHealth, 'DEGRADED');
  assert.deepEqual(result.evaluation.succeededSources, ['isyatirim']);
  assert.equal(result.summary.upserted, 1);
});

test('runMultiSourceSmokeGuard fails when all sources fail or return challenges', async () => {
  const result = await runMultiSourceSmokeGuard({
    fetchFintables: async () => ({
      records: [],
      telemetry: { source: 'fintables', httpStatus: 403, challenged: true, parsedCount: 0, outcome: 'CHALLENGED', fallbackUsed: false },
    }),
    fetchTemettuHisseleri: async () => ({
      records: [],
      telemetry: { source: 'temettuhisseleri', httpStatus: 429, challenged: true, parsedCount: 0, outcome: 'CHALLENGED', fallbackUsed: true },
    }),
    fetchIsYatirim: async () => ({
      records: [],
      telemetry: { source: 'isyatirim', httpStatus: 500, challenged: false, parsedCount: 0, outcome: 'ERROR', fallbackUsed: true },
    }),
  });

  assert.equal(result.passed, false);
  assert.equal(result.verdict, 'FAIL');
  assert.equal(result.evaluation.sourceHealth, 'BLOCKED');
});

test('runNonProductionSourceProbe flags parser regressions as failure even if fallback succeeds', async () => {
  const probe = await runNonProductionSourceProbe({
    fetchFintables: async () => ({
      records: [],
      telemetry: { source: 'fintables', httpStatus: 200, challenged: false, parsedCount: 0, outcome: 'PARSER_REGRESSION', fallbackUsed: false },
    }),
    fetchTemettuHisseleri: async () => ({
      records: [{ symbol: 'TCELL' }],
      telemetry: { source: 'temettuhisseleri', httpStatus: 200, challenged: false, parsedCount: 1, outcome: 'SUCCESS', fallbackUsed: true },
    }),
    fetchIsYatirim: async () => ({
      records: [],
      telemetry: { source: 'isyatirim', httpStatus: 403, challenged: true, parsedCount: 0, outcome: 'CHALLENGED', fallbackUsed: true },
    }),
  });

  assert.equal(probe.hasParserRegression, true);
  assert.equal(probe.passed, false);
  assert.deepEqual(probe.evaluation.parserRegressionSources, ['fintables']);
});

test('evaluateDividendSyncHealth surfaces FINTABLES_REPEATEDLY_BLOCKED while keeping healthy fallback pipeline HEALTHY', () => {
  const now = Date.parse('2026-12-04T08:00:00Z');
  const makeFallbackRun = (idx, hoursAgo) => ({
    id: `run-${idx}`,
    status: 'SUCCESS',
    source_health: 'DEGRADED',
    source_telemetry: {
      fintables: { source: 'fintables', httpStatus: 403, challenged: true, challengeReason: 'url_marker:__cf_chl_rt_tk', parsedCount: 0, outcome: 'CHALLENGED', fallbackUsed: false },
      temettuhisseleri: { source: 'temettuhisseleri', httpStatus: 200, challenged: false, parsedCount: 220, outcome: 'SUCCESS', fallbackUsed: true },
    },
    finished_at: new Date(now - hoursAgo * 3_600_000).toISOString(),
  });

  const summary = evaluateDividendSyncHealth({
    runs: [makeFallbackRun(3, 1), makeFallbackRun(2, 13), makeFallbackRun(1, 25)],
    reviewCount: 0,
    nowMs: now,
  });

  assert.equal(summary.healthStatus, 'HEALTHY');
  assert.equal(summary.sourceHealth, 'DEGRADED');
  assert.equal(summary.perSourceHealth.fintables, 'BLOCKED');
  assert.equal(summary.perSourceHealth.temettuhisseleri, 'HEALTHY');
  assert.equal(getIndividualSourceHealth(summary.latestSourceTelemetry.fintables), 'BLOCKED');
  assert.equal(summary.fintablesConsecutiveBlocks, 3);
  assert.equal(summary.fintablesRepeatedlyBlocked, true);
  assert.ok(summary.alerts.some((a) => a.code === 'FINTABLES_REPEATEDLY_BLOCKED'));
});

test('evaluateSourceHealthFromRuns reports BLOCKED and ALL_SOURCES_BLOCKED when all sources fail', () => {
  const evalFail = evaluateMultiSourceRun({
    fintables: { source: 'fintables', httpStatus: 403, challenged: true, parsedCount: 0, outcome: 'CHALLENGED', fallbackUsed: false },
    temettuhisseleri: { source: 'temettuhisseleri', httpStatus: 502, challenged: false, parsedCount: 0, outcome: 'ERROR', fallbackUsed: true },
    isyatirim: { source: 'isyatirim', httpStatus: 403, challenged: true, parsedCount: 0, outcome: 'CHALLENGED', fallbackUsed: true },
  });
  assert.equal(evalFail.sourceHealth, 'BLOCKED');

  const sourceSummary = evaluateSourceHealthFromRuns([
    {
      id: 'fail-all',
      status: 'FAILED',
      source_health: 'BLOCKED',
      source_telemetry: evalFail.entries,
      finished_at: '2026-12-04T07:00:00Z',
    },
  ]);
  assert.equal(sourceSummary.sourceHealth, 'BLOCKED');
  assert.ok(sourceSummary.sourceAlerts.some((a) => a.code === 'ALL_SOURCES_BLOCKED'));
});
