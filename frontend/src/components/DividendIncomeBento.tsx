'use client';

import React, { useMemo, useState } from 'react';
import { DividendAsset } from '../lib/supabaseClient';
import { classifyDividendTier, computeCreditablePayout } from '../lib/dividendTaxonomy';

interface DividendIncomeBentoProps {
  dividendAssets: DividendAsset[];
  totalAnnualDisplay: number;
  currencyMode: 'TRY' | 'USD';
  usdTryRate: number;
  language: 'tr' | 'en';
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

const MONTH_KEYWORDS: Array<[string, number]> = [
  ['ocak', 0], ['jan', 0],
  ['şub', 1], ['sub', 1], ['feb', 1],
  ['mart', 2], ['mar', 2],
  ['nis', 3], ['apr', 3],
  ['may', 4],
  ['haz', 5], ['jun', 5],
  ['tem', 6], ['jul', 6],
  ['ağu', 7], ['agu', 7], ['aug', 7],
  ['eyl', 8], ['sep', 8],
  ['eki', 9], ['oct', 9],
  ['kas', 10], ['nov', 10],
  ['ara', 11], ['dec', 11],
];

function resolveMonthIndex(asset: DividendAsset): number | null {
  const dateStr = asset.nextPaymentDate || asset.nextExDate;
  if (dateStr && /^\d{4}-\d{2}/.test(dateStr)) {
    const m = parseInt(dateStr.slice(5, 7), 10) - 1;
    if (m >= 0 && m <= 11) return m;
  }
  if (asset.payoutMonth) {
    const lower = asset.payoutMonth.toLowerCase();
    for (const [kw, idx] of MONTH_KEYWORDS) {
      if (lower.includes(kw)) return idx;
    }
  }
  return null;
}

export default function DividendIncomeBento({
  dividendAssets,
  totalAnnualDisplay,
  currencyMode,
  usdTryRate,
  language,
}: DividendIncomeBentoProps) {
  const isTr = language === 'tr';
  const currSym = currencyMode === 'USD' ? '$' : '₺';
  const [dripEnabled, setDripEnabled] = useState(true);
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);

  const monthLabels = isTr ? MONTHS_TR : MONTHS_EN;

  const monthlyBuckets = useMemo(() => {
    const confirmed = new Array<number>(12).fill(0);
    const estimated = new Array<number>(12).fill(0);

    (dividendAssets || []).forEach((asset) => {
      const tier = classifyDividendTier(asset);
      if (tier === 'GROSS_ONLY') return;

      const creditableNative = computeCreditablePayout(asset);
      const fallbackNative = creditableNative > 0 ? creditableNative : (asset.annualPayout || 0);
      if (fallbackNative <= 0) return;

      const isUsd = asset.currency?.toUpperCase() === 'USD' || asset.market === 'US';
      const valTRY = isUsd ? fallbackNative * usdTryRate : fallbackNative;
      const valDisp = currencyMode === 'USD' ? valTRY / usdTryRate : valTRY;

      const mIdx = resolveMonthIndex(asset);
      if (mIdx !== null) {
        if (tier === 'CONFIRMED') confirmed[mIdx] += valDisp;
        else estimated[mIdx] += valDisp;
      } else if (asset.market === 'US') {
        // US quarterly payers distribute across Mar, Jun, Sep, Dec
        [2, 5, 8, 11].forEach((qIdx) => {
          estimated[qIdx] += valDisp / 4;
        });
      } else {
        // Default BIST annual dividend season window (May)
        estimated[4] += valDisp;
      }
    });

    return monthLabels.map((label, idx) => ({
      idx,
      label,
      confirmed: confirmed[idx],
      estimated: estimated[idx],
      total: confirmed[idx] + estimated[idx],
    }));
  }, [dividendAssets, usdTryRate, currencyMode, monthLabels]);

  const maxMonthlyTotal = Math.max(1, ...monthlyBuckets.map((b) => b.total));

  const formatCurrShort = (val: number) => {
    if (val >= 1e6) return `${currSym}${(val / 1e6).toFixed(2)}M`;
    if (val >= 1e3) return `${currSym}${(val / 1e3).toFixed(1)}k`;
    return `${currSym}${Math.round(val).toLocaleString()}`;
  };

  // 5-Year DRIP Snowball Curve (2026 -> 2031)
  const snowballPoints = useMemo(() => {
    const baseIncome = Math.max(1000, totalAnnualDisplay);
    const annualRate = dripEnabled ? 0.145 : 0.04;
    const pts: Array<{ year: number; income: number }> = [];
    for (let i = 0; i <= 5; i++) {
      pts.push({
        year: 2026 + i,
        income: baseIncome * Math.pow(1 + annualRate, i),
      });
    }
    return pts;
  }, [totalAnnualDisplay, dripEnabled]);

  const W = 340;
  const H = 176;
  const PAD_X = 16;
  const PAD_T = 16;
  const PAD_B = 26;
  const plotW = W - PAD_X * 2;
  const plotH = H - PAD_T - PAD_B;
  const minSnow = snowballPoints[0]?.income * 0.85 || 0;
  const maxSnow = Math.max(1, snowballPoints[snowballPoints.length - 1]?.income * 1.08);
  const snowSpan = Math.max(1, maxSnow - minSnow);

  const getSX = (idx: number) => PAD_X + (idx / Math.max(1, snowballPoints.length - 1)) * plotW;
  const getSY = (val: number) => PAD_T + plotH - ((val - minSnow) / snowSpan) * plotH;

  const snowLinePath = snowballPoints
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${getSX(idx).toFixed(1)} ${getSY(pt.income).toFixed(1)}`)
    .join(' ');

  const snowAreaPath =
    snowballPoints.length > 0
      ? `${snowLinePath} L ${getSX(snowballPoints.length - 1).toFixed(1)} ${(PAD_T + plotH).toFixed(1)} L ${getSX(0).toFixed(1)} ${(PAD_T + plotH).toFixed(1)} Z`
      : '';

  const hoveredBucket = hoveredMonth !== null ? monthlyBuckets[hoveredMonth] : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* LEFT (65%): Dividend Raindrop Cashflow */}
      <div className="lg:col-span-8 bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4 sm:p-5 flex flex-col justify-between space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {isTr ? 'Temettü Yağmuru Nakit Akışı' : 'Dividend Raindrop Cashflow'}
          </h3>
          <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
              <span>{isTr ? 'Kesinleşen KAP Ödemeleri' : 'Confirmed KAP Payouts'}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-sky-400/70" />
              <span>{isTr ? 'Tahmini Ödemeler' : 'Estimated Payouts'}</span>
            </span>
          </div>
        </div>

        {/* 12-Month Stacked Bar Chart */}
        <div className="relative pt-8">
          {hoveredBucket && (
            <div
              className="absolute top-0 z-10 px-3 py-2 rounded-lg bg-slate-900 dark:bg-[#0A0F1A] border border-slate-700 dark:border-[#1E293B] text-[11px] text-white shadow-xl pointer-events-none"
              style={{
                left: `${Math.min(72, Math.max(4, (hoveredBucket.idx / 11) * 76))}%`,
              }}
            >
              <div className="font-semibold text-slate-200 mb-0.5">
                {hoveredBucket.label} {isTr ? 'Dağılımı' : 'Breakdown'}
              </div>
              <div className="font-mono num-tabular text-blue-400">
                {isTr ? 'Kesinleşen:' : 'Confirmed:'} {currSym}{Math.round(hoveredBucket.confirmed).toLocaleString()}
              </div>
              <div className="font-mono num-tabular text-sky-300">
                {isTr ? 'Tahmini:' : 'Estimated:'} {currSym}{Math.round(hoveredBucket.estimated).toLocaleString()}
              </div>
            </div>
          )}

          <div className="grid grid-cols-12 gap-2 items-end h-[175px] border-b border-slate-200 dark:border-[#1E293B] pb-2">
            {monthlyBuckets.map((b) => {
              const confirmedH = Math.round((b.confirmed / maxMonthlyTotal) * 145);
              const estimatedH = Math.round((b.estimated / maxMonthlyTotal) * 145);
              const isEmpty = confirmedH === 0 && estimatedH === 0;

              return (
                <div
                  key={b.idx}
                  onMouseEnter={() => setHoveredMonth(b.idx)}
                  onMouseLeave={() => setHoveredMonth(null)}
                  className="flex flex-col items-center justify-end h-full group cursor-pointer"
                >
                  <div className="w-full max-w-[28px] flex flex-col justify-end rounded-t-md overflow-hidden transition-opacity group-hover:opacity-90">
                    {estimatedH > 0 && (
                      <div
                        className="w-full bg-sky-400/65 dark:bg-sky-400/50"
                        style={{ height: `${Math.max(4, estimatedH)}px` }}
                      />
                    )}
                    {confirmedH > 0 && (
                      <div
                        className="w-full bg-blue-600"
                        style={{ height: `${Math.max(4, confirmedH)}px` }}
                      />
                    )}
                    {isEmpty && (
                      <div className="w-full bg-slate-100 dark:bg-[#162238] rounded-t" style={{ height: '4px' }} />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-12 gap-2 pt-2">
            {monthlyBuckets.map((b) => (
              <div key={b.idx} className="text-center text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {b.label}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* RIGHT (35%): DRIP Snowball 5-Year Projection */}
      <div className="lg:col-span-4 bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4 sm:p-5 flex flex-col justify-between space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
            {isTr ? '5 Yıllık DRIP Kartopu' : 'DRIP Snowball 5-Year Projection'}
          </h3>
          <button
            type="button"
            onClick={() => setDripEnabled((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors cursor-pointer shrink-0 ${
              dripEnabled
                ? 'bg-blue-600 text-white border-blue-500'
                : 'bg-slate-100 dark:bg-[#0A0F1A] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-[#1E293B]'
            }`}
          >
            <span>DRIP</span>
            <span>{dripEnabled ? 'ON' : 'OFF'}</span>
          </button>
        </div>

        <div className="flex items-baseline justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            {isTr ? '2031 Tahmini Yıllık Gelir' : '2031 Projected Annual'}
          </span>
          <span className="font-mono num-tabular font-semibold text-blue-500">
            {formatCurrShort(snowballPoints[snowballPoints.length - 1]?.income || 0)}/yr
          </span>
        </div>

        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[176px] overflow-visible select-none">
          <defs>
            <linearGradient id="mpDripGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2563EB" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#2563EB" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {[0.25, 0.65].map((t, i) => (
            <line
              key={i}
              x1={PAD_X}
              x2={W - PAD_X}
              y1={PAD_T + plotH * t}
              y2={PAD_T + plotH * t}
              stroke="currentColor"
              strokeDasharray="3 3"
              className="text-slate-200 dark:text-[#1E293B]"
            />
          ))}

          {snowAreaPath && <path d={snowAreaPath} fill="url(#mpDripGrad)" />}
          {snowLinePath && (
            <path
              d={snowLinePath}
              fill="none"
              stroke="#2563EB"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {snowballPoints.map((pt, idx) => (
            <text
              key={pt.year}
              x={getSX(idx)}
              y={H - 6}
              textAnchor="middle"
              className="fill-slate-400 text-[10px] font-mono"
            >
              {pt.year}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}
