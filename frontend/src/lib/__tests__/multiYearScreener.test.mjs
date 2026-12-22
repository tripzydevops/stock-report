import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_MULTI_YEAR_FILTERS,
  hasActiveMultiYearFilters,
  matchesMultiYearFilters,
} from '../multiYearScreener.ts';

const SAMPLE_AAPL = {
  asset_id: 'aapl-1',
  symbol: 'AAPL',
  accounting_basis: 'US_GAAP',
  annual_years: 10,
  latest_period_end: '2026-09-26',
  rev_cagr_5y_pct: 11.4,
  fcf_reported_years_5y: 5,
  fcf_positive_years_5y: 5,
  roe_reported_years_5y: 5,
  avg_roe_5y_pct: 145.0,
  min_roe_5y_pct: 120.0,
};

test('passes all assets when no multi-year filter is active', () => {
  assert.equal(hasActiveMultiYearFilters(EMPTY_MULTI_YEAR_FILTERS), false);
  assert.equal(matchesMultiYearFilters(null, EMPTY_MULTI_YEAR_FILTERS, 'BIST'), true);
});

test('enforces US_GAAP basis and excludes BIST or missing-history symbols when active', () => {
  const f = { revCagr5yMin: 10, consistentPositiveFcf5y: true, avgRoe5yMin: 15 };
  assert.equal(matchesMultiYearFilters(SAMPLE_AAPL, f, 'US'), true);
  assert.equal(matchesMultiYearFilters(SAMPLE_AAPL, f, 'BIST'), false);
  assert.equal(matchesMultiYearFilters({ ...SAMPLE_AAPL, accounting_basis: 'XI_29' }, f, 'US'), false);
  assert.equal(matchesMultiYearFilters(null, f, 'US'), false);
});

test('requires full 5/5 positive FCF years and valid 5Y CAGR / ROE thresholds', () => {
  const fcfFilter = { ...EMPTY_MULTI_YEAR_FILTERS, consistentPositiveFcf5y: true };
  assert.equal(matchesMultiYearFilters({ ...SAMPLE_AAPL, fcf_positive_years_5y: 4 }, fcfFilter, 'US'), false);
  assert.equal(matchesMultiYearFilters({ ...SAMPLE_AAPL, fcf_reported_years_5y: 4, fcf_positive_years_5y: 4 }, fcfFilter, 'US'), false);

  const cagrFilter = { ...EMPTY_MULTI_YEAR_FILTERS, revCagr5yMin: 12 };
  assert.equal(matchesMultiYearFilters(SAMPLE_AAPL, cagrFilter, 'US'), false);
  assert.equal(matchesMultiYearFilters({ ...SAMPLE_AAPL, rev_cagr_5y_pct: null }, cagrFilter, 'US'), false);
});

test('evaluates P/E < 5Y Median strictly on positive current P/E and valid 5Y median', () => {
  const peFilter = { ...EMPTY_MULTI_YEAR_FILTERS, peBelow5yMedian: true };
  const withMed = { ...SAMPLE_AAPL, pe_valid_years_5y: 5, pe_median_5y: 28.0 };
  assert.equal(matchesMultiYearFilters(withMed, peFilter, 'US', 24.5), true);
  assert.equal(matchesMultiYearFilters(withMed, peFilter, 'US', 28.0), false);
  assert.equal(matchesMultiYearFilters(withMed, peFilter, 'US', -5.0), false);
  assert.equal(matchesMultiYearFilters(withMed, peFilter, 'US', null), false);
  assert.equal(matchesMultiYearFilters({ ...SAMPLE_AAPL, pe_median_5y: null }, peFilter, 'US', 20.0), false);
  assert.equal(matchesMultiYearFilters(withMed, peFilter, 'BIST', 20.0), false);
});
