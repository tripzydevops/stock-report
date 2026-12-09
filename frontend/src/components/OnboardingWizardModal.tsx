'use client';

import React, { useState, useRef } from 'react';
import {
  Sprout,
  TrendingUp,
  GraduationCap,
  BarChart3,
  PieChart,
  Coins,
  Star,
  Radar,
  Briefcase,
  ArrowRight,
  ArrowLeft,
  X,
  Check,
  Sparkles,
} from 'lucide-react';
import { userSignalBuffer } from '@/lib/userSignalBuffer';
import { useModalFocusTrap } from '@/hooks/useModalFocusTrap';
import { useLanguage } from '../context/LanguageContext';

export type LifestyleArchetype =
  | 'passive_cashflow'
  | 'momentum_growth'
  | 'capital_preserver'
  | 'balanced_compounder';

export type RiskTolerance = 'conservative' | 'moderate' | 'aggressive';

export interface UserProfileContext {
  is_cold_start: boolean;
  lifestyle_archetype: LifestyleArchetype;
  risk_tolerance: RiskTolerance;
  account_size_try: number;
  account_size_usd: number;
  target_markets: string[];
  seed_watchlist: string[];
  completed_at?: string;
}

interface OnboardingWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProfileSaved: (profile: UserProfileContext) => void;
  currentProfile?: UserProfileContext | null;
}

const ARCHETYPE_WATCHLISTS: Record<LifestyleArchetype, string[]> = {
  passive_cashflow: ['FROTO', 'TUPRS', 'ISMEN', 'TURSG', 'TTRAK'],
  momentum_growth: ['THYAO', 'ASELS', 'BIMAS', 'AAPL', 'NVDA'],
  capital_preserver: ['KCHOL', 'SISE', 'ENKAI', 'AKBNK', 'MSFT'],
  balanced_compounder: ['TURSG', 'FROTO', 'THYAO', 'ISMEN', 'AKBNK'],
};

const EXPERIENCE_LEVELS = [
  {
    id: 'beginner' as const,
    icon: Sprout,
    archetype: 'capital_preserver' as LifestyleArchetype,
    risk: 'conservative' as RiskTolerance,
    titleTr: 'Yeni başlıyorum',
    descTr: 'Temel kavramları adım adım öğrenmek ve sermayemi korumak istiyorum.',
    titleEn: "I'm just starting",
    descEn: 'I want to learn the basics step by step and protect my capital.',
  },
  {
    id: 'intermediate' as const,
    icon: TrendingUp,
    archetype: 'balanced_compounder' as LifestyleArchetype,
    risk: 'moderate' as RiskTolerance,
    titleTr: 'Biraz deneyimim var',
    descTr: 'Hisseleri, temel göstergeleri ve dengeli fırsatları takip ediyorum.',
    titleEn: 'I have some experience',
    descEn: 'I follow stocks, key indicators, and balanced setups.',
  },
  {
    id: 'experienced' as const,
    icon: GraduationCap,
    archetype: 'momentum_growth' as LifestyleArchetype,
    risk: 'aggressive' as RiskTolerance,
    titleTr: 'Deneyimliyim',
    descTr: 'Bilanço ve teknik analizi rahatça okuyorum, aktif fırsatlar arıyorum.',
    titleEn: "I'm experienced",
    descEn: 'I read financial statements and technical analysis with ease.',
  },
];

const ACCOUNT_PRESETS = [
  { label: '₺100K', value: 100000 },
  { label: '₺300K', value: 300000 },
  { label: '₺1M', value: 1000000 },
  { label: '₺3M+', value: 3000000 },
];

export default function OnboardingWizardModal({
  isOpen,
  onClose,
  onProfileSaved,
  currentProfile,
}: OnboardingWizardModalProps) {
  const { language } = useLanguage();
  const isTr = language === 'tr';

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedArchetype, setSelectedArchetype] = useState<LifestyleArchetype>(
    currentProfile?.lifestyle_archetype || 'balanced_compounder'
  );
  const [riskTolerance, setRiskTolerance] = useState<RiskTolerance>(
    currentProfile?.risk_tolerance || 'moderate'
  );
  const [accountSizeTry, setAccountSizeTry] = useState<number>(
    currentProfile?.account_size_try || 300000
  );
  const [targetMarkets, setTargetMarkets] = useState<string[]>(
    currentProfile?.target_markets?.length ? currentProfile.target_markets : ['BIST', 'US']
  );
  const [assetTypes, setAssetTypes] = useState<string[]>(['stocks', 'tefas']);
  const [briefingMarkets, setBriefingMarkets] = useState<string[]>(['BIST', 'US']);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap({ isOpen, containerRef: dialogRef, onClose });

  if (!isOpen) return null;

  const toggleMarket = (market: string) => {
    setTargetMarkets((prev) => {
      if (prev.includes(market)) {
        return prev.length > 1 ? prev.filter((m) => m !== market) : prev;
      }
      return [...prev, market];
    });
  };

  const toggleAssetType = (asset: string) => {
    setAssetTypes((prev) => {
      if (prev.includes(asset)) {
        return prev.length > 1 ? prev.filter((a) => a !== asset) : prev;
      }
      return [...prev, asset];
    });
  };

  const toggleBriefing = (market: string) => {
    setBriefingMarkets((prev) =>
      prev.includes(market) ? prev.filter((m) => m !== market) : [...prev, market]
    );
  };

  const handleSaveAndContinue = () => {
    const finalArchetype: LifestyleArchetype =
      assetTypes.includes('dividends') && selectedArchetype !== 'momentum_growth'
        ? 'passive_cashflow'
        : selectedArchetype;

    const profile: UserProfileContext = {
      is_cold_start: false,
      lifestyle_archetype: finalArchetype,
      risk_tolerance: riskTolerance,
      account_size_try: accountSizeTry,
      account_size_usd: Math.round(accountSizeTry / 38.0),
      target_markets: targetMarkets,
      seed_watchlist: ARCHETYPE_WATCHLISTS[finalArchetype],
      completed_at: new Date().toISOString(),
    };

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('market_pulse_user_profile', JSON.stringify(profile));
      } catch {
        // Ignore storage errors
      }
    }

    userSignalBuffer.recordArchetypeSelection(finalArchetype, {
      risk_tolerance: riskTolerance,
      account_size_try: accountSizeTry,
      target_markets: targetMarkets,
    });
    userSignalBuffer.flush();

    onProfileSaved(profile);
    setStep(4);
  };

  const handleCloseReset = () => {
    setStep(1);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/80 backdrop-blur-md transition-opacity"
        onClick={handleCloseReset}
        aria-hidden="true"
      />

      {/* Modal Container */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={isTr ? 'MarketPulse Kurulum Sihirbazı' : 'MarketPulse Onboarding'}
        className="relative z-10 w-full max-w-md bg-[#0b1220] text-slate-100 border border-slate-800/90 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Top Bar */}
        <div className="px-6 pt-5 pb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-full bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <span className="text-sm font-bold tracking-tight text-white">MarketPulse</span>
          </div>
          <button
            type="button"
            onClick={handleCloseReset}
            aria-label={isTr ? 'Kapat' : 'Close'}
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="px-6 pb-6 pt-2 overflow-y-auto flex-1">
          {/* Segmented Progress Bar (Steps 1-3) */}
          {step <= 3 && (
            <div className="mb-5">
              <div className="flex items-center gap-2">
                {[1, 2, 3].map((s) => (
                  <div
                    key={s}
                    className={`h-1 flex-1 rounded-full transition-colors ${
                      s <= step ? 'bg-blue-500' : 'bg-slate-800'
                    }`}
                  />
                ))}
                <span className="text-[11px] font-medium text-slate-400 pl-2 shrink-0">
                  {isTr ? `Adım ${step} / 3` : `Step ${step} of 3`}
                </span>
              </div>
            </div>
          )}

          {/* STEP 1: EXPERIENCE LEVEL */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-white leading-snug">
                  {isTr
                    ? 'Hoş geldiniz. Yatırım deneyiminiz nedir?'
                    : 'Welcome. How experienced are you with investing?'}
                </h2>
                <p className="text-sm text-slate-400 mt-1.5 leading-relaxed">
                  {isTr
                    ? 'Seçiminiz sinyalleri, risk korumasını ve strateji rehberini size göre uyarlar.'
                    : 'Your answer tailors signals, risk guardrails, and strategy guidance to you.'}
                </p>
              </div>

              <div className="space-y-3">
                {EXPERIENCE_LEVELS.map((lvl) => {
                  const Icon = lvl.icon;
                  const isSelected = selectedArchetype === lvl.archetype;
                  return (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => {
                        setSelectedArchetype(lvl.archetype);
                        setRiskTolerance(lvl.risk);
                      }}
                      className={`w-full text-left p-4 rounded-2xl border transition-all flex items-center gap-3.5 cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600/10 border-blue-500/70 shadow-[0_0_0_1px_rgba(59,130,246,0.3)]'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-blue-500/20 text-blue-400'
                            : 'bg-slate-800/90 text-slate-400'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-white">
                          {isTr ? lvl.titleTr : lvl.titleEn}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                          {isTr ? lvl.descTr : lvl.descEn}
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          isSelected ? 'border-blue-500 bg-blue-500' : 'border-slate-700'
                        }`}
                      >
                        {isSelected && <div className="w-2 h-2 rounded-full bg-white" />}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="pt-1 space-y-3">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="w-full py-3.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-lg shadow-blue-600/25 cursor-pointer"
                >
                  <span>{isTr ? 'Devam Et' : 'Continue'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                  >
                    {isTr ? 'Bu adımı atla' : 'Skip this step'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: ASSET TYPES & MARKETS */}
          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-white leading-snug">
                  {isTr ? 'Neleri takip etmek istersiniz?' : 'What would you like to follow?'}
                </h2>
                <p className="text-sm text-slate-400 mt-1.5">
                  {isTr
                    ? 'İstediğiniz kadar seçebilirsiniz. Ana ekranınız buna göre önceliklendirilir.'
                    : 'Pick as many as you like. Your dashboard will prioritize these markets.'}
                </p>
              </div>

              {/* Asset Types */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {isTr ? 'Varlık Türleri' : 'Asset types'}
                </div>
                {[
                  {
                    id: 'stocks',
                    icon: BarChart3,
                    titleTr: 'Hisse Senetleri',
                    descTr: 'Şirketler, teknik sinyaller ve fiyat hareketleri',
                    titleEn: 'Stocks',
                    descEn: 'Companies, technical signals, and price moves',
                  },
                  {
                    id: 'tefas',
                    icon: PieChart,
                    titleTr: 'TEFAS Yatırım Fonları',
                    descTr: 'Türk yatırım fonları, getiriler ve portföyler',
                    titleEn: 'TEFAS Mutual Funds',
                    descEn: 'Turkish mutual funds, returns, and portfolios',
                  },
                  {
                    id: 'dividends',
                    icon: Coins,
                    titleTr: 'Temettü & Pasif Gelir',
                    descTr: 'Düzenli nakit akışı ve temettü takvimi',
                    titleEn: 'Dividends & Income',
                    descEn: 'Recurring cashflow and dividend calendar',
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  const checked = assetTypes.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleAssetType(item.id)}
                      className={`w-full text-left p-3.5 rounded-2xl border transition-all flex items-center gap-3 cursor-pointer ${
                        checked
                          ? 'bg-blue-600/10 border-blue-500/70'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="w-9 h-9 rounded-xl bg-slate-800/90 text-slate-300 flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-white">
                          {isTr ? item.titleTr : item.titleEn}
                        </div>
                        <div className="text-xs text-slate-400">
                          {isTr ? item.descTr : item.descEn}
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                          checked
                            ? 'bg-blue-600 border-blue-500 text-white'
                            : 'border-slate-700 bg-slate-900'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" />}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Markets */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {isTr ? 'Piyasalar' : 'Markets'}
                </div>
                {[
                  {
                    id: 'BIST',
                    flag: '🇹🇷',
                    titleTr: 'Borsa İstanbul',
                    descTr: 'BIST 100 hisseleri ve endeksler',
                    titleEn: 'Borsa Istanbul',
                    descEn: 'BIST 100 stocks and indices',
                  },
                  {
                    id: 'US',
                    flag: '🇺🇸',
                    titleTr: 'ABD Borsası',
                    descTr: 'NASDAQ, NYSE hisseleri ve ETF\'ler',
                    titleEn: 'US Stocks',
                    descEn: 'NASDAQ, NYSE stocks and ETFs',
                  },
                ].map((mkt) => {
                  const checked = targetMarkets.includes(mkt.id);
                  return (
                    <button
                      key={mkt.id}
                      type="button"
                      onClick={() => toggleMarket(mkt.id)}
                      className={`w-full text-left p-3.5 rounded-2xl border transition-all flex items-center gap-3 cursor-pointer ${
                        checked
                          ? 'bg-blue-600/10 border-blue-500/70'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <span className="text-xl shrink-0">{mkt.flag}</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-white">
                          {isTr ? mkt.titleTr : mkt.titleEn}
                        </div>
                        <div className="text-xs text-slate-400">
                          {isTr ? mkt.descTr : mkt.descEn}
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                          checked
                            ? 'bg-blue-600 border-blue-500 text-white'
                            : 'border-slate-700 bg-slate-900'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" />}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="pt-1 space-y-3">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="w-full py-3.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-lg shadow-blue-600/25 cursor-pointer"
                >
                  <span>{isTr ? 'Devam Et' : 'Continue'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="text-xs text-slate-400 hover:text-slate-200 flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{isTr ? 'Geri' : 'Back'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                  >
                    {isTr ? 'Bu adımı atla' : 'Skip this step'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: RISK, SCALE & UPDATES */}
          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-white leading-snug">
                  {isTr ? 'Tercihlerinizi ayarlayalım' : "Let's set up your preferences"}
                </h2>
                <p className="text-sm text-slate-400 mt-1.5">
                  {isTr
                    ? 'Pozisyon boyutlandırma ve günlük piyasa özeti tercihlerinizi seçin.'
                    : 'Choose your risk profile, account scale, and daily summary preferences.'}
                </p>
              </div>

              {/* Risk Tolerance */}
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {isTr ? 'Risk Toleransı' : 'Risk tolerance'}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'conservative' as RiskTolerance, tr: 'Düşük', en: 'Low' },
                    { id: 'moderate' as RiskTolerance, tr: 'Orta', en: 'Medium' },
                    { id: 'aggressive' as RiskTolerance, tr: 'Yüksek', en: 'High' },
                  ].map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setRiskTolerance(r.id)}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                        riskTolerance === r.id
                          ? 'bg-blue-600/15 border-blue-500 text-blue-300'
                          : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      {isTr ? r.tr : r.en}
                    </button>
                  ))}
                </div>
              </div>

              {/* Account Size */}
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {isTr ? 'Portföy Ölçeği (Pozisyon Hesabı İçin)' : 'Portfolio scale (for sizing)'}
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {ACCOUNT_PRESETS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => setAccountSizeTry(p.value)}
                      className={`py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                        accountSizeTry === p.value
                          ? 'bg-blue-600/15 border-blue-500 text-blue-300'
                          : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Daily Summary Preferences */}
              <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                <div className="text-xs font-semibold text-slate-300">
                  {isTr ? 'Günlük Piyasa Özeti' : 'Daily market summary'}
                </div>
                {[
                  { id: 'BIST', tr: 'Borsa İstanbul raporu', en: 'Borsa Istanbul report' },
                  { id: 'US', tr: 'ABD Borsası raporu', en: 'US stocks report' },
                ].map((rep) => {
                  const checked = briefingMarkets.includes(rep.id);
                  return (
                    <button
                      key={rep.id}
                      type="button"
                      onClick={() => toggleBriefing(rep.id)}
                      className="w-full flex items-center gap-3 text-left cursor-pointer"
                    >
                      <div
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                          checked
                            ? 'bg-blue-600 border-blue-500 text-white'
                            : 'border-slate-700 bg-slate-950'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" />}
                      </div>
                      <span className="text-sm text-slate-200">
                        {isTr ? rep.tr : rep.en}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-1 space-y-3">
                <button
                  type="button"
                  onClick={handleSaveAndContinue}
                  className="w-full py-3.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-lg shadow-blue-600/25 cursor-pointer"
                >
                  <span>{isTr ? 'Kaydet ve Bitir' : 'Save and finish'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="text-xs text-slate-400 hover:text-slate-200 flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{isTr ? 'Geri' : 'Back'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveAndContinue}
                    className="text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                  >
                    {isTr ? 'Bu adımı atla' : 'Skip this step'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: YOU'RE ALL SET */}
          {step === 4 && (
            <div className="space-y-5 pt-2">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-white">
                  {isTr ? 'Hazırsınız.' : "You're all set."}
                </h2>
                <p className="text-sm text-slate-400 mt-1.5 leading-relaxed">
                  {isTr
                    ? 'Yatırımcı profiliniz kaydedildi. Ana sayfanızdan şu adımlarla başlayabilirsiniz:'
                    : 'Your investor profile is saved. Here are your next steps on the home page:'}
                </p>
              </div>

              <div className="space-y-3">
                {[
                  {
                    num: 1,
                    icon: Star,
                    titleTr: 'İzleme listenizi inceleyin',
                    descTr: `Başlangıç hisseleri: ${ARCHETYPE_WATCHLISTS[selectedArchetype].join(', ')}`,
                    titleEn: 'Review your watchlist',
                    descEn: `Starter tickers: ${ARCHETYPE_WATCHLISTS[selectedArchetype].join(', ')}`,
                  },
                  {
                    num: 2,
                    icon: Radar,
                    titleTr: 'Sinyaller & Radar\'ı keşfedin',
                    descTr: 'Canlı BIST 100 ve ABD teknik sinyallerini filtreleyin.',
                    titleEn: 'Explore Signals & Radar',
                    descEn: 'Filter live BIST 100 and US technical setups.',
                  },
                  {
                    num: 3,
                    icon: Briefcase,
                    titleTr: 'Portföyünüzü takip edin',
                    descTr: 'Hisse, ETF ve TEFAS fonlarınızı tek ekranda yönetin.',
                    titleEn: 'Track your portfolio',
                    descEn: 'Manage stocks, ETFs, and TEFAS funds in one place.',
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.num}
                      className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 flex items-center gap-3.5"
                    >
                      <div className="w-8 h-8 rounded-full bg-blue-600/20 border border-blue-500/40 text-blue-400 text-xs font-bold flex items-center justify-center shrink-0">
                        {item.num}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-white">
                          {isTr ? item.titleTr : item.titleEn}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          {isTr ? item.descTr : item.descEn}
                        </div>
                      </div>
                      <Icon className="w-4 h-4 text-slate-400 shrink-0" />
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleCloseReset}
                className="w-full py-3.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-lg shadow-blue-600/25 cursor-pointer"
              >
                <span>{isTr ? "MarketPulse'ı Keşfet" : 'Start exploring MarketPulse'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <p className="text-[11px] text-center text-slate-500 leading-relaxed">
                {isTr
                  ? 'Tercihlerinizi dilediğiniz zaman Yatırımcı Kimliği menüsünden değiştirebilirsiniz.'
                  : 'You can update these preferences anytime from Investor Identity.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
