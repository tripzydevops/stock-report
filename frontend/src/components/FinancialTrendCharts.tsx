'use client';

import React, { useMemo } from 'react';
import {
  FinancialStatementRow,
  NumericStatementKey,
  computeAnnualCagr,
  findYearBoundaryIndices,
  hasAnyFiniteMetric,
  selectTrendRows,
} from '@/lib/financialTrendsHelpers';

interface FinancialTrendChartsProps {
  rows: FinancialStatementRow[];
  periodType: 'annual' | 'quarterly';
  language: 'tr' | 'en';
}

function fmtCompactValue(val: number | null, prefix: string): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  if (abs >= 1e12) return `${sign}${prefix}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${prefix}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${prefix}${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}${prefix}${(abs / 1e3).toFixed(0)}K`;
  return `${sign}${prefix}${abs.toFixed(0)}`;
}

function fmtPct(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return `${val.toFixed(1)}%`;
}

function basisLabel(basis: string | null, currency: string | null, isTr: boolean): string {
  const curr = currency || 'USD';
  if (basis === 'US_GAAP') return `US GAAP · ${curr}`;
  if (basis === 'XI_29') return `XI_29 (TMS 29) · ${curr}`;
  if (basis === 'UFRS') return isTr ? `UFRS (Banka) · ${curr}` : `UFRS (Bank) · ${curr}`;
  return `${basis || 'IFRS'} · ${curr}`;
}

interface BarSeriesDef {
  key: NumericStatementKey;
  label: string;
  color: string;
}

interface MiniBarChartCardProps {
  title: string;
  badge?: string | null;
  emptyNote?: string;
  subNote?: string;
  rows: FinancialStatementRow[];
  series: BarSeriesDef[];
  formatVal: (val: number | null) => string;
  isTr: boolean;
  showYearDividers?: boolean;
}

function MiniBarChartCard({
  title,
  badge,
  emptyNote,
  subNote,
  rows,
  series,
  formatVal,
  isTr,
  showYearDividers = false,
}: MiniBarChartCardProps) {
  const activeSeries = series.filter((s) => hasAnyFiniteMetric(rows, s.key));

  const values: number[] = [];
  for (const r of rows) {
    for (const s of activeSeries) {
      const v = r[s.key];
      if (typeof v === 'number' && Number.isFinite(v)) {
        values.push(v);
      }
    }
  }

  const hasData = activeSeries.length > 0 && values.length > 0;
  const maxVal = hasData ? Math.max(0, ...values) : 1;
  const minVal = hasData ? Math.min(0, ...values) : 0;
  const span = Math.max(maxVal - minVal, 1e-6);

  const svgW = 520;
  const svgH = 172;
  const padL = 8;
  const padR = 8;
  const padT = 14;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const zeroY = padT + (maxVal / span) * plotH;

  const groupW = rows.length > 0 ? plotW / rows.length : plotW;
  const barGap = 2;
  const innerGroupW = Math.max(6, groupW * 0.72);
  const barW = activeSeries.length > 0
    ? Math.max(3, (innerGroupW - barGap * (activeSeries.length - 1)) / activeSeries.length)
    : 0;

  const showEveryNth = rows.length > 10 ? 2 : 1;
  const yearBoundaries = showYearDividers ? findYearBoundaryIndices(rows) : [];
  const yearBoundarySet = new Set(yearBoundaries);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0A0F1A] p-3.5 flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white truncate">{title}</h4>
          {badge && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              {badge}
            </span>
          )}
        </div>
        {hasData && (
          <div className="flex items-center gap-2.5 text-[10px] text-slate-500 dark:text-slate-400">
            {activeSeries.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
                {s.label}
              </span>
            ))}
          </div>
        )}
      </div>

      {subNote && (
        <p className="text-[10px] text-slate-500 dark:text-slate-400 -mt-1">{subNote}</p>
      )}

      {!hasData ? (
        <div className="h-[150px] flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 text-center px-4">
          {emptyNote || (isTr ? 'Bu dönem için veri bulunmuyor.' : 'Not reported for this basis/period.')}
        </div>
      ) : (
        <div className="w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-[172px]"
            role="img"
            aria-label={title}
          >
            {/* Zero baseline */}
            <line
              x1={padL}
              y1={zeroY}
              x2={svgW - padR}
              y2={zeroY}
              stroke="currentColor"
              className="text-slate-300 dark:text-slate-700"
              strokeWidth={1}
            />

            {/* Dashed year-boundary dividers for cumulative BIST YTD staircases */}
            {yearBoundaries.map((bIdx) => {
              const bx = padL + bIdx * groupW;
              return (
                <line
                  key={`yr-div-${bIdx}`}
                  x1={bx}
                  y1={padT}
                  x2={bx}
                  y2={svgH - padB + 4}
                  stroke="currentColor"
                  className="text-sky-400/60 dark:text-sky-500/50"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
              );
            })}

            {rows.map((row, idx) => {
              const cx = padL + idx * groupW + groupW / 2;
              const startX = cx - innerGroupW / 2;
              const shortLabel = row.fiscal_period.replace(/^FY/, '').replace(/^20(\d{2})/, '$1');
              const labelText = row.derived ? `${shortLabel}*` : shortLabel;
              const is12M = showYearDividers && row.fiscal_period.endsWith('-12M');
              const isYearStart = showYearDividers && yearBoundarySet.has(idx);
              const showLabel =
                idx % showEveryNth === 0 || idx === rows.length - 1 || is12M || isYearStart;

              return (
                <g key={`${row.period_end}-${row.fiscal_period}`}>
                  {activeSeries.map((s, sIdx) => {
                    const raw = row[s.key];
                    const x = startX + sIdx * (barW + barGap);
                    const filedNote = row.first_filed_at
                      ? `\n${isTr ? 'İlk Bildirim' : 'First filed'}: ${row.first_filed_at}`
                      : '';
                    const tip = `${row.fiscal_period}${row.derived ? ' (derived)' : ''} · ${row.period_end}\n${s.label}: ${formatVal(typeof raw === 'number' ? raw : null)}${filedNote}`;

                    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
                      return (
                        <circle
                          key={s.key}
                          cx={x + barW / 2}
                          cy={zeroY}
                          r={1.6}
                          className="fill-slate-400/50 dark:fill-slate-600"
                        >
                          <title>{tip}</title>
                        </circle>
                      );
                    }

                    const yRaw = padT + ((maxVal - raw) / span) * plotH;
                    const y = Math.min(yRaw, zeroY);
                    const h = Math.max(1.5, Math.abs(zeroY - yRaw));

                    return (
                      <rect
                        key={s.key}
                        x={x}
                        y={y}
                        width={barW}
                        height={h}
                        rx={1.5}
                        fill={s.color}
                        opacity={row.derived ? 0.72 : 0.92}
                        stroke={is12M ? '#0284c7' : undefined}
                        strokeWidth={is12M ? 0.9 : undefined}
                      >
                        <title>{tip}</title>
                      </rect>
                    );
                  })}

                  {showLabel && (
                    <text
                      x={cx}
                      y={svgH - 12}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={is12M ? 600 : undefined}
                      className={
                        is12M
                          ? 'fill-sky-600 dark:fill-sky-400'
                          : row.derived
                          ? 'fill-amber-600 dark:fill-amber-400'
                          : 'fill-slate-500 dark:fill-slate-400'
                      }
                    >
                      {labelText}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}

export default function FinancialTrendCharts({
  rows,
  periodType,
  language,
}: FinancialTrendChartsProps) {
  const isTr = language === 'tr';

  const selected = useMemo(() => selectTrendRows(rows, periodType), [rows, periodType]);
  const revCagr = useMemo(
    () => (periodType === 'annual' ? computeAnnualCagr(rows, 'revenue') : null),
    [rows, periodType]
  );

  if (selected.rows.length === 0) {
    return (
      <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-5 text-xs text-slate-500 dark:text-slate-400">
        {isTr
          ? 'Bu hisse için çok yıllı finansal tablo geçmişi (financial_statements) henüz senkronize edilmedi.'
          : 'Multi-year statement history (financial_statements) has not been synced for this symbol yet.'}
      </div>
    );
  }

  const currPrefix = selected.currency === 'TRY' ? '₺' : selected.currency === 'EUR' ? '€' : '$';
  const isBankUfrs = selected.accountingBasis === 'UFRS';
  const hasDebt = hasAnyFiniteMetric(selected.rows, 'total_debt');
  const hasRevenue = hasAnyFiniteMetric(selected.rows, 'revenue');

  const isXi29 = selected.accountingBasis === 'XI_29';
  const showYearDividers = selected.hasCumulative;

  const revenueCard = (
    <MiniBarChartCard
      key="revenue"
      title={hasRevenue ? (isTr ? 'Gelir & Net Kâr' : 'Revenue & Net Income') : (isTr ? 'Net Kâr' : 'Net Income')}
      badge={
        revCagr
          ? `${revCagr.years}Y Rev CAGR ${revCagr.cagrPct >= 0 ? '+' : ''}${revCagr.cagrPct.toFixed(1)}%`
          : null
      }
      subNote={
        isBankUfrs && !hasRevenue
          ? isTr
            ? 'Banka (UFRS): Sanayi geliri raporlanmaz (N/A).'
            : 'Bank (UFRS): Industrial revenue N/A.'
          : isXi29 && periodType === 'annual'
          ? isTr
            ? 'TMS 29 nedeniyle nominal TRY CAGR gizlenmiştir.'
            : 'Nominal TRY CAGR omitted under TMS 29.'
          : undefined
      }
      rows={selected.rows}
      series={[
        { key: 'revenue', label: isTr ? 'Gelir' : 'Revenue', color: '#3b82f6' },
        { key: 'net_income', label: isTr ? 'Net Kâr' : 'Net Income', color: '#10b981' },
      ]}
      formatVal={(v) => fmtCompactValue(v, currPrefix)}
      isTr={isTr}
      showYearDividers={showYearDividers}
    />
  );

  const cashFlowCard = (
    <MiniBarChartCard
      key="cashflow"
      title={isTr ? 'Nakit Akışı (CFO & FCF)' : 'Cash Flow (Operating & Free)'}
      subNote={
        periodType === 'quarterly' && !isBankUfrs && !showYearDividers
          ? isTr
            ? 'Noktalar: yalnızca ayrık 70–105 günlük veri varsa gösterilir.'
            : 'Dots indicate missing discrete quarterly cash flow (not zero).'
          : undefined
      }
      emptyNote={
        isBankUfrs
          ? isTr
            ? 'UFRS bankaları için CFO / FCF raporlanmaz.'
            : 'Not reported for UFRS banks.'
          : undefined
      }
      rows={selected.rows}
      series={[
        { key: 'operating_cash_flow', label: 'CFO', color: '#06b6d4' },
        { key: 'free_cash_flow', label: 'FCF', color: '#8b5cf6' },
      ]}
      formatVal={(v) => fmtCompactValue(v, currPrefix)}
      isTr={isTr}
      showYearDividers={showYearDividers}
    />
  );

  const profitabilityCard = (
    <MiniBarChartCard
      key="profitability"
      title={
        periodType === 'annual'
          ? isTr ? 'Kârlılık (Faaliyet Marjı & ROE)' : 'Profitability (Op Margin & ROE)'
          : isTr ? 'Faaliyet Marjı (%)' : 'Operating Margin (%)'
      }
      subNote={
        periodType === 'quarterly'
          ? isTr
            ? 'ROE yalnızca yıllık dönemlerde gösterilir.'
            : 'ROE is shown on annual periods only.'
          : isXi29
          ? isTr
            ? 'Yüzde oranları aynı yıl içindeki pay/paydadan hesaplandığından TMS 29 altında daha karşılaştırılabilirdir.'
            : 'Margin and ROE ratios are unit-free and more comparable under TMS 29.'
          : undefined
      }
      rows={selected.rows}
      series={
        periodType === 'annual'
          ? [
              { key: 'operating_margin_pct', label: isTr ? 'Faal. Marj %' : 'Op Margin %', color: '#f59e0b' },
              { key: 'roe_pct', label: 'ROE %', color: '#ec4899' },
            ]
          : [{ key: 'operating_margin_pct', label: isTr ? 'Faal. Marj %' : 'Op Margin %', color: '#f59e0b' }]
      }
      formatVal={fmtPct}
      isTr={isTr}
      showYearDividers={showYearDividers}
    />
  );

  const balanceSheetCard = (
    <MiniBarChartCard
      key="balancesheet"
      title={isTr ? 'Bilanço (Nakit vs. Borç)' : 'Balance Sheet (Cash vs. Debt)'}
      subNote={
        !hasDebt
          ? isTr
            ? 'Toplam borç bu ihraççı için raporlanmadı (N/A).'
            : 'Debt N/A for this issuer/basis.'
          : undefined
      }
      rows={selected.rows}
      series={[
        { key: 'total_cash', label: isTr ? 'Nakit' : 'Cash', color: '#14b8a6' },
        { key: 'total_debt', label: isTr ? 'Borç' : 'Debt', color: '#f43f5e' },
      ]}
      formatVal={(v) => fmtCompactValue(v, currPrefix)}
      isTr={isTr}
      showYearDividers={showYearDividers}
    />
  );

  const orderedCards = isXi29
    ? [profitabilityCard, revenueCard, cashFlowCard, balanceSheetCard]
    : [revenueCard, cashFlowCard, profitabilityCard, balanceSheetCard];

  return (
    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {isTr ? 'Çok Yıllı Finansal Trendler' : 'Multi-Year Financial Trends'}
            <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
              ({selected.rows.length}{' '}
              {periodType === 'annual'
                ? isTr ? 'Yıllık' : 'Annual'
                : isTr ? 'Dönem' : 'Periods'})
            </span>
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="px-2.5 py-0.5 rounded-full font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
            {basisLabel(selected.accountingBasis, selected.currency, isTr)}
          </span>
          {selected.hasDerived && (
            <span className="px-2 py-0.5 rounded-full font-medium bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
              {isTr ? '* Türetilmiş çeyrek' : '* Derived flow quarter'}
            </span>
          )}
          {selected.hasCumulative && (
            <span className="px-2 py-0.5 rounded-full font-medium bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20">
              {isTr ? 'Kümülatif YTD (TMS 29)' : 'Cumulative YTD (TMS 29)'}
            </span>
          )}
        </div>
      </div>

      {isXi29 && periodType === 'annual' && (
        <div className="rounded-lg bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
          {isTr
            ? 'TMS 29 (Enflasyon Muhasebesi): Yıllar arası nominal TL barları farklı yıl sonu alım gücü bazlarındadır ve reel büyüme için doğrudan karşılaştırılamaz. Öncelikle Faaliyet Marjı % ve ROE % oranlarına odaklanın.'
            : 'TMS 29 (Inflation Accounting): Absolute TRY bars across years reflect different year-end purchasing-power bases and are not directly comparable for real growth. Focus on Operating Margin % and ROE % first.'}
        </div>
      )}

      {selected.hasCumulative && (
        <div className="rounded-lg bg-sky-500/10 border border-sky-500/20 px-3 py-2 text-[11px] text-sky-800 dark:text-sky-200">
          {isTr
            ? 'TMS 29 enflasyon muhasebesi nedeniyle 3M/6M/9M/12M barları kümülatif dönemlerdir; kesikli çizgiler yılları ayırır ve 12M barları mavi çerçeve ile vurgulanır (çeyreklik farklar alınmamıştır).'
            : 'Under TMS 29 inflation accounting, 3M/6M/9M/12M bars show filed cumulative YTD totals (no cross-index subtraction). Dashed lines separate years and 12M bars are outlined in blue.'}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {orderedCards}
      </div>
    </div>
  );
}
