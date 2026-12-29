'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabaseClient';
import { normalizeSearch } from '../lib/searchNormalize';
import { SCREENER_STORAGE_KEY } from '../lib/stockWorkspaceHelpers';
import {
  EMPTY_MULTI_YEAR_FILTERS,
  hasActiveMultiYearFilters,
  matchesMultiYearFilters,
  type MultiYearFundamentalMetrics,
  type MultiYearScreenerFilters,
} from '../lib/multiYearScreener';

export type ScreenerAssetTab = 'all' | 'us_stock' | 'bist_stock' | 'etf' | 'reit_bdc' | 'tefas';
export type ScreenerViewMode = 'score' | 'raw';
export type ScreenerPresetId =
  | 'none'
  | 'lower_risk'
  | 'high_growth'
  | 'oversold'
  | 'active_signals'
  | 'low_cost_etf';

export type ScreenerSortField =
  | 'composite_score'
  | 'latest_price'
  | 'rsi_14'
  | 'pe_ratio'
  | 'rev_growth_pct'
  | 'operating_margin_pct'
  | 'roe_pct'
  | 'debt_to_equity_ratio'
  | 'dividend_yield_pct'
  | 'expense_ratio_pct'
  | 'atr_pct'
  | 'high_52w_dist_pct'
  | 'symbol';

export interface ScreenerRow {
  asset_id: string;
  symbol: string;
  name: string;
  asset_class: 'stock' | 'etf' | 'fund';
  market: 'US' | 'BIST' | 'TEFAS' | 'GLOBAL';
  currency: 'USD' | 'TRY' | 'EUR';
  sector: string | null;
  latest_date: string | null;
  latest_price: number | null;
  volume: number | null;
  volume_ratio: number | null;
  ema_20: number | null;
  ema_50: number | null;
  ema_200: number | null;
  rsi_14: number | null;
  atr_14: number | null;
  atr_pct: number | null;
  high_52w: number | null;
  low_52w: number | null;
  high_52w_dist_pct: number | null;
  pe_ratio: number | null;
  rev_growth_pct: number | null;
  eps_growth_pct: number | null;
  operating_margin_pct: number | null;
  roe_pct: number | null;
  debt_to_equity_ratio: number | null;
  dividend_yield_pct: number | null;
  expense_ratio_pct: number | null;
  aum: number | null;
  market_cap: number | null;
  analyst_upside_pct: number | null;
  fundamentals_updated_at: string | null;
  active_signal_strategy: string | null;
  active_signal_confidence: number | null;
  active_signal_rr: number | null;
  growth_score: number | null;
  strength_score: number | null;
  value_score: number | null;
  value_band: 'Undervalued' | 'Fair' | 'Pricey' | null;
  composite_score: number | null;
  multi_year: MultiYearFundamentalMetrics | null;
}

export interface ScreenerRangeFilters {
  peMin: string;
  peMax: string;
  revGrowthMin: string;
  rsiMin: string;
  rsiMax: string;
  high52wDistMin: string;
  divYieldMin: string;
  expenseRatioMax: string;
  sector: string;
}

export const EMPTY_RANGE_FILTERS: ScreenerRangeFilters = {
  peMin: '',
  peMax: '',
  revGrowthMin: '',
  rsiMin: '',
  rsiMax: '',
  high52wDistMin: '',
  divYieldMin: '',
  expenseRatioMax: '',
  sector: '',
};

const toNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const BDC_SYMBOLS = new Set([
  'ARCC', 'MAIN', 'OBDC', 'HTGC', 'BXSL', 'CSWC', 'GBDC', 'FSK', 'TSLX', 'TRIN', 'BIZD',
]);

export function isReitOrBdc(r: ScreenerRow): boolean {
  const sym = r.symbol.toUpperCase().replace('.IS', '');
  const sec = (r.sector || '').toLowerCase();
  return (
    sec.includes('real estate') ||
    sec.includes('gayrimenkul') ||
    sec === 'bdc' ||
    sym.endsWith('GYO') ||
    BDC_SYMBOLS.has(sym)
  );
}

export function isFundamentalsStale(updatedAt: string | null): boolean {
  if (!updatedAt) return false;
  const diffDays = (Date.now() - new Date(updatedAt).getTime()) / (1000 * 60 * 60 * 24);
  return diffDays > 120;
}

export function useScreenerData() {
  const [rows, setRows] = useState<ScreenerRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [assetTab, setAssetTab] = useState<ScreenerAssetTab>('all');
  const [viewMode, setViewMode] = useState<ScreenerViewMode>('score');
  const [preset, setPreset] = useState<ScreenerPresetId>('none');
  const [search, setSearch] = useState<string>('');
  const [filters, setFilters] = useState<ScreenerRangeFilters>(EMPTY_RANGE_FILTERS);
  const [multiYearFilters, setMultiYearFilters] = useState<MultiYearScreenerFilters>(EMPTY_MULTI_YEAR_FILTERS);
  const [sortField, setSortField] = useState<ScreenerSortField>('composite_score');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const hydratedRef = useRef(false);

  // Hydrate persisted screener filters from sessionStorage on client mount
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    try {
      const raw = typeof window !== 'undefined' ? window.sessionStorage.getItem(SCREENER_STORAGE_KEY) : null;
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved && typeof saved === 'object') {
        if (typeof saved.assetTab === 'string') setAssetTab(saved.assetTab as ScreenerAssetTab);
        if (saved.viewMode === 'score' || saved.viewMode === 'raw') setViewMode(saved.viewMode);
        if (typeof saved.preset === 'string') setPreset(saved.preset as ScreenerPresetId);
        if (typeof saved.search === 'string') setSearch(saved.search);
        if (saved.filters && typeof saved.filters === 'object') {
          setFilters({ ...EMPTY_RANGE_FILTERS, ...saved.filters });
        }
        if (typeof saved.sortField === 'string') setSortField(saved.sortField as ScreenerSortField);
        if (saved.sortDir === 'asc' || saved.sortDir === 'desc') setSortDir(saved.sortDir);
      }
    } catch {
      // Ignore storage access errors in private browsing / SSR
    }
  }, []);

  // Persist screener filters whenever they change after hydration
  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(
          SCREENER_STORAGE_KEY,
          JSON.stringify({ assetTab, viewMode, preset, search, filters, sortField, sortDir })
        );
      }
    } catch {
      // Ignore quota / storage errors
    }
  }, [assetTab, viewMode, preset, search, filters, sortField, sortDir]);

  const fetchScreener = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let allData: Record<string, unknown>[] = [];
      let myRows: Record<string, unknown>[] = [];

      // Primary: server-cached route (service role + 15m CDN cache, avoids anon timeout)
      let loadedFromApi = false;
      try {
        const res = await fetch('/api/screener');
        if (res.ok) {
          const json = (await res.json()) as { rows?: Record<string, unknown>[]; multiYear?: Record<string, unknown>[] };
          if (Array.isArray(json.rows) && json.rows.length > 0) {
            allData = json.rows;
            myRows = json.multiYear || [];
            loadedFromApi = true;
          }
        }
      } catch {
        // fall through to direct Supabase
      }

      if (!loadedFromApi) {
        // Fallback: page in 1,000-row chunks so PostgREST's default cap never drops assets
        const PAGE_SIZE = 1000;
        for (let from = 0; ; from += PAGE_SIZE) {
          const { data, error: supaErr } = await supabase
            .from('v_asset_screener')
            .select('*')
            .order('asset_id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);

          if (supaErr) throw supaErr;
          const batch = (data || []) as Record<string, unknown>[];
          allData.push(...batch);
          if (batch.length < PAGE_SIZE) break;
        }
        const { data: myData } = await supabase
          .from('v_multi_year_fundamentals')
          .select('*')
          .limit(2000);
        myRows = (myData || []) as Record<string, unknown>[];
      }

      // Multi-year US GAAP summary (non-fatal if unavailable)
      const multiYearMap = new Map<string, MultiYearFundamentalMetrics>();
      for (const m of myRows) {
        const aid = String(m.asset_id ?? '');
        if (!aid) continue;
        multiYearMap.set(aid, {
          asset_id: aid,
          symbol: String(m.symbol ?? ''),
          accounting_basis: String(m.accounting_basis ?? 'US_GAAP'),
          annual_years: Number(m.annual_years ?? 0),
          latest_period_end: m.latest_period_end ? String(m.latest_period_end) : null,
          rev_cagr_5y_pct: toNum(m.rev_cagr_5y_pct),
          fcf_reported_years_5y: Number(m.fcf_reported_years_5y ?? 0),
          fcf_positive_years_5y: Number(m.fcf_positive_years_5y ?? 0),
          roe_reported_years_5y: Number(m.roe_reported_years_5y ?? 0),
          avg_roe_5y_pct: toNum(m.avg_roe_5y_pct),
          min_roe_5y_pct: toNum(m.min_roe_5y_pct),
          pe_valid_years_5y: Number(m.pe_valid_years_5y ?? 0),
          pe_median_5y: toNum(m.pe_median_5y),
        });
      }

      const parsed: ScreenerRow[] = allData.map((r: Record<string, unknown>) => ({
        asset_id: String(r.asset_id ?? ''),
        symbol: String(r.symbol ?? ''),
        name: String(r.name ?? ''),
        asset_class: (r.asset_class as ScreenerRow['asset_class']) || 'stock',
        market: (r.market as ScreenerRow['market']) || 'US',
        currency: (r.currency as ScreenerRow['currency']) || 'USD',
        sector: r.sector ? String(r.sector) : null,
        latest_date: r.latest_date ? String(r.latest_date) : null,
        latest_price: toNum(r.latest_price),
        volume: toNum(r.volume),
        volume_ratio: toNum(r.volume_ratio),
        ema_20: toNum(r.ema_20),
        ema_50: toNum(r.ema_50),
        ema_200: toNum(r.ema_200),
        rsi_14: toNum(r.rsi_14),
        atr_14: toNum(r.atr_14),
        atr_pct: toNum(r.atr_pct),
        high_52w: toNum(r.high_52w),
        low_52w: toNum(r.low_52w),
        high_52w_dist_pct: toNum(r.high_52w_dist_pct),
        pe_ratio: toNum(r.pe_ratio),
        rev_growth_pct: toNum(r.rev_growth_pct),
        eps_growth_pct: toNum(r.eps_growth_pct),
        operating_margin_pct: toNum(r.operating_margin_pct),
        roe_pct: toNum(r.roe_pct),
        debt_to_equity_ratio: toNum(r.debt_to_equity_ratio),
        dividend_yield_pct: toNum(r.dividend_yield_pct),
        expense_ratio_pct: toNum(r.expense_ratio_pct),
        aum: toNum(r.aum),
        market_cap: toNum(r.market_cap),
        analyst_upside_pct: toNum(r.analyst_upside_pct),
        fundamentals_updated_at: r.fundamentals_updated_at ? String(r.fundamentals_updated_at) : null,
        active_signal_strategy: r.active_signal_strategy ? String(r.active_signal_strategy) : null,
        active_signal_confidence: toNum(r.active_signal_confidence),
        active_signal_rr: toNum(r.active_signal_rr),
        growth_score: toNum(r.growth_score),
        strength_score: toNum(r.strength_score),
        value_score: toNum(r.value_score),
        value_band: (r.value_band as ScreenerRow['value_band']) || null,
        composite_score: toNum(r.composite_score),
        multi_year: multiYearMap.get(String(r.asset_id ?? '')) ?? null,
      }));

      setRows(parsed);
    } catch (err: unknown) {
      console.error('[useScreenerData] Failed to load v_asset_screener:', err);
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message?: unknown }).message)
          : 'Failed to load screener data';
      setError(msg || 'Failed to load screener data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchScreener();
  }, [fetchScreener]);

  const sectors = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => {
      if (r.sector) set.add(r.sector);
    });
    return Array.from(set).sort();
  }, [rows]);

  const handleSort = useCallback(
    (field: ScreenerSortField) => {
      // Disallow sorting by raw price when mixed currencies are shown
      if (field === 'latest_price' && assetTab === 'all') return;
      if (sortField === field) {
        setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
      } else {
        setSortField(field);
        setSortDir(field === 'symbol' ? 'asc' : 'desc');
      }
    },
    [assetTab, sortField]
  );

  const resetAllFilters = useCallback(() => {
    setPreset('none');
    setSearch('');
    setFilters(EMPTY_RANGE_FILTERS);
    setMultiYearFilters(EMPTY_MULTI_YEAR_FILTERS);
  }, []);

  const { filteredRows, hiddenNoDataCount } = useMemo(() => {
    let hiddenForNull = 0;

    // 1. Asset tab + text search (normalize Turkish İ/ı/diacritics so "banvit" matches "BANVİT")
    const q = normalizeSearch(search.trim());
    const tabMatches = rows.filter((r) => {
      if (assetTab === 'us_stock' && !(r.asset_class === 'stock' && r.market === 'US')) return false;
      if (assetTab === 'bist_stock' && !(r.asset_class === 'stock' && r.market === 'BIST')) return false;
      if (assetTab === 'etf' && r.asset_class !== 'etf') return false;
      if (assetTab === 'reit_bdc' && !isReitOrBdc(r)) return false;
      if (assetTab === 'tefas' && r.market !== 'TEFAS') return false;
      if (q && !normalizeSearch(r.symbol).includes(q) && !normalizeSearch(r.name).includes(q)) return false;
      return true;
    });

    const peMin = toNum(filters.peMin);
    const peMax = toNum(filters.peMax);
    const revMin = toNum(filters.revGrowthMin);
    const rsiMin = toNum(filters.rsiMin);
    const rsiMax = toNum(filters.rsiMax);
    const distMin = toNum(filters.high52wDistMin);
    const divMin = toNum(filters.divYieldMin);
    const expMax = toNum(filters.expenseRatioMax);

    const passed = tabMatches.filter((r) => {
      // 2. Preset rules
      if (preset === 'lower_risk') {
        const atrLimit = r.market === 'BIST' ? 4.0 : 2.5;
        if (r.strength_score === null || r.value_band === null || r.atr_pct === null) {
          hiddenForNull++;
          return false;
        }
        if (!(r.strength_score >= 7.5 && (r.value_band === 'Undervalued' || r.value_band === 'Fair') && r.atr_pct < atrLimit)) {
          return false;
        }
      } else if (preset === 'high_growth') {
        const growthMin = r.market === 'BIST' ? 50.0 : 15.0;
        if (r.rev_growth_pct === null || r.eps_growth_pct === null) {
          hiddenForNull++;
          return false;
        }
        if (!(r.rev_growth_pct > growthMin && r.eps_growth_pct > growthMin)) return false;
      } else if (preset === 'oversold') {
        if (r.rsi_14 === null || r.latest_price === null || r.ema_200 === null) {
          hiddenForNull++;
          return false;
        }
        if (!(r.rsi_14 < 35 && r.latest_price > r.ema_200)) return false;
      } else if (preset === 'active_signals') {
        if (!r.active_signal_strategy) return false;
      } else if (preset === 'low_cost_etf') {
        if (r.asset_class !== 'etf') return false;
        if (r.expense_ratio_pct === null) {
          hiddenForNull++;
          return false;
        }
        if (!(r.expense_ratio_pct < 0.25)) return false;
      }

      // 3. Custom Range Filters (exclude nulls when active & count them)
      if (peMin !== null || peMax !== null) {
        if (r.pe_ratio === null || r.pe_ratio <= 0) {
          hiddenForNull++;
          return false;
        }
        if (peMin !== null && r.pe_ratio < peMin) return false;
        if (peMax !== null && r.pe_ratio > peMax) return false;
      }
      if (revMin !== null) {
        if (r.rev_growth_pct === null) {
          hiddenForNull++;
          return false;
        }
        if (r.rev_growth_pct < revMin) return false;
      }
      if (rsiMin !== null || rsiMax !== null) {
        if (r.rsi_14 === null) {
          hiddenForNull++;
          return false;
        }
        if (rsiMin !== null && r.rsi_14 < rsiMin) return false;
        if (rsiMax !== null && r.rsi_14 > rsiMax) return false;
      }
      if (distMin !== null) {
        if (r.high_52w_dist_pct === null) {
          hiddenForNull++;
          return false;
        }
        if (r.high_52w_dist_pct < distMin) return false;
      }
      if (divMin !== null) {
        if (r.dividend_yield_pct === null) {
          hiddenForNull++;
          return false;
        }
        if (r.dividend_yield_pct < divMin) return false;
      }
      if (expMax !== null) {
        if (r.expense_ratio_pct === null) {
          hiddenForNull++;
          return false;
        }
        if (r.expense_ratio_pct > expMax) return false;
      }
      if (filters.sector && r.sector !== filters.sector) return false;

      // 4. Multi-Year US GAAP Filters (strictly scoped by accounting_basis)
      if (hasActiveMultiYearFilters(multiYearFilters)) {
        if (!matchesMultiYearFilters(r.multi_year, multiYearFilters, r.market, r.pe_ratio)) {
          if (!r.multi_year) hiddenForNull++;
          return false;
        }
      }

      return true;
    });

    // 4. Sort (nulls always last)
    const effectiveSort: ScreenerSortField =
      sortField === 'latest_price' && assetTab === 'all' ? 'composite_score' : sortField;

    const sorted = [...passed].sort((a, b) => {
      if (effectiveSort === 'symbol') {
        return sortDir === 'asc'
          ? a.symbol.localeCompare(b.symbol)
          : b.symbol.localeCompare(a.symbol);
      }
      const av = a[effectiveSort];
      const bv = b[effectiveSort];
      if (av === null && bv === null) return a.symbol.localeCompare(b.symbol);
      if (av === null) return 1;
      if (bv === null) return -1;
      return sortDir === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
    });

    return { filteredRows: sorted, hiddenNoDataCount: hiddenForNull };
  }, [rows, assetTab, search, preset, filters, multiYearFilters, sortField, sortDir]);

  return {
    rows,
    filteredRows,
    hiddenNoDataCount,
    loading,
    error,
    refetch: fetchScreener,
    assetTab,
    setAssetTab,
    viewMode,
    setViewMode,
    preset,
    setPreset,
    search,
    setSearch,
    filters,
    setFilters,
    multiYearFilters,
    setMultiYearFilters,
    sectors,
    sortField,
    sortDir,
    handleSort,
    resetAllFilters,
  };
}
