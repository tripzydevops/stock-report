'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Search,
  Sparkles,
  ShieldCheck,
  TrendingUp,
  Calendar,
  Briefcase,
  Bot,
  ArrowRight,
  CheckCircle2,
  Zap,
  Globe,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import RegulatoryDisclaimer from './RegulatoryDisclaimer';

export interface LandingSignalPreview {
  symbol: string;
  name?: string;
  market: string;
  strategy: string;
  confidence: number;
  entryPrice: number;
  currency: string;
}

interface LandingPageProps {
  signals?: LandingSignalPreview[];
  bistRegime?: string;
  usRegime?: string;
  onOpenAuth: () => void;
  onOneTapAdminSignIn: () => Promise<void> | void;
  onEnterDemo: () => void;
  onQuickSearch?: (symbol: string) => void;
}

type FeatureTab = 'scanner' | 'briefing' | 'portfolio' | 'dividends' | 'copilot';

export default function LandingPage({
  signals = [],
  bistRegime = 'bearish',
  usRegime = 'bearish',
  onOpenAuth,
  onOneTapAdminSignIn,
  onEnterDemo,
  onQuickSearch,
}: LandingPageProps) {
  const { language, setLanguage } = useLanguage();
  const isTr = language === 'tr';

  const [market, setMarket] = useState<'BIST' | 'US'>('BIST');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<FeatureTab>('scanner');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [isAdminSigningIn, setIsAdminSigningIn] = useState(false);
  const [liveStats, setLiveStats] = useState<{
    trackedAssets: number;
    closedSignals: number;
    winRatePct: number;
    avgPnlPct: number;
    plans: Array<{
      tier: string;
      display_name: string;
      monthly_price_usd: number | string;
      yearly_price_usd: number | string;
    }>;
  }>({
    trackedAssets: 1320,
    closedSignals: 729,
    winRatePct: 47.5,
    avgPnlPct: 0.5,
    plans: [],
  });

  useEffect(() => {
    let cancelled = false;
    fetch('/api/public/landing-stats')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d && typeof d.closedSignals === 'number') {
          setLiveStats(d);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const planPrice = (tier: string, cycle: 'monthly' | 'annual', fallback: string) => {
    const found = liveStats.plans.find((p) => p.tier === tier);
    if (!found) return fallback;
    const raw = Number(cycle === 'monthly' ? found.monthly_price_usd : found.yearly_price_usd);
    if (!Number.isFinite(raw) || raw <= 0) return '$0';
    return cycle === 'monthly' ? `$${Math.round(raw)}/mo` : `$${Math.round(raw)}/yr`;
  };

  const quickChips = market === 'BIST'
    ? ['TCELL.IS', 'ASELS.IS', 'TUPRS.IS', 'THYAO.IS']
    : ['AAPL', 'NVDA', 'MSFT', 'VZ'];

  const previewSignals = useMemo(() => {
    const filtered = signals
      .filter((s) => s.market === market)
      .sort((a, b) => (b.confidence || 0) - (a.confidence || 0))
      .slice(0, 3);
    if (filtered.length > 0) return filtered;
    return market === 'BIST'
      ? [
          { symbol: 'TCELL.IS', name: 'Turkcell', market: 'BIST', strategy: 'RSI-2 REBOUND', confidence: 82, entryPrice: 85.2, currency: 'TRY' },
          { symbol: 'ASELS.IS', name: 'Aselsan', market: 'BIST', strategy: 'LIQUIDITY SWEEP', confidence: 78, entryPrice: 334.0, currency: 'TRY' },
          { symbol: 'KRDMD.IS', name: 'Kardemir', market: 'BIST', strategy: 'AVWAP BOUNCE', confidence: 74, entryPrice: 37.38, currency: 'TRY' },
        ]
      : [
          { symbol: 'VZ', name: 'Verizon', market: 'US', strategy: 'VOLATILITY SQUEEZE', confidence: 76, entryPrice: 48.45, currency: 'USD' },
          { symbol: 'AAPL', name: 'Apple', market: 'US', strategy: 'RSI-2 REBOUND', confidence: 81, entryPrice: 234.1, currency: 'USD' },
          { symbol: 'SO', name: 'Southern Co', market: 'US', strategy: 'MEAN REVERSION', confidence: 72, entryPrice: 95.82, currency: 'USD' },
        ];
  }, [signals, market]);

  const activeRegime = market === 'BIST' ? bistRegime : usRegime;
  const regimeLabel =
    activeRegime === 'bullish'
      ? isTr ? 'Yükseliş Trendi' : 'Bullish Trend'
      : activeRegime === 'bearish'
      ? isTr ? 'Düzeltme Modu' : 'Correction Mode'
      : isTr ? 'Yatay / Nötr' : 'Neutral Range';

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const sym = searchQuery.trim().toUpperCase();
    if (sym && onQuickSearch) {
      onQuickSearch(sym);
    } else {
      onEnterDemo();
    }
  };

  const handleOneTap = async () => {
    setIsAdminSigningIn(true);
    try {
      await onOneTapAdminSignIn();
    } finally {
      setIsAdminSigningIn(false);
    }
  };

  const featureDetails: Record<FeatureTab, { title: string; desc: string; bullets: string[] }> = {
    scanner: {
      title: isTr ? 'Çoklu Strateji Sinyal Tarayıcısı' : 'Multi-Strategy Signal Scanner',
      desc: isTr
        ? '1.300+ BIST ve ABD hissesini her gün otomatik tarar; giriş, günlük kapanış stop-loss ve hedef seviyelerini AI gerekçesiyle sunar.'
        : 'Scans 1,300+ BIST and US stocks daily with entry, daily-close stop-loss, and target levels backed by transparent AI rationale.',
      bullets: isTr
        ? ['Connors RSI-2, Likidite Süpürme & Ortalamaya Dönüş', 'Günlük kapanış stop-loss disiplini (gün içi iğne koruması)', 'Tek tıkla Bugün / BIST / US / Yüksek Güven filtreleri']
        : ['Connors RSI-2, Liquidity Sweep & Mean Reversion engines', 'Daily-close stop-loss discipline (avoids intraday stop-hunts)', 'One-tap Today / BIST / US / High Conviction filters'],
    },
    briefing: {
      title: isTr ? 'Günlük Sabah Özeti' : 'Daily Morning Briefing',
      desc: isTr
        ? 'Seans öncesi portföyünüzdeki hisseleri, yaklaşan temettü hak kullanım tarihlerini ve günün öne çıkan sinyallerini tek kartta görün.'
        : 'See fresh signals, upcoming ex-dividend dates for your holdings, and nearby stop/target alerts in one compact briefing.',
      bullets: isTr
        ? ['Portföyünüzdeki stop & hedef yakınlık uyarıları', '10 günlük yaklaşan temettü (ex-date) radarı', 'Piyasa rejimi ve düzeltme modu rehberi']
        : ['Portfolio stop-loss & target proximity alerts', '10-day upcoming ex-dividend radar for held stocks', 'Live BIST & US market regime context'],
    },
    portfolio: {
      title: isTr ? 'Portföy & Risk Koruyucuları' : 'Portfolio & Stop-Loss Guardrails',
      desc: isTr
        ? 'Maliyet, lot, anlık K/Z ve ATR tabanlı stop-loss seviyelerinizi BIST ve ABD piyasalarında tek ekranda yönetin.'
        : 'Track cost basis, shares, live P&L, and ATR-based stop-loss guardrails across BIST and US positions in one view.',
      bullets: isTr
        ? ['Otomatik 2×ATR volatilite bazlı stop-loss önerisi', 'Kademeli alım (DCA) ve temettü düzeltmeli maliyet takibi', 'Pozisyon büyüklüğü & risk/ödül hesaplayıcısı']
        : ['Volatility-adjusted 2×ATR stop-loss guardrails', 'DCA tranche & dividend-adjusted break-even tracking', 'Built-in position size & R:R calculator'],
    },
    dividends: {
      title: isTr ? 'Temettü & Hak Kullanım Radarı' : 'Dividend & Ex-Date Radar',
      desc: isTr
        ? 'BIST ve ABD hisselerinin net/brüt temettü tutarlarını, hak kullanım ve ödeme tarihlerini kaçırmadan takip edin.'
        : 'Never miss a BIST or US ex-dividend date with net/gross payout amounts, yield tracking, and payment dates.',
      bullets: isTr
        ? ['Stopaj sonrası net temettü hesaplaması', 'Yaklaşan hak kullanım tarihleri için erken uyarı', 'Portföy yıllık temettü geliri projeksiyonu']
        : ['Net after-tax payout calculations', 'Early alerts ahead of ex-dividend dates', 'Annualized portfolio dividend income projection'],
    },
    copilot: {
      title: isTr ? 'AI Yatırım Co-Pilot' : 'AI Research Co-Pilot',
      desc: isTr
        ? 'Her hisse ve sinyal için teknik göstergeleri, piyasa rejimini ve risk faktörlerini sade bir dille özetler.'
        : 'Synthesizes technical indicators, market regime, and risk factors into plain-language trade plans for any symbol.',
      bullets: isTr
        ? ['Anlık RSI, MACD, EMA ve Bollinger değerlendirmesi', 'BIST ve ABD için çift dilli (TR/EN) analiz', 'Yatırım tavsiyesi değil, şeffaf veri temelli karar desteği']
        : ['Instant RSI, MACD, EMA & Bollinger synthesis', 'Bilingual TR / EN analysis across BIST & US', 'Transparent, data-backed non-advisory decision support'],
    },
  };

  const currentFeature = featureDetails[activeTab];

  return (
    <div className="min-h-screen bg-[#0A0D14] text-slate-100 selection:bg-blue-500/30 relative overflow-x-hidden">
      {/* Subtle Midnight-Navy Radial Top Glow */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[520px] opacity-80"
        style={{
          background:
            'radial-gradient(ellipse 80% 60% at 50% -10%, rgba(59, 130, 246, 0.22), rgba(10, 13, 20, 0) 70%)',
        }}
      />

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 backdrop-blur-md bg-[#0A0D14]/80 border-b border-slate-800/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/40 flex items-center justify-center">
              <Activity className="w-4 h-4 text-blue-400" />
            </div>
            <span className="font-bold text-base tracking-tight text-white">MarketPulse</span>
            <span className="hidden sm:inline-flex text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
              BIST &amp; US
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setLanguage(isTr ? 'en' : 'tr')}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-slate-900 border border-slate-800 hover:border-slate-700 inline-flex items-center gap-1 cursor-pointer transition-colors"
              title="Switch language"
            >
              <Globe className="w-3.5 h-3.5 text-slate-400" />
              <span>{isTr ? 'TR' : 'EN'}</span>
            </button>

            <button
              type="button"
              onClick={handleOneTap}
              disabled={isAdminSigningIn}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
              title={isTr ? 'Tek Tıkla Hesabıma Gir' : 'One-Tap Owner Sign In'}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{isAdminSigningIn ? '...' : isTr ? 'Tek Tıkla Gir' : '1-Tap Sign In'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenAuth}
              className="hidden sm:inline-flex px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              {isTr ? 'Giriş Yap' : 'Log In'}
            </button>

            <button
              type="button"
              onClick={onOpenAuth}
              className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-sm shadow-blue-600/30 transition-colors cursor-pointer"
            >
              {isTr ? 'Ücretsiz Başla' : 'Start Free'}
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 pt-12 sm:pt-16 pb-20 space-y-12 sm:space-y-16">
        {/* Search-First Centered Hero */}
        <section className="text-center max-w-3xl mx-auto space-y-5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/25 text-blue-300 text-xs font-medium">
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {isTr
                ? 'Kantitatif Araştırma & Denetlenmiş Al-Sat Sinyalleri'
                : 'Quantitative Research & Audited Trade Signals'}
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.12]">
            {isTr
              ? 'Piyasaların neden hareket ettiğini görün. Disiplinle işlem yapın.'
              : 'See why markets move. Trade with discipline.'}
          </h1>

          <p className="text-sm sm:text-base text-slate-400 max-w-2xl mx-auto">
            {isTr
              ? '1.300+ BIST ve ABD hissesinde günlük denetlenmiş sinyaller, günlük kapanış stop-loss koruması, portföy risk takibi ve temettü takvimi.'
              : 'Daily audited setups, daily-close stop-loss guardrails, portfolio risk tracking, and dividend calendars across 1,300+ BIST and US stocks.'}
          </p>

          {/* Search Pill */}
          <form onSubmit={handleSearchSubmit} className="max-w-xl mx-auto pt-2">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-400 absolute left-4 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isTr
                    ? 'BIST veya ABD hissesi ara (örn. TCELL, ASELS, AAPL)...'
                    : 'Search any BIST or US symbol (e.g. TCELL, ASELS, AAPL)...'
                }
                className="w-full pl-11 pr-20 py-3.5 rounded-full bg-[#0F172A] border border-slate-700/80 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500 shadow-lg shadow-black/30"
              />
              <button
                type="submit"
                className="absolute right-2 px-3.5 py-1.5 rounded-full bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white cursor-pointer transition-colors"
              >
                {isTr ? 'Ara' : 'Search'}
              </button>
            </div>
          </form>

          {/* Dual-Market Switcher + Quick Ticker Chips */}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <div className="inline-flex rounded-full bg-[#0F172A] border border-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setMarket('BIST')}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  market === 'BIST' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                BIST (TR)
              </button>
              <button
                type="button"
                onClick={() => setMarket('US')}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  market === 'US' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                US
              </button>
            </div>

            {quickChips.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => (onQuickSearch ? onQuickSearch(chip) : onEnterDemo())}
                className="px-2.5 py-1 rounded-full text-xs font-mono bg-[#0F172A] hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors cursor-pointer"
              >
                {chip.replace('.IS', '')}
              </button>
            ))}
          </div>
        </section>

        {/* Live 2-Column Market Pulse & Audited Track Record */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Left: Live Market Pulse */}
          <div className="rounded-2xl bg-[#0F172A]/90 border border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-blue-400" />
                <h2 className="text-sm font-semibold text-white">
                  {isTr ? `Canlı Piyasa Nabzı · ${market}` : `Live Market Pulse · ${market}`}
                </h2>
              </div>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                  activeRegime === 'bullish'
                    ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                    : activeRegime === 'bearish'
                    ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                    : 'bg-slate-800 text-slate-300 border-slate-700'
                }`}
              >
                {regimeLabel}
              </span>
            </div>

            <div className="space-y-2.5">
              {previewSignals.map((sig) => {
                const cur = sig.currency === 'USD' ? '$' : '₺';
                return (
                  <div
                    key={sig.symbol}
                    onClick={onEnterDemo}
                    className="flex items-center justify-between p-3 rounded-xl bg-[#0A0D14] border border-slate-800/90 hover:border-blue-500/40 transition-colors cursor-pointer"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-white">
                          {sig.symbol.replace('.IS', '')}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-medium">
                          {sig.strategy}
                        </span>
                      </div>
                      {sig.name && <p className="text-xs text-slate-500 mt-0.5">{sig.name}</p>}
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-sm font-semibold text-white">
                        {cur}
                        {Number(sig.entryPrice || 0).toFixed(2)}
                      </div>
                      <div className="text-[11px] font-mono text-emerald-400 font-semibold">
                        {Math.round(sig.confidence)}% {isTr ? 'Güven' : 'Conviction'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
              <span>{isTr ? '15 dk gecikmeli piyasa verisi' : '15 min delayed market data'}</span>
              <button
                type="button"
                onClick={onEnterDemo}
                className="text-blue-400 hover:text-blue-300 font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{isTr ? 'Tüm sinyalleri gör' : 'Explore all signals'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Right: Signal Ledger Snapshot */}
          <div className="rounded-2xl bg-[#0F172A]/90 border border-slate-800 p-5 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <h2 className="text-sm font-semibold text-white">
                  {isTr ? 'Sinyal Defteri Özeti' : 'Signal Ledger Snapshot'}
                </h2>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">Dec 2026</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-[#0A0D14] border border-slate-800">
                <div className="text-xl font-bold font-mono text-white">
                  {liveStats.trackedAssets.toLocaleString()}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {isTr ? 'Taranan BIST & ABD Hissesi' : 'Tracked BIST & US Stocks'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#0A0D14] border border-slate-800">
                <div className="text-xl font-bold font-mono text-emerald-400">
                  {liveStats.winRatePct.toFixed(1)}%
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {isTr ? 'Kapanmış Sinyal Kazanma Oranı' : 'Resolved Signal Win Rate'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#0A0D14] border border-slate-800">
                <div className="text-xl font-bold font-mono text-emerald-400">
                  {liveStats.avgPnlPct >= 0 ? '+' : ''}
                  {liveStats.avgPnlPct.toFixed(2)}%
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {isTr ? 'İşlem Başına Ort. K/Z' : 'Avg P&L per Closed Signal'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#0A0D14] border border-slate-800">
                <div className="text-xl font-bold font-mono text-blue-400">
                  {liveStats.closedSignals.toLocaleString()}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {isTr ? 'Kapanmış Sinyal Kaydı' : 'Resolved Closed Signals'}
                </div>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              {isTr
                ? 'Stop-loss seviyeleri günlük kapanış fiyatıyla değerlendirilir; aşağı yönlü boşluklu (gap-down) açılışlarda kayıp stop seviyesini aşabilir. Geçmiş performans gelecekteki sonuçların garantisi değildir.'
                : 'Stop-loss levels are evaluated on daily close; gap-down sessions can incur losses beyond the stop level. Past performance does not guarantee future results.'}
            </p>
          </div>
        </section>

        {/* Interactive 5-Tab Feature Showcase */}
        <section className="space-y-5">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 justify-start sm:justify-center">
            {(
              [
                { id: 'scanner', icon: Activity, label: isTr ? 'Sinyal Tarayıcı' : 'Signal Scanner' },
                { id: 'briefing', icon: Sparkles, label: isTr ? 'Günlük Özet' : 'Daily Briefing' },
                { id: 'portfolio', icon: Briefcase, label: isTr ? 'Portföy & Stop' : 'Portfolio & Stops' },
                { id: 'dividends', icon: Calendar, label: isTr ? 'Temettü Radarı' : 'Dividend Radar' },
                { id: 'copilot', icon: Bot, label: 'AI Co-Pilot' },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white border-blue-500'
                      : 'bg-[#0F172A] text-slate-400 border-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="rounded-2xl bg-[#0F172A]/80 border border-slate-800 p-6 sm:p-8 max-w-4xl mx-auto">
            <h3 className="text-lg sm:text-xl font-bold text-white">{currentFeature.title}</h3>
            <p className="text-sm text-slate-400 mt-2">{currentFeature.desc}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">
              {currentFeature.bullets.map((b) => (
                <div
                  key={b}
                  className="p-3.5 rounded-xl bg-[#0A0D14] border border-slate-800/90 flex items-start gap-2 text-xs text-slate-300"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{b}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Monafy-Inspired TRY Pricing Section */}
        <section id="pricing" className="space-y-6">
          <div className="text-center space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              {isTr ? 'Şeffaf Fiyatlandırma' : 'Simple, Transparent Pricing'}
            </h2>
            <p className="text-sm text-slate-400">
              {isTr
                ? 'Ücretsiz başlayın, dilediğiniz zaman yükseltin. Ücretli planlarda 7 gün ücretsiz deneme.'
                : 'Start free and upgrade anytime. 7-day free trial on paid plans.'}
            </p>
            <div className="inline-flex items-center rounded-full bg-[#0F172A] border border-slate-800 p-1 mt-2">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-3.5 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  billingCycle === 'monthly' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {isTr ? 'Aylık' : 'Monthly'}
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`px-3.5 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  billingCycle === 'annual' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <span>{isTr ? 'Yıllık' : 'Annual'}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                  {isTr ? '%16 İndirim' : 'Save 16%'}
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {(
              [
                {
                  name: 'Free',
                  badge: null,
                  priceMonthly: planPrice('FREE', 'monthly', '$0'),
                  priceAnnual: planPrice('FREE', 'annual', '$0'),
                  sub: isTr ? 'Temel BIST & ABD takibi' : 'Core BIST & US tracking',
                  highlight: false,
                  cta: isTr ? 'Ücretsiz Başla' : 'Start Free',
                  features: isTr
                    ? ['5 açık portföy pozisyonu', '10 takip listesi hissesi', 'Aylık 10 AI Copilot sorusu', 'Günlük piyasa veri yenileme']
                    : ['Up to 5 open portfolio positions', 'Up to 10 watchlist symbols', '10 AI Copilot queries / month', 'Daily market refresh'],
                },
                {
                  name: 'Pro',
                  badge: isTr ? 'En Popüler' : 'Most Popular',
                  priceMonthly: planPrice('PRO', 'monthly', '$19/mo'),
                  priceAnnual: planPrice('PRO', 'annual', '$190/yr'),
                  sub: isTr ? 'Aktif bireysel yatırımcılar · Kripto ödeme' : 'For active investors · Crypto billing',
                  highlight: true,
                  cta: isTr ? 'Pro Planı Seç' : 'Choose Pro',
                  features: isTr
                    ? ['50 açık portföy pozisyonu', '100 takip listesi hissesi', 'Aylık 300 AI Copilot sorusu', 'Saatlik yenileme & Temettü Stratejisi']
                    : ['Up to 50 open portfolio positions', 'Up to 100 watchlist symbols', '300 AI Copilot queries / month', 'Hourly refresh & Full Dividend Ops'],
                },
                {
                  name: 'Premium (Pro+)',
                  badge: null,
                  priceMonthly: planPrice('PRO_PLUS', 'monthly', '$39/mo'),
                  priceAnnual: planPrice('PRO_PLUS', 'annual', '$390/yr'),
                  sub: isTr ? 'Sınırsız portföy & öncelikli destek' : 'Unlimited portfolio & priority support',
                  highlight: false,
                  cta: isTr ? 'Premium Seç' : 'Choose Premium',
                  features: isTr
                    ? ['Sınırsız portföy pozisyonu', 'Sınırsız takip listesi hissesi', 'Aylık 1.000 AI Copilot sorusu', 'Öncelikli destek & anlık yenileme']
                    : ['Unlimited portfolio positions', 'Unlimited watchlist symbols', '1,000 AI Copilot queries / month', 'Priority support & near-real-time refresh'],
                },
              ] as const
            ).map((plan) => (
              <div
                key={plan.name}
                className={`rounded-2xl p-6 flex flex-col justify-between border ${
                  plan.highlight
                    ? 'bg-[#111B30] border-blue-500/60 shadow-lg shadow-blue-600/10'
                    : 'bg-[#0F172A]/85 border-slate-800'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-white">{plan.name}</h3>
                    {plan.badge && (
                      <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30">
                        {plan.badge}
                      </span>
                    )}
                  </div>
                  <div>
                    <div className="text-3xl font-bold font-mono text-white">
                      {billingCycle === 'monthly' ? plan.priceMonthly : plan.priceAnnual}
                    </div>
                    <p className="text-xs text-slate-400 mt-1">{plan.sub}</p>
                  </div>
                  <ul className="space-y-2 pt-2 border-t border-slate-800/80">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2 text-xs text-slate-300">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className={`mt-6 w-full py-2.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    plan.highlight
                      ? 'bg-blue-600 hover:bg-blue-500 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                  }`}
                >
                  {plan.cta}
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Bottom Conversion CTA */}
        <section className="rounded-2xl bg-gradient-to-br from-[#0F172A] to-[#0A0D14] border border-slate-800 p-6 sm:p-10 text-center space-y-4">
          <h2 className="text-2xl sm:text-3xl font-bold text-white">
            {isTr ? 'Ücretsiz MarketPulse hesabınızı oluşturun' : 'Create your free MarketPulse account'}
          </h2>
          <p className="text-sm text-slate-400 max-w-xl mx-auto">
            {isTr
              ? 'Ücretsiz BIST ve ABD araştırmasıyla başlayın, dilediğiniz zaman yükseltin.'
              : 'Start with free BIST & US quantitative research and upgrade anytime.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-6 py-3 rounded-full text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white inline-flex items-center gap-2 cursor-pointer transition-colors shadow-lg shadow-blue-600/25"
            >
              <span>{isTr ? 'Ücretsiz Hesap Oluştur' : 'Create Free Account'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onEnterDemo}
              className="px-5 py-3 rounded-full text-sm font-semibold bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer transition-colors"
            >
              {isTr ? 'Demo Paneli İncele' : 'Explore Demo Dashboard'}
            </button>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs text-slate-500 pt-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            <span>
              {isTr
                ? 'Kredi kartı gerekmez · Yatırım tavsiyesi niteliği taşımaz'
                : 'No credit card required · Non-advisory quantitative research'}
            </span>
          </div>
        </section>

        <section className="max-w-5xl mx-auto px-4 pb-12 space-y-4">
          <RegulatoryDisclaimer variant="full" />
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-4">
              <Link href="/terms" className="hover:text-slate-300 transition-colors">
                {isTr ? 'Kullanım Koşulları' : 'Terms of Service'}
              </Link>
              <Link href="/privacy" className="hover:text-slate-300 transition-colors">
                {isTr ? 'Gizlilik Politikası' : 'Privacy Policy'}
              </Link>
              <Link href="/refunds" className="hover:text-slate-300 transition-colors">
                {isTr ? 'İade Politikası' : 'Refund Policy'}
              </Link>
            </div>
            <span>© 2026 MarketPulse</span>
          </div>
        </section>
      </main>
    </div>
  );
}
