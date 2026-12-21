import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toFiniteOrNull,
  normalizeStatementRows,
  selectTrendRows,
  hasAnyFiniteMetric,
  computeAnnualCagr,
  findYearBoundaryIndices,
} from '../financialTrendsHelpers.ts';

test('toFiniteOrNull and normalizeStatementRows parse numeric strings and keep null honest', () => {
  assert.equal(toFiniteOrNull('47941000000.0000'), 47941000000);
  assert.equal(toFiniteOrNull(0), 0);
  assert.equal(toFiniteOrNull(null), null);
  assert.equal(toFiniteOrNull(''), null);
  assert.equal(toFiniteOrNull(undefined), null);
  assert.equal(toFiniteOrNull('NaN'), null);

  const rows = normalizeStatementRows([
    {
      period_type: 'annual',
      period_end: '2025-12-31',
      fiscal_period: 'FY2025',
      source: 'sec_edgar',
      accounting_basis: 'US_GAAP',
      currency: 'usd',
      is_cumulative: false,
      derived: false,
      first_filed_at: '2026-02-20',
      filed_at: '2026-10-28',
      revenue: '47941000000.0000',
      net_income: '13107000000.0000',
      free_cash_flow: null,
      total_debt: '42119000000.0000',
      roe_pct: '40.7442',
    },
    {
      period_type: 'annual',
      period_end: '2024-12-31',
      fiscal_period: 'FY2024',
      source: 'sec_edgar',
      accounting_basis: 'US_GAAP',
      currency: 'USD',
      is_cumulative: false,
      derived: false,
      revenue: 47061000000,
    },
  ]);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].fiscal_period, 'FY2024');
  assert.equal(rows[1].currency, 'USD');
  assert.equal(rows[1].revenue, 47941000000);
  assert.equal(rows[1].free_cash_flow, null);
  assert.equal(rows[1].roe_pct, 40.7442);
});

test('selectTrendRows filters period_type, prefers primary source, and exposes basis flags', () => {
  const rows = normalizeStatementRows([
    {
      period_type: 'quarterly',
      period_end: '2025-09-30',
      fiscal_period: '2025-9M',
      source: 'yfinance',
      accounting_basis: 'XI_29',
      currency: 'TRY',
      is_cumulative: false,
      derived: false,
      revenue: 999,
    },
    {
      period_type: 'quarterly',
      period_end: '2025-09-30',
      fiscal_period: '2025-9M',
      source: 'isyatirim',
      accounting_basis: 'XI_29',
      currency: 'TRY',
      is_cumulative: true,
      derived: false,
      revenue: 117890283000,
    },
    {
      period_type: 'annual',
      period_end: '2025-12-31',
      fiscal_period: 'FY2025',
      source: 'isyatirim',
      accounting_basis: 'XI_29',
      currency: 'TRY',
      is_cumulative: false,
      derived: false,
      revenue: 224324124596,
    },
  ]);

  const q = selectTrendRows(rows, 'quarterly');
  assert.equal(q.rows.length, 1);
  assert.equal(q.rows[0].source, 'isyatirim');
  assert.equal(q.accountingBasis, 'XI_29');
  assert.equal(q.currency, 'TRY');
  assert.equal(q.hasCumulative, true);
  assert.equal(q.hasDerived, false);

  const a = selectTrendRows(rows, 'annual');
  assert.equal(a.rows.length, 1);
  assert.equal(a.hasCumulative, false);
});

test('hasAnyFiniteMetric detects UFRS bank nulls honestly', () => {
  const bankRows = normalizeStatementRows([
    {
      period_type: 'annual',
      period_end: '2025-12-31',
      fiscal_period: 'FY2025',
      source: 'isyatirim',
      accounting_basis: 'UFRS',
      currency: 'TRY',
      revenue: null,
      total_debt: null,
      net_income: 110604633000,
    },
  ]);

  assert.equal(hasAnyFiniteMetric(bankRows, 'revenue'), false);
  assert.equal(hasAnyFiniteMetric(bankRows, 'total_debt'), false);
  assert.equal(hasAnyFiniteMetric(bankRows, 'net_income'), true);
});

test('computeAnnualCagr computes US GAAP CAGR and guards against XI_29 and non-positive values', () => {
  const usRows = normalizeStatementRows([
    {
      period_type: 'annual',
      period_end: '2020-12-31',
      fiscal_period: 'FY2020',
      source: 'sec_edgar',
      accounting_basis: 'US_GAAP',
      currency: 'USD',
      revenue: 100,
      net_income: -10,
    },
    {
      period_type: 'annual',
      period_end: '2025-12-31',
      fiscal_period: 'FY2025',
      source: 'sec_edgar',
      accounting_basis: 'US_GAAP',
      currency: 'USD',
      revenue: 161.051,
      net_income: 50,
    },
  ]);

  const revCagr = computeAnnualCagr(usRows, 'revenue');
  assert.ok(revCagr);
  assert.equal(revCagr.years, 5);
  assert.ok(Math.abs(revCagr.cagrPct - 10) < 0.05);
  // Negative start value -> null
  assert.equal(computeAnnualCagr(usRows, 'net_income'), null);

  // TMS 29 XI_29 -> null (no nominal TRY CAGR across inflation-restated years)
  const bistRows = normalizeStatementRows([
    {
      period_type: 'annual',
      period_end: '2020-12-31',
      fiscal_period: 'FY2020',
      source: 'isyatirim',
      accounting_basis: 'XI_29',
      currency: 'TRY',
      revenue: 100,
    },
    {
      period_type: 'annual',
      period_end: '2025-12-31',
      fiscal_period: 'FY2025',
      source: 'isyatirim',
      accounting_basis: 'XI_29',
      currency: 'TRY',
      revenue: 1000,
    },
  ]);
  assert.equal(computeAnnualCagr(bistRows, 'revenue'), null);
});

test('findYearBoundaryIndices marks cumulative year rollovers accurately', () => {
  const rows = normalizeStatementRows([
    { period_type: 'quarterly', period_end: '2024-12-31', fiscal_period: '2024-12M', source: 'isyatirim', accounting_basis: 'XI_29', currency: 'TRY', is_cumulative: true },
    { period_type: 'quarterly', period_end: '2025-03-31', fiscal_period: '2025-3M', source: 'isyatirim', accounting_basis: 'XI_29', currency: 'TRY', is_cumulative: true },
    { period_type: 'quarterly', period_end: '2025-06-30', fiscal_period: '2025-6M', source: 'isyatirim', accounting_basis: 'XI_29', currency: 'TRY', is_cumulative: true },
    { period_type: 'quarterly', period_end: '2025-09-30', fiscal_period: '2025-9M', source: 'isyatirim', accounting_basis: 'XI_29', currency: 'TRY', is_cumulative: true },
    { period_type: 'quarterly', period_end: '2025-12-31', fiscal_period: '2025-12M', source: 'isyatirim', accounting_basis: 'XI_29', currency: 'TRY', is_cumulative: true },
    { period_type: 'quarterly', period_end: '2026-03-31', fiscal_period: '2026-3M', source: 'isyatirim', accounting_basis: 'XI_29', currency: 'TRY', is_cumulative: true },
  ]);

  assert.deepEqual(findYearBoundaryIndices(rows), [1, 5]);
});
