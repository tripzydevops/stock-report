export interface YieldPriceBar {
  date: string;
  close: number;
}

export interface YieldDividendRow {
  ex_date: string;
  payment_date?: string | null;
  amount?: number | string | null;
  gross_amount?: number | string | null;
  net_amount?: number | string | null;
  currency?: string | null;
}

function resolvePerShare(d: YieldDividendRow): number {
  const gross = Number(d.gross_amount);
  if (Number.isFinite(gross) && gross > 0) return gross;
  const amount = Number(d.amount);
  if (Number.isFinite(amount) && amount > 0) return amount;
  const net = Number(d.net_amount);
  if (Number.isFinite(net) && net > 0) return net;
  return 0;
}

export interface YieldBandPoint {
  date: string;
  close: number;
  ttmDividend: number;
  yieldPct: number | null;
  isNetBased: boolean;
}

export interface DividendYieldBandsResult {
  available: boolean;
  reason?: 'no_dividends' | 'insufficient_history';
  points: YieldBandPoint[];
  p10: number | null;
  p25: number | null;
  p50: number | null;
  p75: number | null;
  p90: number | null;
  current: number | null;
  currentDate: string | null;
  currentIsStale: boolean;
  currentIsNetBased: boolean;
  percentileRank: number | null;
  validCount: number;
  paymentCount: number;
  zeroYieldSpans: number;
  clippedCount: number;
  windowStart: string | null;
  windowEnd: string | null;
  spanYears: number;
  usedNetFallback: boolean;
  usedGrossedUpNet: boolean;
  isBist: boolean;
}

/**
 * Statutory Turkish BIST individual dividend withholding tax (stopaj):
 * - 15% prior to 2021-12-22
 * - 10% from 2021-12-22 through 2024-12-21 (Presidential Decree No. 4936)
 * - 15% from 2024-12-22 onward (Presidential Decree No. 9286)
 */
export function bistWithholdingRateForDate(dateStr: string): number {
  const d = String(dateStr || '').slice(0, 10);
  if (d >= '2021-12-22' && d < '2024-12-22') return 0.1;
  return 0.15;
}

const MS_PER_DAY = 86_400_000;

function toUtcMs(dateStr: string): number {
  const s = String(dateStr || '').slice(0, 10);
  const ms = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : NaN;
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0];
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const w = idx - lo;
  return sorted[lo] * (1 - w) + sorted[hi] * w;
}

export interface DividendYieldBandsOptions {
  currency?: string | null;
  isBist?: boolean;
  sampleEvery?: number;
  maxYieldPct?: number;
  minValidPoints?: number;
}

/**
 * Computes historical trailing-12-month (365-day) Dividend Yield bands from
 * split-adjusted `price_history` closes and `asset_dividends` payouts.
 * - Independent of `financial_statements` (works for ETFs like SCHD and BIST stocks).
 * - Uses gross dividends where available (`gross_amount` / `amount`), falling back to
 *   `net_amount` only when gross is absent (and flagging `usedNetFallback`).
 * - Strictly point-in-time: sums payouts with `bar.date - 365d < ex_date <= bar.date`.
 * - Excludes zero-yield spans (irregular/skipped payers) and extreme outliers from percentiles.
 */
export function buildDividendYieldBands(
  bars: YieldPriceBar[],
  dividends: YieldDividendRow[],
  options: DividendYieldBandsOptions = {}
): DividendYieldBandsResult {
  const {
    currency = null,
    isBist = false,
    sampleEvery = 5,
    maxYieldPct = 35,
    minValidPoints = 12,
  } = options;

  const targetCurr = currency ? currency.trim().toUpperCase() : null;

  const empty = (reason: 'no_dividends' | 'insufficient_history'): DividendYieldBandsResult => ({
    available: false,
    reason,
    points: [],
    p10: null,
    p25: null,
    p50: null,
    p75: null,
    p90: null,
    current: null,
    currentDate: null,
    currentIsStale: false,
    currentIsNetBased: false,
    percentileRank: null,
    validCount: 0,
    paymentCount: 0,
    zeroYieldSpans: 0,
    clippedCount: 0,
    windowStart: null,
    windowEnd: null,
    spanYears: 0,
    usedNetFallback: false,
    usedGrossedUpNet: false,
    isBist,
  });

  // Normalize & filter dividends
  let usedNetFallback = false;
  let usedGrossedUpNet = false;
  const parsedDivs: Array<{ ms: number; amount: number; isNet: boolean }> = [];
  for (const d of dividends || []) {
    if (!d?.ex_date) continue;
    const rowCurr = d.currency ? String(d.currency).trim().toUpperCase() : null;
    if (targetCurr && rowCurr && rowCurr !== targetCurr) continue;

    let amt = resolvePerShare(d);
    if (!Number.isFinite(amt) || amt <= 0) continue;

    const gross = Number(d.gross_amount);
    const rawAmt = Number(d.amount);
    const net = Number(d.net_amount);
    const rawIsNet =
      !(Number.isFinite(gross) && gross > 0) &&
      !(Number.isFinite(rawAmt) && rawAmt > 0) &&
      Number.isFinite(net) &&
      net > 0;

    let isNet = rawIsNet;
    if (rawIsNet && isBist) {
      // Gross up BIST net-only payouts using statutory individual withholding rate (payment_date preferred over ex_date)
      const wht = bistWithholdingRateForDate(d.payment_date || d.ex_date);
      amt = net / (1 - wht);
      usedGrossedUpNet = true;
      isNet = false;
    } else if (rawIsNet) {
      usedNetFallback = true;
    }

    const ms = toUtcMs(d.ex_date);
    if (!Number.isFinite(ms)) continue;
    parsedDivs.push({ ms, amount: amt, isNet });
  }

  if (parsedDivs.length === 0) {
    return empty('no_dividends');
  }
  parsedDivs.sort((a, b) => a.ms - b.ms);

  // Normalize & sort price bars ascending
  const validBars = (bars || [])
    .filter((b) => b && b.date && Number.isFinite(Number(b.close)) && Number(b.close) > 0)
    .map((b) => ({ date: String(b.date).slice(0, 10), ms: toUtcMs(b.date), close: Number(b.close) }))
    .filter((b) => Number.isFinite(b.ms))
    .sort((a, b) => a.ms - b.ms);

  if (validBars.length < 2) {
    return empty('insufficient_history');
  }

  // Require a full 365-day dividend warm-up before the first charted TTM point
  const warmupEndMs = parsedDivs[0].ms + 365 * MS_PER_DAY;
  const step = Math.max(1, Math.floor(sampleEvery));

  const points: YieldBandPoint[] = [];
  const grossYields: number[] = [];
  const usedDivIndices = new Set<number>();
  let zeroYieldSpans = 0;
  let clippedCount = 0;

  for (let i = 0; i < validBars.length; i++) {
    const isLast = i === validBars.length - 1;
    if (!isLast && i % step !== 0) continue;

    const bar = validBars[i];
    if (bar.ms < warmupEndMs) continue;

    const windowStartMs = bar.ms - 365 * MS_PER_DAY;
    let ttmDiv = 0;
    let pointIsNet = false;
    for (let j = 0; j < parsedDivs.length; j++) {
      const dm = parsedDivs[j].ms;
      if (dm > bar.ms) break;
      if (dm > windowStartMs) {
        ttmDiv += parsedDivs[j].amount;
        if (parsedDivs[j].isNet) pointIsNet = true;
        usedDivIndices.add(j);
      }
    }

    if (ttmDiv <= 0) {
      zeroYieldSpans += 1;
      points.push({ date: bar.date, close: bar.close, ttmDividend: 0, yieldPct: null, isNetBased: false });
      continue;
    }

    const y = (ttmDiv / bar.close) * 100;
    if (!Number.isFinite(y) || y <= 0) {
      zeroYieldSpans += 1;
      points.push({ date: bar.date, close: bar.close, ttmDividend: ttmDiv, yieldPct: null, isNetBased: pointIsNet });
      continue;
    }

    if (y > maxYieldPct) {
      clippedCount += 1;
      points.push({ date: bar.date, close: bar.close, ttmDividend: ttmDiv, yieldPct: null, isNetBased: pointIsNet });
      continue;
    }

    // Keep net-fallback points out of the gross percentile distribution to prevent withholding skew
    if (!pointIsNet) {
      grossYields.push(y);
    }
    points.push({ date: bar.date, close: bar.close, ttmDividend: ttmDiv, yieldPct: y, isNetBased: pointIsNet });
  }

  if (grossYields.length < minValidPoints) {
    return {
      ...empty('insufficient_history'),
      points,
      validCount: grossYields.length,
      paymentCount: usedDivIndices.size,
      zeroYieldSpans,
      clippedCount,
      usedNetFallback,
      usedGrossedUpNet,
    };
  }

  const sorted = [...grossYields].sort((a, b) => a - b);
  const p10 = percentile(sorted, 10);
  const p25 = percentile(sorted, 25);
  const p50 = percentile(sorted, 50);
  const p75 = percentile(sorted, 75);
  const p90 = percentile(sorted, 90);

  let current: number | null = null;
  let currentDate: string | null = null;
  let currentIsNetBased = false;
  for (let i = points.length - 1; i >= 0; i--) {
    if (points[i].yieldPct !== null) {
      current = points[i].yieldPct;
      currentDate = points[i].date;
      currentIsNetBased = points[i].isNetBased;
      break;
    }
  }

  const latestPoint = points[points.length - 1];
  const currentIsStale = Boolean(latestPoint && latestPoint.yieldPct === null);

  // Only rank current against gross percentiles when current itself is live (not lapsed/stale) and gross-based
  let percentileRank: number | null = null;
  if (current !== null && !currentIsNetBased && !currentIsStale) {
    const belowOrEq = sorted.filter((v) => v <= current!).length;
    percentileRank = Math.round((belowOrEq / sorted.length) * 100);
  }

  const windowStart = points[0]?.date ?? null;
  const windowEnd = points[points.length - 1]?.date ?? null;
  const spanYears =
    windowStart && windowEnd
      ? Number(((toUtcMs(windowEnd) - toUtcMs(windowStart)) / (365.25 * MS_PER_DAY)).toFixed(2))
      : 0;

  return {
    available: true,
    points,
    p10,
    p25,
    p50,
    p75,
    p90,
    current,
    currentDate,
    currentIsStale,
    currentIsNetBased,
    percentileRank,
    validCount: grossYields.length,
    paymentCount: usedDivIndices.size,
    zeroYieldSpans,
    clippedCount,
    windowStart,
    windowEnd,
    spanYears,
    usedNetFallback,
    usedGrossedUpNet,
    isBist,
  };
}
