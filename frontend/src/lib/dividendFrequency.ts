export type InferredDividendFrequency = 'Monthly' | 'Quarterly' | 'Semi-Annual' | 'Annual';

export interface ResolvedDividendFrequency {
  frequency: InferredDividendFrequency;
  freqDiv: number;
  provisional: boolean;
}

const FREQ_DIV_MAP: Record<InferredDividendFrequency, number> = {
  Monthly: 12,
  Quarterly: 4,
  'Semi-Annual': 2,
  Annual: 1,
};

function normalizeStoredFrequency(raw?: string | null): InferredDividendFrequency | null {
  if (!raw) return null;
  const s = String(raw).trim().toLowerCase();
  if (s === 'monthly') return 'Monthly';
  if (s === 'quarterly') return 'Quarterly';
  if (s === 'semi-annual' || s === 'semiannual') return 'Semi-Annual';
  if (s === 'annual' || s === 'yearly') return 'Annual';
  return null;
}

/**
 * Infers dividend payout frequency from the most recent 8 historical ex-dates
 * using median spacing between consecutive payouts.
 * Returns `null` when fewer than 3 ex-dates (< 2 gaps >= 10 days) exist so callers
 * can preserve any already-stored frequency rather than overwriting it with a guess.
 */
export function inferDividendFrequency(
  exDates: string[]
): { frequency: InferredDividendFrequency; freqDiv: number } | null {
  const uniqueMs = Array.from(
    new Set(
      (exDates || [])
        .map((d) => Date.parse(`${String(d).slice(0, 10)}T00:00:00Z`))
        .filter((ms) => Number.isFinite(ms))
    )
  ).sort((a, b) => a - b);

  if (uniqueMs.length < 3) return null;

  const recent = uniqueMs.slice(-8);
  const gaps: number[] = [];
  for (let i = 1; i < recent.length; i++) {
    const days = (recent[i] - recent[i - 1]) / 86_400_000;
    if (days >= 10) gaps.push(days);
  }
  if (gaps.length < 2) return null;

  gaps.sort((a, b) => a - b);
  const medianGap = gaps[Math.floor(gaps.length / 2)];
  if (medianGap <= 45) return { frequency: 'Monthly', freqDiv: 12 };
  if (medianGap <= 120) return { frequency: 'Quarterly', freqDiv: 4 };
  if (medianGap <= 230) return { frequency: 'Semi-Annual', freqDiv: 2 };
  return { frequency: 'Annual', freqDiv: 1 };
}

/**
 * Resolves the effective frequency for a dividend sync:
 * 1. Uses `inferred` when >= 3 ex-dates are available.
 * 2. Otherwise preserves `storedFrequency` if present (so sparse syncs never overwrite a known cadence).
 * 3. Only for brand-new assets with no stored frequency falls back to a provisional default (`Annual` for BIST, `Quarterly` for US).
 */
export function resolveDividendFrequency(
  inferred: { frequency: InferredDividendFrequency; freqDiv: number } | null,
  storedFrequency: string | null | undefined,
  isBist: boolean
): ResolvedDividendFrequency {
  if (inferred) {
    return { ...inferred, provisional: false };
  }
  const stored = normalizeStoredFrequency(storedFrequency);
  if (stored) {
    return { frequency: stored, freqDiv: FREQ_DIV_MAP[stored], provisional: false };
  }
  const fallback: InferredDividendFrequency = isBist ? 'Annual' : 'Quarterly';
  return { frequency: fallback, freqDiv: FREQ_DIV_MAP[fallback], provisional: true };
}
