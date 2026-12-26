export interface RawFactorInput {
  symbol: string;
  market: 'BIST' | 'US';
  as_of_date: string;
  history_bars: number;
  median_turnover_20d?: number | null;
  ret_1m: number;
  ret_3m: number;
  vol_surge: number;
  trend_quality: number;
  bb_z_score: number;
  rsi: number;
  realized_vol: number;
}

export interface ScoredFactorRow {
  symbol: string;
  market: 'BIST' | 'US';
  as_of_date: string;
  percentile_rank: number;
  composite_z: number;
  ret_1m_pct: number;
  ret_3m_pct: number;
  vol_surge: number;
  realized_vol_pct: number;
  bb_z_score: number;
  rsi: number;
  factor_tier: string;
}

export const DEFAULT_MIN_HISTORY_BARS = 20;
export const DEFAULT_BIST_MIN_TURNOVER_TRY = 10_000_000;
export const DEFAULT_US_MIN_TURNOVER_USD = 1_000_000;

/**
 * Winsorizes a numeric array to [lowerPct, upperPct] quantiles so a single
 * extreme outlier cannot distort the cross-sectional mean and standard deviation.
 */
export function winsorize(
  values: readonly number[],
  lowerPct: number = 0.05,
  upperPct: number = 0.95
): number[] {
  if (values.length < 5) return [...values];
  const sorted = [...values].sort((a, b) => a - b);
  const loIdx = Math.ceil((sorted.length - 1) * lowerPct);
  const hiIdx = Math.floor((sorted.length - 1) * upperPct);
  const lo = sorted[loIdx];
  const hi = sorted[hiIdx];
  return values.map((v) => Math.max(lo, Math.min(hi, v)));
}

export function calcWinsorizedZScores(values: readonly number[]): number[] {
  if (values.length === 0) return [];
  const w = winsorize(values, 0.05, 0.95);
  const mean = w.reduce((a, b) => a + b, 0) / w.length;
  const variance =
    w.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / Math.max(1, w.length - 1);
  const std = Math.sqrt(variance);
  if (std <= 1e-12) return w.map(() => 0);
  return w.map((v) => {
    const z = (v - mean) / std;
    return Math.max(-4, Math.min(4, z));
  });
}

function scoreSingleMarket(items: RawFactorInput[]): ScoredFactorRow[] {
  if (items.length === 0) return [];

  const z1m = calcWinsorizedZScores(items.map((m) => m.ret_1m));
  const z3m = calcWinsorizedZScores(items.map((m) => m.ret_3m));
  const zVol = calcWinsorizedZScores(items.map((m) => m.vol_surge));
  const zTrend = calcWinsorizedZScores(items.map((m) => m.trend_quality));

  const scored = items.map((m, idx) => {
    const composite_z =
      0.35 * z1m[idx] +
      0.25 * z3m[idx] +
      0.2 * zTrend[idx] +
      0.2 * zVol[idx];

    let factor_tier = 'Neutral';
    if (composite_z >= 1.5) factor_tier = 'Strongest Momentum (Z ≥ +1.5σ)';
    else if (composite_z >= 0.5) factor_tier = 'Above Average';
    else if (composite_z <= -1.5) factor_tier = 'Weakest Momentum (Z ≤ -1.5σ)';
    else if (composite_z <= -0.5) factor_tier = 'Below Average';

    return {
      symbol: m.symbol,
      market: m.market,
      as_of_date: m.as_of_date,
      percentile_rank: 50,
      composite_z: Math.round(composite_z * 100) / 100,
      ret_1m_pct: Math.round(m.ret_1m * 10000) / 100,
      ret_3m_pct: Math.round(m.ret_3m * 10000) / 100,
      vol_surge: Math.round(m.vol_surge * 100) / 100,
      realized_vol_pct: Math.round(m.realized_vol * 10000) / 100,
      bb_z_score: Math.round(m.bb_z_score * 100) / 100,
      rsi: Math.round(m.rsi * 10) / 10,
      factor_tier,
    };
  });

  scored.sort((a, b) => b.composite_z - a.composite_z || a.symbol.localeCompare(b.symbol));
  const n = scored.length;
  scored.forEach((row, idx) => {
    row.percentile_rank = n > 1 ? Math.round(((n - 1 - idx) / (n - 1)) * 1000) / 10 : 100;
  });

  return scored;
}

/**
 * Scores BIST and US assets strictly within their own market universe,
 * applying minimum history, optional liquidity floors, and winsorized Z-scores.
 */
export function scoreFactorsPerMarket(
  rawItems: readonly RawFactorInput[],
  options?: {
    minHistoryBars?: number;
    bistMinTurnover?: number;
    usMinTurnover?: number;
  }
): ScoredFactorRow[] {
  const minBars = options?.minHistoryBars ?? DEFAULT_MIN_HISTORY_BARS;
  const bistFloor = options?.bistMinTurnover ?? DEFAULT_BIST_MIN_TURNOVER_TRY;
  const usFloor = options?.usMinTurnover ?? DEFAULT_US_MIN_TURNOVER_USD;

  const eligible = rawItems.filter((item) => {
    if (!item || item.history_bars < minBars) return false;
    if (item.median_turnover_20d !== undefined && item.median_turnover_20d !== null) {
      const floor = item.market === 'BIST' ? bistFloor : usFloor;
      if (item.median_turnover_20d < floor) return false;
    }
    return true;
  });

  const bist = eligible.filter((i) => i.market === 'BIST');
  const us = eligible.filter((i) => i.market === 'US');

  const combined = [...scoreSingleMarket(bist), ...scoreSingleMarket(us)];
  combined.sort((a, b) => b.composite_z - a.composite_z || a.symbol.localeCompare(b.symbol));
  return combined;
}
