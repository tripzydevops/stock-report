'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Lock,
  Sparkles,
  ExternalLink,
  SlidersHorizontal,
  RefreshCw,
  Award,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type {
  StrategyCriterionSpec,
  EvaluatedStrategyRow,
  StrategyId,
} from '../lib/superinvestorStrategies';

interface GatedStrategyGroup {
  id: StrategyId;
  category?: 'core' | 'legendary';
  calibrationMode?: 'US_STANDARD' | 'BIST_IAS29' | 'MARKET_AWARE';
  name: string;
  nameTr: string;
  tagline: string;
  taglineTr: string;
  totalCount: number;
  perfectCount: number;
  criteria: StrategyCriterionSpec[];
  rows: EvaluatedStrategyRow[];
  scoreLocked: boolean;
  lockedRowCount: number;
}

interface ApiResponse {
  market: 'ALL' | 'US' | 'BIST';
  planTier: string;
  isProUnlocked: boolean;
  freeVisibleLimit: number;
  evaluatedAssetCount: number;
  strategies: GatedStrategyGroup[];
}

function formatCompactCurrency(val: number | null, currency: string): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const sym = currency === 'TRY' ? '₺' : currency === 'EUR' ? '€' : '$';
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  if (abs >= 1e12) return `${sign}${sym}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${sym}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${sym}${(abs / 1e6).toFixed(1)}M`;
  return `${sign}${sym}${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function formatCriterionValue(
  val: number | null,
  spec: StrategyCriterionSpec,
  currency: string
): string {
  if (val === null || !Number.isFinite(val)) return '—';
  if (spec.format === 'pct') return `${val.toFixed(1)}%`;
  if (spec.format === 'ratio') return val.toFixed(2);
  if (spec.format === 'years') return `${val} yrs`;
  return formatCompactCurrency(val, currency);
}

const clientStrategyCache = new Map<string, { ts: number; data: ApiResponse }>();
const CLIENT_CACHE_TTL_MS = 10 * 60 * 1000;

export default function SuperinvestorStrategiesView({
  onSelectTicker,
}: {
  onSelectTicker?: (symbol: string) => void;
}) {
  const { session } = useAuth();
  const [market, setMarket] = useState<'ALL' | 'US' | 'BIST'>('US');
  const [data, setData] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({
    garp_conviction: true,
    balanced_risk: false,
    full_throttle: false,
    quality_dividend: false,
  });
  const [showCriteriaIds, setShowCriteriaIds] = useState<Record<string, boolean>>({});
  const [legendarySectionOpen, setLegendarySectionOpen] = useState(false);

  const fetchStrategies = useCallback(async (signal?: AbortSignal, forceRefresh = false) => {
    const cacheKey = `${market}|${session?.access_token ? 'auth' : 'anon'}`;
    if (!forceRefresh) {
      const cached = clientStrategyCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < CLIENT_CACHE_TTL_MS) {
        setData(cached.data);
        setLoading(false);
        setError(null);
        return;
      }
    }
    setLoading(true);
    setError(null);
    setData(null);
    try {
      const headers: Record<string, string> = {};
      if (session?.access_token) {
        headers.Authorization = `Bearer ${session.access_token}`;
      }
      const res = await fetch(
        `/api/strategies/superinvestor?market=${market}${forceRefresh ? '&refresh=1' : ''}`,
        {
          headers,
          cache: 'no-store',
          signal,
        }
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const json: ApiResponse = await res.json();
      if (!signal?.aborted) {
        clientStrategyCache.set(cacheKey, { ts: Date.now(), data: json });
        setData(json);
      }
    } catch (e: unknown) {
      if ((e as { name?: string })?.name === 'AbortError') return;
      setError(e instanceof Error ? e.message : 'Failed to load strategies');
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, [market, session?.access_token]);

  useEffect(() => {
    const ac = new AbortController();
    fetchStrategies(ac.signal);
    return () => ac.abort();
  }, [fetchStrategies]);

  const toggleExpand = (id: string) =>
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));

  const toggleCriteria = (id: string) =>
    setShowCriteriaIds((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className="space-y-4">
      {/* Header & Market Switcher */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base sm:text-lg font-bold text-white">
              Superinvestor Checklist Strategies
            </h2>
            {data && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                {data.evaluatedAssetCount} stocks scanned
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Transparent pass/fail fundamental checklists across US &amp; BIST equities. Click any ticker to inspect charts, technicals &amp; AI Copilot.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
            {(['US', 'BIST', 'ALL'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setMarket(m)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  market === m
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {m === 'ALL' ? 'US + BIST' : m}
              </button>
            ))}
          </div>

          <button
            onClick={() => fetchStrategies(undefined, true)}
            disabled={loading}
            className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-white disabled:opacity-50"
            title="Refresh strategies"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Loading / Error */}
      {market !== 'US' && (
        <div className="bg-indigo-950/35 border border-indigo-500/25 rounded-xl px-3.5 py-2.5 text-[11px] text-indigo-200 flex flex-wrap items-center gap-2">
          <span className="font-bold text-indigo-300">🇹🇷 BIST / IAS 29 Calibrated:</span>
          <span>
            BIST multiples are calibrated to empirical BIST distributions (P/B ≤ 0.70, P/S ≤ 0.70, Lynch P/E 4–18), and ROE accounts for IAS 29 inflation accounting (Non-Financials real ROE ≥ 12–15% vs. IAS 29-exempt Financials nominal ROE ≥ 25–28%).
          </span>
        </div>
      )}
      {loading && !data && (
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-400">
          Evaluating fundamental checklists across {market === 'ALL' ? 'US & BIST' : market}...
        </div>
      )}

      {error && (
        <div className="bg-rose-950/40 border border-rose-500/30 rounded-2xl p-4 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Strategy Accordions — Core (4) + Collapsible Legendary Investor Inspired (7) */}
      {(() => {
        const coreStrategies = (data?.strategies || []).filter((s) => s.category !== 'legendary');
        const legendaryStrategies = (data?.strategies || []).filter((s) => s.category === 'legendary');

        const renderStrategyCard = (strat: GatedStrategyGroup) => {
          const isOpen = Boolean(expandedIds[strat.id]);
          const showCrit = Boolean(showCriteriaIds[strat.id]);

          return (
            <div
              key={strat.id}
              className="bg-slate-900/85 border border-slate-800 rounded-2xl overflow-hidden shadow-lg"
            >
              {/* Accordion Header */}
              <button
                type="button"
                onClick={() => toggleExpand(strat.id)}
                className="w-full px-4 sm:px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-800/40 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm sm:text-base font-bold text-white">
                      {strat.name}
                    </span>
                    {strat.perfectCount > 0 && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        {strat.perfectCount} perfect ({strat.criteria.length}/{strat.criteria.length})
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">
                    {strat.tagline}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-950 text-slate-300 border border-slate-800">
                    {strat.totalCount} stocks
                  </span>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </div>
              </button>

              {/* Accordion Body */}
              {isOpen && (
                <div className="border-t border-slate-800/80 px-3 sm:px-5 pb-4 pt-3 space-y-3">
                  {/* Criteria Toggle */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                    type="button"
                    onClick={() => toggleCriteria(strat.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    {showCrit ? 'Hide Strategy Criteria' : 'Show Strategy Criteria'}
                  </button>
                  <span className="text-[11px] text-slate-500">
                    3Y growth computed from annual filings · Est. PEG &amp; OCF fallbacks noted
                  </span>
                </div>

                {showCrit && (
                  <div className="flex flex-wrap gap-2 bg-slate-950/80 border border-slate-800 rounded-xl p-3">
                    {strat.criteria.map((c) => (
                      <div
                        key={c.key}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-xs"
                      >
                        <span className="text-slate-400">{c.label}: </span>
                        <span className="font-semibold text-emerald-400">{c.ruleLabel}</span>
                      </div>
                    ))}
                  </div>
                )}

                {strat.rows.length === 0 ? (
                  <div className="text-center py-6 text-xs text-slate-400">
                    No {market === 'ALL' ? 'US/BIST' : market} stocks currently meet the minimum pass threshold for this strategy.
                  </div>
                ) : (
                  <div className="overflow-x-auto -mx-3 sm:mx-0">
                    <table className="w-full text-left border-collapse min-w-[760px]">
                      <thead>
                        <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                          <th className="py-2.5 pl-3 pr-2 font-semibold">Ticker</th>
                          <th className="py-2.5 px-2 font-semibold">Company</th>
                          <th className="py-2.5 px-2 font-semibold">Sector</th>
                          <th className="py-2.5 px-2 font-semibold text-center">
                            <span className="inline-flex items-center gap-1">
                              Score
                              {strat.scoreLocked && <Lock className="w-3 h-3 text-amber-400" />}
                            </span>
                          </th>
                          <th className="py-2.5 px-2 font-semibold text-center">Criteria</th>
                          {strat.criteria.map((c) => (
                            <th key={c.key} className="py-2.5 px-2 font-semibold text-right">
                              {c.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 text-xs">
                        {strat.rows.map((row) => {
                          const isPerfect = row.passedCount === row.totalCriteria;
                          return (
                            <tr
                              key={row.assetId}
                              onClick={() => onSelectTicker?.(row.symbol)}
                              className="hover:bg-slate-800/40 cursor-pointer transition-colors"
                            >
                              <td className="py-2.5 pl-3 pr-2 font-bold text-indigo-400 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1">
                                  {row.symbol}
                                  <ExternalLink className="w-3 h-3 opacity-60" />
                                </span>
                                {market === 'ALL' && (
                                  <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-medium">
                                    {row.market}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-slate-200 max-w-[180px] truncate">
                                {row.name}
                              </td>
                              <td className="py-2.5 px-2 text-slate-400 whitespace-nowrap">
                                {row.sector}
                              </td>
                              <td className="py-2.5 px-2 text-center whitespace-nowrap">
                                {strat.scoreLocked ? (
                                  <span
                                    title="Upgrade to Pro to unlock composite scores"
                                    className="inline-flex items-center justify-center px-2 py-0.5 rounded bg-slate-800/80 text-slate-300 select-none blur-[4px]"
                                  >
                                    8.4
                                  </span>
                                ) : row.compositeScore !== null ? (
                                  <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                                    {row.compositeScore.toFixed(1)}
                                  </span>
                                ) : (
                                  <span className="text-slate-500">—</span>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-center whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                    isPerfect
                                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                      : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                  }`}
                                >
                                  {row.passedCount}/{row.totalCriteria}
                                </span>
                              </td>
                              {row.criteria.map((c, idx) => {
                                const spec = strat.criteria[idx];
                                const formatted = formatCriterionValue(c.value, spec, row.currency);
                                const cellColor = c.missing
                                  ? 'text-slate-500'
                                  : c.passed
                                  ? 'text-emerald-400'
                                  : 'text-rose-400';
                                return (
                                  <td
                                    key={c.key}
                                    className={`py-2.5 px-2 text-right font-mono font-medium whitespace-nowrap ${cellColor}`}
                                  >
                                    {formatted}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Free-Tier Pro Upgrade Teaser Banner */}
                {strat.lockedRowCount > 0 && (
                  <div className="mt-2 rounded-xl bg-gradient-to-r from-indigo-950/80 via-slate-900 to-emerald-950/60 border border-indigo-500/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0">
                        <Sparkles className="w-4 h-4 text-indigo-300" />
                      </div>
                      <div>
                        <div className="text-xs sm:text-sm font-bold text-white">
                          +{strat.lockedRowCount} more passing stocks &amp; Composite Scores locked
                        </div>
                        <div className="text-[11px] text-slate-300">
                          Upgrade to Pro to unlock every {strat.name} candidate across US &amp; BIST.
                        </div>
                      </div>
                    </div>
                    <a
                      href="/billing"
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors"
                    >
                      Unlock Pro
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      };

      return (
        <>
          {coreStrategies.map(renderStrategyCard)}

          {legendaryStrategies.length > 0 && (
            <div className="pt-2 space-y-3">
              <button
                type="button"
                onClick={() => setLegendarySectionOpen((v) => !v)}
                className="w-full bg-slate-900/90 border border-indigo-500/30 hover:border-indigo-400/50 rounded-2xl px-4 sm:px-5 py-4 flex items-center justify-between gap-3 text-left transition-colors shadow-lg"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-1 h-7 rounded-full bg-indigo-500 shrink-0" />
                  <div>
                    <div className="text-sm sm:text-base font-black text-white">
                      Legendary Investor Inspired Strategies
                    </div>
                    <p className="text-xs text-slate-400">
                      Warren Buffett, Benjamin Graham, Peter Lynch, Philip Fisher, David Dreman, Ken Fisher &amp; Seth Klarman
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-950/70 text-indigo-200 border border-indigo-500/30">
                    {legendaryStrategies.length} lists
                  </span>
                  {legendarySectionOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-300" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-300" />
                  )}
                </div>
              </button>

              {legendarySectionOpen && (
                <div className="space-y-3">
                  {legendaryStrategies.map(renderStrategyCard)}
                </div>
              )}
            </div>
          )}
        </>
      );
    })()}
    </div>
  );
}
