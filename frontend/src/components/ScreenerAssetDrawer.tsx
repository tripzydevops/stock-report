'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X, AlertTriangle, CheckCircle2, GitCompare, ExternalLink, Info } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import type { ScreenerRow } from '../hooks/useScreenerData';
import {
  VALUATION_ZONES,
  getValuationZoneMeta,
  evaluateRiskFlags,
  evaluateStrategyMatches,
} from '../lib/screenerEvaluation';

interface ScreenerAssetDrawerProps {
  asset: ScreenerRow | null;
  allRows: ScreenerRow[];
  onClose: () => void;
  onCompareWithPeer: (peer: ScreenerRow) => void;
  onOpenFullDetail?: (symbol: string) => void;
}

type RangeKey = '1M' | '3M' | '6M' | '1Y' | 'YTD';
const RANGES: RangeKey[] = ['1M', '3M', '6M', '1Y', 'YTD'];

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

export default function ScreenerAssetDrawer({
  asset,
  allRows,
  onClose,
  onCompareWithPeer,
  onOpenFullDetail,
}: ScreenerAssetDrawerProps) {
  const [range, setRange] = useState<RangeKey>('6M');
  const [pricePoints, setPricePoints] = useState<{ date: string; close: number }[]>([]);
  const [chartLoading, setChartLoading] = useState(false);
  const [dcfGrowth, setDcfGrowth] = useState<number>(12);
  const [dcfDiscount, setDcfDiscount] = useState<number>(10);
  const [dcfMultiple, setDcfMultiple] = useState<number>(18);

  useEffect(() => {
    if (!asset) return;
    const defaultG = asset.rev_growth_pct !== null ? Math.max(0, Math.min(30, Math.round(asset.rev_growth_pct))) : 10;
    setDcfGrowth(defaultG);
    setDcfDiscount(asset.market === 'BIST' ? 22 : 10);
    setDcfMultiple(asset.market === 'BIST' ? 10 : 18);
  }, [asset?.asset_id]);

  // Deterministic Bull vs. Bear Debate + Risk Veto (TradingAgents-style)
  const debate = useMemo(() => {
    if (!asset) return null;
    const bull: string[] = [];
    const bear: string[] = [];
    if (asset.composite_score !== null && asset.composite_score >= 6.5) {
      bull.push(`Strong composite score (${asset.composite_score.toFixed(1)}/10).`);
    }
    if (asset.value_band === 'Undervalued') bull.push('Trades in the Discounted valuation zone.');
    if (asset.rev_growth_pct !== null && asset.rev_growth_pct > 15) {
      bull.push(`Healthy top-line expansion (+${asset.rev_growth_pct.toFixed(1)}% YoY).`);
    }
    if (asset.latest_price !== null && asset.ema_200 !== null && asset.latest_price > asset.ema_200) {
      bull.push('Uptrend intact (price above 200-day EMA).');
    }
    if (asset.active_signal_strategy) bull.push(`Active technical setup: ${asset.active_signal_strategy}.`);
    if (asset.dividend_yield_pct !== null && asset.dividend_yield_pct >= 4) {
      bull.push(`Meaningful cash yield (${asset.dividend_yield_pct.toFixed(2)}%).`);
    }

    if (asset.value_band === 'Pricey') bear.push('Valuation is Stretched relative to peers/targets.');
    if (asset.latest_price !== null && asset.ema_200 !== null && asset.latest_price < asset.ema_200) {
      bear.push('Trading below 200-day EMA (downtrend / overhead resistance).');
    }
    if (asset.pe_ratio !== null && asset.pe_ratio < 0) bear.push('Unprofitable (negative trailing P/E).');
    if (asset.debt_to_equity_ratio !== null && asset.debt_to_equity_ratio > 1.5) {
      bear.push(`Elevated leverage (D/E ${asset.debt_to_equity_ratio.toFixed(2)}x).`);
    }
    if (asset.rev_growth_pct !== null && asset.rev_growth_pct < 0) {
      bear.push(`Revenue contracting (${asset.rev_growth_pct.toFixed(1)}% YoY).`);
    }

    const veto =
      (asset.pe_ratio !== null && asset.pe_ratio < 0) ||
      (asset.debt_to_equity_ratio !== null && asset.debt_to_equity_ratio > 2.0)
        ? 'CAUTION — Risk Veto Triggered'
        : bull.length >= bear.length
        ? 'CONSTRUCTIVE — Risk Checks Clear'
        : 'NEUTRAL / WAIT — Mixed Signals';

    return { bull, bear, veto };
  }, [asset]);

  // Simple 5Y Earnings-Based Fair Value Estimator (client-side, zero API cost)
  const fairValueEst = useMemo(() => {
    if (!asset || !asset.latest_price || !asset.pe_ratio || asset.pe_ratio <= 0) return null;
    const eps = asset.latest_price / asset.pe_ratio;
    const futureEps = eps * Math.pow(1 + dcfGrowth / 100, 5);
    const futurePrice = futureEps * dcfMultiple;
    const presentVal = futurePrice / Math.pow(1 + dcfDiscount / 100, 5);
    const upsidePct = ((presentVal - asset.latest_price) / asset.latest_price) * 100;
    return { presentVal, upsidePct };
  }, [asset, dcfGrowth, dcfDiscount, dcfMultiple]);

  const riskEval = useMemo(() => (asset ? evaluateRiskFlags(asset) : null), [asset]);
  const strategies = useMemo(() => (asset ? evaluateStrategyMatches(asset) : []), [asset]);

  const sectorPeers = useMemo(() => {
    if (!asset || !asset.sector) return [];
    return allRows
      .filter(
        (r) =>
          r.asset_id !== asset.asset_id &&
          r.market === asset.market &&
          r.sector === asset.sector &&
          r.composite_score !== null
      )
      .sort((a, b) => (b.composite_score ?? 0) - (a.composite_score ?? 0))
      .slice(0, 6);
  }, [asset, allRows]);

  useEffect(() => {
    if (!asset) return;
    let cancelled = false;
    const loadChart = async () => {
      setChartLoading(true);
      try {
        const startDate = getStartDateIso(range);
        const { data, error } = await supabase
          .from('price_history')
          .select('date, close')
          .eq('asset_id', asset.asset_id)
          .gte('date', startDate)
          .order('date', { ascending: true });

        if (!cancelled && !error && Array.isArray(data)) {
          setPricePoints(
            data
              .map((d: any) => ({ date: String(d.date), close: Number(d.close) }))
              .filter((p) => Number.isFinite(p.close) && p.close > 0)
          );
        }
      } finally {
        if (!cancelled) setChartLoading(false);
      }
    };
    loadChart();
    return () => {
      cancelled = true;
    };
  }, [asset?.asset_id, range]);

  const chartStats = useMemo(() => {
    if (pricePoints.length < 2) return null;
    const first = pricePoints[0].close;
    const last = pricePoints[pricePoints.length - 1].close;
    const pct = ((last - first) / first) * 100;
    const vals = pricePoints.map((p) => p.close);
    if (asset?.ema_200 !== null && asset?.ema_200 !== undefined) vals.push(asset.ema_200);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const pad = Math.max(0.01, (max - min) * 0.08);
    return { pct, min: min - pad, max: max + pad, positive: pct >= 0 };
  }, [pricePoints, asset?.ema_200]);

  if (!asset || !riskEval) return null;

  const zoneMeta = getValuationZoneMeta(asset.value_band);
  const pointerPct =
    asset.value_score !== null ? Math.max(2, Math.min(98, ((10 - asset.value_score) / 10) * 100)) : null;

  const W = 560;
  const H = 200;
  const PAD_L = 52;
  const PAD_R = 14;
  const PAD_T = 14;
  const PAD_B = 22;
  const yToPx = (val: number) => {
    if (!chartStats) return H / 2;
    return PAD_T + ((chartStats.max - val) / Math.max(1e-6, chartStats.max - chartStats.min)) * (H - PAD_T - PAD_B);
  };

  const ccy = currencySymbol(asset.currency);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${asset.symbol} Quick Insights`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Sticky Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3.5 border-b border-slate-800 bg-slate-950/60 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-white">{asset.symbol}</h2>
              <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                {asset.market} · {asset.asset_class.toUpperCase()}
              </span>
              {asset.composite_score !== null && (
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
                  Score {asset.composite_score.toFixed(1)} / 10
                </span>
              )}
              {asset.latest_price !== null && (
                <span className="text-sm font-mono font-bold text-white">
                  {ccy}{asset.latest_price.toFixed(2)}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5 truncate max-w-[520px]">
              {asset.name} {asset.sector ? `· ${asset.sector}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {onOpenFullDetail && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFullDetail(asset.symbol);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-xs font-semibold text-indigo-200"
              >
                Full Chart <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              aria-label="Close insights modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 2-Column Body (stacks cleanly on mobile) */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* LEFT COLUMN: Price Chart + Valuation Gauge + Key Metrics */}
            <div className="lg:col-span-7 space-y-5">
              {/* Price Chart */}
              <section className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                      Price Action
                    </h3>
                    {chartStats && (
                      <span
                        className={`text-xs font-mono font-bold px-2 py-0.5 rounded ${
                          chartStats.positive
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-rose-500/15 text-rose-400'
                        }`}
                      >
                        {chartStats.positive ? '+' : ''}
                        {chartStats.pct.toFixed(1)}% ({range})
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                    {RANGES.map((rk) => (
                      <button
                        key={rk}
                        type="button"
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

                {chartLoading ? (
                  <div className="h-[200px] rounded-lg bg-slate-900/60 animate-pulse" />
                ) : pricePoints.length < 2 || !chartStats ? (
                  <div className="h-[200px] flex items-center justify-center text-xs text-slate-500">
                    No price history available for {range}.
                  </div>
                ) : (
                  <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[200px] overflow-visible">
                    <defs>
                      <linearGradient id="priceAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={chartStats.positive ? '#10b981' : '#f43f5e'} stopOpacity="0.28" />
                        <stop offset="100%" stopColor={chartStats.positive ? '#10b981' : '#f43f5e'} stopOpacity="0.0" />
                      </linearGradient>
                    </defs>
                    {/* Y-axis min/mid/max labels */}
                    {[chartStats.max, (chartStats.max + chartStats.min) / 2, chartStats.min].map((v, i) => (
                      <g key={i}>
                        <line x1={PAD_L} x2={W - PAD_R} y1={yToPx(v)} y2={yToPx(v)} stroke="#1e293b" />
                        <text x={PAD_L - 6} y={yToPx(v) + 3} textAnchor="end" className="fill-slate-500 text-[10px]">
                          {ccy}{v.toFixed(v >= 100 ? 0 : 2)}
                        </text>
                      </g>
                    ))}
                    {/* 200-EMA dashed reference line */}
                    {asset.ema_200 !== null && (
                      <g>
                        <line
                          x1={PAD_L}
                          x2={W - PAD_R}
                          y1={yToPx(asset.ema_200)}
                          y2={yToPx(asset.ema_200)}
                          stroke="#f59e0b"
                          strokeDasharray="4 4"
                          strokeWidth="1.2"
                        />
                        <text
                          x={W - PAD_R}
                          y={yToPx(asset.ema_200) - 4}
                          textAnchor="end"
                          className="fill-amber-400 text-[10px]"
                        >
                          200 EMA ({ccy}{asset.ema_200.toFixed(1)})
                        </text>
                      </g>
                    )}
                    {/* Area + Line */}
                    {(() => {
                      const stepX = (W - PAD_L - PAD_R) / Math.max(1, pricePoints.length - 1);
                      const linePath = pricePoints
                        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${(PAD_L + i * stepX).toFixed(1)} ${yToPx(p.close).toFixed(1)}`)
                        .join(' ');
                      const areaPath = `${linePath} L ${(W - PAD_R).toFixed(1)} ${(H - PAD_B).toFixed(1)} L ${PAD_L} ${(H - PAD_B).toFixed(1)} Z`;
                      return (
                        <>
                          <path d={areaPath} fill="url(#priceAreaGrad)" />
                          <path
                            d={linePath}
                            fill="none"
                            stroke={chartStats.positive ? '#10b981' : '#f43f5e'}
                            strokeWidth="2"
                          />
                        </>
                      );
                    })()}
                  </svg>
                )}
              </section>

              {/* 3-Zone Valuation Gauge */}
              <section className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Valuation Position
                  </h3>
                  {zoneMeta ? (
                    <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${zoneMeta.badgeClass}`}>
                      {zoneMeta.label} ({zoneMeta.key})
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500">Insufficient data</span>
                  )}
                </div>

                {pointerPct !== null ? (
                  <div className="space-y-2 pt-2">
                    <div className="relative h-3 rounded-full bg-gradient-to-r from-emerald-500 via-sky-400 to-amber-500">
                      <div
                        className="absolute -top-1.5 w-6 h-6 -ml-3 rounded-full bg-white border-2 border-slate-900 shadow-lg flex items-center justify-center"
                        style={{ left: `${pointerPct}%` }}
                        title={`Value Score: ${asset.value_score?.toFixed(1)} / 10`}
                      >
                        <span className="w-2 h-2 rounded-full bg-slate-900" />
                      </div>
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-400">
                      {VALUATION_ZONES.map((z) => (
                        <span key={z.key}>{z.label}</span>
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-300 pt-1 border-t border-slate-800/80">
                      <span>
                        Analyst Upside:{' '}
                        <strong className={asset.analyst_upside_pct !== null && asset.analyst_upside_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                          {asset.analyst_upside_pct !== null ? `${asset.analyst_upside_pct >= 0 ? '+' : ''}${asset.analyst_upside_pct.toFixed(1)}%` : 'N/A'}
                        </strong>
                      </span>
                      <span>
                        RSI (14): <strong className="text-white">{asset.rsi_14 !== null ? asset.rsi_14.toFixed(0) : 'N/A'}</strong>
                      </span>
                      <span>
                        Vol Ratio:{' '}
                        <strong
                          className={
                            asset.volume_ratio !== null && asset.volume_ratio >= 1.3
                              ? 'text-emerald-400'
                              : asset.volume_ratio !== null && asset.volume_ratio < 0.7
                              ? 'text-slate-500'
                              : 'text-white'
                          }
                        >
                          {asset.volume_ratio !== null ? `${asset.volume_ratio.toFixed(2)}x` : 'N/A'}
                        </strong>
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Valuation score is not available for this asset (funds or missing P/E & analyst target).
                  </p>
                )}
              </section>

              {/* Key Fundamentals Strip */}
              <section className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {[
                  { label: 'P/E', val: asset.pe_ratio !== null && asset.pe_ratio > 0 ? `${asset.pe_ratio.toFixed(1)}x` : 'N/A' },
                  { label: 'Rev Gr.', val: asset.rev_growth_pct !== null ? `${asset.rev_growth_pct.toFixed(1)}%` : 'N/A' },
                  { label: 'Margin', val: asset.operating_margin_pct !== null ? `${asset.operating_margin_pct.toFixed(1)}%` : 'N/A' },
                  { label: 'ROE', val: asset.roe_pct !== null ? `${asset.roe_pct.toFixed(1)}%` : 'N/A' },
                  { label: 'D/E', val: asset.debt_to_equity_ratio !== null ? asset.debt_to_equity_ratio.toFixed(2) : 'N/A' },
                  {
                    label: asset.asset_class === 'etf' ? 'Exp Ratio' : 'Div Yield',
                    val:
                      asset.asset_class === 'etf'
                        ? asset.expense_ratio_pct !== null ? `${asset.expense_ratio_pct.toFixed(2)}%` : 'N/A'
                        : asset.dividend_yield_pct !== null ? `${asset.dividend_yield_pct.toFixed(2)}%` : 'N/A',
                  },
                ].map((m) => (
                  <div key={m.label} className="bg-slate-950/70 border border-slate-800 rounded-lg p-2.5 text-center">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500">{m.label}</div>
                    <div className="text-xs font-bold text-white mt-0.5">{m.val}</div>
                  </div>
                ))}
              </section>

              {/* Interactive 5Y Fair-Value Estimator (Zero API Cost) */}
              {fairValueEst && (
                <section className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                      Interactive 5Y Fair-Value Estimator
                    </h3>
                    <span
                      className={`text-xs font-mono font-bold px-2 py-0.5 rounded ${
                        fairValueEst.upsidePct >= 0
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      Est: {ccy}{fairValueEst.presentVal.toFixed(2)} ({fairValueEst.upsidePct >= 0 ? '+' : ''}
                      {fairValueEst.upsidePct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px] text-slate-300">
                    <label className="space-y-1">
                      <div className="flex justify-between">
                        <span>5Y Growth</span>
                        <span className="font-mono font-bold text-white">{dcfGrowth}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={40}
                        value={dcfGrowth}
                        onChange={(e) => setDcfGrowth(Number(e.target.value))}
                        className="w-full accent-indigo-500"
                      />
                    </label>
                    <label className="space-y-1">
                      <div className="flex justify-between">
                        <span>Exit P/E</span>
                        <span className="font-mono font-bold text-white">{dcfMultiple}x</span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={35}
                        value={dcfMultiple}
                        onChange={(e) => setDcfMultiple(Number(e.target.value))}
                        className="w-full accent-indigo-500"
                      />
                    </label>
                    <label className="space-y-1">
                      <div className="flex justify-between">
                        <span>Discount Rate</span>
                        <span className="font-mono font-bold text-white">{dcfDiscount}%</span>
                      </div>
                      <input
                        type="range"
                        min={6}
                        max={35}
                        value={dcfDiscount}
                        onChange={(e) => setDcfDiscount(Number(e.target.value))}
                        className="w-full accent-indigo-500"
                      />
                    </label>
                  </div>
                </section>
              )}

              {/* Bull vs. Bear Debate + Risk Veto */}
              {debate && (
                <section className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                      Bull vs. Bear & Risk Manager
                    </h3>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-800 text-indigo-300">
                      {debate.veto}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-lg p-2.5 space-y-1">
                      <div className="font-bold text-emerald-400">Bull Case</div>
                      {debate.bull.length === 0 ? (
                        <p className="text-slate-500 text-[11px]">No strong bullish catalysts triggered.</p>
                      ) : (
                        <ul className="list-disc pl-4 space-y-0.5 text-slate-300 text-[11px]">
                          {debate.bull.map((b, i) => (
                            <li key={i}>{b}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="bg-rose-500/5 border border-rose-500/20 rounded-lg p-2.5 space-y-1">
                      <div className="font-bold text-rose-400">Bear Case</div>
                      {debate.bear.length === 0 ? (
                        <p className="text-slate-500 text-[11px]">No major bearish red flags triggered.</p>
                      ) : (
                        <ul className="list-disc pl-4 space-y-0.5 text-slate-300 text-[11px]">
                          {debate.bear.map((b, i) => (
                            <li key={i}>{b}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </section>
              )}
            </div>

            {/* RIGHT COLUMN: Risk Flags + Strategy Match + Sector Peers */}
            <div className="lg:col-span-5 space-y-5">
              {/* Automated Risk Flags */}
              <section className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Automated Risk Flags
                  </h3>
                  <span className="text-[10px] text-slate-500">Informational only</span>
                </div>

                {riskEval.insufficientData ? (
                  <div className="flex items-center gap-2 text-xs text-slate-400 bg-slate-900/70 border border-slate-800 rounded-lg p-3">
                    <Info className="w-4 h-4 text-slate-400 shrink-0" />
                    <span>Insufficient fundamental data to evaluate balance-sheet or earnings flags.</span>
                  </div>
                ) : riskEval.flags.length === 0 ? (
                  <div className="flex items-center gap-2 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg p-3">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>No automated risk flags triggered across checked thresholds.</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {riskEval.flags.map((f) => (
                      <div
                        key={f.id}
                        className={`rounded-lg p-2.5 border text-xs ${
                          f.severity === 'high'
                            ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                            : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                        }`}
                      >
                        <div className="font-semibold flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          {f.title}
                        </div>
                        <p className="text-[11px] opacity-85 mt-0.5">{f.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Strategy Match */}
              <section className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Strategy Match
                  </h3>
                  <span className="text-[10px] text-slate-500">Informational</span>
                </div>

                <div className="space-y-2">
                  {strategies.map((s) => (
                    <div key={s.id} className="bg-slate-900/70 border border-slate-800 rounded-lg p-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-white">{s.name}</span>
                        {s.insufficientData ? (
                          <span className="text-[11px] text-slate-500">Insufficient data</span>
                        ) : (
                          <span className="font-mono text-indigo-300 font-semibold">
                            {s.passed}/{s.total} ({s.pct}%)
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">{s.description}</p>
                      {!s.insufficientData && (
                        <div className="h-1.5 bg-slate-800 rounded-full mt-2 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              s.pct >= 75 ? 'bg-emerald-500' : s.pct >= 50 ? 'bg-sky-500' : 'bg-slate-600'
                            }`}
                            style={{ width: `${s.pct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              {/* Top-Rated Sector Peers */}
              <section className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Top-Rated Sector Peers
                  </h3>
                  <span className="text-[11px] text-slate-500 truncate max-w-[140px]">{asset.sector || 'No sector'}</span>
                </div>

                {sectorPeers.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No scored peers found in {asset.market} · {asset.sector || 'this category'}.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {sectorPeers.map((peer) => (
                      <div
                        key={peer.asset_id}
                        className="bg-slate-900/80 border border-slate-800 rounded-lg p-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-xs text-white truncate">{peer.symbol}</div>
                          <div className="text-[11px] text-emerald-400 font-semibold">
                            Score {peer.composite_score?.toFixed(1)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onCompareWithPeer(peer)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/40 text-indigo-300 text-[11px] font-semibold shrink-0"
                          title={`Compare ${asset.symbol} with ${peer.symbol}`}
                        >
                          <GitCompare className="w-3 h-3" />
                          Compare
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
