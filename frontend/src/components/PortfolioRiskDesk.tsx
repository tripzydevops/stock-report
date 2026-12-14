'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldAlert,
  BookOpen,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  PieChart,
  TrendingUp,
} from 'lucide-react';
import { supabase, PortfolioItem } from '../lib/supabaseClient';
import { useLanguage } from '../context/LanguageContext';
import TradingJournalCard from './TradingJournalCard';
import {
  BenchmarkWindow,
  BenchmarkWindowResult,
  calculatePortfolioRisk,
  cleanSymbol,
  computeWindowReturnPct,
  PricePoint,
} from '../lib/portfolioRisk';

interface PortfolioRiskDeskProps {
  portfolio: PortfolioItem[];
  cashTry: number;
  cashUsd: number;
  usdTryRate: number;
  fxDate?: string | null;
}

interface BenchmarkState {
  loading: boolean;
  xu100: PricePoint[];
  spy: PricePoint[];
  zbj: PricePoint[];
  fxSeries: PricePoint[];
}

export default function PortfolioRiskDesk({
  portfolio,
  cashTry,
  cashUsd,
  usdTryRate,
  fxDate,
}: PortfolioRiskDeskProps) {
  const { language } = useLanguage();
  const isTr = language === 'tr';

  const [activeSubTab, setActiveSubTab] = useState<'risk' | 'journal'>('risk');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [benchWindow, setBenchWindow] = useState<BenchmarkWindow>('30D');
  const [fundamentalSectors, setFundamentalSectors] = useState<Record<string, string>>({});
  const [benchmarks, setBenchmarks] = useState<BenchmarkState>({
    loading: true,
    xu100: [],
    spy: [],
    zbj: [],
    fxSeries: [],
  });

  // Load real fundamental sectors for held tickers + benchmark series once
  useEffect(() => {
    let cancelled = false;

    const loadData = async () => {
      try {
        const heldCleanSymbols = Array.from(
          new Set(portfolio.map((p) => cleanSymbol(p.symbol)).filter(Boolean))
        );

        const [fundRes, regimeRes, assetsRes] = await Promise.all([
          heldCleanSymbols.length > 0
            ? supabase
                .from('asset_fundamentals')
                .select('symbol, data')
                .in(
                  'symbol',
                  heldCleanSymbols.flatMap((s) => [s, `${s}.IS`])
                )
            : Promise.resolve({ data: [] as any[] }),
          supabase
            .from('market_regime')
            .select('date, index_close')
            .eq('market', 'BIST')
            .order('date', { ascending: false })
            .limit(260),
          supabase
            .from('assets')
            .select('id, symbol')
            .in('symbol', ['SPY', 'ZBJ', 'TRY=X']),
        ]);

        if (cancelled) return;

        // Map real sectors from asset_fundamentals.data->>'sector'
        const sectorLookup: Record<string, string> = {};
        for (const row of (fundRes.data || []) as any[]) {
          const sec = row?.data?.sector;
          if (typeof sec === 'string' && sec.trim()) {
            sectorLookup[cleanSymbol(row.symbol)] = sec.trim();
          }
        }
        setFundamentalSectors(sectorLookup);

        const xu100Points: PricePoint[] = ((regimeRes.data || []) as any[])
          .filter((r) => r.date && r.index_close != null)
          .map((r) => ({ date: String(r.date).slice(0, 10), close: Number(r.index_close) }));

        const idBySym: Record<string, string> = {};
        for (const a of (assetsRes.data || []) as any[]) {
          idBySym[String(a.symbol).toUpperCase()] = a.id;
        }

        const fetchHistory = async (assetId?: string): Promise<PricePoint[]> => {
          if (!assetId) return [];
          const { data } = await supabase
            .from('price_history')
            .select('date, close')
            .eq('asset_id', assetId)
            .order('date', { ascending: false })
            .limit(260);
          return ((data || []) as any[])
            .filter((r) => r.date && r.close != null)
            .map((r) => ({ date: String(r.date).slice(0, 10), close: Number(r.close) }));
        };

        const [spyPoints, zbjPoints, fxPoints] = await Promise.all([
          fetchHistory(idBySym['SPY']),
          fetchHistory(idBySym['ZBJ']),
          fetchHistory(idBySym['TRY=X']),
        ]);

        if (!cancelled) {
          setBenchmarks({
            loading: false,
            xu100: xu100Points,
            spy: spyPoints,
            zbj: zbjPoints,
            fxSeries: fxPoints,
          });
        }
      } catch (err) {
        console.warn('PortfolioRiskDesk benchmark/sector load warning:', err);
        if (!cancelled) {
          setBenchmarks((prev) => ({ ...prev, loading: false }));
        }
      }
    };

    loadData();
    return () => {
      cancelled = true;
    };
  }, [portfolio.length]);

  const effectiveFxDate = useMemo(() => {
    if (fxDate) return fxDate;
    const latestFx = benchmarks.fxSeries[0]?.date;
    return latestFx || new Date().toISOString().slice(0, 10);
  }, [fxDate, benchmarks.fxSeries]);

  const risk = useMemo(() => {
    return calculatePortfolioRisk({
      usdTryRate,
      fxDate: effectiveFxDate,
      cashTry,
      cashUsd,
      positions: portfolio.map((p) => {
        const clean = cleanSymbol(p.symbol);
        return {
          symbol: p.symbol,
          market: p.market,
          currency: p.currency,
          shares: p.shares,
          entryPrice: p.entryPrice,
          currentPrice: p.currentPrice,
          stopLoss: p.stopLoss > 0 ? p.stopLoss : null,
          strategyType: p.strategyType,
          isDividend: p.isDividend,
          fundamentalSector: fundamentalSectors[clean] || null,
        };
      }),
    });
  }, [portfolio, cashTry, cashUsd, usdTryRate, effectiveFxDate, fundamentalSectors]);

  // Portfolio unrealized return (cost-weighted across all open holdings in TRY)
  const portfolioUnrealizedPct = useMemo(() => {
    let costTry = 0;
    let valTry = 0;
    const fx = usdTryRate > 0 ? usdTryRate : 1;
    for (const p of portfolio) {
      if (p.shares <= 0) continue;
      const isUsd = String(p.currency || '').toUpperCase() === 'USD' || p.market === 'US';
      const mult = isUsd ? fx : 1;
      costTry += p.shares * p.entryPrice * mult;
      valTry += p.shares * p.currentPrice * mult;
    }
    return costTry > 0 ? ((valTry - costTry) / costTry) * 100 : null;
  }, [portfolio, usdTryRate]);

  const benchResults = useMemo(() => {
    const xu100: BenchmarkWindowResult = computeWindowReturnPct(benchmarks.xu100, benchWindow);
    const spyUsd: BenchmarkWindowResult = computeWindowReturnPct(benchmarks.spy, benchWindow);
    const zbj: BenchmarkWindowResult = computeWindowReturnPct(benchmarks.zbj, benchWindow);
    const fxChange: BenchmarkWindowResult = computeWindowReturnPct(benchmarks.fxSeries, benchWindow);

    // TRY-adjusted SPY return = (1 + spyUsd) * (1 + fxChange) - 1
    let spyTryPct: number | null = null;
    if (spyUsd.returnPct !== null && fxChange.returnPct !== null) {
      spyTryPct = ((1 + spyUsd.returnPct / 100) * (1 + fxChange.returnPct / 100) - 1) * 100;
    }

    return { xu100, spyUsd, spyTryPct, zbj };
  }, [benchmarks, benchWindow]);

  const riskColor =
    risk.breachedStops.length > 0 || risk.totalStopRiskPct > 6
      ? 'text-rose-400'
      : risk.totalStopRiskPct > 3 || risk.unprotectedSwingCount > 0
        ? 'text-amber-400'
        : 'text-emerald-400';

  const fmtPct = (v: number | null) =>
    v === null ? 'N/A' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;

  const tryPct = risk.byCurrency.find((c) => c.key === 'TRY')?.pctOfEquity ?? 0;
  const usdPct = risk.byCurrency.find((c) => c.key === 'USD')?.pctOfEquity ?? 0;

  return (
    <div
      data-testid="portfolio-risk-desk"
      className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3"
    >
      {/* Compact Top Strip: 2-Tab Pill + FX + Window Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800">
          <button
            type="button"
            onClick={() => setActiveSubTab('risk')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              activeSubTab === 'risk'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{isTr ? 'Risk Masası' : 'Risk Desk'}</span>
            {(risk.breachedStops.length > 0 || risk.warnings.length > 0) && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/40">
                {risk.breachedStops.length + risk.warnings.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('journal')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              activeSubTab === 'journal'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>{isTr ? 'İşlem Günlüğü' : 'Trading Journal'}</span>
          </button>
        </div>

        {activeSubTab === 'risk' && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono text-slate-400 bg-slate-950/80 border border-slate-800 rounded-lg px-2 py-1">
              USD/TRY ₺{risk.usdTryRate.toFixed(2)} · {effectiveFxDate}
            </span>
            <div className="inline-flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-800">
              {(['30D', '90D', 'YTD'] as BenchmarkWindow[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setBenchWindow(w)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                    benchWindow === w
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              data-testid="risk-desk-drawer-toggle"
              className="text-xs text-indigo-400 hover:text-indigo-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <PieChart className="w-3.5 h-3.5" />
              <span>{drawerOpen ? (isTr ? 'Gizle' : 'Hide') : (isTr ? 'Detay' : 'Breakdown')}</span>
              {drawerOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        )}
      </div>

      {activeSubTab === 'journal' ? (
        <TradingJournalCard />
      ) : (
        <>
          {/* 4 Tight Risk Tiles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {/* Tile 1: Risk at Stops & Violations */}
            <div
              data-testid="risk-tile-stops"
              className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-1"
            >
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
                <span>{isTr ? 'Stop Riski (Korumalı)' : 'Risk at Stops'}</span>
                <span className="font-mono text-slate-500">{risk.protectedCount} {isTr ? 'pos' : 'pos'}</span>
              </div>
              <div className={`text-base font-black font-mono ${riskColor}`}>
                ₺{Math.round(risk.totalStopRiskTry).toLocaleString('en-US')}{' '}
                <span className="text-xs font-semibold text-slate-400">
                  (${Math.round(risk.totalStopRiskUsd).toLocaleString('en-US')})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className="text-slate-400 font-mono">
                  {risk.totalStopRiskPct.toFixed(1)}% {isTr ? 'sermaye' : 'of equity'}
                </span>
                {risk.breachedStops.length > 0 && (
                  <span
                    data-testid="risk-breached-badge"
                    className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 font-bold"
                  >
                    🚨 {risk.breachedStops.length} {isTr ? 'Stop İhlali' : 'Breached'}
                  </span>
                )}
                {risk.unprotectedSwingCount > 0 && (
                  <span
                    data-testid="risk-unprotected-badge"
                    className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold"
                  >
                    ⚠️ {risk.unprotectedSwingCount} {isTr ? 'Stopsız Swing' : 'Unprotected'}
                  </span>
                )}
              </div>
            </div>

            {/* Tile 2: Largest Position */}
            <div
              data-testid="risk-tile-largest"
              className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-1"
            >
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
                <span>{isTr ? 'En Büyük Pozisyon' : 'Largest Position'}</span>
                <span className="text-slate-500">&gt;20% {isTr ? 'uyarı' : 'warn'}</span>
              </div>
              {risk.largestPosition ? (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-base font-black text-white">
                      {risk.largestPosition.key}
                    </span>
                    <span
                      className={`text-sm font-black font-mono ${
                        risk.largestPosition.pctOfEquity > 30
                          ? 'text-rose-400'
                          : risk.largestPosition.pctOfEquity > 20
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {risk.largestPosition.pctOfEquity.toFixed(1)}%
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    ₺{Math.round(risk.largestPosition.valueTry).toLocaleString('en-US')} / $
                    {Math.round(risk.largestPosition.valueUsd).toLocaleString('en-US')}
                    {risk.largestPosition.originalCurrency === 'USD' && risk.largestPosition.originalValue != null
                      ? ` ($${Math.round(risk.largestPosition.originalValue).toLocaleString('en-US')} USD)`
                      : ''}
                  </div>
                </>
              ) : (
                <div className="text-xs text-slate-500 pt-1">{isTr ? 'Açık pozisyon yok' : 'No open positions'}</div>
              )}
            </div>

            {/* Tile 3: Currency & Cash/Defensive Mix */}
            <div
              data-testid="risk-tile-currency"
              className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-1.5"
            >
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
                <span>{isTr ? 'Para Birimi & Nakit' : 'Currency & Cash'}</span>
                <span className={tryPct > 80 || usdPct > 80 ? 'text-amber-400 font-bold' : 'text-emerald-400'}>
                  {tryPct > 80 || usdPct > 80 ? '>80%' : 'Balanced'}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs font-mono font-bold">
                <span className="text-sky-400">TRY {tryPct.toFixed(0)}%</span>
                <span className="text-emerald-400">USD {usdPct.toFixed(0)}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden flex">
                <div className="bg-sky-500 h-full" style={{ width: `${Math.min(100, tryPct)}%` }} />
                <div className="bg-emerald-500 h-full" style={{ width: `${Math.min(100, usdPct)}%` }} />
              </div>
              <div className="text-[10px] text-slate-400 font-mono">
                {isTr ? 'Nakit/PPF (ZBJ):' : 'Cash/Defensive:'}{' '}
                <span className="text-slate-200 font-semibold">
                  ₺{Math.round(risk.cashAndDefensiveTry).toLocaleString('en-US')} ({risk.cashAndDefensivePct.toFixed(0)}%)
                </span>
              </div>
            </div>

            {/* Tile 4: Benchmarks (XU100, SPY, ZBJ) */}
            <div
              data-testid="risk-tile-benchmarks"
              className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-1"
            >
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <TrendingUp className="w-3 h-3 text-indigo-400" />
                  <span>{isTr ? `Kıyas (${benchWindow})` : `Benchmarks (${benchWindow})`}</span>
                </span>
                <span className="font-mono text-slate-400">
                  {isTr ? 'Açık K/Z:' : 'Open P&L:'}{' '}
                  <strong className={portfolioUnrealizedPct != null && portfolioUnrealizedPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {fmtPct(portfolioUnrealizedPct)}
                  </strong>
                </span>
              </div>
              {benchmarks.loading ? (
                <div className="text-[11px] text-slate-500 pt-1">{isTr ? 'Yükleniyor...' : 'Loading...'}</div>
              ) : (
                <div className="grid grid-cols-3 gap-1.5 pt-0.5 text-[10px] font-mono">
                  <div className="bg-slate-900/90 rounded-lg px-1.5 py-1 border border-slate-800/80">
                    <div className="text-slate-400">ZBJ</div>
                    <div className="font-bold text-emerald-400">{fmtPct(benchResults.zbj.returnPct)}</div>
                    <div className="text-[9px] text-slate-500">{benchResults.zbj.endDate?.slice(5) ?? '—'}</div>
                  </div>
                  <div className="bg-slate-900/90 rounded-lg px-1.5 py-1 border border-slate-800/80">
                    <div className="text-slate-400" title="Source: market_regime">XU100*</div>
                    <div className={`font-bold ${(benchResults.xu100.returnPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {fmtPct(benchResults.xu100.returnPct)}
                    </div>
                    <div className="text-[9px] text-slate-500">{benchResults.xu100.endDate?.slice(5) ?? '—'}</div>
                  </div>
                  <div className="bg-slate-900/90 rounded-lg px-1.5 py-1 border border-slate-800/80">
                    <div className="text-slate-400">SPY $</div>
                    <div className={`font-bold ${(benchResults.spyUsd.returnPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {fmtPct(benchResults.spyUsd.returnPct)}
                    </div>
                    <div className="text-[9px] text-slate-500">
                      {benchResults.spyTryPct !== null ? `₺${fmtPct(benchResults.spyTryPct)}` : (benchResults.spyUsd.endDate?.slice(5) ?? '—')}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Concentration Warnings + Bucket Status Chips */}
          {(risk.warnings.length > 0 || risk.recoveryNoStopCount > 0 || risk.coreDividendNoStopCount > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {risk.warnings.map((w) => (
                <span
                  key={`${w.kind}-${w.label}`}
                  data-testid={`risk-warning-${w.kind}`}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-semibold ${
                    w.severity === 'red'
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                  }`}
                >
                  <AlertTriangle className="w-3 h-3" />
                  <span>
                    {w.kind === 'ticker'
                      ? `${w.label} ${w.pct.toFixed(1)}% (>${w.threshold}%)`
                      : w.kind === 'sector'
                        ? `${isTr ? 'Sektör' : 'Sector'} ${w.label} ${w.pct.toFixed(1)}% (>${w.threshold}%)`
                        : `${w.label} ${w.pct.toFixed(0)}% (>${w.threshold}%)`}
                  </span>
                </span>
              ))}
              {risk.recoveryNoStopCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border bg-orange-500/10 text-orange-300 border-orange-500/30 font-semibold">
                  🛟 {risk.recoveryNoStopCount} {isTr ? 'Kurtarma (stopsız)' : 'Recovery (no stop)'}
                </span>
              )}
              {risk.coreDividendNoStopCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border bg-slate-800/80 text-slate-300 border-slate-700 font-medium">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  <span>
                    {risk.coreDividendNoStopCount} {isTr ? 'Core/Temettü (tasarım gereği stopsız)' : 'Core/Div (no stop by design)'}
                  </span>
                </span>
              )}
            </div>
          )}

          {/* Expandable Breakdown Drawer */}
          {drawerOpen && (
            <div
              data-testid="risk-desk-drawer"
              className="pt-3 border-t border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs"
            >
              {/* Stop Violations Table */}
              {risk.breachedStops.length > 0 && (
                <div className="lg:col-span-2 bg-rose-950/25 border border-rose-500/30 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-rose-300">
                      🚨 {isTr ? 'Stop İhlali Olan Pozisyonlar' : 'Stop Violations (Price ≤ Stop-Loss)'}
                    </span>
                    <span className="font-mono text-rose-300 font-bold">
                      {isTr ? 'Girişten Zarar:' : 'Loss from Entry:'} -₺{Math.round(risk.breachedLossFromEntryTry).toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                    {risk.breachedStops.map((b, idx) => (
                      <div
                        key={`${b.symbol}-${idx}`}
                        className="bg-slate-950/80 border border-rose-500/25 rounded-lg px-2.5 py-1.5 flex items-center justify-between font-mono text-[11px]"
                      >
                        <div>
                          <span className="font-bold text-white">{b.symbol}</span>{' '}
                          <span className="text-slate-400">
                            ({b.currency === 'USD' ? '$' : '₺'}{b.currentPrice.toFixed(2)} ≤ {b.stopLoss.toFixed(2)})
                          </span>
                        </div>
                        <span className="text-rose-400 font-bold">{b.lossFromEntryPct.toFixed(1)}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Sector Breakdown */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                  <span>{isTr ? 'Sektör Dağılımı' : 'Sector Exposure'}</span>
                  <span className="text-slate-500 font-normal">&gt;35% {isTr ? 'uyarı' : 'warn'}</span>
                </div>
                <div className="space-y-1.5">
                  {risk.bySector.slice(0, 8).map((s) => (
                    <div key={s.key} className="space-y-0.5">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-200 font-medium">{s.key}</span>
                        <span className={`font-mono font-bold ${s.pctOfEquity > 35 ? 'text-amber-400' : 'text-slate-300'}`}>
                          {s.pctOfEquity.toFixed(1)}% · ₺{Math.round(s.valueTry).toLocaleString('en-US')}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${s.pctOfEquity > 35 ? 'bg-amber-500' : 'bg-indigo-500'}`}
                          style={{ width: `${Math.min(100, s.pctOfEquity)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                  {risk.unmappedSectorPct > 0.1 && (
                    <div className="text-[11px] text-slate-400 pt-1">
                      {isTr ? 'Eşleşmemiş sektör (uyarı tetiklemez):' : 'Unmapped sector (no warning):'}{' '}
                      <span className="font-mono text-slate-300">
                        {risk.unmappedSectorPct.toFixed(1)}% (₺{Math.round(risk.unmappedSectorValueTry).toLocaleString('en-US')})
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Top Tickers Breakdown */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                  <span>{isTr ? 'Hisse Ağırlıkları (İlk 8)' : 'Top Ticker Exposure'}</span>
                  <span className="text-slate-500 font-normal">
                    {isTr ? 'Toplam:' : 'Equity:'} ₺{Math.round(risk.totalEquityTry).toLocaleString('en-US')} (${Math.round(risk.totalEquityUsd).toLocaleString('en-US')})
                  </span>
                </div>
                <div className="space-y-1.5">
                  {risk.byTicker.slice(0, 8).map((t) => (
                    <div key={t.key} className="space-y-0.5">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-white font-bold">
                          {t.key}{' '}
                          <span className="text-[10px] font-normal text-slate-500">{t.originalCurrency}</span>
                        </span>
                        <span className={`font-mono font-bold ${t.pctOfEquity > 20 ? 'text-amber-400' : 'text-slate-300'}`}>
                          {t.pctOfEquity.toFixed(1)}% · ₺{Math.round(t.valueTry).toLocaleString('en-US')}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${t.pctOfEquity > 20 ? 'bg-amber-500' : 'bg-cyan-500'}`}
                          style={{ width: `${Math.min(100, t.pctOfEquity)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Footer Disclaimer */}
          <div className="text-[10px] text-slate-500 flex flex-wrap items-center justify-between gap-1">
            <span>
              {isTr
                ? 'Mevcut stop seviyelerine göredir; stopsız Swing, Kurtarma ve Core/Temettü pozisyonları ayrı gösterilir. *XU100 market_regime tablosundan okunur.'
                : 'Based on current stops; unprotected Swing, Recovery, and Core/Dividend positions shown separately. *XU100 sourced from market_regime.'}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
