export interface MultiYearFundamentalMetrics {
  asset_id: string;
  symbol: string;
  accounting_basis: 'US_GAAP' | string;
  annual_years: number;
  latest_period_end: string | null;
  rev_cagr_5y_pct: number | null;
  fcf_reported_years_5y: number;
  fcf_positive_years_5y: number;
  roe_reported_years_5y: number;
  avg_roe_5y_pct: number | null;
  min_roe_5y_pct: number | null;
  pe_valid_years_5y?: number;
  pe_median_5y?: number | null;
}

export interface MultiYearScreenerFilters {
  revCagr5yMin: number | null;       // e.g. 10 -> >= 10% 5Y Revenue CAGR
  consistentPositiveFcf5y: boolean;  // true -> 5/5 latest annual periods with FCF > 0
  avgRoe5yMin: number | null;        // e.g. 15 -> 5Y Avg ROE >= 15%
  peBelow5yMedian: boolean;          // true -> current TTM P/E > 0 and < 5Y median annual P/E
}

export const EMPTY_MULTI_YEAR_FILTERS: MultiYearScreenerFilters = {
  revCagr5yMin: null,
  consistentPositiveFcf5y: false,
  avgRoe5yMin: null,
  peBelow5yMedian: false,
};

export function hasActiveMultiYearFilters(f: MultiYearScreenerFilters): boolean {
  return (
    (f.revCagr5yMin !== null && Number.isFinite(f.revCagr5yMin)) ||
    Boolean(f.consistentPositiveFcf5y) ||
    (f.avgRoe5yMin !== null && Number.isFinite(f.avgRoe5yMin)) ||
    Boolean(f.peBelow5yMedian)
  );
}

/**
 * Evaluates multi-year fundamental screener filters.
 * - Strictly scoped to `US_GAAP` (`market === 'US'`); non-US / BIST assets never match
 *   when any multi-year filter is active so TMS 29 TRY figures are never mixed with USD GAAP.
 * - Assets with fewer than 5 annual years (or NULL for the requested metric) are excluded.
 */
export function matchesMultiYearFilters(
  metrics: MultiYearFundamentalMetrics | null | undefined,
  filters: MultiYearScreenerFilters,
  market: string,
  currentPe: number | null = null
): boolean {
  if (!hasActiveMultiYearFilters(filters)) return true;
  if (String(market || '').toUpperCase() !== 'US') return false;
  if (!metrics || metrics.accounting_basis !== 'US_GAAP') return false;

  if (filters.revCagr5yMin !== null && Number.isFinite(filters.revCagr5yMin)) {
    if (metrics.rev_cagr_5y_pct === null || metrics.rev_cagr_5y_pct < filters.revCagr5yMin) {
      return false;
    }
  }

  if (filters.consistentPositiveFcf5y) {
    if (metrics.fcf_reported_years_5y < 5 || metrics.fcf_positive_years_5y < 5) {
      return false;
    }
  }

  if (filters.avgRoe5yMin !== null && Number.isFinite(filters.avgRoe5yMin)) {
    if (metrics.avg_roe_5y_pct === null || metrics.avg_roe_5y_pct < filters.avgRoe5yMin) {
      return false;
    }
  }

  if (filters.peBelow5yMedian) {
    const med = metrics.pe_median_5y ?? null;
    if (med === null || med <= 0 || currentPe === null || currentPe <= 0 || currentPe >= med) {
      return false;
    }
  }

  return true;
}
