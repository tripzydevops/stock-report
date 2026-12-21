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

export type ParsedStockSymbol =
  | {
      ok: true;
      rawSymbol: string;
      cleanSymbol: string;
      hasIsSuffix: boolean;
      candidates: string[];
    }
  | { ok: false };

const VALID_CLEAN_SYMBOL_RE = /^[A-Z0-9](?:[A-Z0-9.\-]{0,14}[A-Z0-9])?$/;

/**
 * Normalizes and validates a stock ticker for both client and server routes.
 * Pure helper (no browser/DOM globals) so API routes and client components share
 * a single source of truth.
 */
export function parseStockSymbol(rawInput: unknown): ParsedStockSymbol {
  if (typeof rawInput !== 'string') return { ok: false };
  const rawSymbol = rawInput.trim().toUpperCase();
  if (!rawSymbol) return { ok: false };

  const hasIsSuffix = rawSymbol.length > 3 && rawSymbol.endsWith('.IS');
  const cleanSymbol = hasIsSuffix ? rawSymbol.slice(0, -3) : rawSymbol;

  if (cleanSymbol.length < 1 || cleanSymbol.length > 16) return { ok: false };
  if (!VALID_CLEAN_SYMBOL_RE.test(cleanSymbol)) return { ok: false };

  let candidates: string[];
  if (hasIsSuffix) {
    candidates = [rawSymbol, cleanSymbol];
  } else if (!cleanSymbol.includes('.') && !cleanSymbol.includes('-')) {
    candidates = [cleanSymbol, `${cleanSymbol}.IS`];
  } else {
    candidates = [cleanSymbol];
  }

  return {
    ok: true,
    rawSymbol,
    cleanSymbol,
    hasIsSuffix,
    candidates,
  };
}

/**
 * Selects the row whose normalized uppercase `symbol` matches the earliest
 * entry in `candidates`, or `null` if none match. Ensures exact-match symbols
 * (e.g. `KO`) deterministically beat fallback candidates (e.g. `KO.IS`) regardless
 * of Postgres `.in(...)` return order.
 */
export function pickBestCandidateRow<T extends { symbol?: string | null }>(
  rows: readonly T[] | null | undefined,
  candidates: readonly string[]
): T | null {
  if (!rows || rows.length === 0 || !candidates || candidates.length === 0) {
    return null;
  }
  for (const cand of candidates) {
    const normCand = String(cand || '').trim().toUpperCase();
    if (!normCand) continue;
    const match = rows.find(
      (r) => r && typeof r.symbol === 'string' && r.symbol.trim().toUpperCase() === normCand
    );
    if (match) return match;
  }
  return null;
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
