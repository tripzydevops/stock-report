'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronDown, ChevronUp, Sparkles, AlertTriangle, TrendingUp } from 'lucide-react';
import { supabase, PortfolioItem } from '../lib/supabaseClient';
import { useLanguage } from '../context/LanguageContext';
import { TradeSignal } from './TradeCard';

interface UpcomingDividendAlert {
  symbol: string;
  exDate: string;
  netAmount: number | null;
  grossAmount: number | null;
  currency: string;
  isConfirmed: boolean;
}

interface DailyBriefingCardProps {
  signals: TradeSignal[];
  portfolio: PortfolioItem[];
  onSelectTicker: (symbol: string) => void;
}

export default function DailyBriefingCard({
  signals,
  portfolio,
  onSelectTicker,
}: DailyBriefingCardProps) {
  const { language } = useLanguage();
  const isTr = language === 'tr';
  const [expanded, setExpanded] = useState(false);
  const [upcomingDivs, setUpcomingDivs] = useState<UpcomingDividendAlert[]>([]);

  const todayIso = new Date().toLocaleDateString('en-CA');

  const todaySignals = useMemo(() => {
    return signals
      .filter((s) => (s.date || '').slice(0, 10) === todayIso)
      .sort((a, b) => (b.aiConvictionScore ?? b.confidence ?? 0) - (a.aiConvictionScore ?? a.confidence ?? 0));
  }, [signals, todayIso]);

  const holdingAlerts = useMemo(() => {
    const alerts: { symbol: string; kind: 'stop' | 'target' | 'drawdown'; label: string }[] = [];
    for (const p of portfolio) {
      if (!p || Number(p.shares) <= 0 || !p.currentPrice || p.currentPrice <= 0) continue;
      const sym = p.symbol.replace('.IS', '');
      const cur = Number(p.currentPrice);
      const stop = p.stopLoss ? Number(p.stopLoss) : 0;
      const target = p.targetPrice ? Number(p.targetPrice) : 0;
      const avg = p.entryPrice ? Number(p.entryPrice) : 0;

      if (stop > 0 && cur <= stop * 1.03) {
        const dist = (((cur - stop) / stop) * 100).toFixed(1);
        alerts.push({
          symbol: p.symbol,
          kind: 'stop',
          label: isTr ? `${sym}: Stop yakın (${dist}%)` : `${sym}: Near stop (${dist}%)`,
        });
      } else if (target > 0 && cur >= target * 0.97) {
        const dist = (((target - cur) / cur) * 100).toFixed(1);
        alerts.push({
          symbol: p.symbol,
          kind: 'target',
          label: isTr ? `${sym}: Hedefe ${dist}%` : `${sym}: ${dist}% to target`,
        });
      } else if (avg > 0 && (cur - avg) / avg <= -0.06) {
        const dd = (((cur - avg) / avg) * 100).toFixed(1);
        alerts.push({
          symbol: p.symbol,
          kind: 'drawdown',
          label: isTr ? `${sym}: Maliyet altı (${dd}%)` : `${sym}: Below avg (${dd}%)`,
        });
      }
    }
    return alerts.slice(0, 4);
  }, [portfolio, isTr]);

  useEffect(() => {
    const heldSymbols = Array.from(
      new Set(
        portfolio
          .filter((p) => Number(p.shares) > 0)
          .map((p) => p.symbol.trim().toUpperCase())
      )
    );
    if (heldSymbols.length === 0) {
      setUpcomingDivs([]);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const endDt = new Date();
        endDt.setDate(endDt.getDate() + 10);
        const endIso = endDt.toLocaleDateString('en-CA');

        const { data: assetRows } = await supabase
          .from('assets')
          .select('id, symbol, currency')
          .in('symbol', heldSymbols);

        if (!assetRows || assetRows.length === 0 || cancelled) return;
        const idToAsset = new Map(assetRows.map((a) => [a.id, a]));
        const assetIds = assetRows.map((a) => a.id);

        const { data: divRows } = await supabase
          .from('asset_dividends')
          .select('asset_id, ex_date, amount, gross_amount, net_amount, is_confirmed')
          .in('asset_id', assetIds)
          .gte('ex_date', todayIso)
          .lte('ex_date', endIso)
          .order('ex_date', { ascending: true })
          .limit(6);

        if (cancelled || !divRows) return;
        const mapped: UpcomingDividendAlert[] = divRows
          .map((d) => {
            const asset = idToAsset.get(d.asset_id);
            if (!asset) return null;
            const grossRaw = d.gross_amount ?? d.amount;
            return {
              symbol: asset.symbol,
              exDate: String(d.ex_date).slice(0, 10),
              netAmount: d.net_amount != null ? Number(d.net_amount) : null,
              grossAmount: grossRaw != null ? Number(grossRaw) : null,
              currency: asset.currency || 'TRY',
              isConfirmed: Boolean(d.is_confirmed),
            };
          })
          .filter((x): x is UpcomingDividendAlert => x !== null);
        setUpcomingDivs(mapped);
      } catch {
        // Non-blocking briefing enhancement
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [portfolio, todayIso]);

  const totalHighlights = todaySignals.length + holdingAlerts.length + upcomingDivs.length;

  return (
    <div className="mb-3 rounded-xl bg-slate-50/90 dark:bg-[#0D1424] border border-slate-200 dark:border-[#1E293B] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 dark:hover:bg-[#131C31] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-blue-500 shrink-0" />
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {isTr ? 'Günlük Özet' : 'Daily Briefing'}
          </span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400 font-medium whitespace-nowrap">
            {isTr ? `${todaySignals.length} Bugün` : `${todaySignals.length} Today`}
          </span>
          {upcomingDivs.length > 0 && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium whitespace-nowrap">
              {isTr ? `${upcomingDivs.length} Temettü` : `${upcomingDivs.length} Ex-Div`}
            </span>
          )}
          {holdingAlerts.length > 0 && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-medium whitespace-nowrap">
              {holdingAlerts.length} {isTr ? 'Uyarı' : 'Alerts'}
            </span>
          )}
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/70 dark:border-[#1E293B] space-y-2.5 text-xs">
          {totalHighlights === 0 && (
            <p className="text-slate-500 dark:text-slate-400">
              {isTr
                ? 'Bugün için yeni sinyal, yaklaşan temettü veya portföy uyarısı yok.'
                : 'No new signals today, upcoming ex-dividends, or portfolio alerts.'}
            </p>
          )}

          {todaySignals.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                <TrendingUp className="w-3.5 h-3.5 text-blue-500" />
                <span>{isTr ? 'Bugünün Öne Çıkan Sinyalleri' : "Today's Top Signals"}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {todaySignals.slice(0, 5).map((s) => (
                  <button
                    key={s.id || s.symbol}
                    type="button"
                    onClick={() => onSelectTicker(s.symbol)}
                    className="px-2 py-1 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 font-medium transition-colors cursor-pointer"
                  >
                    {s.symbol.replace('.IS', '')} · {Math.round(s.aiConvictionScore ?? s.confidence ?? 0)}%
                  </button>
                ))}
              </div>
            </div>
          )}

          {upcomingDivs.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                <Calendar className="w-3.5 h-3.5 text-emerald-500" />
                <span>{isTr ? 'Yaklaşan Temettü Hak Kullanım Tarihleri (10 Gün)' : 'Upcoming Ex-Dividend Dates (10d)'}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {upcomingDivs.map((d) => {
                  const sym = d.symbol.replace('.IS', '');
                  const curSign = d.currency === 'USD' ? '$' : '₺';
                  const amt = d.netAmount ?? d.grossAmount;
                  return (
                    <button
                      key={`${d.symbol}-${d.exDate}`}
                      type="button"
                      onClick={() => onSelectTicker(d.symbol)}
                      className="px-2 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-medium transition-colors cursor-pointer inline-flex items-center gap-1"
                    >
                      <span>
                        {sym} · {d.exDate}
                        {amt != null ? ` · ${curSign}${amt.toFixed(2)}` : ''}
                      </span>
                      <span
                        className={`text-[9px] px-1 py-0.5 rounded font-bold ${
                          d.isConfirmed
                            ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                            : 'bg-amber-500/20 text-amber-600 dark:text-amber-300'
                        }`}
                      >
                        {d.isConfirmed ? (isTr ? 'Onaylı' : 'Confirmed') : (isTr ? 'Tahmini' : 'Est.')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {holdingAlerts.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                <span>{isTr ? 'Portföy Seviye Uyarıları' : 'Portfolio Level Alerts'}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {holdingAlerts.map((a) => (
                  <button
                    key={a.symbol}
                    type="button"
                    onClick={() => onSelectTicker(a.symbol)}
                    className={`px-2 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                      a.kind === 'target'
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
