'use client';

import React, { useMemo, useState } from 'react';
import { DividendAsset } from '../lib/supabaseClient';
import { useLanguage } from '../context/LanguageContext';
import {
  buildMonthlyCashFlowPlan,
  simulateDripCashFlow,
  rankIncomeGapCandidates,
} from '../lib/dividendCashFlowStrategy';
import { DividendStatusBadge } from './DividendStatusBadge';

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

  const plan = useMemo(
    () => buildMonthlyCashFlowPlan(portfolioAssets, { usdTryRate }),
    [portfolioAssets, usdTryRate]
  );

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
