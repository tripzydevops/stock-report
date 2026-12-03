'use client';

import React from 'react';
import { Keyboard, Sprout, Zap } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { RegimeStatus } from './MarketRegimeBanner';
import { TabId, CORE_HUBS, AI_COPILOT_ITEM, getActiveHubForTab } from '../config/navigation';
import NavIcon from './NavIcon';

export type { TabId };

interface NavigationTabsProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  catalystsCount?: number;
  usRegime?: RegimeStatus;
  bistRegime?: RegimeStatus;
  usdTryRate?: number;
  onOpenShortcuts?: () => void;
  isSimpleMode?: boolean;
  onToggleSimpleMode?: () => void;
}

export default function NavigationTabs({
  activeTab,
  onTabChange,
  catalystsCount = 9,
  usRegime,
  bistRegime,
  onOpenShortcuts,
  isSimpleMode = true,
  onToggleSimpleMode,
}: NavigationTabsProps) {
  const { language } = useLanguage();

  const activeHub = getActiveHubForTab(activeTab);
  const isAiActive = activeTab === 'assistant';

  const handleHubClick = (hub: typeof CORE_HUBS[0]) => {
    const hasCurrent = hub.subTabs.some(st => st.id === activeTab);
    if (!hasCurrent) {
      onTabChange(hub.primaryTab);
    }
  };

  return (
    <div className="block md:hidden bg-white/95 dark:bg-[#0B0F17]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#1E293B] sticky top-13 z-30">
      <div className="max-w-[1720px] mx-auto px-2.5 sm:px-6 lg:px-8">
        {/* ROW 1: The 4 Primary Financial Hubs + Utility Actions on Right */}
        <div className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 dark:border-[#1E293B]">
          {/* Left: 4 Primary Core Hubs */}
          <nav aria-label="Main Hubs" className="flex items-center space-x-1.5 overflow-x-auto no-scrollbar scroll-smooth w-full touch-pan-x">
            {CORE_HUBS.map((hub) => {
              const isHubActive = !isAiActive && activeHub.hubKey === hub.hubKey;

              return (
                <button
                  key={hub.hubKey}
                  type="button"
                  onClick={() => handleHubClick(hub)}
                  className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors duration-150 shrink-0 cursor-pointer border ${
                    isHubActive
                      ? 'bg-blue-600/12 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/25'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#161F30]'
                  }`}
                >
                  <NavIcon name={hub.iconName} className="w-3.5 h-3.5 shrink-0" />
                  <span>{language === 'tr' ? hub.labelTr : hub.labelEn}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: AI Copilot Utility + Macro Tickers & Tools */}
          <div className="flex items-center space-x-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onTabChange('assistant')}
              className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors duration-150 shrink-0 cursor-pointer border ${
                isAiActive
                  ? 'bg-indigo-600 text-white border-indigo-500'
                  : 'bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 border-indigo-500/25'
              }`}
              title={language === 'tr' ? 'Otonom AI Piyasa & Portföy Asistanı' : 'Autonomous AI Market & Portfolio Copilot'}
            >
              <NavIcon name={AI_COPILOT_ITEM.iconName} className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{language === 'tr' ? AI_COPILOT_ITEM.labelTr : AI_COPILOT_ITEM.labelEn}</span>
              <span className={`text-[9px] px-1.5 py-0.5 rounded font-semibold ${
                isAiActive ? 'bg-indigo-800 text-white' : 'bg-indigo-600 text-white'
              }`}>
                PRO
              </span>
            </button>

            {usRegime && (
              <div className="hidden xl:flex items-center gap-1.5 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-lg px-2 py-1 text-xs">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">SPY</span>
                <span className="font-mono num-tabular font-semibold text-slate-900 dark:text-slate-100">${usRegime.close.toFixed(2)}</span>
                <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                  usRegime.status === 'Bullish' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' :
                  usRegime.status === 'Bearish' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                }`}>
                  {language === 'tr'
                    ? (usRegime.status === 'Bullish' ? '▲ Boğa' : usRegime.status === 'Bearish' ? '▼ Ayı' : '▶ Nötr')
                    : (usRegime.status === 'Bullish' ? '▲ Bull' : usRegime.status === 'Bearish' ? '▼ Bear' : '▶ Neutral')}
                </span>
              </div>
            )}

            {bistRegime && (
              <div className="hidden lg:flex items-center gap-1.5 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] rounded-lg px-2 py-1 text-xs">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">BIST</span>
                <span className="font-mono num-tabular font-semibold text-slate-900 dark:text-slate-100">{bistRegime.close.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                  bistRegime.status === 'Bullish' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' :
                  bistRegime.status === 'Bearish' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                }`}>
                  {language === 'tr'
                    ? (bistRegime.status === 'Bullish' ? '▲ Boğa' : bistRegime.status === 'Bearish' ? '▼ Ayı' : '▶ Denge')
                    : (bistRegime.status === 'Bullish' ? '▲ Bull' : bistRegime.status === 'Bearish' ? '▼ Bear' : '▶ Neutral')}
                </span>
              </div>
            )}

            {onToggleSimpleMode && (
              <button
                type="button"
                onClick={onToggleSimpleMode}
                className={`hidden sm:flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium border transition-colors duration-150 cursor-pointer ${
                  isSimpleMode
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/30'
                }`}
                title={isSimpleMode ? 'Pro Görünüme Geç' : 'Sade Görünüme Geç'}
              >
                {isSimpleMode ? <Sprout className="w-3.5 h-3.5" /> : <Zap className="w-3.5 h-3.5" />}
                <span>{isSimpleMode ? (language === 'tr' ? 'Basit' : 'Simple') : 'Pro'}</span>
              </button>
            )}

            {onOpenShortcuts && (
              <button
                type="button"
                onClick={onOpenShortcuts}
                className="hidden sm:flex px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#111827] dark:hover:bg-[#161F30] text-[11px] font-mono font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1E293B] transition-colors items-center gap-1 cursor-pointer"
                title="Klavye Kısayolları ([?])"
              >
                <Keyboard className="w-3.5 h-3.5" />
                <span>?</span>
              </button>
            )}
          </div>
        </div>

        {/* ROW 2: Active Hub Sub-Navigation Pills */}
        {!isAiActive && activeHub.subTabs.length > 1 && (
          <div className="flex items-center space-x-1.5 py-1.5 overflow-x-auto no-scrollbar">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mr-1 shrink-0">
              {language === 'tr' ? `${activeHub.labelTr}:` : `${activeHub.labelEn}:`}
            </span>
            {activeHub.subTabs.map((subTab) => {
              const isSubActive = activeTab === subTab.id;

              return (
                <button
                  key={subTab.id}
                  type="button"
                  onClick={() => onTabChange(subTab.id)}
                  className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors duration-150 shrink-0 cursor-pointer border ${
                    isSubActive
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-transparent font-semibold'
                      : 'bg-slate-100 dark:bg-[#111827] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#1E293B] hover:bg-slate-200 dark:hover:bg-[#161F30]'
                  }`}
                >
                  <NavIcon name={subTab.iconName} className="w-3.5 h-3.5 shrink-0" />
                  <span>{language === 'tr' ? subTab.labelTr : subTab.labelEn}</span>
                  {subTab.id === 'catalysts' && catalystsCount > 0 && (
                    <span className={`num-tabular text-[9px] px-1 py-0.5 rounded font-mono ${
                      isSubActive
                        ? 'bg-slate-700 dark:bg-slate-200 text-white dark:text-slate-900'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold'
                    }`}>
                      {catalystsCount}
                    </span>
                  )}
                  {subTab.badge && (
                    <span className={`text-[9px] px-1 py-0.5 rounded font-mono ${
                      isSubActive
                        ? 'bg-slate-700 dark:bg-slate-200 text-white dark:text-slate-900'
                        : 'bg-slate-200 dark:bg-[#161F30] text-slate-700 dark:text-slate-300'
                    }`}>
                      {subTab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
