'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Crosshair,
  Briefcase,
  Droplets,
  Landmark,
  Menu,
  Sparkles,
  RefreshCw,
  SlidersHorizontal,
  Globe,
  Cloud,
  ChevronRight,
  X,
  Sprout,
  Zap,
  Compass,
} from 'lucide-react';
import { TabId, CORE_HUBS } from '../config/navigation';
import { useLanguage } from '../context/LanguageContext';
import NavIcon from './NavIcon';

interface MobileBottomNavProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  catalystsCount?: number;
  isSimpleMode?: boolean;
  onToggleSimpleMode?: () => void;
  onTriggerSync?: (crawler?: boolean) => void;
  isRefreshing?: boolean;
  onOpenSettings?: () => void;
  onOpenAuthModal?: () => void;
}

export default function MobileBottomNav({
  activeTab,
  onTabChange,
  catalystsCount = 9,
  isSimpleMode = true,
  onToggleSimpleMode,
  onTriggerSync,
  isRefreshing = false,
  onOpenAuthModal,
}: MobileBottomNavProps) {
  const { language, setLanguage } = useLanguage();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Background scroll locking, initial focus, focus trapping, focus restoration & Escape dismissal
  useEffect(() => {
    if (isMenuOpen) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';

      const rafId = requestAnimationFrame(() => {
        closeBtnRef.current?.focus();
      });

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setIsMenuOpen(false);
          return;
        }
        if (e.key === 'Tab' && dialogRef.current) {
          const focusable = Array.from(
            dialogRef.current.querySelectorAll<HTMLElement>(
              'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            )
          ).filter(el => el.offsetParent !== null);
          if (focusable.length === 0) return;
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (e.shiftKey) {
            if (document.activeElement === first || !dialogRef.current.contains(document.activeElement)) {
              e.preventDefault();
              last.focus();
            }
          } else {
            if (document.activeElement === last || !dialogRef.current.contains(document.activeElement)) {
              e.preventDefault();
              first.focus();
            }
          }
        }
      };

      window.addEventListener('keydown', handleKeyDown);
      return () => {
        cancelAnimationFrame(rafId);
        document.body.style.overflow = originalOverflow;
        window.removeEventListener('keydown', handleKeyDown);
        previousFocusRef.current?.focus();
      };
    }
  }, [isMenuOpen]);

  const handleSelectTab = (tab: TabId) => {
    onTabChange(tab);
    setIsMenuOpen(false);
  };

  const isTradeActive = ['signals', 'orb', 'watchlist'].includes(activeTab);
  const isPortfolioActive = activeTab === 'portfolio';
  const isDividendActive = ['dividend', 'forecast'].includes(activeTab);
  const isQuantActive = ['catalysts', 'quant', 'scorecard', 'help'].includes(activeTab);

  return (
    <>
      {/* Accessible Slide-up Bottom Drawer / Navigation & Settings Sheet */}
      {isMenuOpen && (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={language === 'tr' ? 'MarketPulse Gezinti ve Ayarlar Menüsü' : 'MarketPulse Navigation & Settings Menu'}
          className="fixed inset-0 z-50 md:hidden animate-in fade-in duration-200"
        >
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
            onClick={() => setIsMenuOpen(false)}
            aria-hidden="true"
          />

          <div className="fixed bottom-0 left-0 right-0 max-h-[85vh] overflow-y-auto bg-white/95 dark:bg-[#0B0F17]/95 backdrop-blur-xl rounded-t-3xl border-t border-slate-200 dark:border-[#1E293B] p-5 shadow-2xl z-50 space-y-4 animate-in slide-in-from-bottom duration-250 pb-8 safe-bottom">
            <div className="w-12 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />

            {/* Drawer Header */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-[#1E293B]">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Compass className="w-4 h-4 text-blue-500" strokeWidth={1.75} />
                  <span>{language === 'tr' ? 'MarketPulse Menü & Ayarlar' : 'Navigation & Settings Menu'}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                  {language === 'tr' ? 'Tüm finansal araçlara ve ayarlara hızlı erişim' : 'Instant access to all financial hubs & platform settings'}
                </p>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                onClick={() => setIsMenuOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center cursor-pointer"
                aria-label={language === 'tr' ? 'Menüyü Kapat' : 'Close Menu'}
              >
                <X className="w-4 h-4" strokeWidth={2} />
              </button>
            </div>

            {/* AI Copilot Utility Highlight Banner */}
            <button
              type="button"
              onClick={() => handleSelectTab('assistant')}
              className="w-full text-left p-3.5 rounded-2xl bg-indigo-500/10 dark:bg-indigo-500/12 border border-indigo-500/25 flex items-center justify-between cursor-pointer hover:border-indigo-500/45 transition-colors duration-150"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
                  <Sparkles className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {language === 'tr' ? 'AI Piyasa & Portföy Asistanı' : 'AI Market & Portfolio Copilot'}
                    </span>
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-600 text-white">
                      PRO
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    {language === 'tr' ? 'Risk analizleri, kademeli alım ve portföy check-up' : 'Risk diagnostics, DCA planning, portfolio check-up'}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-indigo-500 shrink-0" />
            </button>

            {/* Hub Directory Sections */}
            <div className="space-y-4">
              {CORE_HUBS.map((hub) => (
                <div key={hub.hubKey} className="space-y-1.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                      <NavIcon name={hub.iconName} className="w-3.5 h-3.5" />
                      <span>{language === 'tr' ? hub.labelTr : hub.labelEn}</span>
                    </span>
                    <span className="num-tabular text-[10px] text-slate-400 font-mono">
                      {hub.subTabs.length} {language === 'tr' ? 'ekran' : 'views'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {hub.subTabs.map((item) => {
                      const isActive = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectTab(item.id)}
                          className={`w-full flex items-center justify-between p-3 rounded-xl text-left transition-colors duration-150 cursor-pointer border ${
                            isActive
                              ? 'bg-blue-600/12 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30 font-semibold'
                              : 'bg-slate-50 dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#161F30] border-slate-200 dark:border-[#1E293B]'
                          }`}
                        >
                          <div className="flex items-center space-x-3 min-w-0">
                            <NavIcon name={item.iconName} className="w-4 h-4 shrink-0" />
                            <div className="truncate">
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-sm">
                                  {language === 'tr' ? item.labelTr : item.labelEn}
                                </span>
                                {item.badge && (
                                  <span
                                    className={`text-[9px] font-semibold px-1.5 py-0.5 rounded ${
                                      isActive
                                        ? 'bg-blue-600/20 text-blue-700 dark:text-blue-300'
                                        : 'bg-slate-200 dark:bg-[#161F30] text-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    {item.badge}
                                  </span>
                                )}
                                {item.id === 'catalysts' && catalystsCount > 0 && (
                                  <span className="num-tabular text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                    {catalystsCount}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <ChevronRight className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-500' : 'text-slate-400'}`} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Platform Controls & Quick Actions */}
            <div className="pt-3 border-t border-slate-200 dark:border-[#1E293B] space-y-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1 inline-flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{language === 'tr' ? 'Platform Kontrolleri' : 'Platform Controls'}</span>
              </span>

              <div className="grid grid-cols-2 gap-2 text-xs">
                {onTriggerSync && (
                  <button
                    type="button"
                    onClick={() => {
                      onTriggerSync();
                      setIsMenuOpen(false);
                    }}
                    disabled={isRefreshing}
                    className="flex items-center justify-center gap-1.5 p-2.5 rounded-xl bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] text-slate-700 dark:text-slate-300 font-medium hover:bg-slate-200 dark:hover:bg-[#161F30] transition-colors duration-150 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                    <span>{isRefreshing ? (language === 'tr' ? 'Eşitleniyor...' : 'Syncing...') : (language === 'tr' ? 'Bulut Eşitle' : 'Cloud Sync')}</span>
                  </button>
                )}

                {onToggleSimpleMode && (
                  <button
                    type="button"
                    onClick={onToggleSimpleMode}
                    className={`flex items-center justify-center gap-1.5 p-2.5 rounded-xl font-medium transition-colors duration-150 cursor-pointer border ${
                      isSimpleMode
                        ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/30'
                    }`}
                  >
                    {isSimpleMode ? <Sprout className="w-3.5 h-3.5" /> : <Zap className="w-3.5 h-3.5" />}
                    <span>{isSimpleMode ? (language === 'tr' ? 'Sade Mod: Açık' : 'Simple Mode: On') : (language === 'tr' ? 'Pro Mod: Açık' : 'Pro Mode: On')}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setLanguage(language === 'tr' ? 'en' : 'tr')}
                  className="flex items-center justify-center gap-1.5 p-2.5 rounded-xl bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-[#1E293B] text-slate-700 dark:text-slate-300 font-medium hover:bg-slate-200 dark:hover:bg-[#161F30] transition-colors duration-150 cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{language === 'tr' ? 'Switch to English' : 'Türkçe\'ye Geç'}</span>
                </button>

                {onOpenAuthModal && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenAuthModal();
                      setIsMenuOpen(false);
                    }}
                    className="flex items-center justify-center gap-1.5 p-2.5 rounded-xl bg-blue-600 text-white font-medium hover:bg-blue-500 transition-colors duration-150 cursor-pointer shadow-xs"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    <span>{language === 'tr' ? 'Giriş / Hesap' : 'Sign In / Cloud'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5-Button Mobile Bottom Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#0A0F1A]/95 backdrop-blur-lg border-t border-slate-200 dark:border-[#1E293B] safe-bottom shadow-lg"
      >
        <div className="grid grid-cols-5 h-14 max-w-lg mx-auto px-1">
          <button
            type="button"
            onClick={() => handleSelectTab(isTradeActive ? activeTab : 'signals')}
            className={`relative flex flex-col items-center justify-center py-1 px-1 rounded-xl transition-colors duration-150 cursor-pointer ${
              isTradeActive
                ? 'text-blue-600 dark:text-blue-400 font-semibold'
                : 'text-slate-500 dark:text-slate-400 font-medium hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {isTradeActive && <span className="absolute top-0 w-7 h-0.5 rounded-full bg-blue-500" />}
            <Crosshair className="w-4 h-4 mb-0.5" strokeWidth={isTradeActive ? 2.1 : 1.75} />
            <span className="text-[10px] tracking-tight">{language === 'tr' ? 'Al-Sat' : 'Trade'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab('portfolio')}
            className={`relative flex flex-col items-center justify-center py-1 px-1 rounded-xl transition-colors duration-150 cursor-pointer ${
              isPortfolioActive
                ? 'text-blue-600 dark:text-blue-400 font-semibold'
                : 'text-slate-500 dark:text-slate-400 font-medium hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {isPortfolioActive && <span className="absolute top-0 w-7 h-0.5 rounded-full bg-blue-500" />}
            <Briefcase className="w-4 h-4 mb-0.5" strokeWidth={isPortfolioActive ? 2.1 : 1.75} />
            <span className="text-[10px] tracking-tight">{language === 'tr' ? 'Portföy' : 'Portfolio'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab(isDividendActive ? activeTab : 'dividend')}
            className={`relative flex flex-col items-center justify-center py-1 px-1 rounded-xl transition-colors duration-150 cursor-pointer ${
              isDividendActive
                ? 'text-blue-600 dark:text-blue-400 font-semibold'
                : 'text-slate-500 dark:text-slate-400 font-medium hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {isDividendActive && <span className="absolute top-0 w-7 h-0.5 rounded-full bg-blue-500" />}
            <Droplets className="w-4 h-4 mb-0.5" strokeWidth={isDividendActive ? 2.1 : 1.75} />
            <span className="text-[10px] tracking-tight">{language === 'tr' ? 'Temettü' : 'Dividends'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab(isQuantActive ? activeTab : 'catalysts')}
            className={`relative flex flex-col items-center justify-center py-1 px-1 rounded-xl transition-colors duration-150 cursor-pointer ${
              isQuantActive
                ? 'text-blue-600 dark:text-blue-400 font-semibold'
                : 'text-slate-500 dark:text-slate-400 font-medium hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {isQuantActive && <span className="absolute top-0 w-7 h-0.5 rounded-full bg-blue-500" />}
            <Landmark className="w-4 h-4 mb-0.5" strokeWidth={isQuantActive ? 2.1 : 1.75} />
            <span className="text-[10px] tracking-tight">Quant</span>
          </button>

          <button
            type="button"
            onClick={() => setIsMenuOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={isMenuOpen}
            className={`relative flex flex-col items-center justify-center py-1 px-1 rounded-xl transition-colors duration-150 cursor-pointer ${
              isMenuOpen
                ? 'text-blue-600 dark:text-blue-400 font-semibold'
                : 'text-slate-500 dark:text-slate-400 font-medium hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Menu className="w-4 h-4 mb-0.5" strokeWidth={isMenuOpen ? 2.1 : 1.75} />
            <span className="text-[10px] tracking-tight">{language === 'tr' ? 'Menü' : 'Menu'}</span>
          </button>
        </div>
      </nav>
    </>
  );
}
