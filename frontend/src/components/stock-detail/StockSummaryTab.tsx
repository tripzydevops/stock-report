'use client';

import React from 'react';
import { Briefcase, Plus } from 'lucide-react';
import { scoreToLetterGrade } from '../../lib/stockWorkspaceHelpers';
import type { HoldingTotalReturn } from '../../lib/totalReturnMath';
import type { ScreenerRow } from '../../hooks/useScreenerData';
import {
  fmtMoney,
  gradeBadgeClass,
  type ExtendedFundamentals,
  type RangeKey,
  type SymbolDividendEntry,
  type UserHoldingRecord,
} from './types';

export interface StockSummaryTabProps {
  isTr: boolean;
  chartMode: 'total' | 'price';
  setChartMode: (mode: 'total' | 'price') => void;
  chartRange: RangeKey;
  setChartRange: (range: RangeKey) => void;
  chartActivePct: number | null;
  chartSpreadPct: number | null;
  renderChart: () => React.ReactNode;
  keyStats: Array<{ label: string; value: string }>;
  fundamentals: ExtendedFundamentals | null;
  showFullBio: boolean;
  setShowFullBio: React.Dispatch<React.SetStateAction<boolean>>;
  holding: UserHoldingRecord | null;
  holdingTR: HoldingTotalReturn | null;
  tickerConfirmedDiv: SymbolDividendEntry | null;
  handleAddTrade: () => void;
  screenerRow: ScreenerRow | null;
  factorRows: Array<{ label: string; score: number | null }>;
}

export default function StockSummaryTab({
  isTr,
  chartMode,
  setChartMode,
  chartRange,
  setChartRange,
  chartActivePct,
  chartSpreadPct,
  renderChart,
  keyStats,
  fundamentals,
  showFullBio,
  setShowFullBio,
  holding,
  holdingTR,
  tickerConfirmedDiv,
  handleAddTrade,
  screenerRow,
  factorRows,
}: StockSummaryTabProps) {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* Left 8/12: Interactive Return Chart + Key Valuation Stats + Bio */}
      <div className="xl:col-span-8 space-y-5 min-w-0">
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  {chartMode === 'total'
                    ? isTr
                      ? 'Toplam Getiri (Temettü Düzeltilmiş)'
                      : 'Total Return (Div-Adjusted)'
                    : isTr
                      ? 'Fiyat Getirisi (0%-endeksli)'
                      : 'Price Return (0%-indexed)'}
                </h2>
                {chartActivePct !== null && (
                  <span
                    className={`text-xs font-mono font-bold ${
                      chartActivePct >= 0 ? 'text-emerald-500' : 'text-rose-500'
                    }`}
                  >
                    {chartActivePct >= 0 ? '+' : ''}
                    {chartActivePct.toFixed(2)}% ({chartRange})
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isTr
                  ? 'Temettüler temettü düşüş (ex-date) kapanışında yeniden yatırılmış varsayılır.'
                  : 'Dividends reinvested at each ex-date close (uses gross where available, net fallback on BIST).'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-0.5">
                <button
                  type="button"
                  onClick={() => setChartMode('total')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    chartMode === 'total' ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isTr ? 'Toplam Getiri' : 'Total Return'}
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('price')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    chartMode === 'price' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isTr ? 'Sadece Fiyat' : 'Price Only'}
                </button>
              </div>

              <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-0.5">
                {(['1M', '3M', '6M', '1Y', 'YTD'] as RangeKey[]).map((rk) => (
                  <button
                    key={rk}
                    type="button"
                    onClick={() => setChartRange(rk)}
                    className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                      chartRange === rk ? 'bg-blue-600 text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {rk}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {renderChart()}

          <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-200 dark:border-[#1E293B] text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-emerald-500 inline-block rounded" />
              <span>{chartMode === 'total' ? (isTr ? 'Toplam Getiri' : 'Total Return') : (isTr ? 'Fiyat Getirisi' : 'Price Return')}</span>
            </span>
            {chartMode === 'total' && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 border-t-2 border-dashed border-indigo-400 inline-block" />
                <span>{isTr ? 'Fiyat Baz Çizgisi' : 'Price Baseline'}</span>
              </span>
            )}
            {chartSpreadPct !== null && chartSpreadPct > 0 && (
              <span className="ml-auto font-mono font-semibold text-emerald-500">
                {isTr ? 'Temettü katkısı:' : 'Dividend boost:'} +{chartSpreadPct.toFixed(2)}%
              </span>
            )}
          </div>
        </div>

        {/* Key Stats Grid */}
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            {isTr ? 'Temel Değerleme & Finansal Oranlar' : 'Key Valuation & Financial Stats'}
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {keyStats.map((s) => (
              <div key={s.label} className="p-3 rounded-xl bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B]">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{s.label}</div>
                <div className="text-sm font-bold font-mono tabular-nums mt-1 text-slate-900 dark:text-white">
                  {s.value}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Company Profile Bio */}
        {fundamentals?.profile?.description && (
          <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {isTr ? 'Şirket Profili' : 'Company Profile'}
            </h2>
            <p className={`text-xs text-slate-600 dark:text-slate-300 leading-relaxed ${showFullBio ? '' : 'line-clamp-3'}`}>
              {fundamentals.profile.description}
            </p>
            {fundamentals.profile.description.length > 260 && (
              <button
                type="button"
                onClick={() => setShowFullBio((v) => !v)}
                className="text-xs font-semibold text-blue-500 hover:underline cursor-pointer"
              >
                {showFullBio ? (isTr ? 'Daha az göster' : 'Show less') : (isTr ? 'Devamını oku' : 'Read more')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Right 4/12: Your Position & Factor Scorecard */}
      <div className="xl:col-span-4 space-y-5 min-w-0">
        {/* Your Position & Total Return */}
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Briefcase className="w-4 h-4 text-blue-500" />
              <span>{isTr ? 'Pozisyonum & Toplam Getiri' : 'Your Position & Total Return'}</span>
            </h2>
            {holding?.bucket && (
              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-indigo-500/15 text-indigo-500 capitalize">
                {holding.bucket}
              </span>
            )}
          </div>

          {holding && holdingTR ? (
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between py-1.5 border-b border-slate-200 dark:border-[#1E293B]">
                <span className="text-slate-500 dark:text-slate-400">{isTr ? 'Adet' : 'Shares Held'}</span>
                <span className="font-mono font-semibold">{holding.shares.toLocaleString()}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-200 dark:border-[#1E293B]">
                <span className="text-slate-500 dark:text-slate-400">{isTr ? 'Kalan Maliyet' : 'Remaining Cost Basis'}</span>
                <span className="font-mono font-semibold">{fmtMoney(holdingTR.costBasis, holding.currency)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-200 dark:border-[#1E293B]">
                <span className="text-slate-500 dark:text-slate-400">{isTr ? 'Fiyat K/Z' : 'Unrealized Price P&L'}</span>
                <span className={`font-mono font-semibold ${holdingTR.pricePnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                  {holdingTR.pricePnl >= 0 ? '+' : ''}
                  {fmtMoney(holdingTR.pricePnl, holding.currency)} ({holdingTR.priceReturnPct >= 0 ? '+' : ''}
                  {holdingTR.priceReturnPct.toFixed(2)}%)
                </span>
              </div>
              <div className="flex justify-between items-start py-1.5 border-b border-slate-200 dark:border-[#1E293B]">
                <span className="text-slate-500 dark:text-slate-400">{isTr ? 'Onaylı Net Temettü' : 'Confirmed Net Dividends'}</span>
                <div className="text-right font-mono">
                  <div className="font-semibold text-purple-600 dark:text-purple-400">
                    +{fmtMoney(holdingTR.dividendsNative, holding.currency)} (+{holdingTR.dividendReturnPct.toFixed(2)}%)
                  </div>
                  {holding.currency.toUpperCase() === 'USD' && holdingTR.dividendsTRY > 0 && (
                    <div className="text-[11px] text-slate-400">
                      ≈ ₺{holdingTR.dividendsTRY.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                      {tickerConfirmedDiv?.hasApproxFx && <span className="ml-1 text-amber-500">~FX</span>}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex justify-between items-center p-3 rounded-xl bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B]">
                <span className="font-bold">{isTr ? 'Toplam Getiri' : 'Total Return'}</span>
                <span className={`font-mono font-bold text-sm ${holdingTR.totalReturn >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                  {holdingTR.totalReturn >= 0 ? '+' : ''}
                  {fmtMoney(holdingTR.totalReturn, holding.currency)} ({holdingTR.totalReturnPct >= 0 ? '+' : ''}
                  {holdingTR.totalReturnPct.toFixed(2)}%)
                </span>
              </div>
            </div>
          ) : (
            <div className="py-4 text-center space-y-3 text-xs text-slate-500 dark:text-slate-400">
              <p>{isTr ? 'Portföyünüzde bu hisseden açık pozisyon bulunmuyor.' : 'You do not currently hold an open position in this asset.'}</p>
              <button
                type="button"
                onClick={handleAddTrade}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isTr ? 'Portföye Ekle' : 'Add to Portfolio'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Factor Grades & Quant Scorecard */}
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                {isTr ? 'Kantitatif Skor Kartı' : 'Factor Grades & Quant Score'}
              </h2>
              {screenerRow?.value_band && (
                <span className="text-[11px] font-semibold text-indigo-500">{screenerRow.value_band}</span>
              )}
            </div>
            <div className="text-right font-mono">
              <span className="text-2xl font-bold text-slate-900 dark:text-white">
                {screenerRow?.composite_score != null
                  ? (screenerRow.composite_score <= 10
                      ? screenerRow.composite_score * 10
                      : screenerRow.composite_score
                    ).toFixed(0)
                  : '—'}
              </span>
              <span className="text-xs text-slate-400"> / 100</span>
            </div>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-[#1E293B] text-xs">
            {factorRows.map((f) => {
              const normalizedScore =
                f.score !== null && f.score <= 10 ? f.score * 10 : f.score;
              const { grade, tone } = scoreToLetterGrade(normalizedScore);
              return (
                <div key={f.label} className="flex items-center justify-between py-2.5">
                  <span className="text-slate-600 dark:text-slate-300">{f.label}</span>
                  <div className="flex items-center gap-2">
                    {normalizedScore !== null && <span className="font-mono text-slate-400">{normalizedScore.toFixed(0)}</span>}
                    <span className={`px-2 py-0.5 rounded border font-mono font-bold text-xs min-w-[34px] text-center ${gradeBadgeClass(tone)}`}>
                      {grade}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
