import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStatementRows } from '../financialTrendsHelpers.ts';
import { buildValuationBands } from '../valuationBandsMath.ts';

function makeUsStatements() {
  return normalizeStatementRows([
    { period_type: 'quarterly', period_end: '2024-03-31', fiscal_period: '2024-Q1', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2024-05-01', revenue: 100, eps: 0.5, shares_outstanding: 100 },
    { period_type: 'quarterly', period_end: '2024-06-30', fiscal_period: '2024-Q2', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2024-08-01', revenue: 100, eps: 0.5, shares_outstanding: 100 },
    { period_type: 'quarterly', period_end: '2024-09-30', fiscal_period: '2024-Q3', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2024-11-01', revenue: 100, eps: 0.5, shares_outstanding: 100 },
    { period_type: 'quarterly', period_end: '2024-12-31', fiscal_period: '2024-Q4', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', derived: true, first_filed_at: '2025-02-20', revenue: 100, eps: null, shares_outstanding: 100 },
    { period_type: 'annual', period_end: '2024-12-31', fiscal_period: 'FY2024', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2025-02-20', revenue: 400, eps: 2.0, shares_outstanding: 100 },
    { period_type: 'quarterly', period_end: '2025-03-31', fiscal_period: '2025-Q1', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2025-05-01', revenue: 120, eps: 0.75, shares_outstanding: 100 },
  ]);
}

test('rejects non-US (XI_29 / UFRS) bases cleanly', () => {
  const bist = normalizeStatementRows([
    { period_type: 'annual', period_end: '2025-12-31', fiscal_period: 'FY2025', source: 'isyatirim', accounting_basis: 'XI_29', currency: 'TRY', revenue: 1000 },
  ]);
  const res = buildValuationBands([{ date: '2026-01-01', close: 100 }], bist);
  assert.equal(res.available, false);
  assert.equal(res.reason, 'non_us_basis');
});

test('enforces strict point-in-time first_filed_at gating and computes percentiles', () => {
  const stmts = makeUsStatements();
  const bars = [
    { date: '2025-02-19', close: 40 }, // before FY2024 first_filed_at (2025-02-20) -> excluded
    { date: '2025-02-20', close: 40 }, // TTM EPS = 2.0 -> P/E = 20.0, TTM Rev/sh = 4.0 -> P/S = 10.0
    { date: '2025-04-30', close: 50 }, // still FY2024 (before 2025-05-01) -> P/E = 25.0
    { date: '2025-05-01', close: 45 }, // 2025-Q1 filed: TTM EPS = 2.25 -> P/E = 20.0
    { date: '2025-06-01', close: 67.5 }, // P/E = 30.0
  ];

  const res = buildValuationBands(bars, stmts, { sampleStep: 1 });
  assert.equal(res.available, true);
  assert.ok(res.pe);
  assert.equal(res.pe.points.length, 4); // 2025-02-19 excluded!
  assert.deepEqual(
    res.pe.points.map((p) => p.value),
    [20, 25, 20, 30]
  );
  assert.equal(res.pe.median, 22.5);
  assert.equal(res.pe.current, 30);
  assert.equal(res.pe.currentPercentile, 100);
});

test('handles negative EPS as null gap and clips extreme near-zero EPS multiples', () => {
  const stmts = normalizeStatementRows([
    { period_type: 'quarterly', period_end: '2024-03-31', fiscal_period: '2024-Q1', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2024-05-01', eps: -1.0 },
    { period_type: 'quarterly', period_end: '2024-06-30', fiscal_period: '2024-Q2', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2024-08-01', eps: -1.0 },
    { period_type: 'quarterly', period_end: '2024-09-30', fiscal_period: '2024-Q3', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2024-11-01', eps: -1.0 },
    { period_type: 'quarterly', period_end: '2024-12-31', fiscal_period: '2024-Q4', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2025-02-20', eps: -1.0 },
    { period_type: 'quarterly', period_end: '2025-03-31', fiscal_period: '2025-Q1', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2025-05-01', eps: 3.1 }, // TTM = +0.1 -> P/E = 400x
  ]);
  const bars = [
    { date: '2025-03-01', close: 40 }, // TTM = -4.0 -> null
    { date: '2025-05-02', close: 40 }, // TTM = +0.1 -> raw 400, clipped 150
    { date: '2025-06-01', close: 20 }, // TTM = +0.1 -> raw 200, clipped 150
  ];
  const res = buildValuationBands(bars, stmts, { sampleStep: 1 });
  assert.equal(res.available, true);
  assert.ok(res.pe);
  assert.equal(res.pe.points[0].value, null);
  assert.equal(res.pe.points[1].clipped, true);
  assert.equal(res.pe.points[1].value, 150);
  assert.ok(Math.abs((res.pe.points[1].rawValue ?? 0) - 400) < 1e-6);
});

test('applies query-time split factor when shares_outstanding quadruples', () => {
  const stmts = normalizeStatementRows([
    { period_type: 'quarterly', period_end: '2019-03-31', fiscal_period: '2019-Q1', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2019-05-01', eps: 2.0, shares_outstanding: 100 },
    { period_type: 'quarterly', period_end: '2019-06-30', fiscal_period: '2019-Q2', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2019-08-01', eps: 2.0, shares_outstanding: 100 },
    { period_type: 'quarterly', period_end: '2019-09-30', fiscal_period: '2019-Q3', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2019-11-01', eps: 2.0, shares_outstanding: 100 },
    { period_type: 'quarterly', period_end: '2019-12-31', fiscal_period: '2019-Q4', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2020-02-20', eps: 2.0, shares_outstanding: 100 },
    // Post 4-for-1 split in 2020: shares = 400
    { period_type: 'quarterly', period_end: '2021-03-31', fiscal_period: '2021-Q1', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2021-05-01', eps: 0.5, shares_outstanding: 400 },
  ]);
  const bars = [
    { date: '2020-03-01', close: 40 }, // split-adjusted price 40 / (8.0 / 4) = 20.0x
    { date: '2020-04-01', close: 50 }, // 50 / 2.0 = 25.0x
  ];
  const res = buildValuationBands(bars, stmts, { sampleStep: 1 });
  assert.equal(res.available, true);
  assert.ok(res.pe);
  assert.deepEqual(res.pe.points.map((p) => p.value), [20, 25]);
});

test('ignores non-split share issuances like 2.3x acquisition dilution', () => {
  const stmts = normalizeStatementRows([
    { period_type: 'quarterly', period_end: '2024-03-31', fiscal_period: '2024-Q1', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2024-05-01', eps: 1.0, shares_outstanding: 100 },
    { period_type: 'quarterly', period_end: '2024-06-30', fiscal_period: '2024-Q2', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2024-08-01', eps: 1.0, shares_outstanding: 100 },
    { period_type: 'quarterly', period_end: '2024-09-30', fiscal_period: '2024-Q3', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2024-11-01', eps: 1.0, shares_outstanding: 100 },
    { period_type: 'quarterly', period_end: '2024-12-31', fiscal_period: '2024-Q4', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2025-02-20', eps: 1.0, shares_outstanding: 100 },
    // 2.3x share issuance (acquisition, NOT a clean split ratio) -> must NOT divide EPS
    { period_type: 'quarterly', period_end: '2025-03-31', fiscal_period: '2025-Q1', source: 'sec_edgar', accounting_basis: 'US_GAAP', currency: 'USD', first_filed_at: '2025-05-01', eps: 1.0, shares_outstanding: 230 },
  ]);
  const bars = [
    { date: '2025-03-01', close: 80 }, // 80 / 4.0 = 20.0x (NOT divided by 2.5!)
    { date: '2025-04-01', close: 100 }, // 100 / 4.0 = 25.0x
  ];
  const res = buildValuationBands(bars, stmts, { sampleStep: 1 });
  assert.equal(res.available, true);
  assert.ok(res.pe);
  assert.deepEqual(res.pe.points.map((p) => p.value), [20, 25]);
});
