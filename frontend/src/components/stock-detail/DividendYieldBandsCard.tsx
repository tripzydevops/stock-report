'use client';

import React, { useMemo } from 'react';
import {
  buildDividendYieldBands,
  type YieldDividendRow,
  type YieldPriceBar,
} from '../../lib/dividendYieldBandsMath';

export interface DividendYieldBandsCardProps {
  bars: YieldPriceBar[];
  dividends: YieldDividendRow[];
  currency: string;
  market: string;
  language: 'tr' | 'en';
}

export default function DividendYieldBandsCard({
  bars,
  dividends,
  currency,
  market,
  language,
}: DividendYieldBandsCardProps) {
  const isTr = language === 'tr';
  const isBist = market.toUpperCase() === 'BIST';

  const result = useMemo(
    () =>
      buildDividendYieldBands(bars, dividends, {
        currency,
        isBist,
        sampleEvery: 5,
      }),
    [bars, dividends, currency, isBist]
  );

  if (!result.available) {
    return (
      <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
          {isTr ? 'Tarihsel Temettü Verimi Bantları (TTM)' : 'Historical Dividend Yield Bands (TTM)'}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          {result.reason === 'no_dividends'
            ? isTr
              ? 'Bu varlık için tarihsel temettü verisi bulunmuyor.'
              : 'No historical dividend payouts recorded for this asset.'
            : isTr
              ? 'Tarihsel temettü verimi bantları için yeterli fiyat/temettü geçmişi henüz yok.'
              : 'Not enough overlapping price and dividend history yet to compute yield bands.'}
        </p>
      </div>
    );
  }

  const validVals = result.points
    .map((p) => p.yieldPct)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const yMin = Math.max(0, Math.min(...validVals) * 0.85);
  const yMax = Math.max(...validVals, result.p90 ?? 0) * 1.1;
  const ySpan = yMax - yMin || 1;

  const W = 720;
  const H = 200;
  const padL = 44;
  const padR = 16;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOf = (idx: number) =>
    padL + (result.points.length <= 1 ? 0 : (idx / (result.points.length - 1)) * plotW);
  const yOf = (val: number) => padT + plotH - ((val - yMin) / ySpan) * plotH;

  // Build contiguous SVG polyline segments (gaps on zero-yield / clipped spans)
  const segments: string[] = [];
  let currentSeg: string[] = [];
  result.points.forEach((pt, idx) => {
    if (pt.yieldPct === null) {
      if (currentSeg.length > 0) {
        segments.push(currentSeg.join(' '));
        currentSeg = [];
      }
      return;
    }
    currentSeg.push(`${xOf(idx).toFixed(1)},${yOf(pt.yieldPct).toFixed(1)}`);
  });
  if (currentSeg.length > 0) segments.push(currentSeg.join(' '));

  const lastValidIdx = (() => {
    for (let i = result.points.length - 1; i >= 0; i--) {
      if (result.points[i].yieldPct !== null) return i;
    }
    return -1;
  })();

  const p25Y = result.p25 !== null ? yOf(result.p25) : null;
  const p50Y = result.p50 !== null ? yOf(result.p50) : null;
  const p75Y = result.p75 !== null ? yOf(result.p75) : null;

  const windowLabel =
    result.windowStart && result.windowEnd
      ? `${result.windowStart.slice(0, 4)}–${result.windowEnd.slice(0, 4)}`
      : `${result.spanYears}Y`;

  return (
    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {isTr ? 'Tarihsel Temettü Verimi Bantları (TTM)' : 'Historical Dividend Yield Bands (TTM)'}
            </h2>
            {result.currentIsStale ? (
              <span className="text-xs font-mono font-bold text-slate-400">
                0.00%{' '}
                {result.current !== null && (
                  <span className="font-normal">
                    ({isTr ? 'son' : 'last'}: {result.current.toFixed(2)}%
                    {result.currentDate ? ` · ${result.currentDate}` : ''})
                  </span>
                )}
              </span>
            ) : (
              result.current !== null && (
                <span className="text-xs font-mono font-bold text-emerald-500">
                  {result.current.toFixed(2)}%{result.currentIsNetBased ? ' (net)' : ''}
                </span>
              )
            )}
            {result.percentileRank !== null && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                P{result.percentileRank} ({windowLabel})
              </span>
            )}
            <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-slate-100 dark:bg-[#0A0F1A] text-slate-500 dark:text-slate-400">
              {result.paymentCount} {isTr ? 'ödeme' : 'payouts'}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isTr
              ? 'Her tarih için son 12 ayda ödenen brüt temettü toplamının kapanış fiyatına oranı (yüksek verim = tarihsel olarak daha cazip).'
              : 'Trailing 12-month gross dividends divided by split-adjusted close at each date (higher yield = cheaper historically).'}
          </p>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto min-w-[420px]">
          {/* P25 - P75 shaded band */}
          {p25Y !== null && p75Y !== null && (
            <rect
              x={padL}
              y={Math.min(p25Y, p75Y)}
              width={plotW}
              height={Math.abs(p25Y - p75Y)}
              fill="currentColor"
              className="text-emerald-500/10"
            />
          )}

          {/* P50 median dashed line */}
          {p50Y !== null && (
            <line
              x1={padL}
              x2={W - padR}
              y1={p50Y}
              y2={p50Y}
              stroke="currentColor"
              strokeDasharray="4 4"
              className="text-slate-400 dark:text-slate-600"
              strokeWidth={1}
            />
          )}

          {/* Y-axis ticks */}
          {[yMin, (yMin + yMax) / 2, yMax].map((tick, i) => (
            <g key={i}>
              <text
                x={padL - 6}
                y={yOf(tick) + 3}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono"
              >
                {tick.toFixed(1)}%
              </text>
            </g>
          ))}

          {/* X-axis start & end dates */}
          {result.windowStart && (
            <text x={padL} y={H - 6} textAnchor="start" className="fill-slate-400 text-[10px] font-mono">
              {result.windowStart}
            </text>
          )}
          {result.windowEnd && (
            <text x={W - padR} y={H - 6} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
              {result.windowEnd}
            </text>
          )}

          {/* Contiguous yield line segments */}
          {segments.map((pts, i) => (
            <polyline
              key={i}
              fill="none"
              stroke="currentColor"
              className="text-emerald-500"
              strokeWidth={2}
              points={pts}
            />
          ))}

          {/* Latest point dot */}
          {lastValidIdx >= 0 && result.points[lastValidIdx].yieldPct !== null && (
            <circle
              cx={xOf(lastValidIdx)}
              cy={yOf(result.points[lastValidIdx].yieldPct!)}
              r={4}
              className="fill-emerald-500 stroke-white dark:stroke-[#0F1624]"
              strokeWidth={1.5}
            />
          )}
        </svg>
      </div>

      {/* Percentile summary strip */}
      <div className="grid grid-cols-5 gap-2 pt-2 border-t border-slate-200 dark:border-[#1E293B] text-center text-xs">
        {[
          { label: 'P10', val: result.p10 },
          { label: 'P25', val: result.p25 },
          { label: isTr ? 'Medyan' : 'Median', val: result.p50 },
          { label: 'P75', val: result.p75 },
          { label: 'P90', val: result.p90 },
        ].map((item) => (
          <div key={item.label} className="p-2 rounded-lg bg-slate-50 dark:bg-[#0A0F1A]">
            <div className="text-[10px] text-slate-400">{item.label}</div>
            <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
              {item.val !== null ? `${item.val.toFixed(2)}%` : '—'}
            </div>
          </div>
        ))}
      </div>

      {/* Footnotes: BIST inflation regime, gross-up / net fallback, zero-yield spans */}
      {(result.isBist || result.usedGrossedUpNet || result.usedNetFallback || result.zeroYieldSpans > 0) && (
        <div className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
          {result.isBist && (
            <p>
              {isTr
                ? 'Not (BIST): Temettü verimi aynı tarihli iki nominal TL tutarın oranı olduğu için TMS 29 düzeltmesinden etkilenmez; ancak yüksek enflasyon ve faiz rejimleri farklı yıllardaki nominal verimleri doğrudan kıyaslamayı zorlaştırabilir.'
                : 'Note (BIST): Yield is a same-date nominal TRY ratio (unaffected by TMS 29 restatements), but shifting inflation and interest-rate regimes mean older nominal yields are not strictly equivalent to today.'}
            </p>
          )}
          {result.usedGrossedUpNet && (
            <p>
              {isTr
                ? 'Yakın dönem yalnızca net girilen BIST temettüleri, yasal bireysel stopaj oranıyla (%15; 22 Ara 2021–21 Ara 2024 arası %10) tahmini olarak brütleştirilmiştir.'
                : 'Recent BIST net-only payouts are estimated gross using the statutory individual withholding rate (15%; 10% from Dec 22, 2021 to Dec 21, 2024).'}
            </p>
          )}
          {result.usedNetFallback && (
            <p>
              {isTr
                ? 'Bazı yakın dönem ödemelerde brüt tutar bulunmadığı için net temettü tutarı kullanılmıştır.'
                : 'Some recent payouts lacked a gross figure and fell back to net dividend amounts.'}
            </p>
          )}
          {result.zeroYieldSpans > 0 && (
            <p>
              {isTr
                ? `Temettü ödenmeyen ${result.zeroYieldSpans} haftalık dönem grafikte boşluk olarak gösterilir ve yüzdelik hesaptan hariç tutulur.`
                : `${result.zeroYieldSpans} zero-yield sampled periods (skipped payouts) are shown as gaps and excluded from percentiles.`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
