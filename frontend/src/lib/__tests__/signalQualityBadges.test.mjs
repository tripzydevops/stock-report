import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBistFundamentalBadge,
  computeLiquidityBadge,
  computeUsFundamentalBadge,
} from '../signalQualityBadges.ts';

test('computeLiquidityBadge flags INVES.IS as thin, TAVHL.IS as normal, and zero/missing volume as no_data', () => {
  // INVES.IS fixture: ~₺680 * 25,000 shares ≈ ₺17M median daily turnover (< ₺25M cutoff)
  const invesBars = Array.from({ length: 20 }, () => ({ close: 680, volume: 25000 }));
  const invesBadge = computeLiquidityBadge(invesBars, 'BIST', 25_000_000);
  assert.equal(invesBadge.status, 'thin');
  assert.equal(invesBadge.labelEn, 'Thin volume');
  assert.match(invesBadge.tooltipEn, /₺17\.0M/);

  // TAVHL.IS fixture: ~₺285 * 1,800,000 shares ≈ ₺513M median daily turnover (normal)
  const tavhlBars = Array.from({ length: 20 }, () => ({ close: 285, volume: 1_800_000 }));
  const tavhlBadge = computeLiquidityBadge(tavhlBars, 'BIST', 25_000_000);
  assert.equal(tavhlBadge.status, 'normal');
  assert.equal(tavhlBadge.labelEn, null);

  // Missing / zero volume -> no_data, never thin
  const zeroBars = Array.from({ length: 20 }, () => ({ close: 100, volume: 0 }));
  const zeroBadge = computeLiquidityBadge(zeroBars, 'US');
  assert.equal(zeroBadge.status, 'no_data');
  assert.equal(zeroBadge.labelEn, null);
});

test('computeUsFundamentalBadge and computeBistFundamentalBadge handle positive, caution, and neutral no_data', () => {
  const usGood = computeUsFundamentalBadge({
    fcf_positive_years_5y: 5,
    fcf_reported_years_5y: 5,
    pe_median_5y: 27.31,
    current_pe: 22.0,
    latest_period_end: '2025-12-31',
  });
  assert.equal(usGood.status, 'positive');
  assert.match(usGood.labelEn, /Positive FCF 5\/5/);
  assert.match(usGood.labelEn, /P\/E below 5Y median/);
  assert.match(usGood.tooltipEn, /2025-12-31/);

  const bistMissing = computeBistFundamentalBadge(null);
  assert.equal(bistMissing.status, 'no_data');
  assert.equal(bistMissing.labelTr, 'Temel Veri Yok');

  const bistProfit = computeBistFundamentalBadge({
    accounting_basis: 'XI_29',
    fiscal_period: 'FY2025',
    period_end: '2025-12-31',
    net_income: 5_000_000_000,
    roe_pct: 24.3,
  });
  assert.equal(bistProfit.status, 'positive');
  assert.match(bistProfit.labelEn, /Net Income \+ · ROE 24%/);
  assert.match(bistProfit.tooltipEn, /XI_29 \(FY2025\)/);
});
