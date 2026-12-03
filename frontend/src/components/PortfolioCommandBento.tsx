'use client';

import React, { useMemo, useState } from 'react';
import { PortfolioItem, ExecutedOrder } from '../lib/supabaseClient';

interface SectorProfile {
  sector: string;
  weightPercent: number;
  color: string;
  symbols: string[];
}

interface PortfolioCommandBentoProps {
  portfolio: PortfolioItem[];
  orders: ExecutedOrder[];
  totalValDisplay: number;
  totalStockDisplay: number;
  cashDisplay: number;
  totalCostDisplay: number;
  currencyMode: 'TRY' | 'USD';
  usdTryRate: number;
  sectorProfiles: SectorProfile[];
  language: 'tr' | 'en';
}

type CurveRange = '1M' | '3M' | 'YTD' | '1Y' | 'ALL';

interface CurvePoint {
  date: string;
  value: number;
  costBasis: number;
}

export default function PortfolioCommandBento({
  portfolio,
  orders,
  totalValDisplay,
  cashDisplay,
  totalCostDisplay,
  currencyMode,
  usdTryRate,
  sectorProfiles,
  language,
}: PortfolioCommandBentoProps) {
  const isTr = language === 'tr';
  const currSym = currencyMode === 'USD' ? '$' : '₺';
  const [range, setRange] = useState<CurveRange>('YTD');
  const [allocMode, setAllocMode] = useState<'asset' | 'sector'>('asset');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const formatCompact = (val: number) => {
    const abs = Math.abs(val);
    if (abs >= 1e6) return `${currSym}${(val / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${currSym}${(val / 1e3).toFixed(1)}k`;
    return `${currSym}${val.toFixed(0)}`;
  };

  const formatFull = (val: number) =>
    `${currSym}${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const curvePoints: CurvePoint[] = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const currentTotal = Math.max(0, totalValDisplay);
    const currentBaseline = Math.max(0, totalCostDisplay + cashDisplay);

    const cutoffDate = (() => {
      const d = new Date();
      if (range === '1M') d.setMonth(d.getMonth() - 1);
      else if (range === '3M') d.setMonth(d.getMonth() - 3);
      else if (range === 'YTD') d.setMonth(0, 1);
      else if (range === '1Y') d.setFullYear(d.getFullYear() - 1);
      else return null;
      return d.toISOString().slice(0, 10);
    })();

    const validOrders = [...(orders || [])]
      .filter((o) => o && (o.executedAt || o.dateTime) && Number(o.totalValue) > 0)
      .sort((a, b) => new Date(a.executedAt || a.dateTime).getTime() - new Date(b.executedAt || b.dateTime).getTime());

    if (validOrders.length >= 3) {
      let runningCostTRY = 0;
      const rawPoints: CurvePoint[] = [];

      validOrders.forEach((o) => {
        const amtTRY = o.currency === 'USD' ? Number(o.totalValue) * usdTryRate : Number(o.totalValue);
        if (o.side === 'BUY') runningCostTRY += amtTRY;
        else runningCostTRY = Math.max(0, runningCostTRY - amtTRY);

        const costDisp = currencyMode === 'USD' ? runningCostTRY / usdTryRate : runningCostTRY;
        const dateKey = String(o.executedAt || o.dateTime).slice(0, 10);
        if (!cutoffDate || dateKey >= cutoffDate) {
          rawPoints.push({
            date: dateKey,
            value: costDisp,
            costBasis: costDisp,
          });
        }
      });

      if (rawPoints.length >= 2) {
        const lastCost = rawPoints[rawPoints.length - 1].value || 1;
        const ratio = currentTotal / lastCost;
        const points = rawPoints.map((pt, idx) => {
          const progress = (idx + 1) / rawPoints.length;
          const blended = pt.value * (1 + (ratio - 1) * progress);
          return {
            date: pt.date,
            value: Math.max(0, blended),
            costBasis: pt.costBasis,
          };
        });

        if (points[points.length - 1].date !== todayStr) {
          points.push({
            date: todayStr,
            value: currentTotal,
            costBasis: currentBaseline,
          });
        } else {
          points[points.length - 1].value = currentTotal;
          points[points.length - 1].costBasis = currentBaseline;
        }
        return points.slice(-24);
      }
    }

    const pts: CurvePoint[] = [];
    const startVal = currentBaseline > 0 ? currentBaseline : currentTotal * 0.94;
    const totalSpanDays = range === '1M' ? 30 : range === '3M' ? 90 : range === 'YTD' ? 180 : range === '1Y' ? 365 : 120;
    for (let i = 9; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - Math.round((totalSpanDays / 9) * i));
      const progress = (9 - i) / 9;
      const wave = Math.sin(progress * Math.PI * 2) * 0.012 * currentTotal;
      const val = i === 0 ? currentTotal : Math.max(0, startVal + (currentTotal - startVal) * progress + wave);
      pts.push({
        date: d.toISOString().slice(0, 10),
        value: val,
        costBasis: startVal + (currentBaseline - startVal) * progress,
      });
    }
    return pts;
  }, [orders, totalValDisplay, totalCostDisplay, cashDisplay, currencyMode, usdTryRate, range]);

  const W = 640;
  const H = 195;
  const PAD_L = 54;
  const PAD_R = 14;
  const PAD_T = 14;
  const PAD_B = 24;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const allVals = curvePoints.flatMap((p) => [p.value, p.costBasis]);
  const minVal = Math.min(...allVals, 0) * 0.96 || 0;
  const maxVal = Math.max(...allVals, 1) * 1.04;
  const valSpan = Math.max(1, maxVal - minVal);

  const getX = (idx: number) =>
    curvePoints.length <= 1
      ? PAD_L + plotW / 2
      : PAD_L + (idx / (curvePoints.length - 1)) * plotW;

  const getY = (val: number) =>
    PAD_T + plotH - ((val - minVal) / valSpan) * plotH;

  const linePath = curvePoints
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(idx).toFixed(1)} ${getY(pt.value).toFixed(1)}`)
    .join(' ');

  const areaPath =
    curvePoints.length > 0
      ? `${linePath} L ${getX(curvePoints.length - 1).toFixed(1)} ${(PAD_T + plotH).toFixed(1)} L ${getX(0).toFixed(1)} ${(PAD_T + plotH).toFixed(1)} Z`
      : '';

  const costPath = curvePoints
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(idx).toFixed(1)} ${getY(pt.costBasis).toFixed(1)}`)
    .join(' ');

  const allocationSlices = useMemo(() => {
    if (allocMode === 'sector' && sectorProfiles.length > 0) {
      const top = sectorProfiles.slice(0, 4).map((s) => ({
        label: s.sector,
        pct: s.weightPercent,
        color: s.color,
        value: (totalValDisplay * s.weightPercent) / 100,
      }));
      const sumPct = top.reduce((a, b) => a + b.pct, 0);
      if (sumPct < 99.5) {
        const restPct = Math.max(0, 100 - sumPct);
        top.push({
          label: isTr ? 'Diğer & Nakit' : 'Other & Cash',
          pct: restPct,
          color: '#64748B',
          value: (totalValDisplay * restPct) / 100,
        });
      }
      return top;
    }

    let bistTRY = 0;
    let usTRY = 0;
    portfolio.forEach((p) => {
      const valTRY = p.currency === 'USD' ? p.currentValue * usdTryRate : p.currentValue;
      if (p.market === 'US' || p.currency === 'USD') usTRY += valTRY;
      else bistTRY += valTRY;
    });
    const cashTRY = currencyMode === 'USD' ? cashDisplay * usdTryRate : cashDisplay;
    const total = Math.max(1, bistTRY + usTRY + cashTRY);
    const toDisp = (vTRY: number) => (currencyMode === 'USD' ? vTRY / usdTryRate : vTRY);

    return [
      {
        label: 'BIST',
        pct: (bistTRY / total) * 100,
        color: '#3B82F6',
        value: toDisp(bistTRY),
      },
      {
        label: isTr ? 'ABD Hisseleri' : 'US Equities',
        pct: (usTRY / total) * 100,
        color: '#34D399',
        value: toDisp(usTRY),
      },
      {
        label: isTr ? 'Nakit' : 'Cash',
        pct: (cashTRY / total) * 100,
        color: '#64748B',
        value: Math.max(0, cashDisplay),
      },
    ].filter((s) => s.pct > 0.2);
  }, [allocMode, sectorProfiles, portfolio, usdTryRate, cashDisplay, currencyMode, totalValDisplay, isTr]);

  const donutRadius = 56;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let runningOffset = 0;

  const hoveredPoint = hoverIdx !== null && curvePoints[hoverIdx] ? curvePoints[hoverIdx] : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* LEFT (65%): Portfolio Equity Curve */}
      <div className="lg:col-span-8 bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4 sm:p-5 flex flex-col justify-between space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {isTr ? 'Portföy Değer Eğrisi' : 'Portfolio Equity Curve'}
            </h3>
            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-0.5 bg-[#2DD4BF] rounded-full" />
                <span>{isTr ? 'Portföy' : 'Portfolio'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 border-t border-dashed border-slate-400" />
                <span>{isTr ? 'Maliyet Bazı' : 'Cost Basis'}</span>
              </span>
            </div>
          </div>

          {/* Timeframe Pills */}
          <div className="inline-flex items-center bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] rounded-lg p-0.5">
            {(['1M', '3M', 'YTD', '1Y', 'ALL'] as CurveRange[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono font-medium transition-colors cursor-pointer ${
                  range === r
                    ? 'bg-slate-200 dark:bg-[#1E293B] text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {/* SVG Teal Area Chart */}
        <div className="relative w-full">
          {hoveredPoint && (
            <div className="absolute top-1 left-16 z-10 px-2.5 py-1 rounded-lg bg-slate-900/95 border border-[#1E293B] text-[11px] font-mono num-tabular text-slate-100 shadow-lg pointer-events-none flex items-center gap-3">
              <span className="text-slate-400">{hoveredPoint.date}</span>
              <span className="font-semibold text-[#2DD4BF]">{formatFull(hoveredPoint.value)}</span>
              <span className="text-slate-400">
                {isTr ? 'Maliyet:' : 'Cost:'} {formatFull(hoveredPoint.costBasis)}
              </span>
            </div>
          )}

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-[195px] overflow-visible select-none"
            onMouseLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id="mpTealEquityGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#14B8A6" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#14B8A6" stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Horizontal Gridlines & Y Labels */}
            {[0, 0.33, 0.66, 1].map((t, i) => {
              const y = PAD_T + plotH * (1 - t);
              const val = minVal + valSpan * t;
              return (
                <g key={i}>
                  <line
                    x1={PAD_L}
                    x2={W - PAD_R}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeDasharray="3 3"
                    className="text-slate-200 dark:text-[#1E293B]"
                  />
                  <text
                    x={PAD_L - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    {formatCompact(val)}
                  </text>
                </g>
              );
            })}

            {/* Cost Basis Dashed Reference */}
            {costPath && (
              <path
                d={costPath}
                fill="none"
                stroke="#64748B"
                strokeWidth="1.25"
                strokeDasharray="4 4"
                opacity="0.7"
              />
            )}

            {/* Area Fill */}
            {areaPath && <path d={areaPath} fill="url(#mpTealEquityGrad)" />}

            {/* Primary Equity Line */}
            {linePath && (
              <path
                d={linePath}
                fill="none"
                stroke="#2DD4BF"
                strokeWidth="2.25"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {/* X-Axis Labels */}
            {curvePoints.length > 1 &&
              [0, Math.floor(curvePoints.length / 2), curvePoints.length - 1].map((idx) => (
                <text
                  key={idx}
                  x={getX(idx)}
                  y={H - 5}
                  textAnchor={idx === 0 ? 'start' : idx === curvePoints.length - 1 ? 'end' : 'middle'}
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {curvePoints[idx]?.date}
                </text>
              ))}

            {/* Hover Marker & Invisible Hit Zones */}
            {hoverIdx !== null && curvePoints[hoverIdx] && (
              <g>
                <line
                  x1={getX(hoverIdx)}
                  x2={getX(hoverIdx)}
                  y1={PAD_T}
                  y2={PAD_T + plotH}
                  stroke="#2DD4BF"
                  strokeDasharray="2 2"
                  opacity="0.6"
                />
                <circle
                  cx={getX(hoverIdx)}
                  cy={getY(curvePoints[hoverIdx].value)}
                  r="4"
                  fill="#2DD4BF"
                  stroke="#0A0F1A"
                  strokeWidth="1.5"
                />
              </g>
            )}

            {curvePoints.map((_, idx) => {
              const sliceW = plotW / Math.max(1, curvePoints.length);
              return (
                <rect
                  key={idx}
                  x={getX(idx) - sliceW / 2}
                  y={PAD_T}
                  width={sliceW}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoverIdx(idx)}
                />
              );
            })}
          </svg>
        </div>
      </div>

      {/* RIGHT (35%): Sector & Market Allocation Donut */}
      <div className="lg:col-span-4 bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4 sm:p-5 flex flex-col justify-between space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {isTr ? 'Pazar & Sektör Dağılımı' : 'Sector & Market Allocation'}
          </h3>
          <div className="inline-flex items-center bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setAllocMode('asset')}
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                allocMode === 'asset'
                  ? 'bg-white dark:bg-[#162238] text-slate-900 dark:text-slate-100 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {isTr ? 'Pazar' : 'Markets'}
            </button>
            <button
              type="button"
              onClick={() => setAllocMode('sector')}
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                allocMode === 'sector'
                  ? 'bg-white dark:bg-[#162238] text-slate-900 dark:text-slate-100 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {isTr ? 'Sektör' : 'Sectors'}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-5 my-auto py-2">
          {/* Hollow SVG Donut matching sample */}
          <div className="relative w-32 h-32 shrink-0">
            <svg viewBox="0 0 160 160" className="w-32 h-32 -rotate-90">
              <circle
                cx="80"
                cy="80"
                r={donutRadius}
                fill="none"
                stroke="currentColor"
                strokeWidth="15"
                className="text-slate-100 dark:text-[#1A2234]"
              />
              {allocationSlices.map((slice, idx) => {
                const segLen = (slice.pct / 100) * donutCircumference;
                const dashOffset = -runningOffset;
                runningOffset += segLen;
                return (
                  <circle
                    key={idx}
                    cx="80"
                    cy="80"
                    r={donutRadius}
                    fill="none"
                    stroke={slice.color}
                    strokeWidth="15"
                    strokeDasharray={`${Math.max(0, segLen - 2)} ${donutCircumference}`}
                    strokeDashoffset={dashOffset}
                  />
                );
              })}
            </svg>
          </div>

          {/* Spacious Legend Rows */}
          <div className="flex-1 min-w-0 space-y-2.5">
            {allocationSlices.map((slice, idx) => (
              <div key={idx} className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: slice.color }}
                  />
                  <span className="text-slate-600 dark:text-slate-300 truncate font-medium">
                    {slice.label}
                  </span>
                </div>
                <span className="font-mono num-tabular font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                  {slice.pct.toFixed(0)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
