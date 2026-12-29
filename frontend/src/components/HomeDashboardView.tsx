'use client';

import React, { useMemo } from 'react';
import { Briefcase, Crosshair, Droplets, Landmark, ArrowRight, TrendingUp, TrendingDown, Search } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { MarketIndicesStrip } from './MarketIndicesStrip';
import DailyBriefingCard from './DailyBriefingCard';
import type { TradeSignal } from './TradeCard';
import type { PortfolioItem } from '../lib/supabaseClient';
import type { TabId } from '../config/navigation';

interface HomeDashboardViewProps {
  signals: TradeSignal[];
  portfolio: PortfolioItem[];
  usdTryRate: number;
  cashBalanceTRY: number;
  onSelectTicker: (symbol: string) => void;
  onNavigateTab: (tab: TabId) => void;
  lastSyncedAt?: string | null;
}

function fmtTRY(n: number): string {
  return `₺${n.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

export default function HomeDashboardView({
  signals,
  portfolio,
  usdTryRate,
  cashBalanceTRY,
  onSelectTicker,
  onNavigateTab,
  lastSyncedAt,
}: HomeDashboardViewProps) {
  const { language } = useLanguage();
  const isTr = language === 'tr';

  const fx = usdTryRate > 0 ? usdTryRate : 1;

  const openSignals = useMemo(
    () => signals.filter((s) => !s.status || s.status === 'open'),
    [signals]
  );

  const topSetups = useMemo(
    () =>
      [...openSignals]
        .sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))
        .slice(0, 5),
    [openSignals]
  );

  const activeHoldings = useMemo(
    () => portfolio.filter((p) => p.shares > 0),
    [portfolio]
  );

  const portfolioStats = useMemo(() => {
    let investedTRY = 0;
    let costTRY = 0;
    for (const h of activeHoldings) {
      const mult = h.currency === 'USD' ? fx : 1;
      investedTRY += (h.currentValue || h.shares * h.currentPrice || 0) * mult;
      costTRY += (h.totalCost || h.shares * h.entryPrice || 0) * mult;
    }
    const pnlTRY = investedTRY - costTRY;
    const pnlPct = costTRY > 0 ? (pnlTRY / costTRY) * 100 : 0;
    const topHoldings = [...activeHoldings]
      .sort((a, b) => {
        const va = (a.currentValue || a.shares * a.currentPrice || 0) * (a.currency === 'USD' ? fx : 1);
        const vb = (b.currentValue || b.shares * b.currentPrice || 0) * (b.currency === 'USD' ? fx : 1);
        return vb - va;
      })
      .slice(0, 6);
    return { investedTRY, costTRY, pnlTRY, pnlPct, totalNetWorthTRY: investedTRY + (cashBalanceTRY || 0), topHoldings };
  }, [activeHoldings, fx, cashBalanceTRY]);

  const pnlPositive = portfolioStats.pnlTRY >= 0;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          {isTr ? 'Genel Bakış' : 'Market Overview'}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {isTr
            ? 'Piyasa nabzı, portföy özeti ve öne çıkan kurulumlar'
            : 'Market pulse, portfolio snapshot, and top active setups'}
        </p>
      </div>

      {/* 1. Market Indices Strip */}
      <MarketIndicesStrip onSelectSymbol={onSelectTicker} />

      {/* 2. State-Aware Hero Card */}
      {activeHoldings.length > 0 ? (
        <div className="rounded-xl p-4 sm:p-5 bg-white dark:bg-[#0D1424] border border-slate-200 dark:border-[#1E293B] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              <Briefcase className="w-3.5 h-3.5 text-blue-500" />
              <span>{isTr ? 'Portföy Özeti' : 'Portfolio Snapshot'}</span>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <span>{activeHoldings.length} {isTr ? 'açık pozisyon' : 'open positions'}</span>
            </div>
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="font-mono text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                {fmtTRY(portfolioStats.totalNetWorthTRY)}
              </span>
              <span
                className={`inline-flex items-center gap-1 font-mono text-xs sm:text-sm font-semibold tabular-nums px-2 py-0.5 rounded-full ${
                  pnlPositive
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                }`}
              >
                {pnlPositive ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                {pnlPositive ? '+' : ''}
                {fmtTRY(portfolioStats.pnlTRY)} ({pnlPositive ? '+' : ''}
                {portfolioStats.pnlPct.toFixed(1)}%)
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              <span>{isTr ? 'Yatırımda:' : 'Invested:'} {fmtTRY(portfolioStats.investedTRY)}</span>
              <span>{isTr ? 'Nakit:' : 'Cash:'} {fmtTRY(cashBalanceTRY || 0)}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('portfolio')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            <span>{isTr ? 'Portföyü Aç' : 'Open Portfolio'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <div className="rounded-xl p-4 sm:p-5 bg-gradient-to-br from-blue-600/10 via-white to-teal-500/10 dark:from-blue-600/15 dark:via-[#0D1424] dark:to-teal-500/10 border border-blue-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              {isTr ? 'Portföyünü ve temettü gelirini tek yerden takip et' : 'Track your portfolio & dividends in one place'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {isTr
                ? 'BIST ve US pozisyonlarını ekle, risk/stop seviyelerini ve yıllık temettü takvimini otomatik izle.'
                : 'Add BIST & US positions to monitor stop levels, real-time P&L, and your annual dividend calendar.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigateTab('portfolio')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Briefcase className="w-3.5 h-3.5" />
              <span>{isTr ? 'Portföy Oluştur' : 'Start Portfolio'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('screener')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white dark:bg-[#162238] border border-slate-200 dark:border-[#1E293B] text-slate-700 dark:text-slate-200 text-xs font-semibold hover:border-blue-500/40 transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{isTr ? 'Tarayıcıyı Aç' : 'Explore Screener'}</span>
            </button>
          </div>
        </div>
      )}

      {/* 3. Daily Briefing */}
      <DailyBriefingCard
        signals={signals}
        portfolio={portfolio}
        onSelectTicker={onSelectTicker}
        lastSyncedAt={lastSyncedAt}
      />

      {/* 4. Two-Column Preview Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {/* Left: Top Setups Preview */}
        <div className="rounded-xl p-4 bg-white dark:bg-[#0D1424] border border-slate-200 dark:border-[#1E293B] flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Crosshair className="w-4 h-4 text-emerald-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {isTr ? 'Öne Çıkan Kurulumlar' : 'Top Active Setups'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('signals')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{isTr ? `Tümünü gör (${openSignals.length})` : `View all (${openSignals.length})`}</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          {topSetups.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              {isTr ? 'Şu anda aktif kurulum yok.' : 'No active setups right now.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1E293B]">
              {topSetups.map((sig) => (
                <button
                  key={`${sig.symbol}-${sig.strategy}`}
                  type="button"
                  onClick={() => onSelectTicker(sig.symbol)}
                  className="w-full py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#131C31] -mx-1 px-1 rounded-lg transition-colors text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                        {sig.symbol.replace('.IS', '')}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#162238] text-slate-500 dark:text-slate-400 font-medium">
                        {sig.market || (sig.symbol.endsWith('.IS') ? 'BIST' : 'US')}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {sig.strategy}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 font-mono text-xs">
                    {sig.riskReward ? (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        R:R {Number(sig.riskReward).toFixed(1)}x
                      </span>
                    ) : null}
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold text-[11px]">
                      {Math.round(sig.confidence ?? 0)}%
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Top Holdings or Quick Workspaces */}
        <div className="rounded-xl p-4 bg-white dark:bg-[#0D1424] border border-slate-200 dark:border-[#1E293B] flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-blue-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {portfolioStats.topHoldings.length > 0
                  ? isTr ? 'En Büyük Pozisyonlar' : 'Top Holdings'
                  : isTr ? 'Hızlı Erişim' : 'Explore Workspaces'}
              </h3>
            </div>
            {portfolioStats.topHoldings.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigateTab('portfolio')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{isTr ? 'Tümü' : 'See all'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>

          {portfolioStats.topHoldings.length > 0 ? (
            <div className="divide-y divide-slate-100 dark:divide-[#1E293B]">
              {portfolioStats.topHoldings.map((h) => {
                const pos = (h.pnlPercent ?? 0) >= 0;
                const val = h.currentValue || h.shares * h.currentPrice;
                const sym = h.currency === 'USD' ? '$' : '₺';
                return (
                  <button
                    key={h.id || h.symbol}
                    type="button"
                    onClick={() => onSelectTicker(h.symbol)}
                    className="w-full py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#131C31] -mx-1 px-1 rounded-lg transition-colors text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                        {h.symbol.replace('.IS', '')}
                      </span>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {h.shares} {isTr ? 'adet' : 'sh'} · {h.name}
                      </p>
                    </div>
                    <div className="text-right font-mono shrink-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white tabular-nums">
                        {sym}{val.toLocaleString(h.currency === 'USD' ? 'en-US' : 'tr-TR', { maximumFractionDigits: 0 })}
                      </div>
                      <div className={`text-[11px] font-semibold tabular-nums ${pos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {pos ? '+' : ''}{(h.pnlPercent ?? 0).toFixed(1)}%
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigateTab('dividend')}
                className="text-left p-3 rounded-lg bg-slate-50 dark:bg-[#131C31] hover:bg-slate-100 dark:hover:bg-[#162238] transition-colors cursor-pointer"
              >
                <Droplets className="w-4 h-4 text-cyan-500 mb-1.5" />
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  {isTr ? 'Temettü & Gelir' : 'Dividends & Income'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isTr ? 'Takvim & DRIP simülatörü' : 'Calendar & DRIP snowball'}
                </div>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('quant')}
                className="text-left p-3 rounded-lg bg-slate-50 dark:bg-[#131C31] hover:bg-slate-100 dark:hover:bg-[#162238] transition-colors cursor-pointer"
              >
                <Landmark className="w-4 h-4 text-purple-500 mb-1.5" />
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  {isTr ? 'Quant & Araştırma' : 'Quant & Intel'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isTr ? 'Faktör Z-Skor · KAP · Karne' : 'Factor Z-Scores · KAP · Scorecard'}
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
