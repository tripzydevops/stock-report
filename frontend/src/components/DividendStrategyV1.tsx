'use client';

import React, { useMemo, useState } from 'react';
import { DividendAsset } from '../lib/supabaseClient';
import { useLanguage } from '../context/LanguageContext';
import {
  buildMonthlyCashFlowPlan,
  simulateDripCashFlow,
  rankIncomeGapCandidates,
  buildPortfolioIncomeProfile,
  evaluatePortfolioGuardrails,
  buildReinvestmentRecommendations,
  buildDecisionExport,
} from '../lib/dividendCashFlowStrategy';
import { DividendStatusBadge } from './DividendStatusBadge';
import { Download, Copy, Check, ShieldAlert, TrendingUp, Layers } from 'lucide-react';

interface DividendStrategyV1Props {
  portfolioAssets: DividendAsset[];
  marketCandidates: DividendAsset[];
  usdTryRate: number;
  currencyMode: 'TRY' | 'USD';
  onSelectTicker?: (symbol: string) => void;
  onImportCandidate?: (candidate: {
    symbol: string;
    name: string;
    market: string;
    shares: number;
    price: number;
    isDividend: boolean;
  }) => void;
}

export default function DividendStrategyV1({
  portfolioAssets,
  marketCandidates,
  usdTryRate,
  currencyMode,
  onSelectTicker,
  onImportCandidate,
}: DividendStrategyV1Props) {
  const { language } = useLanguage();
  const isTr = language === 'tr';

  const [targetMonthlyIncomeTRY, setTargetMonthlyIncomeTRY] = useState<number>(15000);
  const [monthlyContributionTRY, setMonthlyContributionTRY] = useState<number>(5000);
  const [reinvestDividends, setReinvestDividends] = useState<boolean>(true);
  const [dividendGrowthPct, setDividendGrowthPct] = useState<number>(6);
  const [deployableCapitalTRY, setDeployableCapitalTRY] = useState<number>(25000);
  const [minPositionTRY, setMinPositionTRY] = useState<number>(5000);
  const [actionFilter, setActionFilter] = useState<'ALL' | 'ADD_NEW_POSITION' | 'ADD_TO_EXISTING'>('ALL');
  const [evidenceFilter, setEvidenceFilter] = useState<'ALL' | 'CONFIRMED' | 'MODEL_ESTIMATE'>('ALL');
  const [copiedJson, setCopiedJson] = useState<boolean>(false);

  const plan = useMemo(
    () => buildMonthlyCashFlowPlan(portfolioAssets, { usdTryRate }),
    [portfolioAssets, usdTryRate]
  );

  const incomeProfile = useMemo(
    () => buildPortfolioIncomeProfile(portfolioAssets, { usdTryRate }),
    [portfolioAssets, usdTryRate]
  );

  const guardrails = useMemo(
    () => evaluatePortfolioGuardrails(incomeProfile),
    [incomeProfile]
  );

  const reinvestmentPlan = useMemo(
    () =>
      buildReinvestmentRecommendations({
        portfolioAssets,
        marketCandidates,
        gapMonths: plan.gapMonths,
        usdTryRate,
        deployableCapitalTRY,
        minPositionTRY,
        limit: 8,
      }),
    [portfolioAssets, marketCandidates, plan.gapMonths, usdTryRate, deployableCapitalTRY, minPositionTRY]
  );

  const filteredRecommendations = useMemo(() => {
    return reinvestmentPlan.recommendations.filter((rec) => {
      if (actionFilter !== 'ALL' && rec.actionType !== actionFilter) return false;
      if (evidenceFilter !== 'ALL' && rec.evidenceBasis !== evidenceFilter) return false;
      return true;
    });
  }, [reinvestmentPlan.recommendations, actionFilter, evidenceFilter]);

  const decisionExport = useMemo(
    () =>
      buildDecisionExport({
        recommendations: reinvestmentPlan.recommendations,
        incomeProfile,
        currencyMode,
        usdTryRate,
      }),
    [reinvestmentPlan.recommendations, incomeProfile, currencyMode, usdTryRate]
  );

  const handleDownloadCsv = () => {
    if (typeof window === 'undefined') return;
    const blob = new Blob([decisionExport.csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dividend-strategy-plan.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCopyJson = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(decisionExport.jsonText);
      }
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2000);
    }
  };

  const portfolioValueTRY = useMemo(() => {
    return (portfolioAssets || []).reduce((sum, a) => {
      const val = (Number(a.shares) || 0) * (Number(a.currentPrice) || 0);
      const isUsd = a.currency?.toUpperCase() === 'USD' || a.market === 'US';
      return sum + (isUsd ? val * usdTryRate : val);
    }, 0);
  }, [portfolioAssets, usdTryRate]);

  const effectiveAvgYieldPct = useMemo(() => {
    const netTotal = plan.totalConfirmedAnnualTRY + plan.totalEstimatedAnnualTRY;
    if (portfolioValueTRY > 0 && netTotal > 0) {
      return Number(Math.min(20, Math.max(1, (netTotal / portfolioValueTRY) * 100)).toFixed(2));
    }
    return 6.5;
  }, [plan, portfolioValueTRY]);

  const simulation = useMemo(
    () =>
      simulateDripCashFlow({
        currentPortfolioValueTRY: portfolioValueTRY,
        currentAnnualNetDividendTRY: plan.totalConfirmedAnnualTRY + plan.totalEstimatedAnnualTRY,
        monthlyContributionTRY,
        targetMonthlyIncomeTRY,
        avgNetYieldPct: effectiveAvgYieldPct,
        dividendGrowthPct,
        reinvestDividends,
        maxYears: 20,
      }),
    [
      portfolioValueTRY,
      plan.totalConfirmedAnnualTRY,
      plan.totalEstimatedAnnualTRY,
      monthlyContributionTRY,
      targetMonthlyIncomeTRY,
      effectiveAvgYieldPct,
      dividendGrowthPct,
      reinvestDividends,
    ]
  );

  const gapCandidates = useMemo(
    () =>
      rankIncomeGapCandidates({
        portfolioAssets,
        marketCandidates,
        gapMonths: plan.gapMonths,
        limit: 6,
      }),
    [portfolioAssets, marketCandidates, plan.gapMonths]
  );

  const fmtAmount = (tryAmount: number) => {
    const val = currencyMode === 'USD' ? tryAmount / Math.max(1, usdTryRate) : tryAmount;
    const prefix = currencyMode === 'USD' ? '$' : '₺';
    return `${prefix}${val.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  };

  const maxBucketTotal = useMemo(() => {
    return Math.max(
      1,
      ...plan.buckets.map((b) => b.confirmedTRY + b.estimatedTRY)
    );
  }, [plan.buckets]);

  return (
    <div data-testid="dividend-strategy-v1" className="space-y-5">
      {/* KPI Summary Strip: Confirmed vs Estimated Strictly Separated */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-500">
            {isTr ? 'Onaylı Net Nakit Akışı' : 'Confirmed Net Cash Flow'}
          </div>
          <div
            data-testid="strategy-confirmed-annual"
            className="text-xl font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-1"
          >
            {fmtAmount(plan.totalConfirmedAnnualTRY)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            {isTr ? 'KAP / Resmi net DPS' : 'Official net DPS only'}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-500">
            {isTr ? 'Tahmini Temettü Hattı' : 'Estimated Pipeline'}
          </div>
          <div
            data-testid="strategy-estimated-annual"
            className="text-xl font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-1"
          >
            {fmtAmount(plan.totalEstimatedAnnualTRY)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            {isTr ? 'Fintables / Çıkarımsal net' : 'Inferred net pipeline (separate)'}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-500">
            {isTr ? '12 Aylık Kapsama' : '12-Month Coverage'}
          </div>
          <div
            data-testid="strategy-coverage-months"
            className="text-xl font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-1"
          >
            {plan.coverageMonths} / 12
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            {plan.gapMonths.length > 0
              ? isTr
                ? `${plan.gapMonths.length} boşluk ayı tespit edildi`
                : `${plan.gapMonths.length} gap month(s) detected`
              : isTr
              ? 'Tüm yıl nakit akışı var'
              : 'All 12 months covered'}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-500">
            {isTr ? 'Hariç Tutulan (Yalnız Brüt)' : 'Excluded (Gross-Only / Review)'}
          </div>
          <div
            data-testid="strategy-excluded-gross-only"
            className="text-xl font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-1"
          >
            {plan.excludedGrossOnlyCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            {isTr ? 'Net doğrulanana kadar ₺0 kredili' : 'Credited ₺0 until net verified'}
          </div>
        </div>
      </div>

      {/* Strategy v1.1: Portfolio Income Profile, Yield on Cost & Lowest-Risk Next Addition */}
      <div
        data-testid="strategy-v1-1-income-profile"
        className="grid grid-cols-1 lg:grid-cols-3 gap-3.5"
      >
        <div className="rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
              {isTr ? 'Maliyete Göre Net Verim (YoC)' : 'Portfolio Yield on Cost (YoC)'}
            </span>
            <TrendingUp className="w-4 h-4 text-sky-400" />
          </div>
          <div
            data-testid="strategy-yield-on-cost"
            className="text-2xl font-black text-slate-900 dark:text-white font-mono tabular-nums"
          >
            %{incomeProfile.totalYieldOnCostPct.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
            {isTr ? 'Onaylı YoC' : 'Confirmed YoC'}: %{incomeProfile.confirmedYieldOnCostPct.toFixed(2)} ·{' '}
            {isTr ? 'Aylık' : 'Mo'}: {fmtAmount(incomeProfile.confirmedMonthlyNetTRY)} / {fmtAmount(incomeProfile.estimatedMonthlyNetTRY)}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-purple-400">
              {isTr ? 'En Yüksek İhraççı Payı' : 'Top Issuer Concentration'}
            </span>
            <Layers className="w-4 h-4 text-purple-400" />
          </div>
          <div
            data-testid="strategy-top-issuer-concentration"
            className="text-2xl font-black text-slate-900 dark:text-white font-mono tabular-nums"
          >
            %{incomeProfile.concentration.topIssuerSharePct.toFixed(1)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {incomeProfile.concentration.byIssuer[0]
              ? `${incomeProfile.concentration.byIssuer[0].symbol} · Top 3: %${incomeProfile.concentration.top3IssuerSharePct.toFixed(1)}`
              : isTr
              ? 'Temettü geliri bulunan varlık yok'
              : 'No eligible dividend holdings'}
          </div>
        </div>

        <div
          data-testid="strategy-lowest-risk-pick"
          className="rounded-xl bg-white dark:bg-[#0F1624] border border-emerald-500/30 p-4 space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
              {isTr ? 'En Düşük Riskli Sonraki Adım' : 'Lowest-Risk Next Addition'}
            </span>
            {reinvestmentPlan.lowestRiskNextAddition && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold">
                {reinvestmentPlan.lowestRiskNextAddition.evidenceBasis}
              </span>
            )}
          </div>
          {reinvestmentPlan.lowestRiskNextAddition ? (
            <>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-lg font-black text-slate-900 dark:text-white">
                  {reinvestmentPlan.lowestRiskNextAddition.symbol}
                </span>
                <span className="text-xs font-mono font-bold text-emerald-400">
                  +{fmtAmount(reinvestmentPlan.lowestRiskNextAddition.expectedAnnualNetIncomeTRY)} / yr
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                {reinvestmentPlan.lowestRiskNextAddition.actionType === 'ADD_NEW_POSITION'
                  ? 'ADD NEW'
                  : 'ADD TO EXISTING'}{' '}
                · {fmtAmount(reinvestmentPlan.lowestRiskNextAddition.estimatedCostTRY)} ({reinvestmentPlan.lowestRiskNextAddition.suggestedShares} sh)
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-500 dark:text-slate-400 pt-1">
              {isTr ? 'Uygun aday bulunamadı.' : 'No eligible verified candidate available.'}
            </div>
          )}
        </div>
      </div>

      {/* 12-Month Confirmed vs Estimated Bar Matrix */}
      <div
        data-testid="strategy-monthly-cashflow"
        className="rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {isTr ? '12 Aylık Nakit Akışı Planı & Boşluklar' : '12-Month Cash-Flow Plan & Income Gaps'}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isTr
                ? 'Onaylı net temettüler (yeşil) ile tahmini hat (kehribar) ayrı gösterilir; yalnız brüt kayıtlar kredilendirilmez.'
                : 'Confirmed net payouts (emerald) and estimated pipeline (amber) are strictly separated.'}
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1.5 text-emerald-500">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />
              {isTr ? 'Onaylı' : 'Confirmed'}
            </span>
            <span className="inline-flex items-center gap-1.5 text-amber-500">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" />
              {isTr ? 'Tahmini' : 'Estimated'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-2">
          {plan.buckets.map((bucket) => {
            const total = bucket.confirmedTRY + bucket.estimatedTRY;
            const confHeightPct = Math.round((bucket.confirmedTRY / maxBucketTotal) * 100);
            const estHeightPct = Math.round((bucket.estimatedTRY / maxBucketTotal) * 100);
            const isGap = total <= 0;
            return (
              <div
                key={bucket.ym}
                data-testid={`strategy-month-${bucket.ym}`}
                className={`rounded-lg p-2 border flex flex-col justify-between min-h-[118px] ${
                  isGap
                    ? 'bg-slate-50/70 dark:bg-[#0A0F1A] border-dashed border-slate-300 dark:border-[#1E293B]'
                    : 'bg-slate-50 dark:bg-[#162238]/60 border-slate-200 dark:border-[#1E293B]'
                }`}
              >
                <div className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400 text-center">
                  {bucket.ym}
                </div>
                <div className="h-14 flex items-end justify-center gap-1 px-1">
                  {isGap ? (
                    <span className="text-[10px] font-semibold text-slate-400">
                      {isTr ? 'Boş' : 'Gap'}
                    </span>
                  ) : (
                    <>
                      {bucket.confirmedTRY > 0 && (
                        <div
                          className="w-2.5 rounded-t bg-emerald-500"
                          style={{ height: `${Math.max(12, confHeightPct)}%` }}
                          title={`Confirmed: ${fmtAmount(bucket.confirmedTRY)}`}
                        />
                      )}
                      {bucket.estimatedTRY > 0 && (
                        <div
                          className="w-2.5 rounded-t bg-amber-500"
                          style={{ height: `${Math.max(12, estHeightPct)}%` }}
                          title={`Estimated: ${fmtAmount(bucket.estimatedTRY)}`}
                        />
                      )}
                    </>
                  )}
                </div>
                <div className="text-[10px] font-mono font-bold text-center tabular-nums text-slate-800 dark:text-slate-200 truncate">
                  {isGap ? '₺0' : fmtAmount(total)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* DRIP & Contribution Goal Simulator */}
      <div
        data-testid="strategy-drip-simulator"
        className="rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-2 gap-5"
      >
        <div className="space-y-3">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {isTr ? 'DRIP & Aylık Hedef Gelir Simülatörü' : 'DRIP & Monthly Income Goal Simulator'}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isTr
                ? `Efektif net verim %${effectiveAvgYieldPct} baz alınarak bileşik nakit akışı hesaplanır.`
                : `Models compounding net cash flow from your ${effectiveAvgYieldPct}% effective portfolio net yield.`}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                {isTr ? 'Hedef Aylık Net Gelir (₺)' : 'Target Monthly Net Income (₺)'}
              </label>
              <input
                type="number"
                data-testid="strategy-target-income-input"
                min="100"
                step="500"
                value={targetMonthlyIncomeTRY}
                onChange={(e) => setTargetMonthlyIncomeTRY(Math.max(100, Number(e.target.value) || 100))}
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-white font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                {isTr ? 'Aylık Ek Katkı (₺)' : 'Monthly Contribution (₺)'}
              </label>
              <input
                type="number"
                data-testid="strategy-monthly-contrib-input"
                min="0"
                step="500"
                value={monthlyContributionTRY}
                onChange={(e) => setMonthlyContributionTRY(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-white font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                data-testid="strategy-drip-toggle"
                checked={reinvestDividends}
                onChange={(e) => setReinvestDividends(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>{isTr ? 'Temettüleri Otomatik Yatır (DRIP)' : 'Reinvest Net Dividends (DRIP)'}</span>
            </label>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">{isTr ? 'Yıllık Temettü Artışı:' : 'Div Growth:'}</span>
              <input
                type="number"
                min="0"
                max="25"
                value={dividendGrowthPct}
                onChange={(e) => setDividendGrowthPct(Math.max(0, Math.min(25, Number(e.target.value) || 0)))}
                className="w-16 px-2 py-1 text-xs rounded bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-white font-mono tabular-nums"
              />
              <span>%</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 content-center">
          <div className="rounded-xl bg-slate-50 dark:bg-[#162238]/60 border border-slate-200 dark:border-[#1E293B] p-3.5 text-center">
            <div className="text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
              {isTr ? 'Hedefe Ulaşma' : 'Years to Goal'}
            </div>
            <div
              data-testid="strategy-years-to-goal"
              className="text-2xl font-black text-blue-600 dark:text-blue-400 font-mono tabular-nums mt-1"
            >
              {simulation.yearsToGoal !== null ? `${simulation.yearsToGoal}y` : '>20y'}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-[#162238]/60 border border-slate-200 dark:border-[#1E293B] p-3.5 text-center">
            <div className="text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
              {isTr ? '5. Yıl Aylık' : 'Year 5 / mo'}
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-white font-mono tabular-nums mt-1">
              {fmtAmount(simulation.projectedMonthlyIncomeYear5)}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-[#162238]/60 border border-slate-200 dark:border-[#1E293B] p-3.5 text-center">
            <div className="text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
              {isTr ? '10. Yıl Aylık' : 'Year 10 / mo'}
            </div>
            <div className="text-lg font-bold text-emerald-500 font-mono tabular-nums mt-1">
              {fmtAmount(simulation.projectedMonthlyIncomeYear10)}
            </div>
          </div>
        </div>
      </div>

      {/* Strategy v1.1: Risk & Concentration Guardrails + Reinvestment Recommendations + Decision Export */}
      <div
        data-testid="strategy-guardrails"
        className="rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {isTr ? 'Risk & Konsantrasyon Koruma Kalkanı' : 'Risk & Concentration Guardrails'}
            </h4>
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
              guardrails.status === 'CRITICAL'
                ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                : guardrails.status === 'WARNING'
                ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
            }`}
          >
            {guardrails.status}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-3 space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {isTr ? 'Para Birimi Dağılımı' : 'Currency Split'}
            </div>
            {(incomeProfile.concentration.byCurrency || []).map((c) => (
              <div key={c.currency} className="flex items-center justify-between font-mono text-[11px]">
                <span className="text-slate-800 dark:text-slate-200">{c.currency}</span>
                <span className="text-slate-500 dark:text-slate-400">%{c.sharePct.toFixed(1)}</span>
              </div>
            ))}
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-3 space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {isTr ? 'Piyasa Dağılımı' : 'Market Split'}
            </div>
            {(incomeProfile.concentration.byMarket || []).map((m) => (
              <div key={m.market} className="flex items-center justify-between font-mono text-[11px]">
                <span className="text-slate-800 dark:text-slate-200">{m.market}</span>
                <span className="text-slate-500 dark:text-slate-400">%{m.sharePct.toFixed(1)}</span>
              </div>
            ))}
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-3 space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {isTr ? 'En Büyük İhraççılar' : 'Top Issuers'}
            </div>
            {(incomeProfile.concentration.byIssuer || []).slice(0, 3).map((iss) => (
              <div key={iss.symbol} className="flex items-center justify-between font-mono text-[11px]">
                <span className="text-slate-800 dark:text-slate-200">{iss.symbol}</span>
                <span className="text-slate-500 dark:text-slate-400">%{iss.sharePct.toFixed(1)}</span>
              </div>
            ))}
          </div>
        </div>

        {guardrails.flags.length > 0 && (
          <div className="space-y-1.5">
            {guardrails.flags.map((flag, idx) => (
              <div
                key={`${flag.code}-${flag.key}-${idx}`}
                data-testid="strategy-guardrail-alert"
                className={`px-3 py-2 rounded-lg border text-xs flex items-center gap-2 ${
                  flag.severity === 'critical'
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                }`}
              >
                <span className="font-mono font-bold text-[10px]">{flag.code}</span>
                <span>{flag.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Strategy v1.1: Portfolio-Aware Reinvestment Recommendations */}
      <div
        data-testid="strategy-reinvestment-recs"
        className="rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {isTr ? 'Risk-Düzeltilmiş Yeniden Yatırım Önerileri (v1.1)' : 'Risk-Adjusted Reinvestment Recommendations (v1.1)'}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isTr
                ? 'Yeni pozisyon ile mevcut pozisyona ekleme ayrılır; yüksek verim tuzakları ve zayıf temettü karşılama cezalandırılır.'
                : 'Distinguishes adding new positions vs adding to existing holdings with position sizing and risk guardrails.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <span>{isTr ? 'Sermaye (₺):' : 'Capital (₺):'}</span>
              <input
                type="number"
                data-testid="strategy-capital-input"
                min="500"
                step="1000"
                value={deployableCapitalTRY}
                onChange={(e) => setDeployableCapitalTRY(Math.max(500, Number(e.target.value) || 500))}
                className="w-24 px-2 py-1 rounded bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] font-mono text-slate-900 dark:text-white"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <span>{isTr ? 'Min Pozisyon (₺):' : 'Min Size (₺):'}</span>
              <input
                type="number"
                data-testid="strategy-min-position-input"
                min="100"
                step="500"
                value={minPositionTRY}
                onChange={(e) => setMinPositionTRY(Math.max(100, Number(e.target.value) || 100))}
                className="w-20 px-2 py-1 rounded bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] font-mono text-slate-900 dark:text-white"
              />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {(['ALL', 'ADD_NEW_POSITION', 'ADD_TO_EXISTING'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActionFilter(tab)}
              className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer ${
                actionFilter === tab
                  ? 'bg-sky-600 text-white border-sky-500'
                  : 'bg-slate-50 dark:bg-[#0A0F1A] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#1E293B]'
              }`}
            >
              {tab === 'ALL' ? 'All Actions' : tab === 'ADD_NEW_POSITION' ? 'Add New' : 'Add Existing'}
            </button>
          ))}
          {(['ALL', 'CONFIRMED', 'MODEL_ESTIMATE'] as const).map((ev) => (
            <button
              key={ev}
              type="button"
              onClick={() => setEvidenceFilter(ev)}
              className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer ${
                evidenceFilter === ev
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-slate-50 dark:bg-[#0A0F1A] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#1E293B]'
              }`}
            >
              {ev === 'ALL' ? 'All Evidence' : ev === 'CONFIRMED' ? 'Confirmed Only' : 'Model Estimate'}
            </button>
          ))}
        </div>

        {filteredRecommendations.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center">
            {isTr ? 'Seçili filtrelere uygun öneri bulunamadı.' : 'No recommendations match the current filters.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredRecommendations.map((rec) => {
              const cleanSym = rec.symbol.replace('.IS', '').toUpperCase();
              const riskCls =
                rec.risk.riskLevel === 'HIGH'
                  ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                  : rec.risk.riskLevel === 'MEDIUM'
                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                  : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
              return (
                <div
                  key={rec.symbol}
                  data-testid={`rec-card-${cleanSym}`}
                  className="rounded-xl bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectTicker?.(rec.symbol)}
                        className="text-sm font-black text-slate-900 dark:text-white hover:text-sky-400 cursor-pointer"
                      >
                        {rec.symbol}
                      </button>
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30 text-[10px] font-bold">
                        {rec.actionType === 'ADD_NEW_POSITION' ? 'ADD NEW' : 'ADD TO EXISTING'}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                          rec.evidenceBasis === 'CONFIRMED'
                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                        }`}
                      >
                        {rec.evidenceBasis === 'CONFIRMED' ? 'CONFIRMED' : 'MODEL ESTIMATE'}
                      </span>
                    </div>
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${riskCls}`}>
                      RISK: {rec.risk.riskLevel}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                    <div>
                      <span className="text-[10px] block text-slate-400">{isTr ? 'Tahmini Maliyet' : 'Est. Cost'}</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {fmtAmount(rec.estimatedCostTRY)} ({rec.suggestedShares} sh)
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] block text-slate-400">{isTr ? 'Yıllık Net Gelir' : '+Net Annual'}</span>
                      <span className="font-bold text-emerald-400">
                        +{fmtAmount(rec.expectedAnnualNetIncomeTRY)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] block text-slate-400">{isTr ? 'Ödeme Ayı' : 'Pay Month(s)'}</span>
                      <span className="font-bold text-slate-700 dark:text-slate-300">
                        {rec.paymentMonths.join(', ') || '—'}
                      </span>
                    </div>
                  </div>

                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{rec.rationale}</div>

                  {rec.risk.riskFlags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {rec.risk.riskFlags.map((rf, idx) => (
                        <span
                          key={`${rf.code}-${idx}`}
                          className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-[#162238] text-[10px] font-mono text-slate-600 dark:text-slate-300"
                        >
                          {rf.code}
                        </span>
                      ))}
                    </div>
                  )}

                  {onImportCandidate && (
                    <div className="flex justify-end pt-1 border-t border-slate-200 dark:border-[#1E293B]">
                      <button
                        type="button"
                        onClick={() =>
                          onImportCandidate({
                            symbol: rec.symbol,
                            name: rec.name,
                            market: rec.market,
                            shares: rec.suggestedShares,
                            price: rec.currentPrice,
                            isDividend: true,
                          })
                        }
                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                      >
                        + {isTr ? `${rec.suggestedShares} Adet Ekle` : `Add ${rec.suggestedShares} Shares`}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Strategy v1.1: Decision Export (Confirmed Actions vs Model Suggestions) */}
      <div
        data-testid="strategy-decision-export"
        className="rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {isTr ? 'Karar Listesi & Dışa Aktarım' : 'Actionable Decision List & Export'}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isTr
                ? 'Onaylı aksiyonlar ile model bazlı öneriler birbirinden ayrı olarak dışa aktarılır.'
                : 'Confirmed actions and model-based suggestions are separated for execution clarity.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="strategy-export-csv-btn"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isTr ? 'CSV İndir' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              data-testid="strategy-copy-json-btn"
              onClick={handleCopyJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#162238] border border-slate-200 dark:border-[#1E293B] text-slate-800 dark:text-slate-200 text-xs font-semibold cursor-pointer"
            >
              {copiedJson ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedJson ? (isTr ? 'Kopyalandı' : 'Copied JSON') : (isTr ? 'JSON Kopyala' : 'Copy JSON')}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div
            data-testid="export-confirmed-actions"
            className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-emerald-500/25 p-3 space-y-2"
          >
            <div className="text-xs font-bold text-emerald-400">
              {isTr ? 'Onaylı Aksiyonlar' : 'Confirmed Actions'} ({decisionExport.confirmedActions.length})
            </div>
            {decisionExport.confirmedActions.length === 0 ? (
              <div className="text-[11px] text-slate-500">
                {isTr ? 'Onaylı aksiyon bulunmuyor.' : 'No confirmed actions available.'}
              </div>
            ) : (
              <div className="space-y-1.5">
                {decisionExport.confirmedActions.map((act) => (
                  <div key={act.symbol} className="text-[11px] font-mono flex items-center justify-between gap-2 text-slate-700 dark:text-slate-200">
                    <span>{act.symbol} · {act.action} ({act.suggestedShares} sh)</span>
                    <span className="text-emerald-400">+{fmtAmount(act.expectedAnnualNetIncomeTRY)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div
            data-testid="export-model-suggestions"
            className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-amber-500/25 p-3 space-y-2"
          >
            <div className="text-xs font-bold text-amber-400">
              {isTr ? 'Model Bazlı Öneriler' : 'Model-Based Suggestions'} ({decisionExport.modelSuggestions.length})
            </div>
            {decisionExport.modelSuggestions.length === 0 ? (
              <div className="text-[11px] text-slate-500">
                {isTr ? 'Model önerisi bulunmuyor.' : 'No model-based suggestions available.'}
              </div>
            ) : (
              <div className="space-y-1.5">
                {decisionExport.modelSuggestions.map((act) => (
                  <div key={act.symbol} className="text-[11px] font-mono flex items-center justify-between gap-2 text-slate-700 dark:text-slate-200">
                    <span>{act.symbol} · {act.action} ({act.suggestedShares} sh)</span>
                    <span className="text-amber-400">+{fmtAmount(act.expectedAnnualNetIncomeTRY)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Income Gap-Filler Candidates */}
      <div
        data-testid="strategy-gap-candidates"
        className="rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {isTr ? 'Nakit Akışı Boşluk Doldurucu Adaylar' : 'Income Gap-Filler Candidates'}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isTr
                ? 'Net DPS doğrulanmış adaylar arasından boşluk aylarınızı dolduran ve net verimi yüksek hisseler sıralanır.'
                : 'Ranked from verified net-DPS assets prioritizing empty calendar months and dividend confirmation.'}
            </p>
          </div>
        </div>

        {gapCandidates.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center">
            {isTr
              ? 'Eklenebilir net temettü doğrulanmış aday bulunamadı.'
              : 'No additional verified net-DPS candidates available outside current holdings.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {gapCandidates.map((cand) => (
              <div
                key={cand.symbol}
                data-testid={`gap-candidate-${cand.symbol.replace('.IS', '').toUpperCase()}`}
                className="rounded-xl bg-slate-50 dark:bg-[#162238]/50 border border-slate-200 dark:border-[#1E293B] p-3.5 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => onSelectTicker?.(cand.symbol)}
                      className="text-sm font-bold text-slate-900 dark:text-white hover:text-blue-500 cursor-pointer"
                    >
                      {cand.symbol}
                    </button>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                      {cand.name}
                    </div>
                  </div>
                  <DividendStatusBadge
                    item={{
                      isConfirmed: cand.isConfirmed,
                      estimatedNextDPS: cand.netDps,
                      nextPaymentDate: cand.paymentMonth ? `${cand.paymentMonth}-15` : undefined,
                      source: cand.source ?? undefined,
                    }}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                  <div>
                    <span className="text-[10px] block text-slate-400">{isTr ? 'Net DPS' : 'Net DPS'}</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {cand.currency === 'USD' ? '$' : '₺'}{cand.netDps.toFixed(2)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] block text-slate-400">{isTr ? 'Verim' : 'Yield'}</span>
                    <span className="font-bold text-emerald-500">%{cand.yieldPct.toFixed(2)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] block text-slate-400">{isTr ? 'Ay' : 'Month'}</span>
                    <span className="font-bold text-slate-700 dark:text-slate-300">
                      {cand.paymentMonth || '—'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200 dark:border-[#1E293B]">
                  {cand.fillsGapMonth ? (
                    <span className="text-[10px] font-bold text-blue-500">
                      ✓ {isTr ? 'Boşluk ayını doldurur' : 'Fills gap month'}
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-400">Score {cand.score}</span>
                  )}
                  {onImportCandidate && (
                    <button
                      type="button"
                      onClick={() =>
                        onImportCandidate({
                          symbol: cand.symbol,
                          name: cand.name,
                          market: cand.market,
                          shares: 100,
                          price: cand.currentPrice,
                          isDividend: true,
                        })
                      }
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                    >
                      + {isTr ? 'Ekle' : 'Add'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
