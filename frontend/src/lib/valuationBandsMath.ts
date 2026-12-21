/**
 * Pure point-in-time historical valuation band math (P/E & P/S) for US (US_GAAP) equities.
 *
 * Guardrails:
 * - US_GAAP only: BIST (`XI_29`, `UFRS`) lacks `first_filed_at` and mixes inflation-restated
 *   purchasing-power bases, so BIST returns `{ available: false, reason: 'non_us_basis' }`.
 * - Strict point-in-time: each trading bar uses only TTM snapshots whose `effective_filed_at <= bar.date`.
 * - Trailing 4-quarter (TTM) EPS & Revenue: requires 4 continuous quarters (max 130-day gap).
 * - Query-time split adjustment: aligns pre-split as-reported EPS with split-adjusted prices when
 *   `shares_outstanding` jumps by a clean split ratio (>= 1.8x) between the period and latest shares.
 * - Negative/zero earnings or revenue emit `null` (gaps, never negative multiples).
 * - Extreme multiples (P/E > 150, P/S > 60) are flagged `clipped: true` and clamped for plotting
 *   while preserving `rawValue` for tooltips.
 */

import type { FinancialStatementRow } from './financialTrendsHelpers';

export interface PriceBarLike {
  date: string;
  close: number;
}

export interface TtmSnapshot {
  period_end: string;
  fiscal_period: string;
  effective_filed_at: string;
  ttmEps: number | null;
  ttmSalesPerShare: number | null;
  splitFactor: number;
}

export interface ValuationPoint {
  date: string;
  price: number;
  value: number | null;
  rawValue: number | null;
  clipped: boolean;
  fiscal_period: string | null;
  effective_filed_at: string | null;
}

export interface ValuationBandSeries {
  points: ValuationPoint[];
  p25: number | null;
  median: number | null;
  p75: number | null;
  current: number | null;
  currentRaw: number | null;
  currentPercentile: number | null;
  cap: number;
  hasClipped: boolean;
  clippedRatio: number;
  spanYears: number | null;
}

export interface ValuationBandsResult {
  available: boolean;
  reason?: 'non_us_basis' | 'insufficient_data';
  pe: ValuationBandSeries | null;
  ps: ValuationBandSeries | null;
}

const PE_CAP = 150;
const PS_CAP = 60;
const MAX_QUARTER_GAP_DAYS = 130;

function daysBetween(d1: string, d2: string): number {
  const t1 = Date.parse(d1);
  const t2 = Date.parse(d2);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 9999;
  return Math.abs(t2 - t1) / (24 * 3600 * 1000);
}

const KNOWN_SPLIT_RATIOS = [1.5, 2, 3, 4, 5, 7, 10, 20];
const SPLIT_TOLERANCE_PCT = 0.03;

function detectCleanSplitFactor(periodShares: number | null, latestShares: number | null): number {
  if (!periodShares || !latestShares || periodShares <= 0 || latestShares <= 0) return 1;
  const ratio = latestShares / periodShares;
  for (const known of KNOWN_SPLIT_RATIOS) {
    if (Math.abs(ratio - known) / known <= SPLIT_TOLERANCE_PCT) {
      return known;
    }
  }
  return 1;
}

export function buildTtmSnapshots(
  statements: FinancialStatementRow[],
  fallbackShares: number | null = null
): TtmSnapshot[] {
  const usRows = statements.filter((r) => r.accounting_basis === 'US_GAAP');
  if (usRows.length === 0) return [];

  const annualByEnd = new Map<string, FinancialStatementRow>();
  const quarterly: FinancialStatementRow[] = [];
  for (const r of usRows) {
    if (r.period_type === 'annual') {
      annualByEnd.set(r.period_end, r);
    } else if (r.period_type === 'quarterly') {
      quarterly.push(r);
    }
  }
  quarterly.sort((a, b) => a.period_end.localeCompare(b.period_end));

  // Determine latest known shares_outstanding for query-time split factor detection
  let latestShares: number | null = fallbackShares && fallbackShares > 0 ? fallbackShares : null;
  for (let i = quarterly.length - 1; i >= 0; i--) {
    const s = quarterly[i].shares_outstanding;
    if (typeof s === 'number' && Number.isFinite(s) && s > 0) {
      latestShares = s;
      break;
    }
  }

  // Index filed Q1-Q3 EPS by fiscal year (e.g., "2025") so derived Q4 EPS can be resolved cleanly
  const filedEpsByFy = new Map<string, number[]>();
  for (const q of quarterly) {
    if (!q.derived && typeof q.eps === 'number' && Number.isFinite(q.eps)) {
      const fy = q.fiscal_period.slice(0, 4);
      const list = filedEpsByFy.get(fy) || [];
      list.push(q.eps);
      filedEpsByFy.set(fy, list);
    }
  }

  const snapshots: TtmSnapshot[] = [];

  for (let i = 3; i < quarterly.length; i++) {
    const w = [quarterly[i - 3], quarterly[i - 2], quarterly[i - 1], quarterly[i]];

    // Ensure 4 continuous quarters (skip if a quarter is missing)
    let continuous = true;
    for (let k = 1; k < 4; k++) {
      const gap = daysBetween(w[k - 1].period_end, w[k].period_end);
      if (gap < 50 || gap > MAX_QUARTER_GAP_DAYS) {
        continuous = false;
        break;
      }
    }
    if (!continuous) continue;

    const latestQ = w[3];
    const matchingAnnual = annualByEnd.get(latestQ.period_end);

    // Strict point-in-time: effective_filed_at is the latest first_filed_at among constituents
    const filedDates = w
      .map((q) => q.first_filed_at)
      .filter((d): d is string => typeof d === 'string' && d.length >= 10);
    if (matchingAnnual?.first_filed_at) {
      filedDates.push(matchingAnnual.first_filed_at);
    }
    if (filedDates.length < 4) continue;
    const effectiveFiledAt = filedDates.sort()[filedDates.length - 1];

    // 1. TTM EPS
    let rawTtmEps: number | null = null;
    if (matchingAnnual && typeof matchingAnnual.eps === 'number' && Number.isFinite(matchingAnnual.eps)) {
      rawTtmEps = matchingAnnual.eps;
    } else if (w.every((q) => typeof q.eps === 'number' && Number.isFinite(q.eps))) {
      rawTtmEps = w.reduce((acc, q) => acc + (q.eps as number), 0);
    } else {
      // Check if exactly one quarter in the window is a derived Q4 whose annual EPS is known
      const missingIdx = w.findIndex((q) => q.eps === null);
      const otherAllHaveEps = w.every((q, idx) => idx === missingIdx || (typeof q.eps === 'number' && Number.isFinite(q.eps)));
      if (missingIdx !== -1 && otherAllHaveEps && w[missingIdx].derived) {
        const q4Row = w[missingIdx];
        const q4Annual = annualByEnd.get(q4Row.period_end);
        const q4Fy = q4Row.fiscal_period.slice(0, 4);
        const fyFiledList = filedEpsByFy.get(q4Fy) || [];
        if (q4Annual && typeof q4Annual.eps === 'number' && Number.isFinite(q4Annual.eps) && fyFiledList.length === 3) {
          const impliedQ4Eps = q4Annual.eps - fyFiledList.reduce((a, b) => a + b, 0);
          rawTtmEps =
            impliedQ4Eps +
            w.reduce((acc, q, idx) => (idx === missingIdx ? acc : acc + (q.eps as number)), 0);
        }
      }
    }

    const splitFactor = detectCleanSplitFactor(latestQ.shares_outstanding, latestShares);
    const ttmEps = rawTtmEps !== null ? rawTtmEps / splitFactor : null;

    // 2. TTM Sales per Share
    let ttmSalesPerShare: number | null = null;
    if (w.every((q) => typeof q.revenue === 'number' && Number.isFinite(q.revenue))) {
      const ttmRev = w.reduce((acc, q) => acc + (q.revenue as number), 0);
      const sharesForPs = latestShares ?? latestQ.shares_outstanding;
      if (sharesForPs && sharesForPs > 0 && ttmRev > 0) {
        ttmSalesPerShare = ttmRev / sharesForPs;
      }
    }

    snapshots.push({
      period_end: latestQ.period_end,
      fiscal_period: latestQ.fiscal_period,
      effective_filed_at: effectiveFiledAt,
      ttmEps,
      ttmSalesPerShare,
      splitFactor,
    });
  }

  return snapshots.sort((a, b) => a.effective_filed_at.localeCompare(b.effective_filed_at));
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function computeBandSeries(
  sampledBars: PriceBarLike[],
  snapshots: TtmSnapshot[],
  metric: 'pe' | 'ps',
  cap: number
): ValuationBandSeries | null {
  const points: ValuationPoint[] = [];
  const validValues: number[] = [];
  let hasClipped = false;

  for (const bar of sampledBars) {
    if (!Number.isFinite(bar.close) || bar.close <= 0) continue;
    // Latest snapshot filed on or before bar.date (strict point-in-time)
    let active: TtmSnapshot | null = null;
    for (let i = snapshots.length - 1; i >= 0; i--) {
      if (snapshots[i].effective_filed_at <= bar.date) {
        active = snapshots[i];
        break;
      }
    }
    if (!active) continue;

    const denom = metric === 'pe' ? active.ttmEps : active.ttmSalesPerShare;
    if (denom === null || !Number.isFinite(denom) || denom <= 0) {
      points.push({
        date: bar.date,
        price: bar.close,
        value: null,
        rawValue: null,
        clipped: false,
        fiscal_period: active.fiscal_period,
        effective_filed_at: active.effective_filed_at,
      });
      continue;
    }

    const raw = bar.close / denom;
    const clipped = raw > cap;
    if (clipped) hasClipped = true;
    const plotted = clipped ? cap : raw;
    validValues.push(plotted);
    points.push({
      date: bar.date,
      price: bar.close,
      value: plotted,
      rawValue: raw,
      clipped,
      fiscal_period: active.fiscal_period,
      effective_filed_at: active.effective_filed_at,
    });
  }

  if (validValues.length < 2) return null;

  const sorted = [...validValues].sort((a, b) => a - b);
  const p25 = percentile(sorted, 0.25);
  const median = percentile(sorted, 0.5);
  const p75 = percentile(sorted, 0.75);

  const lastValid = [...points].reverse().find((p) => p.value !== null) || null;
  const current = lastValid?.value ?? null;
  const currentRaw = lastValid?.rawValue ?? null;
  let currentPercentile: number | null = null;
  if (current !== null) {
    const leCount = sorted.filter((v) => v <= current).length;
    currentPercentile = Math.round((leCount / sorted.length) * 100);
  }

  const clippedCount = points.filter((p) => p.clipped).length;
  const clippedRatio = validValues.length > 0 ? clippedCount / validValues.length : 0;
  const validPoints = points.filter((p) => p.value !== null);
  let spanYears: number | null = null;
  if (validPoints.length >= 2) {
    const startMs = Date.parse(validPoints[0].date);
    const endMs = Date.parse(validPoints[validPoints.length - 1].date);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
      spanYears = Math.round(((endMs - startMs) / (365.25 * 24 * 3600 * 1000)) * 10) / 10;
    }
  }

  return {
    points,
    p25,
    median,
    p75,
    current,
    currentRaw,
    currentPercentile,
    cap,
    hasClipped,
    clippedRatio,
    spanYears,
  };
}

export function buildValuationBands(
  bars: PriceBarLike[],
  statements: FinancialStatementRow[],
  options?: { fallbackShares?: number | null; sampleStep?: number }
): ValuationBandsResult {
  const hasUsGaap = statements.some((r) => r.accounting_basis === 'US_GAAP');
  if (!hasUsGaap) {
    return { available: false, reason: 'non_us_basis', pe: null, ps: null };
  }

  const snapshots = buildTtmSnapshots(statements, options?.fallbackShares ?? null);
  if (snapshots.length === 0 || bars.length < 2) {
    return { available: false, reason: 'insufficient_data', pe: null, ps: null };
  }

  const sortedBars = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  const step = Math.max(1, options?.sampleStep ?? 5);
  const sampled: PriceBarLike[] = [];
  for (let i = 0; i < sortedBars.length; i += step) {
    sampled.push(sortedBars[i]);
  }
  const lastBar = sortedBars[sortedBars.length - 1];
  if (sampled[sampled.length - 1]?.date !== lastBar.date) {
    sampled.push(lastBar);
  }

  const pe = computeBandSeries(sampled, snapshots, 'pe', PE_CAP);
  const ps = computeBandSeries(sampled, snapshots, 'ps', PS_CAP);

  if (!pe && !ps) {
    return { available: false, reason: 'insufficient_data', pe: null, ps: null };
  }

  return { available: true, pe, ps };
}
