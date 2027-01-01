'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X, CheckCircle2, XCircle, Sparkles, ShieldAlert } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import type { SupportResistanceLevel } from '@/lib/supportResistanceEngine';
import { classifyQuickAnalyzeSummary } from '@/lib/quickAnalyzeSummary';
import type { ChartPriceBar } from './InteractiveCanvasChart';

interface FactorRow {
  symbol: string;
  market: string;
  composite_z?: number;
  compositeZ?: number;
  ret_1m?: number;
  ret1m?: number;
  ret_3m?: number;
  ret3m?: number;
  vol_surge?: number;
  volSurge?: number;
  as_of_date?: string;
}

interface QuickAnalyzeDrawerProps {
  open: boolean;
  onClose: () => void;
  symbol: string;
  currency?: string;
  bars: ChartPriceBar[];
  entryPrice?: number;
  stopLoss?: number;
  targetPrice?: number;
}

function calcEmaLast(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

export default function QuickAnalyzeDrawer({
  open,
  onClose,
  symbol,
  currency = 'TRY',
  bars,
  entryPrice,
  stopLoss,
  targetPrice,
}: QuickAnalyzeDrawerProps) {
  const { language } = useLanguage();
  const isTr = language === 'tr';
  const currSym = currency === 'USD' ? '$' : '₺';

  const [loading, setLoading] = useState(false);
  const [supports, setSupports] = useState<SupportResistanceLevel[]>([]);
  const [resistances, setResistances] = useState<SupportResistanceLevel[]>([]);
  const [factor, setFactor] = useState<FactorRow | null>(null);

  useEffect(() => {
    if (!open || !symbol) return;
    let cancelled = false;
    setLoading(true);

    const cleanSym = symbol.replace(/\.IS$/i, '').trim().toUpperCase();

    Promise.all([
      fetch(`/api/technicals/support-resistance?symbol=${encodeURIComponent(symbol)}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch('/api/quant/factors')
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([srJson, quantJson]) => {
      if (cancelled) return;
      if (srJson && srJson.status === 'success') {
        setSupports(srJson.supports || []);
        setResistances(srJson.resistances || []);
      } else {
        setSupports([]);
        setResistances([]);
      }

      const list: FactorRow[] = Array.isArray(quantJson?.rankings)
        ? quantJson.rankings
        : Array.isArray(quantJson?.factors)
        ? quantJson.factors
        : Array.isArray(quantJson?.rows)
        ? quantJson.rows
        : Array.isArray(quantJson?.data)
        ? quantJson.data
        : [];
      const match = list.find(
        (r) => String(r.symbol || '').replace(/\.IS$/i, '').trim().toUpperCase() === cleanSym
      );
      setFactor(match || null);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [open, symbol]);

  const ruleChecks = useMemo(() => {
    const closes = bars.map((b) => b.close).filter((v) => Number.isFinite(v) && v > 0);
    const vols = bars.map((b) => b.volume || 0).filter((v) => Number.isFinite(v) && v >= 0);
    const lastClose = closes.length > 0 ? closes[closes.length - 1] : null;
    const ema20 = calcEmaLast(closes, 20);
    const ema50 = calcEmaLast(closes, 50);
    const ema200 = calcEmaLast(closes, 200);

    const avgVol20 =
      vols.length >= 20
        ? vols.slice(-21, -1).reduce((a, b) => a + b, 0) / 20
        : null;
    const lastVol = vols.length > 0 ? vols[vols.length - 1] : null;

    const checks: Array<{ label: string; pass: boolean; detail: string }> = [];

    if (ema20 !== null && ema50 !== null) {
      checks.push({
        label: isTr ? 'Kısa vade trend (EMA 20 > EMA 50)' : 'Short-term trend (EMA 20 > EMA 50)',
        pass: ema20 > ema50,
        detail: `${currSym}${ema20.toFixed(2)} vs ${currSym}${ema50.toFixed(2)}`,
      });
    }
    if (lastClose !== null && ema200 !== null) {
      checks.push({
        label: isTr ? 'Uzun vade trend (Fiyat > EMA 200)' : 'Long-term trend (Price > EMA 200)',
        pass: lastClose > ema200,
        detail: `${currSym}${lastClose.toFixed(2)} vs ${currSym}${ema200.toFixed(2)}`,
      });
    }
    if (lastVol !== null && avgVol20 !== null && avgVol20 > 0) {
      const ratio = lastVol / avgVol20;
      checks.push({
        label: isTr ? 'Hacim teyidi (Son ≥ 20g ort.)' : 'Volume confirmation (Last ≥ 20d avg)',
        pass: ratio >= 1.0,
        detail: `${ratio.toFixed(2)}x`,
      });
    }
    if (entryPrice && stopLoss && targetPrice && entryPrice > stopLoss && targetPrice > entryPrice) {
      const rr = (targetPrice - entryPrice) / (entryPrice - stopLoss);
      checks.push({
        label: isTr ? 'Risk/Ödül oranı (R:R ≥ 1.5x)' : 'Risk/Reward ratio (R:R ≥ 1.5x)',
        pass: rr >= 1.5,
        detail: `${rr.toFixed(2)}x`,
      });
    }
    if (supports.length > 0 && lastClose !== null) {
      const s1 = supports[0];
      const distPct = ((lastClose - s1.price) / lastClose) * 100;
      checks.push({
        label: isTr ? 'Destek yakınlığı (S1 ≤ %8 altında)' : 'Near support (S1 within 8%)',
        pass: distPct >= 0 && distPct <= 8,
        detail: `S1 ${currSym}${s1.price.toFixed(2)} (-${Math.abs(distPct).toFixed(1)}%)`,
      });
    }

    const passed = checks.filter((c) => c.pass).length;
    return { checks, passed, total: checks.length };
  }, [bars, entryPrice, stopLoss, targetPrice, supports, isTr, currSym]);

  if (!open) return null;

  const hasPlan = Boolean(entryPrice && stopLoss && targetPrice && entryPrice > stopLoss && targetPrice > entryPrice);
  const rr = hasPlan ? ((targetPrice! - entryPrice!) / (entryPrice! - stopLoss!)) : null;
  const zScore = factor?.compositeZ ?? factor?.composite_z ?? null;
  const marketCode = factor?.market || (symbol.toUpperCase().endsWith('.IS') ? 'BIST' : 'US');
  const summary = classifyQuickAnalyzeSummary({
    zScore: zScore !== null ? Number(zScore) : null,
    passedRules: ruleChecks.passed,
    totalRules: ruleChecks.total,
    market: marketCode,
  });

  return (
    <div className="fixed inset-0 z-70 flex justify-end bg-black/50 backdrop-blur-[1px]" onClick={onClose}>
      <aside
        className="w-full max-w-sm h-full bg-white dark:bg-[#0B1220] border-l border-slate-200 dark:border-[#1E293B] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-[#1E293B] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-blue-500 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {symbol.replace(/\.IS$/i, '')} · {isTr ? 'Hızlı Analiz' : 'Quick Analyze'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isTr ? 'Kurallar, S/R seviyeleri ve Faktör Z-Skoru' : 'Rule checks, S/R levels & Factor Z-Score'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#162238] flex items-center justify-center cursor-pointer"
            aria-label={isTr ? 'Kapat' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* 0. Deterministic 2x2 Observational Summary */}
          {!loading && (
            <div
              className={`rounded-xl p-3 border text-xs ${
                summary.tone === 'positive'
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-800 dark:text-emerald-200'
                  : summary.tone === 'caution'
                  ? 'bg-amber-500/10 border-amber-500/25 text-amber-800 dark:text-amber-200'
                  : 'bg-slate-50 dark:bg-[#11192C] border-slate-200 dark:border-[#1E293B] text-slate-700 dark:text-slate-200'
              }`}
            >
              <div className="font-bold">{isTr ? summary.titleTr : summary.titleEn}</div>
              <p className="text-[11px] opacity-90 mt-0.5">{isTr ? summary.detailTr : summary.detailEn}</p>
            </div>
          )}

          {/* 1. Rule-Check Ratio */}
          <div className="rounded-xl p-3.5 bg-slate-50 dark:bg-[#11192C] border border-slate-200 dark:border-[#1E293B]">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                {isTr ? 'Kural Kontrolü' : 'Rule Checks'}
              </span>
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400">
                {ruleChecks.passed}/{ruleChecks.total}
              </span>
            </div>
            <div className="space-y-2">
              {ruleChecks.checks.map((c) => (
                <div key={c.label} className="flex items-start justify-between gap-2 text-xs">
                  <div className="flex items-start gap-1.5 min-w-0">
                    {c.pass ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                    )}
                    <span className="text-slate-700 dark:text-slate-200">{c.label}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                    {c.detail}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 2. Active Trade Plan (if signal present) */}
          {hasPlan && (
            <div className="rounded-xl p-3.5 bg-slate-50 dark:bg-[#11192C] border border-slate-200 dark:border-[#1E293B] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  {isTr ? 'Aktif İşlem Planı' : 'Active Trade Plan'}
                </span>
                {rr !== null && (
                  <span className="font-mono text-xs font-bold text-purple-600 dark:text-purple-400">
                    R:R {rr.toFixed(2)}x
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono text-center">
                <div className="rounded-lg p-2 bg-emerald-500/10 border border-emerald-500/20">
                  <div className="text-[10px] text-emerald-700 dark:text-emerald-400 uppercase">{isTr ? 'Giriş' : 'Entry'}</div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">{currSym}{entryPrice!.toFixed(2)}</div>
                </div>
                <div className="rounded-lg p-2 bg-rose-500/10 border border-rose-500/20">
                  <div className="text-[10px] text-rose-700 dark:text-rose-400 uppercase">Stop</div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">{currSym}{stopLoss!.toFixed(2)}</div>
                </div>
                <div className="rounded-lg p-2 bg-blue-500/10 border border-blue-500/20">
                  <div className="text-[10px] text-blue-700 dark:text-blue-400 uppercase">{isTr ? 'Hedef' : 'Target'}</div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">{currSym}{targetPrice!.toFixed(2)}</div>
                </div>
              </div>
            </div>
          )}

          {/* 3. Support & Resistance Levels */}
          <div className="rounded-xl p-3.5 bg-slate-50 dark:bg-[#11192C] border border-slate-200 dark:border-[#1E293B] space-y-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-white block">
              {isTr ? 'Destek & Direnç (Geçmiş Pivot)' : 'Support & Resistance (Past Pivots)'}
            </span>
            {loading ? (
              <div className="h-12 rounded-lg bg-slate-200/60 dark:bg-[#162238] animate-pulse" />
            ) : supports.length === 0 && resistances.length === 0 ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isTr ? 'Yeterli pivot geçmişi yok.' : 'No confirmed pivot levels yet.'}
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                <div className="space-y-1">
                  <div className="text-[10px] uppercase text-emerald-600 dark:text-emerald-400 font-semibold">
                    {isTr ? 'Destekler' : 'Supports'}
                  </div>
                  {supports.length > 0 ? (
                    supports.slice(0, 2).map((s) => (
                      <div key={s.label} className="flex justify-between text-[11px] text-slate-700 dark:text-slate-200">
                        <span>{s.label} ({s.touches}×)</span>
                        <span className="font-semibold">{currSym}{s.price.toFixed(2)}</span>
                      </div>
                    ))
                  ) : (
                    <span className="text-[11px] text-slate-400">—</span>
                  )}
                </div>
                <div className="space-y-1">
                  <div className="text-[10px] uppercase text-rose-600 dark:text-rose-400 font-semibold">
                    {isTr ? 'Dirençler' : 'Resistances'}
                  </div>
                  {resistances.length > 0 ? (
                    resistances.slice(0, 2).map((r) => (
                      <div key={r.label} className="flex justify-between text-[11px] text-slate-700 dark:text-slate-200">
                        <span>{r.label} ({r.touches}×)</span>
                        <span className="font-semibold">{currSym}{r.price.toFixed(2)}</span>
                      </div>
                    ))
                  ) : (
                    <span className="text-[11px] text-slate-400">—</span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 4. Per-Market Factor Z-Score */}
          <div className="rounded-xl p-3.5 bg-slate-50 dark:bg-[#11192C] border border-slate-200 dark:border-[#1E293B] space-y-1.5">
            <span className="text-xs font-semibold text-slate-900 dark:text-white block">
              {isTr ? 'Piyasa İçi Faktör Z-Skoru' : 'Per-Market Factor Z-Score'}
            </span>
            {loading ? (
              <div className="h-10 rounded-lg bg-slate-200/60 dark:bg-[#162238] animate-pulse" />
            ) : factor && zScore !== null ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className="text-slate-600 dark:text-slate-300">
                    {factor.market} · Z-Score
                  </span>
                  <span
                    className={`font-bold px-2 py-0.5 rounded-full ${
                      zScore >= 1.5
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : zScore <= -1.5
                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        : 'bg-slate-200 dark:bg-[#162238] text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {zScore >= 0 ? '+' : ''}
                    {Number(zScore).toFixed(2)}σ
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {isTr
                    ? `Diğer ${factor.market === 'BIST' ? 'BIST' : 'ABD'} hisselerine göre göreceli sıralama`
                    : `Relative rank vs. other ${factor.market === 'BIST' ? 'BIST' : 'US'} stocks`}
                </p>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isTr
                  ? 'Minimum geçmiş / likidite eşiği dışında.'
                  : 'Not ranked (below history or liquidity floor).'}
              </p>
            )}
          </div>

          <div className="flex items-start gap-2 text-[10px] text-slate-500 dark:text-slate-400 px-1">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              {isTr
                ? 'Tüm seviyeler ve kontroller geçmiş verilere dayalı referanslardır; yatırım tavsiyesi veya fiyat tahmini değildir.'
                : 'All levels and rule checks are historical reference metrics — not predictions or personalized financial advice.'}
            </span>
          </div>
        </div>
      </aside>
    </div>
  );
}
