'use client';

import React, { useEffect, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';

interface HomeIndexCard {
  id: string;
  label: string;
  labelTr: string;
  symbol: string;
  isProxy: boolean;
  currency: 'TRY' | 'USD' | 'FX';
  price: number | null;
  changePct: number | null;
  asOfDate: string | null;
  sourceTimestamp: string | null;
  market: 'BIST' | 'US' | 'FX';
  sparkline: number[];
}

function getMarketBadge(
  card: HomeIndexCard,
  now: Date,
  isTr: boolean
): { text: string; tone: 'live' | 'delayed' | 'closed' } {
  if (card.market === 'FX') {
    return { text: card.asOfDate ? card.asOfDate.slice(5) : 'FX', tone: 'delayed' };
  }

  // Use sourceTimestamp when available (BIST Yahoo regularMarketTime is ~15m delayed intraday)
  if (card.market === 'BIST') {
    const trtParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Istanbul',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const wd = trtParts.find((p) => p.type === 'weekday')?.value ?? '';
    const hr = Number(trtParts.find((p) => p.type === 'hour')?.value ?? '0');
    const mn = Number(trtParts.find((p) => p.type === 'minute')?.value ?? '0');
    const mins = hr * 60 + mn;
    const isWeekday = !['Sat', 'Sun'].includes(wd);
    const isOpen = isWeekday && mins >= 600 && mins < 1090; // 10:00–18:10 TRT
    const todayTrt = now.toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });

    if (isOpen && card.asOfDate === todayTrt && card.sourceTimestamp) {
      const qt = new Date(card.sourceTimestamp).toLocaleTimeString('tr-TR', {
        timeZone: 'Europe/Istanbul',
        hour: '2-digit',
        minute: '2-digit',
      });
      return {
        text: isTr ? `Gecikmeli ${qt}` : `Delayed ${qt}`,
        tone: 'delayed',
      };
    }
    return { text: isTr ? `Kapalı · ${card.asOfDate?.slice(5) ?? ''}` : `Closed · ${card.asOfDate?.slice(5) ?? ''}`, tone: 'closed' };
  }

  // US ETF proxies (SPY, QQQ, DIA, GLD) — EOD daily bars unless updated during session
  const etParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const wd = etParts.find((p) => p.type === 'weekday')?.value ?? '';
  const hr = Number(etParts.find((p) => p.type === 'hour')?.value ?? '0');
  const mn = Number(etParts.find((p) => p.type === 'minute')?.value ?? '0');
  const mins = hr * 60 + mn;
  const isWeekday = !['Sat', 'Sun'].includes(wd);
  const isOpen = isWeekday && mins >= 570 && mins < 960; // 09:30–16:00 ET
  const todayEt = now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

  if (isOpen && card.asOfDate === todayEt) {
    return { text: isTr ? 'Açık' : 'Open', tone: 'live' };
  }
  return {
    text: isTr ? `Kapanış ${card.asOfDate?.slice(5) ?? ''}` : `Close ${card.asOfDate?.slice(5) ?? ''}`,
    tone: 'closed',
  };
}

function MiniSparkline({ values, positive }: { values: number[]; positive: boolean }) {
  if (values.length < 2) {
    return <div className="h-6 w-full" aria-hidden="true" />;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const w = 100;
  const h = 24;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - 2 - ((v - min) / span) * (h - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const stroke = positive ? '#10B981' : '#F43F5E';

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-6 overflow-visible" preserveAspectRatio="none" aria-hidden="true">
      <polyline fill="none" stroke={stroke} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" points={points} />
    </svg>
  );
}

function formatPrice(card: HomeIndexCard): string {
  if (card.price === null) return '—';
  if (card.currency === 'FX') return card.price.toFixed(2);
  if (card.currency === 'USD') return `$${card.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return card.price.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

export function MarketIndicesStrip({ onSelectSymbol }: { onSelectSymbol?: (symbol: string) => void }) {
  const { language } = useLanguage();
  const isTr = language === 'tr';
  const [cards, setCards] = useState<HomeIndexCard[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let hasLoaded = false;
    const load = () => {
      fetch('/api/home/indices')
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error('HTTP ' + res.status))))
        .then((json: { cards?: HomeIndexCard[] }) => {
          if (!cancelled && Array.isArray(json.cards)) {
            hasLoaded = true;
            setCards(json.cards);
            setError(false);
          }
        })
        .catch(() => {
          if (!cancelled && !hasLoaded) setError(true);
        });
    };
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  if (error) return null;

  if (!cards) {
    return (
      <div className="grid grid-flow-col auto-cols-[minmax(148px,1fr)] sm:grid-flow-row sm:grid-cols-3 lg:grid-cols-6 gap-2.5 overflow-x-auto pb-1">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-[92px] rounded-xl bg-slate-100 dark:bg-[#0D1424] border border-slate-200 dark:border-[#1E293B] animate-pulse" />
        ))}
      </div>
    );
  }

  const now = new Date();

  return (
    <div
      className="grid grid-flow-col auto-cols-[minmax(148px,1fr)] sm:grid-flow-row sm:grid-cols-3 lg:grid-cols-6 gap-2.5 overflow-x-auto pb-1 -mx-1 px-1"
      aria-label={isTr ? 'Piyasa Endeksleri' : 'Market Indices'}
    >
      {cards.map((card) => {
        const badge = getMarketBadge(card, now, isTr);
        const positive = (card.changePct ?? 0) >= 0;
        const clickable = Boolean(onSelectSymbol && card.isProxy);
        const unavailable = card.price === null;

        return (
          <button
            key={card.id}
            type="button"
            disabled={!clickable}
            onClick={() => clickable && onSelectSymbol?.(card.symbol)}
            className={`text-left rounded-xl p-2.5 bg-white dark:bg-[#0D1424] border border-slate-200 dark:border-[#1E293B] transition-colors flex flex-col justify-between gap-1 ${
              clickable ? 'hover:border-blue-500/40 dark:hover:border-blue-500/40 cursor-pointer' : 'cursor-default'
            }`}
          >
            <div className="flex items-center justify-between gap-1 min-w-0">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                {isTr ? card.labelTr : card.label}
              </span>
              <span
                className={`text-[9px] font-medium px-1 py-0.5 rounded whitespace-nowrap shrink-0 ${
                  badge.tone === 'live'
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : badge.tone === 'delayed'
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                    : 'bg-slate-200/70 dark:bg-[#162238] text-slate-500 dark:text-slate-400'
                }`}
              >
                {badge.text}
              </span>
            </div>

            {unavailable ? (
              <div className="py-2 text-[11px] text-slate-400 dark:text-slate-500">
                {isTr ? 'Veri yok' : 'Unavailable'}
              </div>
            ) : (
              <>
                <div className="flex items-baseline justify-between gap-1.5">
                  <span className="font-mono text-[13px] font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatPrice(card)}
                  </span>
                  {card.changePct !== null && (
                    <span
                      className={`font-mono text-[11px] font-semibold tabular-nums ${
                        positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {positive ? '+' : ''}
                      {card.changePct.toFixed(2)}%
                    </span>
                  )}
                </div>
                <MiniSparkline values={card.sparkline} positive={positive} />
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
