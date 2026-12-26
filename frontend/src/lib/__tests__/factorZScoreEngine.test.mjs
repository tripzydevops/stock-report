import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcWinsorizedZScores,
  scoreFactorsPerMarket,
} from '../factorZScoreEngine.ts';

test('calcWinsorizedZScores prevents a single extreme outlier from distorting normal scores', () => {
  // 19 normal stocks between 0.01 and 0.19, plus 1 extreme +500% outlier (5.0)
  const values = [
    0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.09, 0.10,
    0.11, 0.12, 0.13, 0.14, 0.15, 0.16, 0.17, 0.18, 0.19, 5.0,
  ];
  const z = calcWinsorizedZScores(values);

  // Without winsorization, 0.19 would have a negative z-score (~ -0.15) because mean is dragged to 0.34.
  // With 5%–95% winsorization, 0.19 stays strongly positive (> +1.0)!
  assert.ok(z[18] > 1.0, `Expected 0.19 to have z > 1.0, got ${z[18]}`);
  assert.ok(z[0] < -1.0, `Expected 0.01 to have z < -1.0, got ${z[0]}`);
});

test('scoreFactorsPerMarket scores BIST and US separately and filters thin/short-history stocks', () => {
  const base = {
    as_of_date: '2026-12-25',
    history_bars: 60,
    vol_surge: 1.1,
    bb_z_score: 0.5,
    rsi: 55,
    realized_vol: 0.25,
  };

  const rows = scoreFactorsPerMarket([
    // High-inflation nominal TRY returns in BIST
    { ...base, symbol: 'BIST_A', market: 'BIST', median_turnover_20d: 80_000_000, ret_1m: 0.40, ret_3m: 0.90, trend_quality: 1.6 },
    { ...base, symbol: 'BIST_B', market: 'BIST', median_turnover_20d: 80_000_000, ret_1m: 0.30, ret_3m: 0.70, trend_quality: 1.2 },
    { ...base, symbol: 'BIST_C', market: 'BIST', median_turnover_20d: 80_000_000, ret_1m: 0.20, ret_3m: 0.50, trend_quality: 0.8 },
    // Lower nominal USD returns in US (would be crushed if pooled with BIST!)
    { ...base, symbol: 'US_A', market: 'US', median_turnover_20d: 20_000_000, ret_1m: 0.12, ret_3m: 0.25, trend_quality: 0.9 },
    { ...base, symbol: 'US_B', market: 'US', median_turnover_20d: 20_000_000, ret_1m: 0.06, ret_3m: 0.12, trend_quality: 0.4 },
    { ...base, symbol: 'US_C', market: 'US', median_turnover_20d: 20_000_000, ret_1m: 0.01, ret_3m: 0.02, trend_quality: 0.1 },
    // Thin liquidity BIST stock -> excluded
    { ...base, symbol: 'THIN_BIST', market: 'BIST', median_turnover_20d: 500_000, ret_1m: 0.99, ret_3m: 1.50, trend_quality: 3.0 },
    // Short history US stock (< 20 bars) -> excluded
    { ...base, symbol: 'IPO_US', market: 'US', history_bars: 5, median_turnover_20d: 50_000_000, ret_1m: 0.80, ret_3m: 0.80, trend_quality: 2.0 },
  ]);

  assert.equal(rows.length, 6);
  assert.equal(rows.some((r) => r.symbol === 'THIN_BIST' || r.symbol === 'IPO_US'), false);

  const usTop = rows.find((r) => r.symbol === 'US_A');
  const bistTop = rows.find((r) => r.symbol === 'BIST_A');
  assert.ok(usTop && bistTop);
  assert.equal(usTop.percentile_rank, 100);
  assert.equal(bistTop.percentile_rank, 100);
  assert.ok(usTop.composite_z > 0.5, `US leader should have positive Z within US, got ${usTop.composite_z}`);
});
