'use client';

import React from 'react';
import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { buildStockDetailHref } from '../../lib/stockWorkspaceHelpers';
import type { TabId } from '../../config/navigation';
import type { ScreenerRow } from '../../hooks/useScreenerData';
import { fmtMoney, type TechSnapshot, type TradeSignalRecord } from './types';
import type { HistoricalRegimePoint } from '../../app/api/market/regime-history/route';

function lookupRegimeForDate(
  map: Record<string, HistoricalRegimePoint> | undefined,
  dateStr: string
): HistoricalRegimePoint | null {
  if (!map || !dateStr) return null;
  const iso = dateStr.slice(0, 10);
  if (map[iso]) return map[iso];
  // Fallback: look back up to 5 calendar days (weekends / holidays)
  const base = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return null;
  for (let d = 1; d <= 5; d++) {
    const prev = new Date(base.getTime() - d * 86400000);
    const key = prev.toISOString().slice(0, 10);
    if (map[key]) return map[key];
  }
  return null;
}

export interface StockSignalsPeersTabProps {
  isTr: boolean;
  currency: string;
  techSnapshot: TechSnapshot | null;
  screenerRow: ScreenerRow | null;
  signals: TradeSignalRecord[];
  marketRegimeByDate?: Record<string, HistoricalRegimePoint>;
  peers: ScreenerRow[];
  sector: string | null | undefined;
  validFromTab: TabId;
}

export default function StockSignalsPeersTab({
  isTr,
  currency,
  techSnapshot,
  screenerRow,
  signals,
  marketRegimeByDate,
  peers,
  sector,
  validFromTab,
}: StockSignalsPeersTabProps) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
          <div className="text-[11px] text-slate-500">{isTr ? 'EMA-200 Trendi' : 'Trend vs EMA-200'}</div>
          <div className={`text-base font-bold font-mono mt-1 ${techSnapshot?.aboveEma200 ? 'text-emerald-500' : techSnapshot?.aboveEma200 === false ? 'text-rose-500' : 'text-slate-400'}`}>
            {techSnapshot?.aboveEma200 === true ? 'ABOVE' : techSnapshot?.aboveEma200 === false ? 'BELOW' : '—'}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
            EMA200: {techSnapshot?.ema200 ? fmtMoney(techSnapshot.ema200, currency) : '—'}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
          <div className="text-[11px] text-slate-500">RSI (14)</div>
          <div className="text-base font-bold font-mono mt-1">
            {screenerRow?.rsi_14 != null ? screenerRow.rsi_14.toFixed(1) : '—'}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {screenerRow?.rsi_14 != null
              ? screenerRow.rsi_14 >= 70
                ? 'Overbought'
                : screenerRow.rsi_14 <= 30
                  ? 'Oversold'
                  : 'Neutral'
              : '—'}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
          <div className="text-[11px] text-slate-500">20 EMA Channel (Var D)</div>
          <div
            className={`text-base font-bold font-mono mt-1 ${
              techSnapshot?.channelState === 'BREAKOUT'
                ? 'text-emerald-500'
                : techSnapshot?.channelState === 'BELOW'
                  ? 'text-rose-500'
                  : 'text-amber-500'
            }`}
          >
            {techSnapshot?.channelState || '—'}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
            {techSnapshot ? `Hi ${techSnapshot.ema20Hi.toFixed(2)} · Lo ${techSnapshot.ema20Lo.toFixed(2)}` : '—'}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
          <div className="text-[11px] text-slate-500">ATR (14) %</div>
          <div className="text-base font-bold font-mono mt-1">
            {screenerRow?.atr_pct != null ? `${screenerRow.atr_pct.toFixed(2)}%` : '—'}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {isTr ? 'Günlük ortalama oynaklık' : 'Avg daily volatility'}
          </div>
        </div>
      </div>

      {/* Trade Signals */}
      <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B]">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            {isTr ? 'Aktif & Son İşlem Sinyalleri' : 'Active & Recent Trade Signals'}
          </h2>
        </div>
        {signals.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            {isTr ? 'Bu hisse için kayıtlı sinyal yok.' : 'No recorded trade signals for this asset.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 border-b border-slate-200 dark:border-[#1E293B]">
                <tr>
                  <th className="px-4 py-2.5 text-left">{isTr ? 'Strateji' : 'Strategy'}</th>
                  <th className="px-3 py-2.5 text-center">{isTr ? 'Durum' : 'Status'}</th>
                  <th className="px-3 py-2.5 text-center">{isTr ? 'Tarih' : 'Date'}</th>
                  <th className="px-3 py-2.5 text-center">{isTr ? 'Piyasa' : 'Market'}</th>
                  <th className="px-3 py-2.5 text-right">{isTr ? 'Giriş' : 'Entry'}</th>
                  <th className="px-3 py-2.5 text-right">Stop</th>
                  <th className="px-3 py-2.5 text-right">{isTr ? 'Hedef 1' : 'Target 1'}</th>
                  <th className="px-3 py-2.5 text-right">R/R</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B]">
                {signals.map((sig) => {
                  const regimePoint = lookupRegimeForDate(marketRegimeByDate, sig.signal_date);
                  const regimeLabel = regimePoint
                    ? regimePoint.regime === 'Bullish'
                      ? isTr ? 'Boğa' : 'Bullish'
                      : regimePoint.regime === 'Correction'
                        ? isTr ? 'Düzeltme' : 'Correction'
                        : isTr ? 'Ayı' : 'Bearish'
                    : null;
                  const regimeStyle =
                    regimePoint?.regime === 'Bullish'
                      ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/25'
                      : regimePoint?.regime === 'Correction'
                        ? 'bg-amber-500/15 text-amber-500 border-amber-500/25'
                        : 'bg-rose-500/15 text-rose-500 border-rose-500/25';
                  return (
                  <tr key={sig.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-semibold">{sig.strategy}</td>
                    <td className="px-3 py-2.5 text-center uppercase text-[11px] font-bold">
                      <span
                        className={`px-2 py-0.5 rounded-full ${
                          sig.status === 'open'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-400'
                        }`}
                      >
                        {sig.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono text-slate-400">{sig.signal_date}</td>
                    <td className="px-3 py-2.5 text-center">
                      {regimePoint && regimeLabel ? (
                        <span
                          title={`${regimePoint.benchmark} · ${regimePoint.drawdownPct.toFixed(1)}% ${isTr ? 'zirveden' : 'from 52w high'}`}
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${regimeStyle}`}
                        >
                          {regimeLabel}
                        </span>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(sig.entry_price, currency)}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-rose-500">{fmtMoney(sig.stop_loss, currency)}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-emerald-500">{fmtMoney(sig.target_1, currency)}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{sig.risk_reward_ratio != null ? `${Number(sig.risk_reward_ratio).toFixed(2)}x` : '—'}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Same-Sector Peers */}
      {peers.length > 0 && (
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B]">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {isTr ? 'Aynı Sektör Benzerleri' : 'Same-Sector Peers'} ({sector})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 border-b border-slate-200 dark:border-[#1E293B]">
                <tr>
                  <th className="px-4 py-2.5 text-left">{isTr ? 'Hisse' : 'Ticker'}</th>
                  <th className="px-3 py-2.5 text-right">{isTr ? 'Fiyat' : 'Price'}</th>
                  <th className="px-3 py-2.5 text-right">{isTr ? 'Skor' : 'Score'}</th>
                  <th className="px-3 py-2.5 text-right">P/E</th>
                  <th className="px-3 py-2.5 text-right">{isTr ? 'Temettü %' : 'Div Yield'}</th>
                  <th className="px-3 py-2.5 text-right">RSI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B]">
                {peers.map((peer) => (
                  <tr key={peer.asset_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5">
                      <Link
                        href={buildStockDetailHref(peer.symbol, validFromTab, peer.market)}
                        className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white hover:text-blue-500"
                      >
                        <span>{peer.symbol}</span>
                        <ExternalLink className="w-3 h-3 opacity-50" />
                      </Link>
                      <span className="block text-[11px] text-slate-400 truncate max-w-[180px]">{peer.name}</span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(peer.latest_price, peer.currency)}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">
                      {peer.composite_score != null ? peer.composite_score.toFixed(0) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {peer.pe_ratio != null && peer.pe_ratio > 0 ? `${peer.pe_ratio.toFixed(1)}x` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {peer.dividend_yield_pct != null ? `${peer.dividend_yield_pct.toFixed(2)}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{peer.rsi_14 != null ? peer.rsi_14.toFixed(1) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
