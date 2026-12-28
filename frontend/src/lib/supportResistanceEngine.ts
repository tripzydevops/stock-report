/**
 * Deterministic Support & Resistance (S/R) Level Engine.
 *
 * Pure TypeScript, zero repainting:
 * - Detects confirmed fractal swing highs & lows using a symmetric window (default 5 bars left, 5 bars right).
 * - Clusters nearby pivots within tolerance = max(0.5 * ATR(14), 1.0% * currentPrice).
 * - Scores clusters by touch count, recency, and relative volume.
 * - Returns up to 2 Support levels (S1, S2 below current price) and 2 Resistance levels (R1, R2 above).
 * - Never invents levels when price is at a new high/low or history is too short.
 *
 * Note: Reference points derived from historical pivots — not price predictions or trade advice.
 */

export interface OhlcvBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number | null;
}

export interface SupportResistanceLevel {
  label: 'S1' | 'S2' | 'R1' | 'R2';
  type: 'SUPPORT' | 'RESISTANCE';
  price: number;
  distancePct: number; // negative for support, positive for resistance
  touches: number;
  lastTouchDate: string;
  score: number;
}

export interface SupportResistanceResult {
  asOfDate: string | null;
  currentPrice: number | null;
  barsEvaluated: number;
  atr14: number | null;
  tolerance: number | null;
  supports: SupportResistanceLevel[];
  resistances: SupportResistanceLevel[];
  insufficientHistory: boolean;
}

export const DEFAULT_SR_PIVOT_WINDOW = 5;
export const DEFAULT_SR_MIN_BARS = 30;
export const DEFAULT_SR_LOOKBACK_BARS = 252; // ~12 months of daily bars

export function computeAtr14(bars: readonly OhlcvBar[]): number | null {
  if (bars.length < 2) return null;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const h = bars[i].high;
    const l = bars[i].low;
    const prevC = bars[i - 1].close;
    const tr = Math.max(h - l, Math.abs(h - prevC), Math.abs(l - prevC));
    if (Number.isFinite(tr) && tr >= 0) trs.push(tr);
  }
  if (trs.length === 0) return null;
  const slice = trs.slice(-14);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

interface RawPivot {
  index: number;
  date: string;
  price: number;
  volume: number;
}

interface PivotCluster {
  prices: number[];
  indices: number[];
  dates: string[];
  volumes: number[];
  center: number;
}

export function computeSupportResistanceLevels(
  rawBars: readonly OhlcvBar[],
  options?: {
    pivotWindow?: number;
    minBars?: number;
    lookbackBars?: number;
    atrMultiplier?: number;
    minTolerancePct?: number;
  }
): SupportResistanceResult {
  const pivotWindow = options?.pivotWindow ?? DEFAULT_SR_PIVOT_WINDOW;
  const minBars = options?.minBars ?? DEFAULT_SR_MIN_BARS;
  const lookbackBars = options?.lookbackBars ?? DEFAULT_SR_LOOKBACK_BARS;
  const atrMultiplier = options?.atrMultiplier ?? 0.5;
  const minTolerancePct = options?.minTolerancePct ?? 0.01;

  // Normalize & sort ascending by date (deterministic regardless of input order)
  const cleanBars = [...(rawBars || [])]
    .filter(
      (b) =>
        b &&
        b.date &&
        Number.isFinite(b.high) &&
        Number.isFinite(b.low) &&
        Number.isFinite(b.close) &&
        b.close > 0 &&
        b.high >= b.low
    )
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-lookbackBars);

  if (cleanBars.length < minBars || cleanBars.length < pivotWindow * 2 + 1) {
    const last = cleanBars[cleanBars.length - 1] ?? null;
    return {
      asOfDate: last?.date ?? null,
      currentPrice: last?.close ?? null,
      barsEvaluated: cleanBars.length,
      atr14: computeAtr14(cleanBars),
      tolerance: null,
      supports: [],
      resistances: [],
      insufficientHistory: true,
    };
  }

  const lastBar = cleanBars[cleanBars.length - 1];
  const currentPrice = lastBar.close;
  const atr14 = computeAtr14(cleanBars) ?? 0;
  const tolerance = Math.max(atr14 * atrMultiplier, currentPrice * minTolerancePct);

  // Average volume for optional volume weighting
  const validVols = cleanBars.map((b) => Number(b.volume ?? 0)).filter((v) => Number.isFinite(v) && v > 0);
  const avgVol = validVols.length > 0 ? validVols.reduce((a, b) => a + b, 0) / validVols.length : 0;

  // 1. Confirmed fractal swing highs & lows (strictly requiring `pivotWindow` closed bars on BOTH sides)
  const pivots: RawPivot[] = [];
  for (let i = pivotWindow; i < cleanBars.length - pivotWindow; i++) {
    const curHigh = cleanBars[i].high;
    const curLow = cleanBars[i].low;
    let isSwingHigh = true;
    let isSwingLow = true;

    for (let k = i - pivotWindow; k <= i + pivotWindow; k++) {
      if (k === i) continue;
      if (cleanBars[k].high >= curHigh) isSwingHigh = false;
      if (cleanBars[k].low <= curLow) isSwingLow = false;
      if (!isSwingHigh && !isSwingLow) break;
    }

    if (isSwingHigh) {
      pivots.push({
        index: i,
        date: cleanBars[i].date,
        price: curHigh,
        volume: Number(cleanBars[i].volume ?? 0),
      });
    }
    if (isSwingLow) {
      pivots.push({
        index: i,
        date: cleanBars[i].date,
        price: curLow,
        volume: Number(cleanBars[i].volume ?? 0),
      });
    }
  }

  if (pivots.length === 0) {
    return {
      asOfDate: lastBar.date,
      currentPrice,
      barsEvaluated: cleanBars.length,
      atr14: Math.round(atr14 * 10000) / 10000,
      tolerance: Math.round(tolerance * 10000) / 10000,
      supports: [],
      resistances: [],
      insufficientHistory: false,
    };
  }

  // 2. Deterministic single-pass price clustering (sort pivots by price ASC, merge within `tolerance`)
  const sortedPivots = [...pivots].sort((a, b) => a.price - b.price || a.index - b.index);
  const clusters: PivotCluster[] = [];

  for (const p of sortedPivots) {
    const lastCluster = clusters[clusters.length - 1];
    if (lastCluster && Math.abs(p.price - lastCluster.center) <= tolerance) {
      lastCluster.prices.push(p.price);
      lastCluster.indices.push(p.index);
      lastCluster.dates.push(p.date);
      lastCluster.volumes.push(p.volume);
      lastCluster.center =
        lastCluster.prices.reduce((a, b) => a + b, 0) / lastCluster.prices.length;
    } else {
      clusters.push({
        prices: [p.price],
        indices: [p.index],
        dates: [p.date],
        volumes: [p.volume],
        center: p.price,
      });
    }
  }

  // 3. Score each cluster: touch count (dominant) + recency (0..1) + volume boost (0..0.5)
  const nBars = cleanBars.length;
  const scored = clusters.map((c) => {
    const touches = c.prices.length;
    const maxIdx = Math.max(...c.indices);
    const recency = maxIdx / Math.max(1, nBars - 1);
    const maxVol = Math.max(...c.volumes);
    const volBoost = avgVol > 0 && maxVol > 0 ? Math.min(0.5, (maxVol / avgVol) * 0.15) : 0;
    const score = touches * 2.0 + recency * 1.0 + volBoost;
    const lastTouchDate = [...c.dates].sort().pop() || lastBar.date;
    const price = Math.round(c.center * 100) / 100;
    const distancePct = Math.round(((price - currentPrice) / currentPrice) * 10000) / 100;
    return { price, distancePct, touches, lastTouchDate, score: Math.round(score * 100) / 100 };
  });

  // 4. Separate strictly below (Support) vs above (Resistance) currentPrice
  // Ignore clusters right on top of currentPrice (< 0.25% away) to avoid ambiguous S/R overlap
  const minSep = currentPrice * 0.0025;

  const topSupports = scored
    .filter((c) => c.price < currentPrice - minSep)
    .sort((a, b) => b.score - a.score || b.price - a.price)
    .slice(0, 2)
    // Order S1 = nearest support (highest price below current), S2 = deeper support
    .sort((a, b) => b.price - a.price)
    .map((c, idx): SupportResistanceLevel => ({
      ...c,
      label: idx === 0 ? 'S1' : 'S2',
      type: 'SUPPORT',
    }));

  const topResistances = scored
    .filter((c) => c.price > currentPrice + minSep)
    .sort((a, b) => b.score - a.score || a.price - b.price)
    .slice(0, 2)
    // Order R1 = nearest resistance (lowest price above current), R2 = higher resistance
    .sort((a, b) => a.price - b.price)
    .map((c, idx): SupportResistanceLevel => ({
      ...c,
      label: idx === 0 ? 'R1' : 'R2',
      type: 'RESISTANCE',
    }));

  return {
    asOfDate: lastBar.date,
    currentPrice,
    barsEvaluated: cleanBars.length,
    atr14: Math.round(atr14 * 10000) / 10000,
    tolerance: Math.round(tolerance * 10000) / 10000,
    supports: topSupports,
    resistances: topResistances,
    insufficientHistory: false,
  };
}
