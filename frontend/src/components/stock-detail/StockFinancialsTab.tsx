'use client';

import React from 'react';
import FinancialTrendCharts from '../FinancialTrendCharts';
import ValuationBandsCard from '../ValuationBandsCard';
import type { FinancialStatementRow } from '../../lib/financialTrendsHelpers';
import {
  fmtCompact,
  fmtMoney,
  type ExtendedFundamentals,
  type FinPeriod,
  type OhlcBar,
} from './types';

export interface StockFinancialsTabProps {
  isTr: boolean;
  language: 'tr' | 'en';
  statementHistory: FinancialStatementRow[];
  finPeriod: FinPeriod;
  setFinPeriod: (period: FinPeriod) => void;
  bars: OhlcBar[];
  fundamentals: ExtendedFundamentals | null;
  market: string;
  sourceLabel: string;
  currPrefix: string;
  currency: string;
  renderFinancialsTable: (
    items: NonNullable<ExtendedFundamentals['quarterlyFinancials']>,
    isQuarterly: boolean
  ) => React.ReactNode;
}

export default function StockFinancialsTab({
  isTr,
  language,
  statementHistory,
  finPeriod,
  setFinPeriod,
  bars,
  fundamentals,
  market,
  sourceLabel,
  currPrefix,
  currency,
  renderFinancialsTable,
}: StockFinancialsTabProps) {
  return (
    <div className="space-y-5">
      <FinancialTrendCharts
        rows={statementHistory}
        periodType={finPeriod === 'annual' ? 'annual' : 'quarterly'}
        language={language}
      />
      <ValuationBandsCard
        bars={bars}
        statements={statementHistory}
        fallbackShares={fundamentals?.keyData?.sharesOutstanding ?? null}
        market={market}
        language={language}
      />
      <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {isTr ? 'Gelir Tablosu & Büyüme' : 'Income Statement & Growth'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{sourceLabel}</p>
          </div>
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-0.5 text-xs">
            {(['quarterly', 'annual', 'ltm'] as FinPeriod[]).map((fp) => (
              <button
                key={fp}
                type="button"
                onClick={() => setFinPeriod(fp)}
                className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                  finPeriod === fp ? 'bg-blue-600 text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {fp === 'quarterly' ? (isTr ? 'Çeyreklik' : 'Quarterly') : fp === 'annual' ? (isTr ? 'Yıllık' : 'Annual') : 'LTM & CAGR'}
              </button>
            ))}
          </div>
        </div>

        {finPeriod === 'quarterly' && renderFinancialsTable(fundamentals?.quarterlyFinancials || [], true)}
        {finPeriod === 'annual' && renderFinancialsTable(fundamentals?.annualFinancials || [], false)}
        {finPeriod === 'ltm' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#1E293B]">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">{isTr ? 'Metrik' : 'Metric'}</th>
                  <th className="px-4 py-3 text-right font-semibold">LTM</th>
                  <th className="px-4 py-3 text-right font-semibold">5Y CAGR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B]">
                {(fundamentals?.financialsGrowth || []).map((g, i) => (
                  <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-medium">{isTr ? g.labelTr || g.metric : g.metric}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold">{fmtCompact(g.ltm, currPrefix)}</td>
                    <td className={`px-4 py-3 text-right font-mono font-semibold ${(g.cagr5y ?? 0) >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                      {g.cagr5y !== null && g.cagr5y !== undefined ? `${g.cagr5y >= 0 ? '+' : ''}${g.cagr5y.toFixed(1)}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Capital Structure Card */}
      {fundamentals?.capitalStructure && (
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {isTr ? 'Sermaye Yapısı & Bilanço' : 'Capital Structure & Balance Sheet'}
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { label: isTr ? 'Piyasa Değeri' : 'Market Cap', value: fmtCompact(fundamentals.capitalStructure.marketCap, currPrefix) },
              { label: 'Enterprise Value', value: fmtCompact(fundamentals.capitalStructure.enterpriseValue, currPrefix) },
              { label: isTr ? 'Toplam Nakit' : 'Total Cash', value: fmtCompact(fundamentals.capitalStructure.totalCash, currPrefix) },
              { label: isTr ? 'Toplam Borç' : 'Total Debt', value: fmtCompact(fundamentals.capitalStructure.totalDebt, currPrefix) },
              { label: isTr ? 'Defter Değeri' : 'Book Value / Sh', value: fundamentals.capitalStructure.bookValue != null ? fmtMoney(fundamentals.capitalStructure.bookValue, currency) : '—' },
            ].map((item) => (
              <div key={item.label} className="p-3 rounded-xl bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B]">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.label}</div>
                <div className="text-sm font-bold font-mono mt-1">{item.value}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
