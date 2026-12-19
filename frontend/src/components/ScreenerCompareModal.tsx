'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X, Star, Info, ExternalLink, BookmarkPlus, Check } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import type { ScreenerRow } from '../hooks/useScreenerData';
import {
  buildDividendAdjustedSeries,
  type AssetDividendRow,
  type ReturnSeriesPoint,
} from '../lib/totalReturnMath';

interface ScreenerCompareModalProps {
  items: ScreenerRow[];
  onClose: () => void;
  onRemove: (assetId: string) => void;
  onSelectTicker?: (symbol: string) => void;
}

type RangeKey = '1M' | '3M' | '6M' | '1Y' | 'YTD';

const RANGES: RangeKey[] = ['1M', '3M', '6M', '1Y', 'YTD'];
const LINE_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ec4899'];

const currencySymbol = (c: string) => (c === 'TRY' ? '₺' : c === 'EUR' ? '€' : '$');

function getStartDateIso(range: RangeKey): string {
  const now = new Date();
  if (range === 'YTD') return `${now.getFullYear()}-01-01`;
  const d = new Date(now);
  if (range === '1M') d.setMonth(d.getMonth() - 1);
  else if (range === '3M') d.setMonth(d.getMonth() - 3);
  else if (range === '6M') d.setMonth(d.getMonth() - 6);
  else d.setFullYear(d.getFullYear() - 1);
  return d.toISOString().slice(0, 10);
}

function pickBestId(
  items: ScreenerRow[],
  getter: (r: ScreenerRow) => number | null,
  mode: 'max' | 'min',
  eligible: (r: ScreenerRow) => boolean = () => true
): string | null {
  const candidates = items
    .filter(eligible)
    .map((r) => ({ id: r.asset_id, val: getter(r) }))
    .filter((x): x is { id: string; val: number } => x.val !== null);
  if (candidates.length < 2) return null;
  candidates.sort((a, b) => (mode === 'max' ? b.val - a.val : a.val - b.val));
  return candidates[0].id;
}

function pickRsiTrendWinner(items: ScreenerRow[]): string | null {
  const eligible = items.filter(
    (r) =>
      r.rsi_14 !== null &&
      r.latest_price !== null &&
      r.ema_200 !== null &&
      r.latest_price > r.ema_200 &&
      r.rsi_14 >= 50 &&
      r.rsi_14 <= 60
  );
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => Math.abs((a.rsi_14 ?? 55) - 55) - Math.abs((b.rsi_14 ?? 55) - 55));
  return eligible[0].asset_id;
}

export default function ScreenerCompareModal({
  items,
  onClose,
  onRemove,
  onSelectTicker,
}: ScreenerCompareModalProps) {
  const [range, setRange] = useState<RangeKey>('1Y');
  const [returnMode, setReturnMode] = useState<'total' | 'price'>('total');
  const [rawSeriesByAsset, setRawSeriesByAsset] = useState<Record<string, ReturnSeriesPoint[]>>({});
  const [chartLoading, setChartLoading] = useState(false);
  const [savedWatchlistIds, setSavedWatchlistIds] = useState<Record<string, boolean>>({});

  const handleAddToWatchlist = async (assetId: string) => {
    setSavedWatchlistIds((prev) => ({ ...prev, [assetId]: true }));
    const { error } = await supabase.from('watchlist_items').insert({ asset_id: assetId });
    if (error && !String(error.message || '').toLowerCase().includes('duplicate')) {
      console.warn('Compare watchlist insert failed:', error.message);
      setSavedWatchlistIds((prev) => ({ ...prev, [assetId]: false }));
    }
  };

  const assetIdsKey = items.map((i) => i.asset_id).join(',');

  useEffect(() => {
    if (items.length < 2) return;
    let cancelled = false;
    const loadHistory = async () => {
      setChartLoading(true);
      try {
        const startDate = getStartDateIso(range);
        const ids = items.map((i) => i.asset_id);
        const [priceRes, divRes] = await Promise.all([
          supabase
            .from('price_history')
            .select('asset_id, date, close')
            .in('asset_id', ids)
            .gte('date', startDate)
            .order('date', { ascending: true }),
          supabase
            .from('asset_dividends')
            .select('asset_id, ex_date, amount, gross_amount, net_amount, review_status')
            .in('asset_id', ids)
            .gte('ex_date', startDate)
            .order('ex_date', { ascending: true }),
        ]);

        if (priceRes.error || cancelled) return;
        const data = priceRes.data;

        const divsByAsset: Record<string, AssetDividendRow[]> = {};
        if (!divRes.error && Array.isArray(divRes.data)) {
          divRes.data.forEach((row: AssetDividendRow & { asset_id: string }) => {
            if (!divsByAsset[row.asset_id]) divsByAsset[row.asset_id] = [];
            divsByAsset[row.asset_id].push(row);
          });
        }

        const grouped: Record<string, Map<string, number>> = {};
        const allDatesSet = new Set<string>();
        (data || []).forEach((row: { asset_id: string; date: string; close: number }) => {
          const close = Number(row.close);
          if (!Number.isFinite(close) || close <= 0) return;
          if (!grouped[row.asset_id]) grouped[row.asset_id] = new Map();
          grouped[row.asset_id].set(row.date, close);
          allDatesSet.add(row.date);
        });

        // Align all series on a common sorted calendar with forward-fill starting at the first common date
        const sortedDates = Array.from(allDatesSet).sort();
        const activeIds = ids.filter((id) => grouped[id] && grouped[id].size > 0);
        const firstCommonDate = sortedDates.find((d) =>
          activeIds.every((id) => {
            const firstAssetDate = Array.from(grouped[id].keys()).sort()[0];
            return firstAssetDate !== undefined && firstAssetDate <= d;
          })
        );

        const alignedDates = firstCommonDate
          ? sortedDates.filter((d) => d >= firstCommonDate)
          : sortedDates;

        const normalized: Record<string, ReturnSeriesPoint[]> = {};
        activeIds.forEach((id) => {
          const map = grouped[id];
          let lastClose: number | null = null;
          // Seed lastClose from latest date <= alignedDates[0]
          for (const d of sortedDates) {
            if (alignedDates.length > 0 && d > alignedDates[0]) break;
            if (map.has(d)) lastClose = map.get(d)!;
          }
          if (lastClose === null || lastClose <= 0) return;

          const alignedBars: { date: string; close: number }[] = [];
          for (const d of alignedDates) {
            if (map.has(d)) lastClose = map.get(d)!;
            if (lastClose !== null) {
              alignedBars.push({ date: d, close: lastClose });
            }
          }
          normalized[id] = buildDividendAdjustedSeries(alignedBars, divsByAsset[id] || []);
        });
        if (!cancelled) setRawSeriesByAsset(normalized);
      } finally {
        if (!cancelled) setChartLoading(false);
      }
    };
    loadHistory();
    return () => {
      cancelled = true;
    };
  }, [assetIdsKey, range, items.length]);

  const seriesByAsset = useMemo(() => {
    const out: Record<string, { date: string; pct: number }[]> = {};
    Object.entries(rawSeriesByAsset).forEach(([id, pts]) => {
      out[id] = pts.map((p) => ({
        date: p.date,
        pct: returnMode === 'total' ? p.totalReturnPct : p.pricePct,
      }));
    });
    return out;
  }, [rawSeriesByAsset, returnMode]);

  const periodReturnByAsset = useMemo(() => {
    const out: Record<string, number | null> = {};
    items.forEach((it) => {
      const pts = seriesByAsset[it.asset_id];
      out[it.asset_id] = pts && pts.length >= 2 ? pts[pts.length - 1].pct : null;
    });
    return out;
  }, [items, seriesByAsset]);

  // Linear-scale SVG chart bounds
  const chartBounds = useMemo(() => {
    const allPcts: number[] = [];
    Object.values(seriesByAsset).forEach((pts) => pts.forEach((p) => allPcts.push(p.pct)));
    if (allPcts.length === 0) return { min: -10, max: 10 };
    const min = Math.min(0, ...allPcts);
    const max = Math.max(0, ...allPcts);
    const pad = Math.max(2, (max - min) * 0.1);
    return { min: min - pad, max: max + pad };
  }, [seriesByAsset]);

  if (items.length < 2) return null;

  const stocks = items.filter((r) => r.asset_class === 'stock');
  const etfs = items.filter((r) => r.asset_class === 'etf');
  const hasStocks = stocks.length > 0;

  const isStock = (r: ScreenerRow) => r.asset_class === 'stock';
  const isEtf = (r: ScreenerRow) => r.asset_class === 'etf';

  // Shared winners
  const returnWinner = pickBestId(items, (r) => periodReturnByAsset[r.asset_id] ?? null, 'max');
  const rsiWinner = pickRsiTrendWinner(items);
  const distWinner = pickBestId(items, (r) => r.high_52w_dist_pct, 'max');
  const atrWinner = pickBestId(items, (r) => r.atr_pct, 'min');

  // Equity-only winners
  const scoreWinner = pickBestId(items, (r) => r.composite_score, 'max', isStock);
  const peWinner = pickBestId(
    items,
    (r) => (r.pe_ratio !== null && r.pe_ratio > 0 ? r.pe_ratio : null),
    'min',
    isStock
  );
  const revWinner = pickBestId(items, (r) => r.rev_growth_pct, 'max', isStock);
  const marginWinner = pickBestId(items, (r) => r.operating_margin_pct, 'max', isStock);
  const roeWinner = pickBestId(items, (r) => r.roe_pct, 'max', isStock);
  const deWinner = pickBestId(items, (r) => r.debt_to_equity_ratio, 'min', isStock);

  // ETF-only winner (only when >= 2 ETFs selected)
  const expenseWinner = etfs.length >= 2 ? pickBestId(items, (r) => r.expense_ratio_pct, 'min', isEtf) : null;

  const renderCell = (value: string, isWinner: boolean, tooltip?: string) => (
    <td
      className={`px-3 py-2.5 text-center text-sm ${
        isWinner ? 'font-semibold text-emerald-400 bg-emerald-500/5' : 'text-slate-200'
      }`}
      title={tooltip}
    >
      <span className="inline-flex items-center gap-1 justify-center">
        {value}
        {isWinner && <Star className="w-3.5 h-3.5 fill-emerald-400 text-emerald-400" />}
      </span>
    </td>
  );

  const W = 680;
  const H = 180;
  const PAD_L = 44;
  const PAD_R = 16;
  const PAD_T = 12;
  const PAD_B = 22;
  const yToPx = (pct: number) =>
    PAD_T + ((chartBounds.max - pct) / Math.max(1e-6, chartBounds.max - chartBounds.min)) * (H - PAD_T - PAD_B);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Compare Assets"
    >
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-white">Side-by-Side Compare</h2>
            <p className="text-xs text-slate-400">
              ★ highlights like-for-like winners (ETFs/TEFAS excluded from equity-only metrics)
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            aria-label="Close compare modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-auto p-4 sm:p-6 space-y-5">
          {/* Normalized Return Chart */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-semibold text-slate-300">
                  {returnMode === 'total'
                    ? 'Total Return (Div-Adjusted, 0%-indexed)'
                    : 'Price Return (0%-indexed)'}
                </span>
                {items.map((it, idx) => {
                  const ret = periodReturnByAsset[it.asset_id];
                  return (
                    <span key={it.asset_id} className="inline-flex items-center gap-1.5 text-xs">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: LINE_COLORS[idx % LINE_COLORS.length] }}
                      />
                      <span className="font-semibold text-white">{it.symbol}</span>
                      <span className={ret !== null && ret >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {ret !== null ? `${ret >= 0 ? '+' : ''}${ret.toFixed(1)}%` : 'N/A'}
                      </span>
                    </span>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-0.5 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setReturnMode('total')}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                      returnMode === 'total' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                    title="Reinvests reported dividends from asset_dividends (gross where available, net fallback on BIST) at each ex-date close"
                  >
                    Total Return (Div-Adj)
                  </button>
                  <button
                    type="button"
                    onClick={() => setReturnMode('price')}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                      returnMode === 'price' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Price Only
                  </button>
                </div>
                <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                  {RANGES.map((rk) => (
                    <button
                      key={rk}
                      onClick={() => setRange(rk)}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                        range === rk ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {rk}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {chartLoading ? (
              <div className="h-[180px] rounded-lg bg-slate-900/60 animate-pulse" />
            ) : (
              <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[180px] overflow-visible">
                {/* 0% baseline */}
                <line
                  x1={PAD_L}
                  x2={W - PAD_R}
                  y1={yToPx(0)}
                  y2={yToPx(0)}
                  stroke="#334155"
                  strokeDasharray="4 4"
                />
                {/* Linear Y-axis labels */}
                {[chartBounds.max, 0, chartBounds.min].map((val, i) => (
                  <text
                    key={i}
                    x={PAD_L - 6}
                    y={yToPx(val) + 3}
                    textAnchor="end"
                    className="fill-slate-500 text-[10px]"
                  >
                    {val >= 0 ? `+${val.toFixed(0)}%` : `${val.toFixed(0)}%`}
                  </text>
                ))}
                {/* Series paths */}
                {items.map((it, idx) => {
                  const pts = seriesByAsset[it.asset_id] || [];
                  if (pts.length < 2) return null;
                  const stepX = (W - PAD_L - PAD_R) / Math.max(1, pts.length - 1);
                  const d = pts
                    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${(PAD_L + i * stepX).toFixed(1)} ${yToPx(p.pct).toFixed(1)}`)
                    .join(' ');
                  return (
                    <path
                      key={it.asset_id}
                      d={d}
                      fill="none"
                      stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                      strokeWidth="2"
                    />
                  );
                })}
              </svg>
            )}
          </div>

          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-800">
                <th className="py-2 pr-3 text-xs font-semibold uppercase tracking-wider text-slate-400 w-44">
                  Metric
                </th>
                {items.map((item) => (
                  <th key={item.asset_id} className="px-3 py-2 text-center min-w-[120px]">
                    <div className="flex flex-col items-center gap-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-white">{item.symbol}</span>
                        <button
                          onClick={() => handleAddToWatchlist(item.asset_id)}
                          disabled={!!savedWatchlistIds[item.asset_id]}
                          className={
                            savedWatchlistIds[item.asset_id]
                              ? 'text-emerald-400'
                              : 'text-slate-400 hover:text-emerald-400'
                          }
                          title={savedWatchlistIds[item.asset_id] ? 'Added to Watchlist' : `Add ${item.symbol} to Watchlist`}
                          aria-label={`Add ${item.symbol} to Watchlist`}
                        >
                          {savedWatchlistIds[item.asset_id] ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <BookmarkPlus className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {onSelectTicker && (
                          <button
                            onClick={() => {
                              onClose();
                              onSelectTicker(item.symbol);
                            }}
                            className="text-slate-400 hover:text-indigo-400"
                            title={`Open ${item.symbol} detail`}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => onRemove(item.asset_id)}
                          className="text-slate-500 hover:text-rose-400"
                          title="Remove from compare"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                        {item.market} · {item.asset_class.toUpperCase()}
                      </span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-800/70">
              {/* Shared Metrics */}
              <tr className="bg-slate-800/40">
                <td colSpan={items.length + 1} className="px-3 py-1.5 text-xs font-semibold text-sky-400 uppercase tracking-wider">
                  Shared Metrics
                </td>
              </tr>
              <tr>
                <td className="py-2.5 pr-3 text-xs text-slate-400">
                  {returnMode === 'total' ? `Total Return (${range}, Div-Adj)` : `Price Return (${range})`}
                </td>
                {items.map((r) => {
                  const ret = periodReturnByAsset[r.asset_id];
                  return renderCell(
                    ret !== null ? `${ret >= 0 ? '+' : ''}${ret.toFixed(1)}%` : 'N/A',
                    returnWinner === r.asset_id
                  );
                })}
              </tr>
              <tr>
                <td className="py-2.5 pr-3 text-xs text-slate-400">Latest Price</td>
                {items.map((r) =>
                  renderCell(
                    r.latest_price !== null ? `${currencySymbol(r.currency)}${r.latest_price.toFixed(2)}` : 'N/A',
                    false
                  )
                )}
              </tr>
              <tr>
                <td className="py-2.5 pr-3 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1" title="Unstarred: higher yield is not inherently better in growth comparisons">
                    Dividend Yield <Info className="w-3 h-3 text-slate-500" />
                  </span>
                </td>
                {items.map((r) =>
                  renderCell(
                    r.dividend_yield_pct !== null ? `${r.dividend_yield_pct.toFixed(2)}%` : 'N/A',
                    false
                  )
                )}
              </tr>
              <tr>
                <td className="py-2.5 pr-3 text-xs text-slate-400" title="Winner: RSI 50–60 while above 200 EMA (closest to 55)">
                  RSI (14) + Trend
                </td>
                {items.map((r) => {
                  const above = r.latest_price !== null && r.ema_200 !== null ? r.latest_price > r.ema_200 : null;
                  const txt =
                    r.rsi_14 !== null
                      ? `${r.rsi_14.toFixed(0)}${above === null ? '' : above ? ' (>200)' : ' (<200)'}`
                      : 'N/A';
                  return renderCell(txt, rsiWinner === r.asset_id);
                })}
              </tr>
              <tr>
                <td className="py-2.5 pr-3 text-xs text-slate-400">52W High Dist.</td>
                {items.map((r) =>
                  renderCell(
                    r.high_52w_dist_pct !== null ? `${r.high_52w_dist_pct.toFixed(1)}%` : 'N/A',
                    distWinner === r.asset_id
                  )
                )}
              </tr>
              <tr>
                <td className="py-2.5 pr-3 text-xs text-slate-400">Volatility (ATR%)</td>
                {items.map((r) =>
                  renderCell(
                    r.atr_pct !== null ? `${r.atr_pct.toFixed(2)}%` : 'N/A',
                    atrWinner === r.asset_id
                  )
                )}
              </tr>

              {/* Equity-Only Metrics */}
              {hasStocks && (
                <>
                  <tr className="bg-slate-800/40">
                    <td colSpan={items.length + 1} className="px-3 py-1.5 text-xs font-semibold text-indigo-400 uppercase tracking-wider">
                      Equity-Only Metrics
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 text-xs text-slate-400">Composite Score</td>
                    {items.map((r) =>
                      renderCell(
                        r.composite_score !== null ? `${r.composite_score.toFixed(1)} / 10` : 'N/A',
                        scoreWinner === r.asset_id,
                        r.asset_class !== 'stock' ? 'Equity score not applicable to funds' : undefined
                      )
                    )}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 text-xs text-slate-400">Value Band (Valuation only)</td>
                    {items.map((r) => renderCell(r.value_band ?? 'N/A', false))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 text-xs text-slate-400">P/E Ratio</td>
                    {items.map((r) =>
                      renderCell(
                        r.asset_class === 'stock' && r.pe_ratio !== null && r.pe_ratio > 0
                          ? `${r.pe_ratio.toFixed(1)}x`
                          : 'N/A',
                        peWinner === r.asset_id
                      )
                    )}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 text-xs text-slate-400">Revenue Growth (1Y)</td>
                    {items.map((r) =>
                      renderCell(
                        r.asset_class === 'stock' && r.rev_growth_pct !== null
                          ? `${r.rev_growth_pct > 0 ? '+' : ''}${r.rev_growth_pct.toFixed(1)}%`
                          : 'N/A',
                        revWinner === r.asset_id
                      )
                    )}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 text-xs text-slate-400">Operating Margin</td>
                    {items.map((r) =>
                      renderCell(
                        r.asset_class === 'stock' && r.operating_margin_pct !== null
                          ? `${r.operating_margin_pct.toFixed(1)}%`
                          : 'N/A',
                        marginWinner === r.asset_id
                      )
                    )}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 text-xs text-slate-400">ROE</td>
                    {items.map((r) =>
                      renderCell(
                        r.asset_class === 'stock' && r.roe_pct !== null ? `${r.roe_pct.toFixed(1)}%` : 'N/A',
                        roeWinner === r.asset_id
                      )
                    )}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 text-xs text-slate-400">Debt / Equity</td>
                    {items.map((r) =>
                      renderCell(
                        r.asset_class === 'stock' && r.debt_to_equity_ratio !== null
                          ? r.debt_to_equity_ratio.toFixed(2)
                          : 'N/A',
                        deWinner === r.asset_id
                      )
                    )}
                  </tr>
                </>
              )}

              {/* ETF-Only Metrics */}
              {etfs.length >= 2 && (
                <>
                  <tr className="bg-slate-800/40">
                    <td colSpan={items.length + 1} className="px-3 py-1.5 text-xs font-semibold text-amber-400 uppercase tracking-wider">
                      ETF-Only Metrics
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 text-xs text-slate-400">Expense Ratio</td>
                    {items.map((r) =>
                      renderCell(
                        r.asset_class === 'etf' && r.expense_ratio_pct !== null
                          ? `${r.expense_ratio_pct.toFixed(2)}%`
                          : 'N/A',
                        expenseWinner === r.asset_id
                      )
                    )}
                  </tr>
                </>
              )}
            </tbody>
          </table>

          {etfs.length === 1 && (
            <div className="text-xs text-slate-400 bg-slate-800/50 border border-slate-700/60 rounded-lg px-3 py-2">
              <span className="font-semibold text-amber-400">{etfs[0].symbol} Expense Ratio:</span>{' '}
              {etfs[0].expense_ratio_pct !== null ? `${etfs[0].expense_ratio_pct.toFixed(2)}%` : 'N/A'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
