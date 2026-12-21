export const SCREENER_STORAGE_KEY = 'marketpulse_screener_state_v1';

export type GradeTone = 'emerald' | 'sky' | 'amber' | 'rose' | 'slate';

export function scoreToLetterGrade(score: number | null | undefined): {
  grade: string;
  tone: GradeTone;
} {
  if (score === null || score === undefined || !Number.isFinite(Number(score))) {
    return { grade: '—', tone: 'slate' };
  }
  const s = Number(score);
  if (s >= 85) return { grade: 'A+', tone: 'emerald' };
  if (s >= 75) return { grade: 'A', tone: 'emerald' };
  if (s >= 68) return { grade: 'B+', tone: 'sky' };
  if (s >= 60) return { grade: 'B', tone: 'sky' };
  if (s >= 52) return { grade: 'C+', tone: 'amber' };
  if (s >= 45) return { grade: 'C', tone: 'amber' };
  if (s >= 35) return { grade: 'D', tone: 'rose' };
  return { grade: 'F', tone: 'rose' };
}

/**
 * Normalizes a ticker into its canonical URL symbol.
 * Preserves US share-class dots/dashes (e.g. `BRK.B`, `BF-B`) and appends `.IS`
 * for BIST symbols when not already present.
 */
export function resolveCanonicalStockSymbol(
  rawSymbol: string,
  market?: string | null
): string {
  const trimmed = String(rawSymbol || '').trim().toUpperCase();
  if (!trimmed) return '';
  if (trimmed.endsWith('.IS')) return trimmed;
  if (String(market || '').trim().toUpperCase() === 'BIST') {
    return `${trimmed}.IS`;
  }
  return trimmed;
}

export function buildStockDetailHref(
  symbol: string,
  fromTab?: string,
  market?: string | null
): string {
  const canonical = resolveCanonicalStockSymbol(symbol, market);
  const safeFrom = (fromTab || 'screener').trim().toLowerCase() || 'screener';
  return `/stock/${encodeURIComponent(canonical)}?from=${encodeURIComponent(safeFrom)}`;
}

export interface PersistedScreenerState {
  assetTab?: string;
  viewMode?: string;
  preset?: string;
  search?: string;
  filters?: Record<string, string>;
  sortField?: string;
  sortDir?: 'asc' | 'desc';
}

export function countActiveScreenerFilters(
  state: PersistedScreenerState | null | undefined
): number {
  if (!state || typeof state !== 'object') return 0;
  let count = 0;
  if (state.preset && state.preset !== 'none') count += 1;
  if (state.search && state.search.trim().length > 0) count += 1;
  if (state.filters && typeof state.filters === 'object') {
    for (const v of Object.values(state.filters)) {
      if (typeof v === 'string' && v.trim().length > 0) count += 1;
    }
  }
  return count;
}
