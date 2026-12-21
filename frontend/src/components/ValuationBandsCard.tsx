'use client';

import React, { useMemo } from 'react';
import type { FinancialStatementRow } from '@/lib/financialTrendsHelpers';
import {
  buildValuationBands,
  type PriceBarLike,
  type ValuationBandSeries,
} from '@/lib/valuationBandsMath';

interface ValuationBandsCardProps {
  bars: PriceBarLike[];
  statements: FinancialStatementRow[];
  fallbackShares: number | null;
  market: string;
  language: 'tr' | 'en';
}

function fmtMult(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return '—';
  return `${v.toFixed(1)}x`;
}

function BandChart({
  title,
  series,
  color,
  isTr,
}: {
  title: string;
  series: ValuationBandSeries | null;
  color: string;
  isTr: boolean;
}) {
  if (!series || series.points.length < 2) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0A0F1A] p-4 flex flex-col justify-center items-center h-[210px] text-xs text-slate-500 dark:text-slate-400 text-center">
        <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1">{title}</div>
        <div>{isTr ? 'Yeterli geçmiş veri bulunmuyor.' : 'Insufficient point-in-time history.'}</div>
      </div>
    );
  }

  const svgW = 520;
  const svgH = 176;
  const padL = 34;
  const padR = 10;
  const padT = 14;
  const padB = 26;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const vals = series.points
    .map((p) => p.value)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const minV = Math.max(0, Math.min(...vals) * 0.9);
  const maxV = Math.max(...vals) * 1.08;
  const span = Math.max(maxV - minV, 1e-6);

  const xAt = (idx: number) =>
    padL + (idx / Math.max(1, series.points.length - 1)) * plotW;
  const yAt = (v: number) => padT + ((maxV - v) / span) * plotH;

  // Build contiguous polyline segments (null values leave honest gaps)
  const segments: string[] = [];
  let currentSeg: string[] = [];
  series.points.forEach((pt, idx) => {
    if (pt.value === null) {
      if (currentSeg.length >= 2) segments.push(currentSeg.join(' '));
      currentSeg = [];
    } else {
      currentSeg.push(`${xAt(idx).toFixed(1)},${yAt(pt.value).toFixed(1)}`);
    }
  });
  if (currentSeg.length >= 2) segments.push(currentSeg.join(' '));

  const p25Y = series.p25 !== null ? yAt(series.p25) : null;
  const medY = series.median !== null ? yAt(series.median) : null;
  const p75Y = series.p75 !== null ? yAt(series.p75) : null;

  const firstDate = series.points[0]?.date.slice(0, 7) || '';
  const midDate = series.points[Math.floor(series.points.length / 2)]?.date.slice(0, 7) || '';
  const lastDate = series.points[series.points.length - 1]?.date.slice(0, 7) || '';

  return (
    <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0A0F1A] p-3.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white">{title}</h4>
          {series.current !== null && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
              {fmtMult(series.currentRaw)}
              {series.currentPercentile !== null &&
                ` · P${series.currentPercentile}${series.spanYears ? ` (~${series.spanYears}Y)` : ''}`}
            </span>
          )}
        </div>
        <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
          {isTr ? 'Medyan' : 'Median'} {fmtMult(series.median)} ({fmtMult(series.p25)}–{fmtMult(series.p75)})
        </div>
      </div>

      <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-[176px]" role="img" aria-label={title}>
        {/* Shaded P25-P75 interquartile band */}
        {p25Y !== null && p75Y !== null && (
          <rect
            x={padL}
            y={Math.min(p25Y, p75Y)}
            width={plotW}
            height={Math.max(1, Math.abs(p25Y - p75Y))}
            fill={color}
            opacity={0.1}
          />
        )}

        {/* Median dashed line */}
        {medY !== null && (
          <g>
            <line
              x1={padL}
              y1={medY}
              x2={svgW - padR}
              y2={medY}
              stroke={color}
              strokeOpacity={0.55}
              strokeWidth={1}
              strokeDasharray="4 3"
            />
            <text x={padL - 4} y={medY + 3} textAnchor="end" fontSize={8.5} className="fill-slate-500 dark:fill-slate-400">
              {series.median?.toFixed(0)}x
            </text>
          </g>
        )}

        {/* Min/Max Y labels */}
        <text x={padL - 4} y={padT + 6} textAnchor="end" fontSize={8.5} className="fill-slate-400 dark:fill-slate-500">
          {maxV.toFixed(0)}x
        </text>
        <text x={padL - 4} y={svgH - padB} textAnchor="end" fontSize={8.5} className="fill-slate-400 dark:fill-slate-500">
          {minV.toFixed(0)}x
        </text>

        {/* Line segments */}
        {segments.map((pts, i) => (
          <polyline
            key={i}
            fill="none"
            stroke={color}
            strokeWidth={1.8}
            strokeLinejoin="round"
            strokeLinecap="round"
            points={pts}
          />
        ))}

        {/* Clipped extreme markers */}
        {series.points.map((pt, idx) =>
          pt.clipped && pt.value !== null ? (
            <circle key={idx} cx={xAt(idx)} cy={yAt(pt.value)} r={2.3} fill="#f59e0b">
              <title>{`${pt.date}: ${fmtMult(pt.rawValue)} (capped at ${series.cap}x)`}</title>
            </circle>
          ) : null
        )}

        {/* X-axis dates */}
        <text x={padL} y={svgH - 8} textAnchor="start" fontSize={9} className="fill-slate-400 dark:fill-slate-500">
          {firstDate}
        </text>
        <text x={padL + plotW / 2} y={svgH - 8} textAnchor="middle" fontSize={9} className="fill-slate-400 dark:fill-slate-500">
          {midDate}
        </text>
        <text x={svgW - padR} y={svgH - 8} textAnchor="end" fontSize={9} className="fill-slate-400 dark:fill-slate-500">
          {lastDate}
        </text>
      </svg>

      {series.hasClipped && (
        <p className="text-[10px] text-amber-600 dark:text-amber-400">
          {series.clippedRatio > 0.25
            ? isTr
              ? `Uyarı: Noktaların %${Math.round(series.clippedRatio * 100)}'i ${series.cap}x sınırını aşıyor — EPS/gelir verisini kontrol edin.`
              : `Warning: ${Math.round(series.clippedRatio * 100)}% of points hit the ${series.cap}x cap — verify underlying EPS/revenue data.`
            : isTr
            ? `Sarı noktalar ${series.cap}x üzerinde sınırlandırılmış aşırı çarpanları gösterir.`
            : `Amber dots mark extreme multiples capped at ${series.cap}x.`}
        </p>
      )}
    </div>
  );
}

export default function ValuationBandsCard({
  bars,
  statements,
  fallbackShares,
  market,
  language,
}: ValuationBandsCardProps) {
  const isTr = language === 'tr';
  const result = useMemo(
    () => buildValuationBands(bars, statements, { fallbackShares }),
    [bars, statements, fallbackShares]
  );

  if (!result.available) {
    if (result.reason === 'non_us_basis' || market === 'BIST') {
      return (
        <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-1">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isTr ? 'Tarihsel Değerleme Bantları (F/K & F/S)' : 'Historical Valuation Bands (P/E & P/S)'}
            </h3>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
              {isTr ? 'Yalnızca ABD (US GAAP)' : 'US (US GAAP) Only'}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isTr
              ? 'Tarihsel F/K ve F/S bantları BIST hisseleri için devre dışıdır (İş Yatırım bildirim tarihi sunmaz ve TMS 29 geçmiş dönemleri farklı alım gücü bazlarına taşır).'
              : 'Historical P/E & P/S bands are not available for BIST stocks (no filing timestamps from İş Yatırım and TMS 29 restates TRY figures across purchasing-power dates).'}
          </p>
        </div>
      );
    }
    return null;
  }

  return (
    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {isTr ? 'Tarihsel Değerleme Bantları (TTM F/K & F/S)' : 'Historical Valuation Bands (TTM P/E & P/S)'}
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isTr
              ? 'first_filed_at ile nokta-zamanlı · Son 4 çeyrek (TTM) · Bölünme düzeltmeli · Gölgeli alan P25–P75'
              : 'Point-in-time via first_filed_at · Trailing 4Q (TTM) · Split-adjusted · Shaded band P25–P75'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <BandChart title="P/E (TTM)" series={result.pe} color="#3b82f6" isTr={isTr} />
        <BandChart title="P/S (TTM)" series={result.ps} color="#10b981" isTr={isTr} />
      </div>
    </div>
  );
}
