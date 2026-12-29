'use client';

import React from 'react';
import { Briefcase, Crosshair, Droplets, Landmark, ArrowRight } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { MarketIndicesStrip } from './MarketIndicesStrip';
import DailyBriefingCard from './DailyBriefingCard';
import type { TradeSignal } from './TradeCard';
import type { PortfolioItem } from '../lib/supabaseClient';
import type { TabId } from '../config/navigation';

interface HomeDashboardViewProps {
  signals: TradeSignal[];
  portfolio: PortfolioItem[];
  onSelectTicker: (symbol: string) => void;
  onNavigateTab: (tab: TabId) => void;
  lastSyncedAt?: string | null;
}

export default function HomeDashboardView({
  signals,
  portfolio,
  onSelectTicker,
  onNavigateTab,
  lastSyncedAt,
}: HomeDashboardViewProps) {
  const { language } = useLanguage();
  const isTr = language === 'tr';

  const openSignalsCount = signals.filter((s) => !s.status || s.status === 'open').length;
  const activeHoldingsCount = portfolio.filter((p) => p.shares > 0).length;

  const quickLinks: Array<{
    tab: TabId;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    accent: string;
  }> = [
    {
      tab: 'portfolio',
      title: isTr ? 'Portföy & Varlık' : 'Portfolio & Wealth',
      subtitle:
        activeHoldingsCount > 0
          ? isTr
            ? `${activeHoldingsCount} açık pozisyon`
            : `${activeHoldingsCount} open positions`
          : isTr
          ? 'Pozisyon ve nakit takibi'
          : 'Track holdings & cash ledger',
      icon: <Briefcase className="w-4 h-4" />,
      accent: 'text-blue-600 dark:text-blue-400 bg-blue-500/10',
    },
    {
      tab: 'signals',
      title: isTr ? 'Al-Sat & Radar' : 'Trade & Radar',
      subtitle: isTr
        ? `${openSignalsCount} aktif kurulum · Tarayıcı`
        : `${openSignalsCount} open setups · Screener`,
      icon: <Crosshair className="w-4 h-4" />,
      accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10',
    },
    {
      tab: 'dividend',
      title: isTr ? 'Temettü & Gelir' : 'Dividends & Income',
      subtitle: isTr ? 'Takvim & DRIP simülatörü' : 'Calendar & DRIP snowball',
      icon: <Droplets className="w-4 h-4" />,
      accent: 'text-cyan-600 dark:text-cyan-400 bg-cyan-500/10',
    },
    {
      tab: 'quant',
      title: isTr ? 'Quant & Araştırma' : 'Quant & Intel',
      subtitle: isTr ? 'Faktör Z-Skor · KAP · Karne' : 'Factor Z-Scores · KAP · Scorecard',
      icon: <Landmark className="w-4 h-4" />,
      accent: 'text-purple-600 dark:text-purple-400 bg-purple-500/10',
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {isTr ? 'Genel Bakış' : 'Market Overview'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isTr
              ? 'Piyasa nabzı, günlük özet ve çalışma alanlarına hızlı geçiş'
              : 'Market pulse, daily briefing, and quick access to your workspaces'}
          </p>
        </div>
      </div>

      {/* 1. Market Indices Strip */}
      <MarketIndicesStrip onSelectSymbol={onSelectTicker} />

      {/* 2. Daily Briefing (signals, upcoming ex-dividends, intraday movers, portfolio alerts) */}
      <DailyBriefingCard
        signals={signals}
        portfolio={portfolio}
        onSelectTicker={onSelectTicker}
        lastSyncedAt={lastSyncedAt}
      />

      {/* 3. Quick Workspace Entry Cards (Step 2b adds hero card + preview grid) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {quickLinks.map((item) => (
          <button
            key={item.tab}
            type="button"
            onClick={() => onNavigateTab(item.tab)}
            className="group text-left p-4 rounded-xl bg-white dark:bg-[#0D1424] border border-slate-200 dark:border-[#1E293B] hover:border-blue-500/40 dark:hover:border-blue-500/40 transition-colors cursor-pointer flex items-start gap-3"
          >
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${item.accent}`}>
              {item.icon}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {item.title}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-500 transition-colors shrink-0" />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {item.subtitle}
              </p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
