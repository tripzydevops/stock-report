'use client';

import React, { useMemo } from 'react';
import { X, AlertTriangle, CheckCircle2, GitCompare, ExternalLink, Info } from 'lucide-react';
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

const currencySymbol = (c: string) => (c === 'TRY' ? '₺' : c === 'EUR' ? '€' : '$');

export default function ScreenerAssetDrawer({
  asset,
  allRows,
  onClose,
  onCompareWithPeer,
  onOpenFullDetail,
}: ScreenerAssetDrawerProps) {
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

  if (!asset || !riskEval) return null;

  const zoneMeta = getValuationZoneMeta(asset.value_band);
  // Map value_score (0..10, higher = cheaper/more discounted) to left..right gauge (0% = Discounted, 100% = Stretched)
  const pointerPct =
    asset.value_score !== null ? Math.max(2, Math.min(98, ((10 - asset.value_score) / 10) * 100)) : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`${asset.symbol} Quick Insights`}
    >
      <div className="bg-slate-900 border-l border-slate-800 w-full max-w-lg h-full flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-white">{asset.symbol}</h2>
              <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                {asset.market} · {asset.asset_class.toUpperCase()}
              </span>
              {asset.composite_score !== null && (
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
                  Score {asset.composite_score.toFixed(1)}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5 truncate max-w-[340px]">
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
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200"
              >
                Full Chart <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              aria-label="Close insights drawer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* 1. 3-Zone Visual Valuation Gauge (aligned with table Value Band) */}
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
                    Price:{' '}
                    <strong className="text-white">
                      {asset.latest_price !== null ? `${currencySymbol(asset.currency)}${asset.latest_price.toFixed(2)}` : 'N/A'}
                    </strong>
                  </span>
                  <span>
                    Analyst Upside:{' '}
                    <strong className={asset.analyst_upside_pct !== null && asset.analyst_upside_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {asset.analyst_upside_pct !== null ? `${asset.analyst_upside_pct >= 0 ? '+' : ''}${asset.analyst_upside_pct.toFixed(1)}%` : 'N/A'}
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

          {/* 2. Automated Risk & Quality Flags */}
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

          {/* 3. Strategy Match (X/Y %) */}
          <section className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Strategy Match
              </h3>
              <span className="text-[10px] text-slate-500">Informational — not financial advice</span>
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

          {/* 4. Top-Rated Sector Peers */}
          <section className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Top-Rated Sector Peers
              </h3>
              <span className="text-[11px] text-slate-500">{asset.sector || 'No sector'}</span>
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
  );
}
