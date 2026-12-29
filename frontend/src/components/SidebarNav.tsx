'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  TrendingUp,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  Sparkles,
  Globe,
  Keyboard,
  FileText,
  Sun,
  Moon,
  Shield,
  Coins,
  LogOut,
  LogIn,
  SlidersHorizontal,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import BrokerProfileModal from './BrokerProfileModal';
import { RegimeStatus } from './MarketRegimeBanner';
import { TabId, CORE_HUBS } from '../config/navigation';
import NavIcon from './NavIcon';

export type { TabId };

interface SidebarNavProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  catalystsCount?: number;
  usRegime?: RegimeStatus;
  bistRegime?: RegimeStatus;
  usdTryRate?: number;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  onTriggerSync?: (crawler?: boolean) => void;
  isRefreshing?: boolean;
  onOpenSettings?: () => void;
  onOpenShortcuts?: () => void;
  onOpenAuthModal?: () => void;
  onOpenReports?: () => void;
  isAdmin?: boolean;
}

export default function SidebarNav({
  activeTab,
  onTabChange,
  catalystsCount = 9,
  isMobileOpen,
  onCloseMobile,
  onOpenShortcuts,
  onOpenAuthModal,
  onOpenReports,
  isAdmin = false,
}: SidebarNavProps) {
  const { language, setLanguage } = useLanguage();
  const { user, signOut } = useAuth();
  const [isBrokerModalOpen, setIsBrokerModalOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  useEffect(() => {
    try {
      if (localStorage.getItem('marketpulse_sidebar_collapsed') === 'true') setIsCollapsed(true);
    } catch {}
  }, []);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = localStorage.getItem('marketpulse_theme');
    const resolved: 'dark' | 'light' = saved === 'light' ? 'light' : 'dark';
    setTheme(resolved);
    document.documentElement.classList.toggle('dark', resolved === 'dark');
  }, []);

  const toggleTheme = () => {
    setTheme(prev => {
      const next: 'dark' | 'light' = prev === 'dark' ? 'light' : 'dark';
      if (typeof window !== 'undefined') {
        localStorage.setItem('marketpulse_theme', next);
        document.documentElement.classList.toggle('dark', next === 'dark');
      }
      return next;
    });
  };

  const toggleCollapse = () => {
    setIsCollapsed(prev => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem('marketpulse_sidebar_collapsed', String(next));
      }
      return next;
    });
  };

  const handleSelectTab = (tab: TabId) => {
    onTabChange(tab);
    onCloseMobile();
  };

  const showLabels = !isCollapsed || isMobileOpen;

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isMobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs md:hidden transition-opacity duration-150"
        />
      )}

      {/* Main Sidebar Container */}
      <aside
        className={`fixed md:sticky top-0 left-0 z-60 h-screen flex flex-col bg-white dark:bg-[#0A0F1A] border-r border-slate-200 dark:border-[#1A2234] transition-all duration-200 ease-in-out ${
          isCollapsed ? 'md:w-16' : 'md:w-[224px]'
        } ${
          isMobileOpen
            ? 'translate-x-0 w-72 shadow-2xl pointer-events-auto visible'
            : '-translate-x-full md:translate-x-0 pointer-events-none md:pointer-events-auto invisible md:visible'
        }`}
      >
        {/* Brand & Collapse Header (matches 52px h-13 top bar) */}
        <div className="h-13 flex items-center justify-between px-4 border-b border-slate-200 dark:border-[#1A2234] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-blue-600 to-teal-400 flex items-center justify-center text-white shrink-0">
              <TrendingUp className="w-4 h-4" strokeWidth={2.25} aria-hidden="true" />
            </div>
            {showLabels && (
              <span className="font-semibold text-[15px] tracking-tight text-slate-900 dark:text-white truncate">
                VektorFin
              </span>
            )}
          </div>

          {/* Desktop Collapse Button */}
          <button
            type="button"
            onClick={toggleCollapse}
            className="hidden md:flex w-6 h-6 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162238] items-center justify-center transition-colors duration-150 cursor-pointer shrink-0"
            title={isCollapsed ? (language === 'tr' ? 'Menüyü Genişlet' : 'Expand sidebar') : (language === 'tr' ? 'Menüyü Daralt' : 'Collapse sidebar')}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {isCollapsed ? (
              <PanelLeftOpen className="w-3.5 h-3.5" strokeWidth={1.75} />
            ) : (
              <PanelLeftClose className="w-3.5 h-3.5" strokeWidth={1.75} />
            )}
          </button>

          {/* Mobile Close Button */}
          <button
            type="button"
            onClick={onCloseMobile}
            className="md:hidden w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162238] flex items-center justify-center cursor-pointer"
            aria-label={language === 'tr' ? 'Menüyü Kapat' : 'Close menu'}
          >
            <X className="w-4 h-4" strokeWidth={2} />
          </button>
        </div>

        {/* Clean 4-Hub Primary Navigation */}
        <nav className="flex-1 overflow-y-auto no-scrollbar py-4 px-2.5 space-y-1">
          {CORE_HUBS.map((hub) => {
            const isHubActive = hub.subTabs.some(item => item.id === activeTab);
            const hasMultipleSubTabs = hub.subTabs.length > 1;

            return (
              <div key={hub.hubKey} className="space-y-1">
                <button
                  type="button"
                  data-tab={hub.primaryTab}
                  onClick={() => handleSelectTab(hub.primaryTab)}
                  className={`relative w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] transition-colors duration-150 cursor-pointer ${
                    isHubActive
                      ? 'bg-slate-100 dark:bg-[#162238] text-slate-900 dark:text-white font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-[#0F1624] font-medium'
                  } ${!showLabels ? 'justify-center px-0' : ''}`}
                  title={language === 'tr' ? hub.labelTr : hub.labelEn}
                >
                  {isHubActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r bg-blue-500"
                    />
                  )}
                  <NavIcon
                    name={hub.iconName}
                    className={`w-4 h-4 shrink-0 ${isHubActive ? 'text-blue-500 dark:text-blue-400' : 'text-slate-400 dark:text-slate-400'}`}
                  />
                  {showLabels && (
                    <span className="truncate flex-1 text-left">
                      {language === 'tr' ? hub.labelTr : hub.labelEn}
                    </span>
                  )}
                </button>

                {/* Show Sub-Tabs Indented Underneath Only When Multi-Tab Hub Is Active */}
                {showLabels && isHubActive && hasMultipleSubTabs && (
                  <div className="pl-4 ml-3 border-l border-slate-200 dark:border-[#1E293B] space-y-0.5 py-0.5">
                    {hub.subTabs.map((item) => {
                      const isSubActive = activeTab === item.id;
                      const count = item.id === 'catalysts' ? catalystsCount : undefined;

                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-tab={item.id}
                          onClick={() => handleSelectTab(item.id)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs transition-colors duration-150 cursor-pointer ${
                            isSubActive
                              ? 'text-blue-600 dark:text-blue-400 bg-blue-500/10 font-semibold'
                              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100/60 dark:hover:bg-[#0F1624] font-medium'
                          }`}
                        >
                          <span className="truncate">{language === 'tr' ? item.labelTr : item.labelEn}</span>
                          {count !== undefined && count > 0 && (
                            <span className="num-tabular text-[10px] font-semibold px-1.5 py-0.2 rounded bg-rose-500/15 text-rose-500 shrink-0">
                              {count}
                            </span>
                          )}
                          {item.badge && (
                            <span className="text-[9px] font-semibold px-1 py-0.2 rounded bg-slate-200/70 dark:bg-[#162238] text-slate-500 dark:text-slate-300 shrink-0">
                              {item.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Sidebar Footer: Calm AI Copilot Button + Subtle Utility Controls */}
        <div className="p-3 border-t border-slate-200 dark:border-[#1A2234] space-y-2.5 shrink-0">
          {isAdmin && (
            <Link
              href="/admin"
              data-testid="sidebar-admin-link"
              onClick={onCloseMobile}
              className={`w-full rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/15 text-amber-400 flex items-center gap-2.5 transition-colors duration-150 ${
                showLabels ? 'px-3 py-2' : 'p-2 justify-center'
              }`}
              title={language === 'tr' ? 'Yönetici Konsolu' : 'Admin Console'}
            >
              <Shield className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              {showLabels && (
                <span className="font-semibold text-[12px] truncate">
                  {language === 'tr' ? 'Yönetici Paneli' : 'Admin Console'}
                </span>
              )}
            </Link>
          )}
          <Link
            href="/billing"
            data-testid="sidebar-billing-link"
            onClick={onCloseMobile}
            className={`w-full rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-400 flex items-center gap-2.5 transition-colors duration-150 ${
              showLabels ? 'px-3 py-2' : 'p-2 justify-center'
            }`}
            title={language === 'tr' ? 'Plan & Kripto Ödeme' : 'Billing / Upgrade'}
          >
            <Coins className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            {showLabels && (
              <span className="font-semibold text-[12px] truncate">
                {language === 'tr' ? 'Plan & Kripto' : 'Billing / Upgrade'}
              </span>
            )}
          </Link>
          <button
            type="button"
            data-tab="assistant"
            onClick={() => handleSelectTab('assistant')}
            className={`w-full rounded-lg border flex items-center gap-2.5 transition-colors duration-150 cursor-pointer ${
              showLabels ? 'px-3 py-2' : 'p-2 justify-center'
            } ${
              activeTab === 'assistant'
                ? 'bg-blue-600/12 dark:bg-[#162238] text-blue-600 dark:text-white border-blue-500/40 font-semibold'
                : 'bg-slate-50 dark:bg-[#0F1624] border-slate-200 dark:border-[#1E293B] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#162238]'
            }`}
            title="AI Copilot"
          >
            <Sparkles
              className={`w-4 h-4 shrink-0 ${
                activeTab === 'assistant' ? 'text-blue-400' : 'text-slate-400 dark:text-slate-400'
              }`}
              strokeWidth={1.75}
            />
            {showLabels && (
              <span className="font-medium text-[13px] truncate">AI Copilot</span>
            )}
          </button>

          {/* Account / Profile & Sign Out */}
          {user ? (
            showLabels ? (
              <div
                data-testid="sidebar-account-card"
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1220] px-2.5 py-2 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div
                      className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate"
                      title={user.email || ''}
                    >
                      {user.email}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      {isAdmin ? 'ADMIN' : language === 'tr' ? 'Hesap' : 'Account'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-testid="sidebar-broker-btn"
                    onClick={() => setIsBrokerModalOpen(true)}
                    className="p-1.5 rounded-md text-sky-400 hover:text-sky-300 hover:bg-sky-500/10 transition-colors cursor-pointer"
                    title={language === 'tr' ? 'Aracı Kurum & Komisyon' : 'Broker & Commission'}
                    aria-label={language === 'tr' ? 'Aracı Kurum & Komisyon' : 'Broker & Commission'}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    data-testid="sidebar-signout-btn"
                    onClick={() => {
                      signOut();
                      onCloseMobile();
                    }}
                    className="p-1.5 rounded-md text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    title={language === 'tr' ? 'Çıkış Yap' : 'Sign Out'}
                    aria-label={language === 'tr' ? 'Çıkış Yap' : 'Sign Out'}
                  >
                    <LogOut className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                data-testid="sidebar-signout-btn"
                onClick={() => {
                  signOut();
                  onCloseMobile();
                }}
                className="w-full p-2 rounded-lg border border-slate-200 dark:border-[#1E293B] text-rose-400 hover:bg-rose-500/10 flex items-center justify-center transition-colors cursor-pointer"
                title={`${user.email || ''} · ${language === 'tr' ? 'Çıkış Yap' : 'Sign Out'}`}
                aria-label={language === 'tr' ? 'Çıkış Yap' : 'Sign Out'}
              >
                <LogOut className="w-4 h-4" strokeWidth={1.75} />
              </button>
            )
          ) : (
            <button
              type="button"
              data-testid="sidebar-signin-btn"
              onClick={() => {
                onOpenAuthModal?.();
                onCloseMobile();
              }}
              className={`w-full rounded-lg border border-blue-500/30 bg-blue-500/10 hover:bg-blue-500/15 text-blue-400 flex items-center gap-2.5 transition-colors cursor-pointer ${
                showLabels ? 'px-3 py-2' : 'p-2 justify-center'
              }`}
              title={language === 'tr' ? 'Giriş Yap' : 'Sign In'}
            >
              <LogIn className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              {showLabels && (
                <span className="font-semibold text-[12px] truncate">
                  {language === 'tr' ? 'Giriş Yap' : 'Sign In'}
                </span>
              )}
            </button>
          )}

          {showLabels ? (
            <div className="flex items-center justify-between pt-0.5 text-slate-400">
              <button
                type="button"
                onClick={toggleTheme}
                className="inline-flex items-center justify-center p-1.5 rounded-md hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#162238] transition-colors duration-150 cursor-pointer"
                title={theme === 'dark' ? (language === 'tr' ? 'Açık Tema' : 'Light Mode') : (language === 'tr' ? 'Koyu Tema' : 'Dark Mode')}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              >
                {theme === 'dark' ? (
                  <Sun className="w-3.5 h-3.5 text-amber-400" strokeWidth={1.75} />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-slate-600" strokeWidth={1.75} />
                )}
              </button>
              <button
                type="button"
                onClick={() => setLanguage(language === 'tr' ? 'en' : 'tr')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#162238] transition-colors duration-150 cursor-pointer"
                title={language === 'tr' ? 'Switch to English' : 'Türkçe\'ye Geç'}
              >
                <Globe className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>{language === 'tr' ? 'EN' : 'TR'}</span>
              </button>
              <button
                type="button"
                onClick={onOpenShortcuts}
                className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-mono font-medium hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#162238] transition-colors duration-150 cursor-pointer"
                title={language === 'tr' ? 'Klavye Kısayolları' : 'Keyboard Shortcuts'}
              >
                <Keyboard className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={onOpenReports}
                className="inline-flex items-center justify-center p-1.5 rounded-md hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#162238] transition-colors duration-150 cursor-pointer"
                title={language === 'tr' ? 'Raporlar Arşivi' : 'Reports Archive'}
              >
                <FileText className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={toggleTheme}
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center cursor-pointer"
                title={theme === 'dark' ? (language === 'tr' ? 'Açık Tema' : 'Light Mode') : (language === 'tr' ? 'Koyu Tema' : 'Dark Mode')}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              >
                {theme === 'dark' ? (
                  <Sun className="w-3.5 h-3.5 text-amber-400" strokeWidth={1.75} />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-slate-600" strokeWidth={1.75} />
                )}
              </button>
            </div>
          )}
        </div>
      </aside>
      <BrokerProfileModal isOpen={isBrokerModalOpen} onClose={() => setIsBrokerModalOpen(false)} />
    </>
  );
}
