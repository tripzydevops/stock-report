'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { FlaskConical, RefreshCw, TrendingUp, AlertTriangle, CheckCircle2, ShieldAlert, XCircle, Trophy } from 'lucide-react';
import { buildStockDetailHref } from '../lib/stockWorkspaceHelpers';
import type {
  ExperimentalSignalItem,
  CompletedExperimentalSignal,
} from '../app/api/admin/signals-under-test/route';

interface SignalsUnderTestResponse {
  strategy: {
    id: string;
    name: string;
    rules: string;
  };
  breadth: {
    BIST: number | null;
    US: number | null;
  };
  scannedAssets: number;
  signals: ExperimentalSignalItem[];
  completedSignals?: CompletedExperimentalSignal[];
  completedStats?: {
    total: number;
    wins: number;
    losses: number;
    winRatePct: number;
    avgReturnPct: number;
    avgR: number;
  };
  generatedAt: string;
}

interface AdminSignalsUnderTestPanelProps {
  accessToken: string | null;
  isTr: boolean;
}

export default function AdminSignalsUnderTestPanel({
  accessToken,
  isTr,
}: AdminSignalsUnderTestPanelProps) {
  const [data, setData] = useState<SignalsUnderTestResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [market, setMarket] = useState<'ALL' | 'BIST' | 'US'>('ALL');
  const [showGated, setShowGated] = useState(true);
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | 'SUCCESS' | 'FAILURE'>('ALL');

  const fetchSignals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers: Record<string, string> = {};
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      const res = await fetch(`/api/admin/signals-under-test?market=${market}`, { headers });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || `HTTP ${res.status}`);
        return;
      }
      setData(json);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load signals');
    } finally {
      setLoading(false);
    }
  }, [accessToken, market]);

  useEffect(() => {
    fetchSignals();
  }, [fetchSignals]);

  const visibleSignals = (data?.signals || []).filter((s) => showGated || s.status !== 'BREADTH_GATED');
  const visibleCompleted = (data?.completedSignals || [])
    .filter((c) => showGated || c.breadthPassed)
    .filter((c) => outcomeFilter === 'ALL' || c.outcome === outcomeFilter);
  const completedWins = visibleCompleted.filter((c) => c.outcome === 'SUCCESS').length;
  const completedLosses = visibleCompleted.length - completedWins;
  const completedWinRate = visibleCompleted.length > 0 ? (completedWins / visibleCompleted.length) * 100 : 0;
  const completedAvgRet =
    visibleCompleted.length > 0
      ? visibleCompleted.reduce((s, c) => s + c.returnPct, 0) / visibleCompleted.length
      : 0;
  const freshCount = (data?.signals || []).filter((s) => s.status === 'FRESH').length;
  const activeCount = (data?.signals || []).filter((s) => s.status === 'ACTIVE').length;
  const gatedCount = (data?.signals || []).filter((s) => s.status === 'BREADTH_GATED').length;

  const fmtCurr = (val: number, curr: string) => {
    const sym = curr === 'TRY' ? '₺' : '$';
    return `${sym}${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-slate-900/90 border border-indigo-500/30 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-5 h-5 text-indigo-400" />
            <h2 className="text-lg font-bold text-white">
              {isTr ? 'Test Aşamasındaki Sinyaller (Deneysel)' : 'Signals Under Test (Experimental)'}
            </h2>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              {isTr ? 'Sadece Admin' : 'Admin Preview'}
            </span>
          </div>
          <p className="text-sm font-semibold text-emerald-300">
            {data?.strategy.name || '20 EMA High/Low Channel Trend Follower (Variant D)'}
          </p>
          <p className="text-xs text-slate-400">
            {data?.strategy.rules ||
              'Long-Only · Breakout > EMA20 High + Bullish Confirm · Close > EMA200 · Market Breadth ≥ 50% · Trail Exit < EMA20 Low'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-950 border border-slate-800 p-0.5 text-xs">
            {(['ALL', 'BIST', 'US'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMarket(m)}
                className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                  market === m ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={fetchSignals}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white border border-slate-700 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isTr ? 'Yenile' : 'Scan Now'}</span>
          </button>
        </div>
      </div>

      {/* Market Breadth & Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-400 uppercase">BIST Breadth (&gt; EMA200)</div>
          <div className="mt-1 flex items-center gap-2">
            <span
              className={`text-xl font-bold font-mono ${
                data?.breadth.BIST != null && data.breadth.BIST >= 50 ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {data?.breadth.BIST != null ? `${data.breadth.BIST.toFixed(1)}%` : '—'}
            </span>
            {data?.breadth.BIST != null && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                {data.breadth.BIST >= 50 ? 'OPEN ≥50%' : 'GATED <50%'}
              </span>
            )}
          </div>
        </div>

        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-400 uppercase">US Breadth (&gt; EMA200)</div>
          <div className="mt-1 flex items-center gap-2">
            <span
              className={`text-xl font-bold font-mono ${
                data?.breadth.US != null && data.breadth.US >= 50 ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {data?.breadth.US != null ? `${data.breadth.US.toFixed(1)}%` : '—'}
            </span>
            {data?.breadth.US != null && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                {data.breadth.US >= 50 ? 'OPEN ≥50%' : 'GATED <50%'}
              </span>
            )}
          </div>
        </div>

        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-400 uppercase">
            {isTr ? 'Canlı Sinyaller (Son 10 Gün)' : 'Live Signals (Last 10 Bars)'}
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono">
            <span className="text-xl font-bold text-emerald-400">{freshCount}</span>
            <span className="text-xs text-slate-400">fresh · {activeCount} active</span>
          </div>
        </div>

        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-slate-400 uppercase">
            {isTr ? 'Taranan Hisse' : 'Universe Scanned'}
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono">
            <span className="text-xl font-bold text-white">{data?.scannedAssets ?? '—'}</span>
            <span className="text-xs text-amber-400">{gatedCount} breadth-gated</span>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Signals Table */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-300 font-semibold">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            <span>
              {isTr
                ? `${visibleSignals.length} sinyal gösteriliyor (EMA20 Low üzerinde aktif kalanlar)`
                : `Showing ${visibleSignals.length} signals still holding above EMA20 Low`}
            </span>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={showGated}
              onChange={(e) => setShowGated(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950"
            />
            <span>{isTr ? 'Breadth < %50 olanları da göster' : 'Include breadth-gated (<50%) setups'}</span>
          </label>
        </div>

        {loading && !data ? (
          <div className="p-8 text-center text-sm text-slate-400">
            {isTr ? 'Variant D sinyalleri taranıyor...' : 'Scanning live Variant D signals...'}
          </div>
        ) : visibleSignals.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            {isTr
              ? 'Seçili filtrede son 10 işlem gününde aktif kalan Variant D sinyali bulunamadı.'
              : 'No active Variant D signals found in the last 10 trading bars for this filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">{isTr ? 'Hisse' : 'Ticker'}</th>
                  <th className="px-3 py-2.5 text-center font-medium">{isTr ? 'Durum' : 'Status'}</th>
                  <th className="px-3 py-2.5 text-center font-medium">{isTr ? 'Sinyal Tarihi' : 'Signal Date'}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{isTr ? 'Giriş' : 'Entry'}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{isTr ? 'Son Fiyat' : 'Latest'}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{isTr ? 'Canlı K/Z' : 'Live P&L'}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{isTr ? 'İlk Stop' : 'Init Stop'}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{isTr ? 'Takip Stop (EMA20L)' : 'Trail (EMA20L)'}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{isTr ? 'Risk %' : 'Risk %'}</th>
                  <th className="px-3 py-2.5 text-right font-medium">Breadth</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {visibleSignals.map((sig) => {
                  const isPos = sig.unrealizedPct >= 0;
                  return (
                    <tr key={`${sig.market}-${sig.symbol}`} className="hover:bg-slate-800/40 transition-colors">
                      <td className="px-4 py-2.5">
                        <Link
                          href={buildStockDetailHref(sig.symbol, 'admin', sig.market)}
                          className="group block focus:outline-none"
                        >
                          <div className="font-bold text-white flex items-center gap-1.5">
                            <span className="group-hover:text-indigo-300 group-hover:underline transition-colors">
                              {sig.symbol}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-medium">
                              {sig.market}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400 truncate max-w-[160px] group-hover:text-slate-300 transition-colors">
                            {sig.name}
                          </div>
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {sig.status === 'FRESH' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                            <CheckCircle2 className="w-3 h-3" />
                            FRESH
                          </span>
                        ) : sig.status === 'ACTIVE' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/20 text-sky-300 border border-sky-500/30">
                            ACTIVE ({sig.barsSinceSignal}d)
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30"
                            title="Passed stock rules, but market breadth was < 50% on signal date"
                          >
                            <ShieldAlert className="w-3 h-3" />
                            GATED
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono text-slate-300">{sig.signalDate}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-200">{fmtCurr(sig.entryPrice, sig.currency)}</td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-white">{fmtCurr(sig.latestPrice, sig.currency)}</td>
                      <td className={`px-3 py-2.5 text-right font-mono font-bold ${isPos ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {isPos ? '+' : ''}{sig.unrealizedPct.toFixed(2)}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-400">{fmtCurr(sig.initialStop, sig.currency)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-amber-300">{fmtCurr(sig.trailStop, sig.currency)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-300">{sig.riskPct.toFixed(1)}%</td>
                      <td className={`px-3 py-2.5 text-right font-mono ${sig.breadthPassed ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {sig.marketBreadthPct.toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Separate Section: Completed Signals — Success & Failure Scorecard (Last ~60 Trading Bars) */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400" />
              <span>
                {isTr
                  ? 'Tamamlanan Test Sinyalleri — Başarı & Başarısızlık (Son 60 Gün)'
                  : 'Completed Test Signals — Success & Failure (Last ~60 Bars)'}
              </span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {isTr
                ? 'Aktif sinyallerden ayrı tutulur. Stop-Loss veya EMA20 Low takip çıkışı ile kapanan işlemler.'
                : 'Kept separate from live signals. Closed via initial stop-loss or EMA20 Low channel trail exit.'}
            </p>
          </div>

          <div className="inline-flex rounded-lg bg-slate-950 border border-slate-800 p-0.5 text-xs self-start">
            {(['ALL', 'SUCCESS', 'FAILURE'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setOutcomeFilter(f)}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  outcomeFilter === f
                    ? f === 'SUCCESS'
                      ? 'bg-emerald-600 text-white'
                      : f === 'FAILURE'
                        ? 'bg-rose-600 text-white'
                        : 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {f === 'ALL'
                  ? isTr ? 'Tümü' : 'All'
                  : f === 'SUCCESS'
                    ? isTr ? 'Başarılı' : 'Success'
                    : isTr ? 'Başarısız' : 'Failure'}
              </button>
            ))}
          </div>
        </div>

        {/* Completed Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-4 py-3 bg-slate-950/50 border-b border-slate-800/80 text-xs font-mono">
          <div>
            <span className="text-slate-400 block text-[10px] uppercase">{isTr ? 'Başarılı (Win)' : 'Success (Wins)'}</span>
            <span className="text-emerald-400 font-bold text-base">{completedWins}</span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px] uppercase">{isTr ? 'Başarısız (Loss)' : 'Failure (Losses)'}</span>
            <span className="text-rose-400 font-bold text-base">{completedLosses}</span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px] uppercase">
              {isTr ? 'Başarı Oranı' : 'Win Rate'} (n={visibleCompleted.length})
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-white font-bold text-base">{completedWinRate.toFixed(1)}%</span>
              {visibleCompleted.length > 0 && visibleCompleted.length < 20 && (
                <span
                  className="text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30"
                  title={isTr ? '20 işlemden az örneklem istatistiksel olarak zayıftır' : 'Fewer than 20 trades — statistically small sample'}
                >
                  {isTr ? 'Küçük örneklem (<20)' : 'Small sample (<20)'}
                </span>
              )}
            </div>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px] uppercase">{isTr ? 'Ort. Getiri' : 'Avg Return'}</span>
            <span className={`font-bold text-base ${completedAvgRet >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {completedAvgRet >= 0 ? '+' : ''}{completedAvgRet.toFixed(2)}%
            </span>
          </div>
        </div>

        {visibleCompleted.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            {isTr ? 'Bu filtrede kapanan test sinyali yok.' : 'No completed test signals match this filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">{isTr ? 'Hisse' : 'Ticker'}</th>
                  <th className="px-3 py-2.5 text-center font-medium">{isTr ? 'Sonuç' : 'Outcome'}</th>
                  <th className="px-3 py-2.5 text-center font-medium">{isTr ? 'Giriş → Çıkış' : 'Entry → Exit'}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{isTr ? 'Giriş' : 'Entry'}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{isTr ? 'Çıkış' : 'Exit'}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{isTr ? 'Getiri %' : 'Return %'}</th>
                  <th className="px-3 py-2.5 text-right font-medium">R-Mult</th>
                  <th className="px-3 py-2.5 text-center font-medium">{isTr ? 'Çıkış Nedeni' : 'Exit Reason'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {visibleCompleted.map((c, idx) => {
                  const isWin = c.outcome === 'SUCCESS';
                  return (
                    <tr key={`${c.symbol}-${c.entryDate}-${idx}`} className="hover:bg-slate-800/40 transition-colors">
                      <td className="px-4 py-2.5">
                        <Link
                          href={buildStockDetailHref(c.symbol, 'admin', c.market)}
                          className="group block focus:outline-none"
                        >
                          <div className="font-bold text-white flex items-center gap-1.5">
                            <span className="group-hover:text-indigo-300 group-hover:underline transition-colors">
                              {c.symbol}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-medium">
                              {c.market}
                            </span>
                          </div>
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {isWin ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                            <CheckCircle2 className="w-3 h-3" />
                            {isTr ? 'BAŞARILI' : 'SUCCESS'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                            <XCircle className="w-3 h-3" />
                            {isTr ? 'BAŞARISIZ' : 'FAILURE'}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono text-slate-300">
                        {c.entryDate} → {c.exitDate} <span className="text-slate-500">({c.holdBars}d)</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-300">{fmtCurr(c.entryPrice, c.currency)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-white font-semibold">{fmtCurr(c.exitPrice, c.currency)}</td>
                      <td className={`px-3 py-2.5 text-right font-mono font-bold ${isWin ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {c.returnPct >= 0 ? '+' : ''}{c.returnPct.toFixed(2)}%
                      </td>
                      <td className={`px-3 py-2.5 text-right font-mono ${c.rMultiple >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                        {c.rMultiple >= 0 ? '+' : ''}{c.rMultiple.toFixed(2)}R
                      </td>
                      <td className="px-3 py-2.5 text-center text-[10px] text-slate-400">
                        {c.exitReason === 'STOP_LOSS'
                          ? (isTr ? 'Stop-Loss' : 'Stop-Loss')
                          : (isTr ? 'EMA20L Takip' : 'EMA20L Trail')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
