export type YieldBracket =
  | 'NO_DATA'
  | 'UNDER_1'
  | '1_TO_5'
  | '5_TO_10'
  | '10_PLUS';

export type PayoutFrequencyCategory =
  | 'Monthly'
  | 'Quarterly'
  | 'Semi-Annual'
  | 'Annual'
  | 'Irregular'
  | 'Insufficient History';

export interface DividendPaymentRecord {
  date: string; // YYYY-MM-DD (ex-date or payment date)
  amount: number;
  isSpecial?: boolean;
}

export interface TtmYieldResult {
  ttmYieldPct: number | null;
  bracket: YieldBracket;
  hasSpecialDividends: boolean;
  includesSpecial: boolean;
}

/**
 * Classifies a numeric TTM yield % into objective, half-open brackets:
 * - null / <= 0  -> NO_DATA
 * - (0, 1)       -> UNDER_1
 * - [1, 5)       -> 1_TO_5
 * - [5, 10)      -> 5_TO_10
 * - [10, +inf)   -> 10_PLUS
 */
export function classifyYieldBracket(yieldPct: number | null | undefined): YieldBracket {
  if (yieldPct === null || yieldPct === undefined || !Number.isFinite(yieldPct) || yieldPct <= 0) {
    return 'NO_DATA';
  }
  if (yieldPct < 1) return 'UNDER_1';
  if (yieldPct < 5) return '1_TO_5';
  if (yieldPct < 10) return '5_TO_10';
  return '10_PLUS';
}

/**
 * Computes trailing-12-month (TTM) dividend yield = sum(last 365d distributions) / currentPrice * 100.
 * By default excludes special dividends so a one-off payout doesn't distort the bracket;
 * when `includeSpecial: true` is passed, sets `includesSpecial: true` when any special payment is included.
 */
export function computeTtmYieldBracket(
  payments: readonly DividendPaymentRecord[],
  currentPrice: number | null | undefined,
  options?: {
    asOfDate?: Date;
    includeSpecial?: boolean;
  }
): TtmYieldResult {
  if (currentPrice === null || currentPrice === undefined || !Number.isFinite(currentPrice) || currentPrice <= 0) {
    return { ttmYieldPct: null, bracket: 'NO_DATA', hasSpecialDividends: false, includesSpecial: false };
  }

  const asOfMs = (options?.asOfDate ?? new Date()).getTime();
  const windowStartMs = asOfMs - 365 * 86_400_000;
  const includeSpecial = Boolean(options?.includeSpecial);

  let regularSum = 0;
  let specialSum = 0;
  let hasSpecialDividends = false;

  for (const p of payments || []) {
    if (!p || !Number.isFinite(p.amount) || p.amount <= 0) continue;
    const ms = Date.parse(`${String(p.date || '').slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(ms) || ms < windowStartMs || ms > asOfMs) continue;
    if (p.isSpecial) {
      hasSpecialDividends = true;
      specialSum += p.amount;
    } else {
      regularSum += p.amount;
    }
  }

  const effectiveSum = includeSpecial ? regularSum + specialSum : regularSum;
  if (effectiveSum <= 0) {
    return {
      ttmYieldPct: null,
      bracket: 'NO_DATA',
      hasSpecialDividends,
      includesSpecial: false,
    };
  }

  const ttmYieldPct = Math.round(((effectiveSum / currentPrice) * 100) * 100) / 100;
  return {
    ttmYieldPct,
    bracket: classifyYieldBracket(ttmYieldPct),
    hasSpecialDividends,
    includesSpecial: includeSpecial && hasSpecialDividends,
  };
}

/**
 * Infers payout frequency from the gaps between payment dates in the last 12 months.
 * - Newly listed funds with fewer than 4 payments return 'Insufficient History'.
 * - Missing months or erratic spacing return 'Irregular'.
 */
export function classifyPayoutFrequency12m(
  paymentDates: readonly string[],
  options?: {
    asOfDate?: Date;
    isNewListing?: boolean;
  }
): PayoutFrequencyCategory {
  const asOfMs = (options?.asOfDate ?? new Date()).getTime();
  const windowStartMs = asOfMs - 370 * 86_400_000;

  const uniqueMs = Array.from(
    new Set(
      (paymentDates || [])
        .map((d) => Date.parse(`${String(d || '').slice(0, 10)}T00:00:00Z`))
        .filter((ms) => Number.isFinite(ms) && ms >= windowStartMs && ms <= asOfMs)
    )
  ).sort((a, b) => a - b);

  const count = uniqueMs.length;
  if (count === 0) return 'Insufficient History';
  if (options?.isNewListing && count < 4) return 'Insufficient History';

  if (count === 1) return 'Annual';
  if (count === 2) {
    const gap = (uniqueMs[1] - uniqueMs[0]) / 86_400_000;
    return gap >= 140 && gap <= 230 ? 'Semi-Annual' : 'Irregular';
  }

  const gaps: number[] = [];
  for (let i = 1; i < count; i++) {
    gaps.push((uniqueMs[i] - uniqueMs[i - 1]) / 86_400_000);
  }
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  const medianGap = sortedGaps[Math.floor(sortedGaps.length / 2)];
  const maxGap = sortedGaps[sortedGaps.length - 1];
  const minGap = sortedGaps[0];

  // Monthly: median ~30d (20–40d) and no big missing-month hole (maxGap <= 55d)
  if (medianGap >= 20 && medianGap <= 40) {
    return maxGap <= 55 && count >= 10 ? 'Monthly' : 'Irregular';
  }

  // Quarterly: median ~90d (70–115d) and consistent spacing
  if (medianGap >= 70 && medianGap <= 115) {
    return maxGap <= 135 && minGap >= 60 && count >= 3 ? 'Quarterly' : 'Irregular';
  }

  // Semi-Annual: median ~180d
  if (medianGap >= 150 && medianGap <= 215) {
    return 'Semi-Annual';
  }

  return 'Irregular';
}

export function normalizeAssetFrequencyCategory(
  rawFreq?: string | null
): PayoutFrequencyCategory {
  if (!rawFreq) return 'Insufficient History';
  const s = String(rawFreq).trim().toLowerCase();
  if (s === 'monthly') return 'Monthly';
  if (s === 'quarterly') return 'Quarterly';
  if (s === 'semi-annual' || s === 'semiannual') return 'Semi-Annual';
  if (s === 'annual' || s === 'yearly') return 'Annual';
  if (s === 'irregular') return 'Irregular';
  return 'Insufficient History';
}
