'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  SlidersHorizontal,
  ArrowUpDown,
  RotateCcw,
  GitCompare,
  Info,
  AlertCircle,
  Plus,
  Star,
  Trash2,
  PanelRightOpen,
} from 'lucide-react';
import { buildStockDetailHref } from '../lib/stockWorkspaceHelpers';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../context/AuthContext';
import {
  useScreenerData,
  isFundamentalsStale,
  type ScreenerAssetTab,
  type ScreenerPresetId,
  type ScreenerRow,
} from '../hooks/useScreenerData';
import ScreenerCompareModal from './ScreenerCompareModal';
import ScreenerAssetDrawer from './ScreenerAssetDrawer';
import SuperinvestorStrategiesView from './SuperinvestorStrategiesView';
import { getValuationZoneMeta } from '../lib/screenerEvaluation';

const ASSET_TABS: { id: ScreenerAssetTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'us_stock', label: 'US Stocks' },
  { id: 'bist_stock', label: 'BIST' },
  { id: 'etf', label: 'ETFs' },
  { id: 'reit_bdc', label: 'REITs & BDCs' },
  { id: 'tefas', label: 'TEFAS' },
];

const PRESETS: { id: ScreenerPresetId; label: string; desc: string }[] = [
  { id: 'lower_risk', label: 'Lower-Risk', desc: 'Strength ≥ 7.5, Fair/Undervalued, low ATR%' },
  { id: 'high_growth', label: 'High Growth', desc: 'Rev & EPS > 15% (US) / > 50% (BIST)' },
  { id: 'oversold', label: 'Oversold', desc: 'RSI < 35 & Price > 200 EMA' },
  { id: 'active_signals', label: 'Active Signals', desc: 'Open trade signal' },
  { id: 'low_cost_etf', label: 'Low-Cost ETFs', desc: 'Expense Ratio < 0.25%' },
];

const currencySymbol = (c: string) => (c === 'TRY' ? '₺' : c === 'EUR' ? '€' : '$');

function valueBandStyle(band: ScreenerRow['value_band']) {
  return getValuationZoneMeta(band)?.badgeClass || 'bg-slate-800 text-slate-400 border-slate-700';
}

export default function ScreenerView({
  onSelectTicker,
  onAddAsset,
}: {
  onSelectTicker?: (symbol: string) => void;
  onAddAsset?: () => void;
} = {}) {
  const {
    rows,
    filteredRows,
    hiddenNoDataCount,
    loading,
    error,
    refetch,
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
    handleSort,
    resetAllFilters,
  } = useScreenerData();

  const { session, isAdmin } = useAuth();
  const [showFilterDrawer, setShowFilterDrawer] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);
  const [showStrategies, setShowStrategies] = useState(false);
  const [inspectedAsset, setInspectedAsset] = useState<ScreenerRow | null>(null);
  const [watchlistIds, setWatchlistIds] = useState<Set<string>>(new Set());

  const handleAdminDeactivate = async (row: ScreenerRow) => {
    if (!isAdmin || !session?.access_token) return;
    const confirmed = window.confirm(
      `Deactivate ${row.symbol} globally for ALL users? (Historical data is preserved, but it will be hidden from the Screener.)`
    );
    if (!confirmed) return;

    const res = await fetch('/api/admin/assets/deactivate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ assetId: row.asset_id, symbol: row.symbol }),
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      alert(errJson?.error || 'Failed to deactivate asset');
      return;
    }
    setSelectedIds((prev) => prev.filter((id) => id !== row.asset_id));
    refetch();
  };

  useEffect(() => {
    let cancelled = false;
    supabase
      .from('watchlist_items')
      .select('asset_id')
      .then(({ data }) => {
        if (!cancelled && Array.isArray(data)) {
          setWatchlistIds(new Set(data.map((d: any) => String(d.asset_id))));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleWatchlist = async (assetId: string) => {
    const wasIn = watchlistIds.has(assetId);
    // Optimistic update
    setWatchlistIds((prev) => {
      const next = new Set(prev);
      if (wasIn) next.delete(assetId);
      else next.add(assetId);
      return next;
    });

    const { error: wlErr } = wasIn
      ? await supabase.from('watchlist_items').delete().eq('asset_id', assetId)
      : await supabase.from('watchlist_items').insert({ asset_id: assetId });

    if (wlErr) {
      // Rollback on error
      console.warn('Watchlist toggle failed:', wlErr.message);
      setWatchlistIds((prev) => {
        const next = new Set(prev);
        if (wasIn) next.add(assetId);
        else next.delete(assetId);
        return next;
      });
    }
  };

  const isFundOnlyTab = assetTab === 'etf' || assetTab === 'tefas';

  const selectedItems = useMemo(
    () => rows.filter((r) => selectedIds.includes(r.asset_id)),
    [rows, selectedIds]
  );

  const toggleSelect = (assetId: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(assetId)) return prev.filter((id) => id !== assetId);
      if (prev.length >= 4) return prev;
      return [...prev, assetId];
    });
  };

  const scoreTooltip = (r: ScreenerRow) => {
    if (r.asset_class !== 'stock') return 'Equity score not applicable to funds';
    if (r.composite_score === null) return 'Insufficient fundamental pillars (< 2 available)';
    const bounds = r.market === 'BIST' ? 'BIST bounds: Growth 0..120%, P/E 3..25' : 'US bounds: Growth -20..50%, P/E 5..50';
    const staleNote = isFundamentalsStale(r.fundamentals_updated_at) ? ' · Stale (>120d)' : '';
    return `Growth (40%): ${r.growth_score ?? 'N/A'} | Strength (35%): ${r.strength_score ?? 'N/A'} | Value (25%): ${r.value_score ?? 'N/A'} · ${bounds}${staleNote}`;
  };

  return (
    <div className="space-y-4">
      {/* Top Controls Bar */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Asset Switcher */}
          <div className="flex flex-wrap items-center gap-1 bg-slate-950/70 p-1 rounded-xl border border-slate-800">
            {ASSET_TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setShowStrategies(false);
                  setAssetTab(t.id);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  !showStrategies && assetTab === t.id
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
            <button
              onClick={() => setShowStrategies(true)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                showStrategies
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-emerald-400/90 hover:text-emerald-300 hover:bg-emerald-500/10'
              }`}
            >
              🏆 Strategies
            </button>
          </div>

          {/* Search + Score/Raw Toggle + Filter Drawer */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ticker or name..."
                className="bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 w-44 sm:w-56"
              />
            </div>

            {!isFundOnlyTab && (
              <div className="flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                <button
                  onClick={() => setViewMode('score')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                    viewMode === 'score' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Score
                </button>
                <button
                  onClick={() => setViewMode('raw')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                    viewMode === 'raw' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Raw
                </button>
              </div>
            )}

            <button
              onClick={() => setShowFilterDrawer((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                showFilterDrawer
                  ? 'bg-indigo-600/20 border-indigo-500/50 text-indigo-300'
                  : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Filters
            </button>

            {onAddAsset && (
              <button
                type="button"
                onClick={onAddAsset}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Stock
              </button>
            )}
          </div>
        </div>

        {/* Preset Pills */}
        {!showStrategies && (
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => setPreset(preset === p.id ? 'none' : p.id)}
              title={p.desc}
              className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                preset === p.id
                  ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}

          {/* Step 4c: 5Y Multi-Year US GAAP Filter Pills (strictly scoped by accounting basis) */}
          <span className="h-4 w-px bg-slate-800 mx-0.5 hidden sm:inline-block" />
          <button
            type="button"
            disabled={assetTab === 'bist_stock'}
            title={
              assetTab === 'bist_stock'
                ? 'US GAAP only — BIST multi-year backfill in progress'
                : '5-year Revenue CAGR >= 10% across 6 annual US GAAP filings'
            }
            onClick={() =>
              setMultiYearFilters((prev) => ({
                ...prev,
                revCagr5yMin: prev.revCagr5yMin === 10 ? null : 10,
              }))
            }
            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
              assetTab === 'bist_stock'
                ? 'bg-slate-950/30 border-slate-800/60 text-slate-600 cursor-not-allowed'
                : multiYearFilters.revCagr5yMin === 10
                  ? 'bg-blue-500/20 border-blue-500/50 text-blue-300'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            5Y Rev CAGR ≥ 10% (US)
          </button>
          <button
            type="button"
            disabled={assetTab === 'bist_stock'}
            title={
              assetTab === 'bist_stock'
                ? 'US GAAP only — BIST multi-year backfill in progress'
                : 'Positive Free Cash Flow in all 5 of the last 5 annual US GAAP filings'
            }
            onClick={() =>
              setMultiYearFilters((prev) => ({
                ...prev,
                consistentPositiveFcf5y: !prev.consistentPositiveFcf5y,
              }))
            }
            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
              assetTab === 'bist_stock'
                ? 'bg-slate-950/30 border-slate-800/60 text-slate-600 cursor-not-allowed'
                : multiYearFilters.consistentPositiveFcf5y
                  ? 'bg-blue-500/20 border-blue-500/50 text-blue-300'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            Positive FCF 5/5Y (US)
          </button>
          <button
            type="button"
            disabled={assetTab === 'bist_stock'}
            title={
              assetTab === 'bist_stock'
                ? 'US GAAP only — BIST multi-year backfill in progress'
                : '5-year average ROE >= 15% across 5 annual US GAAP filings'
            }
            onClick={() =>
              setMultiYearFilters((prev) => ({
                ...prev,
                avgRoe5yMin: prev.avgRoe5yMin === 15 ? null : 15,
              }))
            }
            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
              assetTab === 'bist_stock'
                ? 'bg-slate-950/30 border-slate-800/60 text-slate-600 cursor-not-allowed'
                : multiYearFilters.avgRoe5yMin === 15
                  ? 'bg-blue-500/20 border-blue-500/50 text-blue-300'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            5Y Avg ROE ≥ 15% (US)
          </button>
          <button
            type="button"
            disabled={assetTab === 'bist_stock'}
            title={
              assetTab === 'bist_stock'
                ? 'US GAAP only — BIST multi-year backfill in progress'
                : 'Current TTM P/E below 5-year median annual filing-date P/E (requires >= 4 positive-EPS years)'
            }
            onClick={() =>
              setMultiYearFilters((prev) => ({
                ...prev,
                peBelow5yMedian: !prev.peBelow5yMedian,
              }))
            }
            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
              assetTab === 'bist_stock'
                ? 'bg-slate-950/30 border-slate-800/60 text-slate-600 cursor-not-allowed'
                : multiYearFilters.peBelow5yMedian
                  ? 'bg-blue-500/20 border-blue-500/50 text-blue-300'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            P/E &lt; 5Y Median (US)
          </button>

          {hiddenNoDataCount > 0 && (
            <span className="ml-auto text-[11px] text-slate-400 inline-flex items-center gap-1">
              <Info className="w-3 h-3" />
              {hiddenNoDataCount} hidden (no data)
            </span>
          )}
        </div>
        )}

        {/* Collapsible Filter Drawer */}
        {!showStrategies && showFilterDrawer && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2 pt-3 border-t border-slate-800">
            <input
              type="number"
              placeholder="Min P/E"
              value={filters.peMin}
              onChange={(e) => setFilters({ ...filters, peMin: e.target.value })}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
            />
            <input
              type="number"
              placeholder="Max P/E"
              value={filters.peMax}
              onChange={(e) => setFilters({ ...filters, peMax: e.target.value })}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
            />
            <input
              type="number"
              placeholder="Min Rev Gr %"
              value={filters.revGrowthMin}
              onChange={(e) => setFilters({ ...filters, revGrowthMin: e.target.value })}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
            />
            <input
              type="number"
              placeholder="Max RSI"
              value={filters.rsiMax}
              onChange={(e) => setFilters({ ...filters, rsiMax: e.target.value })}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
            />
            <input
              type="number"
              placeholder="Min Div Yield %"
              value={filters.divYieldMin}
              onChange={(e) => setFilters({ ...filters, divYieldMin: e.target.value })}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
            />
            <input
              type="number"
              step="0.05"
              placeholder="Max Exp Ratio %"
              value={filters.expenseRatioMax}
              onChange={(e) => setFilters({ ...filters, expenseRatioMax: e.target.value })}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
            />
            <select
              value={filters.sector}
              onChange={(e) => setFilters({ ...filters, sector: e.target.value })}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">All Sectors</option>
              {sectors.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              onClick={resetAllFilters}
              className="inline-flex items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        )}
      </div>

      {showStrategies ? (
        <SuperinvestorStrategiesView onSelectTicker={onSelectTicker} />
      ) : (
      <>
      {/* Error State */}
      {error && (
        <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-4 flex items-center justify-between text-sm text-rose-300">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            {error}
          </span>
          <button onClick={refetch} className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold">
            Retry
          </button>
        </div>
      )}

      {/* Table */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400 bg-slate-950/60">
                <th className="px-3 py-3 w-10 sticky left-0 bg-slate-950 z-10">Sel</th>
                <th
                  onClick={() => handleSort('symbol')}
                  className="px-3 py-3 cursor-pointer hover:text-white sticky left-10 bg-slate-950 z-10 min-w-[120px]"
                >
                  <span className="inline-flex items-center gap-1">
                    Ticker <ArrowUpDown className="w-3 h-3" />
                  </span>
                </th>

                {!isFundOnlyTab && viewMode === 'score' && (
                  <>
                    <th
                      onClick={() => handleSort('composite_score')}
                      className="px-3 py-3 cursor-pointer hover:text-white text-center"
                    >
                      <span className="inline-flex items-center gap-1">
                        Score <ArrowUpDown className="w-3 h-3" />
                      </span>
                    </th>
                    <th className="px-3 py-3" title="Valuation pillar only (independent of composite score)">
                      Value Band
                    </th>
                  </>
                )}

                {!isFundOnlyTab && viewMode === 'raw' && (
                  <>
                    <th onClick={() => handleSort('pe_ratio')} className="px-3 py-3 cursor-pointer hover:text-white text-right">P/E</th>
                    <th onClick={() => handleSort('rev_growth_pct')} className="px-3 py-3 cursor-pointer hover:text-white text-right">Rev Gr.</th>
                    <th onClick={() => handleSort('operating_margin_pct')} className="px-3 py-3 cursor-pointer hover:text-white text-right">Margin</th>
                    <th onClick={() => handleSort('roe_pct')} className="px-3 py-3 cursor-pointer hover:text-white text-right">ROE</th>
                    <th onClick={() => handleSort('debt_to_equity_ratio')} className="px-3 py-3 cursor-pointer hover:text-white text-right">D/E</th>
                  </>
                )}

                {assetTab === 'etf' && (
                  <th onClick={() => handleSort('expense_ratio_pct')} className="px-3 py-3 cursor-pointer hover:text-white text-right">
                    Exp. Ratio
                  </th>
                )}

                <th
                  onClick={() => handleSort('latest_price')}
                  className={`px-3 py-3 text-right ${assetTab === 'all' ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:text-white'}`}
                  title={assetTab === 'all' ? 'Price sort disabled across mixed currencies' : 'Sort by price'}
                >
                  Price
                </th>
                <th onClick={() => handleSort('rsi_14')} className="px-3 py-3 cursor-pointer hover:text-white text-right">
                  RSI
                </th>
                <th className="px-3 py-3 text-right" title="Today's volume vs 20-day average">
                  Vol
                </th>
                <th onClick={() => handleSort('high_52w_dist_pct')} className="px-3 py-3 cursor-pointer hover:text-white text-right">
                  52W Dist
                </th>
                <th className="px-3 py-3">Signal</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-800/60 text-sm">
              {loading ? (
                Array.from({ length: 8 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td colSpan={10} className="px-4 py-3">
                      <div className="h-4 bg-slate-800 rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-slate-400">
                    <p className="mb-3">No assets match the current filters.</p>
                    <button
                      onClick={resetAllFilters}
                      className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                    >
                      Reset Filters
                    </button>
                  </td>
                </tr>
              ) : (
                filteredRows.slice(0, 150).map((r) => {
                  const isSelected = selectedIds.includes(r.asset_id);
                  const disableCheckbox = !isSelected && selectedIds.length >= 4;
                  return (
                    <tr key={r.asset_id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="px-3 py-2.5 sticky left-0 bg-slate-900/95 z-10">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={disableCheckbox}
                          onChange={() => toggleSelect(r.asset_id)}
                          className="rounded border-slate-600 bg-slate-950 text-indigo-500 disabled:opacity-30 cursor-pointer"
                          aria-label={`Select ${r.symbol}`}
                        />
                      </td>
                      <td className="px-3 py-2.5 sticky left-10 bg-slate-900/95 z-10">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleWatchlist(r.asset_id)}
                            className={
                              watchlistIds.has(r.asset_id)
                                ? 'text-amber-400 hover:text-amber-300'
                                : 'text-slate-600 hover:text-amber-400'
                            }
                            title={watchlistIds.has(r.asset_id) ? 'Remove from Watchlist' : 'Add to Watchlist'}
                            aria-label={`Watchlist ${r.symbol}`}
                          >
                            <Star className={`w-3.5 h-3.5 ${watchlistIds.has(r.asset_id) ? 'fill-amber-400' : ''}`} />
                          </button>
                          <a
                            href={buildStockDetailHref(r.symbol, 'screener', r.market)}
                            onClick={(e) => {
                              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
                              e.preventDefault();
                              if (typeof window !== 'undefined' && window.innerWidth >= 768 && onSelectTicker) {
                                onSelectTicker(r.symbol);
                              } else {
                                setInspectedAsset(r);
                              }
                            }}
                            className="font-bold text-white hover:text-indigo-400 text-left"
                          >
                            {r.symbol}
                          </a>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                            {r.market}
                          </span>
                          <button
                            type="button"
                            onClick={() => setInspectedAsset(r)}
                            className="hidden md:inline-flex p-0.5 text-slate-500 hover:text-indigo-400 transition-colors cursor-pointer"
                            title="Quick Peek Drawer"
                            aria-label={`Quick peek ${r.symbol}`}
                          >
                            <PanelRightOpen className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[140px]">{r.name}</div>
                      </td>

                      {!isFundOnlyTab && viewMode === 'score' && (
                        <>
                          <td className="px-3 py-2.5 text-center" title={scoreTooltip(r)}>
                            {r.composite_score !== null ? (
                              <span className="font-bold text-white">{r.composite_score.toFixed(1)}</span>
                            ) : (
                              <span className="text-xs text-slate-500">N/A</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {r.value_band ? (
                              <span className={`text-[11px] px-2 py-0.5 rounded-full border ${valueBandStyle(r.value_band)}`}>
                                {r.value_band}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-500">N/A</span>
                            )}
                          </td>
                        </>
                      )}

                      {!isFundOnlyTab && viewMode === 'raw' && (
                        <>
                          <td className="px-3 py-2.5 text-right text-slate-200">
                            {r.pe_ratio !== null && r.pe_ratio > 0 ? `${r.pe_ratio.toFixed(1)}x` : <span className="text-slate-500 text-xs">N/A</span>}
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-200">
                            {r.rev_growth_pct !== null ? `${r.rev_growth_pct.toFixed(1)}%` : <span className="text-slate-500 text-xs">N/A</span>}
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-200">
                            {r.operating_margin_pct !== null ? `${r.operating_margin_pct.toFixed(1)}%` : <span className="text-slate-500 text-xs">N/A</span>}
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-200">
                            {r.roe_pct !== null ? `${r.roe_pct.toFixed(1)}%` : <span className="text-slate-500 text-xs">N/A</span>}
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-200">
                            {r.debt_to_equity_ratio !== null ? r.debt_to_equity_ratio.toFixed(2) : <span className="text-slate-500 text-xs">N/A</span>}
                          </td>
                        </>
                      )}

                      {assetTab === 'etf' && (
                        <td className="px-3 py-2.5 text-right text-slate-200">
                          {r.expense_ratio_pct !== null ? `${r.expense_ratio_pct.toFixed(2)}%` : <span className="text-slate-500 text-xs">N/A</span>}
                        </td>
                      )}

                      <td className="px-3 py-2.5 text-right font-mono text-slate-200">
                        {r.latest_price !== null ? `${currencySymbol(r.currency)}${r.latest_price.toFixed(2)}` : 'N/A'}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-200">
                        {r.rsi_14 !== null ? r.rsi_14.toFixed(0) : <span className="text-slate-500 text-xs">N/A</span>}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs">
                        {r.volume_ratio !== null ? (
                          <span
                            className={
                              r.volume_ratio >= 1.3
                                ? 'text-emerald-400 font-semibold'
                                : r.volume_ratio < 0.7
                                ? 'text-slate-500'
                                : 'text-slate-300'
                            }
                          >
                            {r.volume_ratio.toFixed(1)}x
                          </span>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-300">
                        {r.high_52w_dist_pct !== null ? `${r.high_52w_dist_pct.toFixed(1)}%` : 'N/A'}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          {r.active_signal_strategy ? (
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                              {r.active_signal_strategy}
                            </span>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleAdminDeactivate(r)}
                              className="text-slate-600 hover:text-rose-400 p-1"
                              title={`Admin: deactivate ${r.symbol} globally`}
                              aria-label={`Deactivate ${r.symbol}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {filteredRows.length > 150 && (
          <div className="px-4 py-2 text-xs text-slate-400 border-t border-slate-800 bg-slate-950/50">
            Showing top 150 of {filteredRows.length} matching assets. Use search or filters to narrow down.
          </div>
        )}
      </div>

      {/* Floating Compare Bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 bg-slate-900 border border-indigo-500/50 shadow-2xl rounded-full px-4 py-2 flex items-center gap-3">
          <span className="text-xs font-semibold text-white">
            {selectedIds.length} / 4 selected
          </span>
          <button
            disabled={selectedIds.length < 2}
            onClick={() => setShowCompare(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold"
          >
            <GitCompare className="w-3.5 h-3.5" />
            Compare
          </button>
          <button
            onClick={() => setSelectedIds([])}
            className="text-xs text-slate-400 hover:text-white"
          >
            Clear
          </button>
        </div>
      )}

      {showCompare && (
        <ScreenerCompareModal
          items={selectedItems}
          onClose={() => setShowCompare(false)}
          onRemove={(id) => setSelectedIds((prev) => prev.filter((x) => x !== id))}
          onSelectTicker={onSelectTicker}
        />
      )}

      <ScreenerAssetDrawer
        asset={inspectedAsset}
        allRows={rows}
        onClose={() => setInspectedAsset(null)}
        onOpenFullDetail={onSelectTicker}
        onCompareWithPeer={(peer) => {
          if (!inspectedAsset) return;
          setSelectedIds([inspectedAsset.asset_id, peer.asset_id]);
          setInspectedAsset(null);
          setShowCompare(true);
        }}
      />
      </>
      )}
    </div>
  );
}
