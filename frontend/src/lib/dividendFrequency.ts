export type InferredDividendFrequency = 'Monthly' | 'Quarterly' | 'Semi-Annual' | 'Annual';

/**
 * Infers dividend payout frequency from the most recent 8 historical ex-dates
 * using median spacing between consecutive payouts.
 * - Requires at least 3 ex-dates (>= 2 gaps) before inferring; otherwise falls back
 *   to `Semi-Annual` (BIST) or `Quarterly` (US) rather than guessing `Annual`.
 * - Ignores sub-10-day gaps (e.g. a special dividend adjacent to a regular payout).
 */
export function inferDividendFrequency(
  exDates: string[],
  isBist: boolean
): { frequency: InferredDividendFrequency; freqDiv: number } {
  const uniqueMs = Array.from(
    new Set(
      (exDates || [])
        .map((d) => Date.parse(`${String(d).slice(0, 10)}T00:00:00Z`))
        .filter((ms) => Number.isFinite(ms))
    )
  ).sort((a, b) => a - b);

  if (uniqueMs.length >= 3) {
    const recent = uniqueMs.slice(-8);
    const gaps: number[] = [];
    for (let i = 1; i < recent.length; i++) {
      const days = (recent[i] - recent[i - 1]) / 86_400_000;
      if (days >= 10) gaps.push(days);
    }
    if (gaps.length >= 2) {
      gaps.sort((a, b) => a - b);
      const medianGap = gaps[Math.floor(gaps.length / 2)];
      if (medianGap <= 45) return { frequency: 'Monthly', freqDiv: 12 };
      if (medianGap <= 120) return { frequency: 'Quarterly', freqDiv: 4 };
      if (medianGap <= 230) return { frequency: 'Semi-Annual', freqDiv: 2 };
      return { frequency: 'Annual', freqDiv: 1 };
    }
  }
  return isBist ? { frequency: 'Semi-Annual', freqDiv: 2 } : { frequency: 'Quarterly', freqDiv: 4 };
}
