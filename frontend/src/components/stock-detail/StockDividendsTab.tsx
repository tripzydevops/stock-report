'use client';

import React from 'react';
import {
  resolveAssetDividendPerShare,
  type HoldingTotalReturn,
} from '../../lib/totalReturnMath';
import type { CapitalTransfer } from '../../lib/supabaseClient';
import type { ScreenerRow } from '../../hooks/useScreenerData';
import {
  fmtMoney,
  type AssetDividendFull,
  type OhlcBar,
  type SymbolDividendEntry,
  type UserHoldingRecord,
} from './types';
import DividendYieldBandsCard from './DividendYieldBandsCard';

export interface StockDividendsTabProps {
  isTr: boolean;
  language: 'tr' | 'en';
  currency: string;
  market: string;
  bars: OhlcBar[];
  screenerRow: ScreenerRow | null;
  holding: UserHoldingRecord | null;
  holdingTR: HoldingTotalReturn | null;
  latestDivPerShare: number | null;
  latestDivRow: AssetDividendFull | null;
  tickerConfirmedDiv: SymbolDividendEntry | null;
  tickerDivTransfers: CapitalTransfer[];
  dividends: AssetDividendFull[];
}

export default function StockDividendsTab({
  isTr,
  language,
  currency,
  market,
  bars,
  screenerRow,
  holding,
  holdingTR,
  latestDivPerShare,
  latestDivRow,
  tickerConfirmedDiv,
  tickerDivTransfers,
  dividends,
}: StockDividendsTabProps) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">{isTr ? 'Temettü Verimi' : 'Dividend Yield'}</div>
          <div className="text-lg font-bold font-mono mt-1">
            {screenerRow?.dividend_yield_pct != null ? `${screenerRow.dividend_yield_pct.toFixed(2)}%` : '—'}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">{isTr ? 'Maliyete Göre Verim' : 'Yield on Cost'}</div>
          <div className="text-lg font-bold font-mono mt-1">
            {holding && holdingTR && holdingTR.costBasis > 0 && latestDivPerShare
              ? `${(((latestDivPerShare * (latestDivRow?.frequency === 'quarterly' ? 4 : latestDivRow?.frequency === 'monthly' ? 12 : 1)) / holding.entryPrice) * 100).toFixed(2)}%`
              : '—'}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">{isTr ? 'Son Hisse Başı Temettü' : 'Latest Payout / Share'}</div>
          <div className="text-lg font-bold font-mono mt-1">
            {latestDivPerShare ? fmtMoney(latestDivPerShare, latestDivRow?.currency || currency) : '—'}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">{isTr ? 'Onaylı Alınan (Net)' : 'Confirmed Received (Net)'}</div>
          <div className="text-lg font-bold font-mono mt-1 text-purple-600 dark:text-purple-400">
            {tickerConfirmedDiv ? `+${fmtMoney(tickerConfirmedDiv.nativeAmount, tickerConfirmedDiv.nativeCurrency)}` : '—'}
          </div>
        </div>
      </div>

      {/* Historical Trailing-12M Dividend Yield Bands */}
      <DividendYieldBandsCard
        bars={bars}
        dividends={dividends}
        currency={currency}
        market={market}
        language={language}
      />

      {/* User Confirmed Net Payout Ledger */}
      <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B]">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            {isTr ? 'Hesaba Geçen Onaylı Net Temettüler' : 'Confirmed Net Payout Ledger'}
          </h2>
        </div>
        {tickerDivTransfers.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            {isTr ? 'Bu hisse için henüz onaylı temettü kaydı yok.' : 'No confirmed dividend ledger payouts recorded for this ticker yet.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 border-b border-slate-200 dark:border-[#1E293B]">
                <tr>
                  <th className="px-4 py-2.5 text-left">{isTr ? 'Ödeme Tarihi' : 'Pay Date'}</th>
                  <th className="px-4 py-2.5 text-right">{isTr ? 'Net Tutar' : 'Net Amount'}</th>
                  <th className="px-4 py-2.5 text-right">{isTr ? 'Ödeme Kuru' : 'Pay-Date FX'}</th>
                  <th className="px-4 py-2.5 text-left">{isTr ? 'Not' : 'Notes'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B]">
                {tickerDivTransfers.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-mono">{t.transferDate}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-emerald-500">
                      +{fmtMoney(t.amount, t.currency)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                      {t.fxRate ? t.fxRate.toFixed(4) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 truncate max-w-xs">{t.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Historical asset_dividends schedule */}
      <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B]">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            {isTr ? 'Geçmiş Temettü Takvimi' : 'Historical Dividend Schedule'}
          </h2>
        </div>
        {dividends.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            {isTr ? 'Temettü geçmişi bulunamadı.' : 'No dividend distribution history found for this asset.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 border-b border-slate-200 dark:border-[#1E293B]">
                <tr>
                  <th className="px-4 py-2.5 text-left">Ex-Date</th>
                  <th className="px-4 py-2.5 text-left">{isTr ? 'Ödeme Tarihi' : 'Pay Date'}</th>
                  <th className="px-4 py-2.5 text-right">{isTr ? 'Tutar / Adet' : 'Amount / Share'}</th>
                  <th className="px-4 py-2.5 text-right">{isTr ? 'Verim %' : 'Yield %'}</th>
                  <th className="px-4 py-2.5 text-center">{isTr ? 'Sıklık' : 'Freq'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B]">
                {dividends.slice(0, 20).map((d, i) => {
                  const eff = resolveAssetDividendPerShare(d);
                  return (
                    <tr key={`${d.ex_date}-${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono">{String(d.ex_date).slice(0, 10)}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-400">
                        {d.payment_date ? String(d.payment_date).slice(0, 10) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold">
                        {eff > 0 ? fmtMoney(eff, d.currency || currency) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                        {d.yield_pct != null ? `${Number(d.yield_pct).toFixed(2)}%` : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-center text-slate-400 capitalize">{d.frequency || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
