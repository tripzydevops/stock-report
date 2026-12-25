'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { calculateExitDate } from '../lib/tradeTiming';
import {
  computeBistFundamentalBadge,
  computeLiquidityBadge,
  computeMedianTurnover20d,
  computeUsFundamentalBadge,
  percentileOf,
  type FundamentalBadge,
  type LiquidityBadge,
} from '../lib/signalQualityBadges';
import { sortTradeSignals } from '../lib/signalSorting';
import {
  Search,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  BarChart2,
  Calculator,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  ChevronLeft,
} from 'lucide-react';
import { supabase, PortfolioItem, OpeningDirectionItem } from '../lib/supabaseClient';
import { useLanguage } from '../context/LanguageContext';
import { TradeSignal } from './TradeCard';
import InteractiveCanvasChart, { ChartPriceBar } from './InteractiveCanvasChart';
import { normalizeSearch } from '../lib/searchNormalize';

interface TradeSignalsWorkspaceProps {
  signals: TradeSignal[];
  portfolio: PortfolioItem[];
  orbItems?: OpeningDirectionItem[];
  usdTryRate: number;
  cashBalanceTRY?: number;
  onSelectTicker: (symbol: string) => void;
  onCalcSize: (signal: TradeSignal) => void;
  onOpenCoPilot: (signal: TradeSignal) => void;
  onTradeHolding: (holding: PortfolioItem) => void;
  onRescan?: () => void;
  isRescanning?: boolean;
  isSimpleMode?: boolean;
}

type FilterChip = 'ALL' | 'TODAY' | 'BIST' | 'US' | 'HIGH_CONVICTION' | 'ORB' | 'OWNED';

function buildPreviewBars(signal: TradeSignal): ChartPriceBar[] {
  const anchor = signal.currentPrice && signal.currentPrice > 0 ? signal.currentPrice : signal.entryPrice;
  const base = anchor > 0 ? anchor : 100;
  const seed = signal.symbol.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const bars: ChartPriceBar[] = [];
  const today = new Date();

  let price = base * 0.92;
  for (let i = 44; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const day = d.getDay();
    if (day === 0) d.setDate(d.getDate() - 2);
    if (day === 6) d.setDate(d.getDate() - 1);

    const wave = Math.sin((45 - i + seed) * 0.35) * 0.016;
    const drift = (base - price) * 0.08;
    const open = price;
    const close = i === 0 ? base : Math.max(0.01, open + drift + open * wave);
    const spread = Math.max(open, close) * 0.014;
    const high = Math.max(open, close) + spread;
    const low = Math.max(0.01, Math.min(open, close) - spread * 0.85);
    const volume = Math.round(450000 + ((seed * (i + 3)) % 600000));

    bars.push({
      time: d.toISOString().slice(0, 10),
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume,
    });
    price = close;
  }

  const seen = new Set<string>();
  return bars.filter((b) => {
    if (seen.has(b.time)) return false;
    seen.add(b.time);
    return true;
  });
}

function ConvictionRing({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const radius = 15;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;
  const strokeColor =
    clamped >= 75 ? '#34D399' : clamped >= 55 ? '#3B82F6' : '#F59E0B';

  return (
    <div className="relative w-10 h-10 flex items-center justify-center shrink-0">
      <svg className="w-10 h-10 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
        <circle
          cx="18"
          cy="18"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          className="text-slate-200 dark:text-[#1E293B]"
        />
        <circle
          cx="18"
          cy="18"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <span className="absolute text-[10px] font-mono num-tabular font-semibold text-slate-900 dark:text-slate-100">
        {clamped}%
      </span>
    </div>
  );
}

export default function TradeSignalsWorkspace({
  signals,
  portfolio,
  orbItems = [],
  cashBalanceTRY,
  onSelectTicker,
  onCalcSize,
  onOpenCoPilot,
  onTradeHolding,
  onRescan,
  isRescanning = false,
  isSimpleMode = false,
}: TradeSignalsWorkspaceProps) {
  const { language } = useLanguage();
  const isTr = language === 'tr';

  const [searchQuery, setSearchQuery] = useState('');
  const [marketFilter, setMarketFilter] = useState<'ALL' | 'BIST' | 'US'>('ALL');
  const [activeToggles, setActiveToggles] = useState<Set<'TODAY' | 'HIGH_CONVICTION' | 'ORB' | 'OWNED'>>(
    () => new Set()
  );
  const [selectedSymbol, setSelectedSymbol] = useState<string>(signals[0]?.symbol || '');
  const [mobileShowDetail, setMobileShowDetail] = useState(false);

  const [chartBars, setChartBars] = useState<ChartPriceBar[]>([]);
  const [isLoadingBars, setIsLoadingBars] = useState(false);
  const [isPreviewSeries, setIsPreviewSeries] = useState(false);
  const [signalBadges, setSignalBadges] = useState<
    Record<string, { liq: LiquidityBadge; fund: FundamentalBadge }>
  >({});

  const [riskPct, setRiskPct] = useState<number>(1.5);
  const [capitalInput, setCapitalInput] = useState<string>(() => {
    if (cashBalanceTRY && cashBalanceTRY >= 10000) {
      return String(Math.round(cashBalanceTRY));
    }
    return '100000';
  });

  const ownedSymbolSet = useMemo(() => {
    const s = new Set<string>();
    portfolio.forEach((p) => {
      if (Number(p.shares) > 0) {
        s.add(p.symbol.replace('.IS', '').trim().toUpperCase());
      }
    });
    return s;
  }, [portfolio]);

  const orbSymbolSet = useMemo(() => {
    const s = new Set<string>();
    orbItems.forEach((o) => {
      s.add(o.symbol.replace('.IS', '').trim().toUpperCase());
    });
    return s;
  }, [orbItems]);

  const filteredSignals = useMemo(() => {
    const q = normalizeSearch(searchQuery.trim());
    const todayIso = new Date().toLocaleDateString('en-CA');
    const filtered = signals.filter((sig) => {
      const cleanSym = sig.symbol.replace('.IS', '').trim().toUpperCase();
      if (q) {
        const hay = normalizeSearch(`${sig.symbol} ${sig.name || ''} ${sig.strategy || ''}`);
        if (!hay.includes(q)) return false;
      }
      if (activeToggles.has('TODAY') && (sig.date || '').slice(0, 10) !== todayIso) return false;
      if (marketFilter === 'BIST' && sig.market !== 'BIST') return false;
      if (marketFilter === 'US' && sig.market !== 'US') return false;
      if (activeToggles.has('HIGH_CONVICTION')) {
        const score = sig.aiConvictionScore ?? sig.confidence ?? 0;
        if (score < 75) return false;
      }
      if (activeToggles.has('ORB') && !orbSymbolSet.has(cleanSym)) return false;
      if (activeToggles.has('OWNED') && !ownedSymbolSet.has(cleanSym)) return false;
      return true;
    });
    return sortTradeSignals(filtered);
  }, [signals, searchQuery, marketFilter, activeToggles, ownedSymbolSet, orbSymbolSet]);

  const selectedSignal = useMemo(() => {
    if (filteredSignals.length === 0) return signals[0] || null;
    const match = filteredSignals.find((s) => s.symbol === selectedSymbol);
    return match || filteredSignals[0];
  }, [filteredSignals, signals, selectedSymbol]);

  useEffect(() => {
    if (selectedSignal && selectedSignal.symbol !== selectedSymbol) {
      setSelectedSymbol(selectedSignal.symbol);
    }
  }, [selectedSignal, selectedSymbol]);

  useEffect(() => {
    if (!signals || signals.length === 0) return;
    let cancelled = false;
    const rawSyms = Array.from(
      new Set(
        signals.flatMap((s) => {
          const clean = s.symbol.replace(/\.IS$/i, '').trim().toUpperCase();
          return s.market === 'BIST' ? [`${clean}.IS`, clean] : [clean];
        })
      )
    ).slice(0, 160);

    (async () => {
      try {
        const sinceDt = new Date();
        sinceDt.setDate(sinceDt.getDate() - 35);
        const sinceIso = sinceDt.toLocaleDateString('en-CA');

        const { data: assetRows } = await supabase
          .from('assets')
          .select('id, symbol, market')
          .in('symbol', rawSyms);
        if (cancelled || !assetRows || assetRows.length === 0) return;

        const assetIds = assetRows.map((a) => a.id);
        const canonSyms = assetRows.map((a) => String(a.symbol || '').toUpperCase());

        const [phRes, usRes, bistRes] = await Promise.all([
          supabase
            .from('price_history')
            .select('asset_id, date, close, volume')
            .in('asset_id', assetIds)
            .gte('date', sinceIso)
            .order('date', { ascending: false })
            .limit(Math.max(400, assetIds.length * 22)),
          supabase
            .from('v_multi_year_fundamentals')
            .select('symbol, fcf_positive_years_5y, fcf_reported_years_5y, pe_median_5y, latest_period_end')
            .in('symbol', canonSyms),
          supabase
            .from('financial_statements')
            .select('symbol, accounting_basis, fiscal_period, period_end, net_income, roe_pct')
            .in('symbol', canonSyms)
            .eq('period_type', 'annual')
            .in('accounting_basis', ['XI_29', 'UFRS'])
            .order('period_end', { ascending: false })
            .limit(Math.max(100, canonSyms.length * 2)),
        ]);

        if (cancelled) return;

        const barsByAsset = new Map<string, Array<{ close: number | null; volume: number | null }>>();
        for (const r of (phRes.data || []) as any[]) {
          const arr = barsByAsset.get(r.asset_id) || [];
          if (arr.length < 20) {
            arr.push({
              close: r.close != null ? Number(r.close) : null,
              volume: r.volume != null ? Number(r.volume) : null,
            });
            barsByAsset.set(r.asset_id, arr);
          }
        }

        const bistTurnovers: number[] = [];
        const usTurnovers: number[] = [];
        for (const a of assetRows) {
          const { medianTurnover } = computeMedianTurnover20d(barsByAsset.get(a.id) || []);
          if (medianTurnover !== null) {
            if (a.market === 'BIST') bistTurnovers.push(medianTurnover);
            else usTurnovers.push(medianTurnover);
          }
        }
        const bistP20 = percentileOf(bistTurnovers, 0.2);
        const usP20 = percentileOf(usTurnovers, 0.2);

        const usBySym = new Map<string, any>();
        for (const u of (usRes.data || []) as any[]) {
          usBySym.set(String(u.symbol || '').toUpperCase(), u);
        }
        const bistBySym = new Map<string, any>();
        for (const b of (bistRes.data || []) as any[]) {
          const k = String(b.symbol || '').toUpperCase();
          if (!bistBySym.has(k)) bistBySym.set(k, b);
        }

        const nextMap: Record<string, { liq: LiquidityBadge; fund: FundamentalBadge }> = {};
        for (const a of assetRows) {
          const symUpper = String(a.symbol || '').toUpperCase();
          const clean = symUpper.replace(/\.IS$/i, '');
          const mkt: 'BIST' | 'US' = a.market === 'BIST' ? 'BIST' : 'US';
          const liq = computeLiquidityBadge(
            barsByAsset.get(a.id) || [],
            mkt,
            mkt === 'BIST' ? bistP20 : usP20
          );
          const fund =
            mkt === 'US'
              ? computeUsFundamentalBadge(usBySym.get(symUpper) || null)
              : computeBistFundamentalBadge(bistBySym.get(symUpper) || null);
          nextMap[symUpper] = { liq, fund };
          nextMap[clean] = { liq, fund };
        }
        setSignalBadges(nextMap);
      } catch {
        // Non-blocking enrichment
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [signals]);

  useEffect(() => {
    if (!selectedSignal) return;
    if (selectedSignal.currency === 'USD' && capitalInput === '100000') {
      setCapitalInput('10000');
    } else if (selectedSignal.currency !== 'USD' && capitalInput === '10000') {
      setCapitalInput(cashBalanceTRY && cashBalanceTRY >= 10000 ? String(Math.round(cashBalanceTRY)) : '100000');
    }
  }, [selectedSignal?.currency]);

  useEffect(() => {
    if (!selectedSignal) {
      setChartBars([]);
      return;
    }

    let cancelled = false;
    setIsLoadingBars(true);
    setIsPreviewSeries(false);

    const cleanSym = selectedSignal.symbol.replace('.IS', '').trim().toUpperCase();
    const isSym = `${cleanSym}.IS`;

    async function fetchHistory() {
      try {
        const { data: assetRecords } = await supabase
          .from('assets')
          .select('id, symbol')
          .or(`symbol.eq.${cleanSym},symbol.eq.${isSym}`)
          .limit(1);

        if (cancelled) return;

        if (assetRecords && assetRecords.length > 0) {
          const { data: priceBars } = await supabase
            .from('price_history')
            .select('date, open, high, low, close, volume')
            .eq('asset_id', assetRecords[0].id)
            .order('date', { ascending: false })
            .limit(90);

          if (cancelled) return;

          if (priceBars && priceBars.length > 5) {
            const mapped: ChartPriceBar[] = [...priceBars]
              .reverse()
              .map((p: any) => {
                const close = Number(p.close);
                const open = p.open !== null && p.open !== undefined ? Number(p.open) : close;
                const high = p.high !== null && p.high !== undefined ? Number(p.high) : Math.max(open, close);
                const low = p.low !== null && p.low !== undefined ? Number(p.low) : Math.min(open, close);
                return {
                  time: String(p.date).slice(0, 10),
                  open,
                  high,
                  low,
                  close,
                  volume: p.volume !== null && p.volume !== undefined ? Number(p.volume) : 0,
                };
              })
              .filter((b) => b.close > 0 && b.time);

            if (mapped.length > 5) {
              setChartBars(mapped);
              setIsPreviewSeries(false);
              setIsLoadingBars(false);
              return;
            }
          }
        }
      } catch {
        // Fall through to deterministic preview series
      }

      if (!cancelled && selectedSignal) {
        setChartBars(buildPreviewBars(selectedSignal));
        setIsPreviewSeries(true);
        setIsLoadingBars(false);
      }
    }

    fetchHistory();

    return () => {
      cancelled = true;
    };
  }, [selectedSignal?.symbol]);

  const cleanSelectedSym = selectedSignal
    ? selectedSignal.symbol.replace('.IS', '').trim().toUpperCase()
    : '';
  const matchedHolding = useMemo(() => {
    if (!cleanSelectedSym) return null;
    return portfolio.find((p) => p.symbol.replace('.IS', '').trim().toUpperCase() === cleanSelectedSym) || null;
  }, [portfolio, cleanSelectedSym]);

  const matchedOrb = useMemo(() => {
    if (!cleanSelectedSym) return null;
    return orbItems.find((o) => o.symbol.replace('.IS', '').trim().toUpperCase() === cleanSelectedSym) || null;
  }, [orbItems, cleanSelectedSym]);

  const getRiskReward = (sig: TradeSignal): number => {
    if (sig.riskReward && sig.riskReward > 0) return sig.riskReward;
    const risk = Math.abs(sig.entryPrice - sig.stopLoss);
    const reward = Math.abs(sig.targetPrice - sig.entryPrice);
    return risk > 0 ? reward / risk : 0;
  };

  if (!signals || signals.length === 0) {
    return null;
  }

  const currSym = selectedSignal?.currency === 'USD' ? '$' : '₺';
  const livePrice = selectedSignal ? (selectedSignal.currentPrice || selectedSignal.entryPrice) : 0;
  const rrRatio = selectedSignal ? getRiskReward(selectedSignal) : 0;
  const convictionScore = selectedSignal ? (selectedSignal.aiConvictionScore ?? selectedSignal.confidence ?? 75) : 75;

  const capital = Math.max(0, Number(capitalInput) || 0);
  const riskAmount = capital * (riskPct / 100);
  const perShareRisk = selectedSignal ? Math.max(0.01, Math.abs(selectedSignal.entryPrice - selectedSignal.stopLoss)) : 1;
  const recommendedShares = selectedSignal ? Math.max(0, Math.floor(riskAmount / perShareRisk)) : 0;

  const stopVal = selectedSignal?.stopLoss || 0;
  const entryVal = selectedSignal?.entryPrice || 0;
  const targetVal = selectedSignal?.targetPrice || 0;
  const rangeSpan = Math.max(0.01, targetVal - stopVal);
  const entryPctPos = Math.max(4, Math.min(92, ((entryVal - stopVal) / rangeSpan) * 100));
  const currentPctPos = Math.max(2, Math.min(98, ((livePrice - stopVal) / rangeSpan) * 100));
  const upsidePct = entryVal > 0 ? ((targetVal - entryVal) / entryVal) * 100 : 0;
  const riskDownsidePct = entryVal > 0 ? ((entryVal - stopVal) / entryVal) * 100 : 0;

  return (
    <div className="space-y-3">
      {/* Mobile-only Queue vs Signal Detail Switcher */}
      {selectedSignal && (
        <div className="lg:hidden flex items-center bg-slate-100 dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-1 rounded-xl gap-1">
          <button
            type="button"
            onClick={() => setMobileShowDetail(false)}
            className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              !mobileShowDetail
                ? 'bg-blue-600 text-white font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isTr ? `Sinyal Listesi (${filteredSignals.length})` : `Signal Queue (${filteredSignals.length})`}
          </button>
          <button
            type="button"
            onClick={() => setMobileShowDetail(true)}
            className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer truncate ${
              mobileShowDetail
                ? 'bg-blue-600 text-white font-semibold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {isTr ? `Detay: ${selectedSignal.symbol}` : `Detail: ${selectedSignal.symbol}`}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT PANE (35%): Filter Chips + Scrollable Signal Queue */}
        <div className={`${mobileShowDetail ? 'hidden lg:block' : 'block'} lg:col-span-4 bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-3.5 space-y-3`}>
        {/* Search + Rescan Row */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" strokeWidth={1.75} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isTr ? 'Sembol veya strateji filtrele...' : 'Filter ticker or strategy...'}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
            />
          </div>
          {onRescan && (
            <button
              type="button"
              onClick={onRescan}
              disabled={isRescanning}
              className="p-1.5 rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              title={isTr ? 'Tarayıcıyı Yenile' : 'Rescan Signals'}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRescanning ? 'animate-spin text-blue-500' : ''}`} />
            </button>
          )}
        </div>

        {/* Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              { id: 'ALL', label: isTr ? 'Tümü' : 'All' },
              { id: 'TODAY', label: isTr ? 'Bugün' : 'Today' },
              { id: 'BIST', label: 'BIST' },
              { id: 'US', label: 'US' },
              { id: 'HIGH_CONVICTION', label: isTr ? 'Yüksek Güven' : 'High Conviction' },
              { id: 'ORB', label: '15m ORB' },
              { id: 'OWNED', label: isTr ? 'Portföy' : 'Owned' },
            ] as { id: FilterChip; label: string }[]
          ).map((chip) => {
            const active =
              chip.id === 'ALL'
                ? marketFilter === 'ALL' && activeToggles.size === 0
                : chip.id === 'BIST' || chip.id === 'US'
                  ? marketFilter === chip.id
                  : activeToggles.has(chip.id);
            const handleChipClick = () => {
              if (chip.id === 'ALL') {
                setMarketFilter('ALL');
                setActiveToggles(new Set());
              } else if (chip.id === 'BIST' || chip.id === 'US') {
                const mkt: 'BIST' | 'US' = chip.id;
                setMarketFilter((prev) => (prev === mkt ? 'ALL' : mkt));
              } else {
                const toggleId = chip.id;
                setActiveToggles((prev) => {
                  const next = new Set(prev);
                  if (next.has(toggleId)) next.delete(toggleId);
                  else next.add(toggleId);
                  return next;
                });
              }
            };
            return (
              <button
                key={chip.id}
                type="button"
                onClick={handleChipClick}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer border ${
                  active
                    ? 'bg-blue-600 text-white border-blue-500 font-semibold'
                    : 'bg-slate-50 dark:bg-[#0A0F1A] text-slate-600 dark:text-slate-400 border-slate-200 dark:border-[#1E293B] hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Signal Cards List */}
        <div className="space-y-2.5 lg:max-h-[670px] lg:overflow-y-auto pr-0.5">
          {filteredSignals.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {isTr ? 'Bu filtreyle eşleşen sinyal bulunamadı.' : 'No signals match the active filter.'}
            </div>
          ) : (
            filteredSignals.map((sig, idx) => {
              const isSelected = selectedSignal?.symbol === sig.symbol;
              const sigClean = sig.symbol.replace('.IS', '').trim().toUpperCase();
              const isOwned = ownedSymbolSet.has(sigClean);
              const sigCurr = sig.currency === 'USD' ? '$' : '₺';
              const sigPrice = sig.currentPrice || sig.entryPrice;
              const sigRR = getRiskReward(sig);
              const sigScore = sig.aiConvictionScore ?? sig.confidence ?? 75;
              const chg = sig.changePercent ?? 0;

              return (
                <div
                  key={`${sig.symbol}-${idx}`}
                  className={`w-full rounded-xl border transition-colors duration-150 p-3.5 ${
                    isSelected
                      ? 'bg-blue-500/8 dark:bg-[#15233E] border-blue-500 ring-1 ring-blue-500/30'
                      : 'bg-slate-50/70 dark:bg-[#0A0F1A]/80 border-slate-200 dark:border-[#1E293B] hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSymbol(sig.symbol);
                      setMobileShowDetail(true);
                    }}
                    className="w-full text-left flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white tracking-tight">
                          {sig.symbol}
                        </span>
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-[#162238] text-slate-600 dark:text-slate-400">
                          {sig.market}
                        </span>
                        {isOwned && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
                            {isTr ? 'Portföy' : 'Held'}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {sig.name}
                      </p>
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-[#162238] text-slate-700 dark:text-slate-300 truncate max-w-[140px]">
                          {sig.strategy}
                        </span>
                        <span className="num-tabular font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-slate-200/70 dark:bg-[#162238] text-slate-700 dark:text-slate-300">
                          R:R {sigRR.toFixed(1)}x
                        </span>
                        {sig.volumeRatio != null && sig.volumeRatio > 0 && (
                          <span
                            title={
                              sig.volumeRatio >= 1.3
                                ? (isTr ? 'Güçlü kurumsal hacim teyidi (≥1.3x)' : 'Strong institutional volume confirmation (≥1.3x)')
                                : sig.volumeRatio < 0.7
                                  ? (isTr ? 'Zayıf / azalan hacim (<0.7x) — dikkatli olun' : 'Low / fading volume (<0.7x) — low conviction')
                                  : (isTr ? '20 günlük ortalamaya göre normal hacim' : 'Normal volume vs 20-day average')
                            }
                            className={`num-tabular font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md border ${
                              sig.volumeRatio >= 1.3
                                ? 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-400 border-emerald-500/30'
                                : sig.volumeRatio < 0.7
                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                                  : 'bg-slate-200/70 dark:bg-[#162238] text-slate-600 dark:text-slate-300 border-transparent'
                            }`}
                          >
                            📊 Vol {sig.volumeRatio.toFixed(1)}x
                          </span>
                        )}
                        {(() => {
                          const badge = signalBadges[sig.symbol.toUpperCase()] || signalBadges[sigClean];
                          if (!badge) return null;
                          return (
                            <>
                              {badge.liq.status === 'thin' && (
                                <span
                                  title={isTr ? badge.liq.tooltipTr : badge.liq.tooltipEn}
                                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30"
                                >
                                  ⚠️ {isTr ? badge.liq.labelTr : badge.liq.labelEn}
                                </span>
                              )}
                              <span
                                title={isTr ? badge.fund.tooltipTr : badge.fund.tooltipEn}
                                className={`text-[10px] font-medium px-1.5 py-0.5 rounded-md border ${
                                  badge.fund.status === 'positive'
                                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                                    : badge.fund.status === 'caution'
                                      ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25'
                                      : 'bg-slate-200/60 dark:bg-[#162238]/80 text-slate-500 dark:text-slate-400 border-transparent'
                                }`}
                              >
                                {isTr ? badge.fund.labelTr : badge.fund.labelEn}
                              </span>
                            </>
                          );
                        })()}
                        {sig.date && (() => {
                          const t = calculateExitDate(sig.date, sig.strategy, false);
                          return (
                            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              📅 {sig.date.slice(0, 10)} → {t.maxExitDate}
                            </span>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-right">
                        <div className="font-mono num-tabular text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {sigCurr}{sigPrice.toFixed(2)}
                        </div>
                        <div
                          className={`font-mono num-tabular text-[11px] font-medium ${
                            chg >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {chg >= 0 ? '▲' : '▼'} {Math.abs(chg).toFixed(2)}%
                        </div>
                      </div>
                      <ConvictionRing score={sigScore} />
                    </div>
                  </button>

                  {(isSelected || idx === 0) && (
                    <div className="lg:hidden mt-2.5 pt-2 border-t border-slate-200/80 dark:border-[#1E293B] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSymbol(sig.symbol);
                          onOpenCoPilot(sig);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-500/15 text-indigo-400 border border-indigo-500/30 hover:bg-indigo-500/25 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" strokeWidth={2} />
                        <span>{isTr ? 'YZ Analiz & Planı' : 'AI Analysis & Plan'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSymbol(sig.symbol);
                          setMobileShowDetail(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-100 dark:bg-[#162238] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#1E293B] cursor-pointer"
                      >
                        <BarChart2 className="w-3 h-3" strokeWidth={1.75} />
                        <span>{isTr ? 'Grafik & Detay' : 'Chart & Detail'}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* RIGHT PANE (65%): Live Candlestick Chart + Stop/Entry/Target Bar + AI Rationale & Position Calculator */}
      {selectedSignal && (
        <div className={`${mobileShowDetail ? 'block' : 'hidden lg:block'} lg:col-span-8 space-y-4`}>
          <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4 space-y-3.5">
            {/* Mobile Signal Detail Top Bar (aligned with sample_mobile_companion Screen 2) */}
            <div className="lg:hidden flex items-center justify-between pb-2.5 border-b border-slate-200 dark:border-[#1E293B]">
              <button
                type="button"
                onClick={() => setMobileShowDetail(false)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" strokeWidth={2} />
                <span>{isTr ? 'Geri' : 'Back'}</span>
              </button>
              <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                {selectedSignal.symbol}
              </span>
              <span className="text-[11px] font-mono text-emerald-400 font-semibold">
                {convictionScore}%
              </span>
            </div>
            {/* Selected Asset Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-white tracking-tight">
                    {selectedSignal.symbol}
                  </h2>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#162238] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1E293B]">
                    {selectedSignal.market} · {selectedSignal.strategy}
                  </span>
                  {matchedOrb && (
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-400">
                      ORB · {matchedOrb.orbStatus}
                    </span>
                  )}
                  {isPreviewSeries && (
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#162238] text-slate-500 dark:text-slate-400">
                      {isTr ? 'Simüle Seri' : 'Preview Series'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {selectedSignal.name}
                </p>
                {selectedSignal.date && (() => {
                  const t = calculateExitDate(selectedSignal.date, selectedSignal.strategy, false);
                  return (
                    <div className="flex items-center gap-2 flex-wrap mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span>
                        📅 {isTr ? 'Sinyal:' : 'Placed:'}{' '}
                        <strong className="text-slate-700 dark:text-slate-200">{selectedSignal.date.slice(0, 10)}</strong>
                      </span>
                      {selectedSignal.volumeRatio != null && selectedSignal.volumeRatio > 0 && (
                        <>
                          <span>·</span>
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold ${
                              selectedSignal.volumeRatio >= 1.3
                                ? 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-400'
                                : selectedSignal.volumeRatio < 0.7
                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                  : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            📊 Vol {selectedSignal.volumeRatio.toFixed(2)}x (
                            {selectedSignal.volumeRatio >= 1.3
                              ? (isTr ? 'Güçlü' : 'Strong')
                              : selectedSignal.volumeRatio < 0.7
                                ? (isTr ? 'Zayıf' : 'Fading')
                                : 'Normal'}
                            )
                          </span>
                        </>
                      )}
                      <span>·</span>
                      <span>
                        ⏳ {isTr ? 'Maks Çıkış:' : 'Max Exit:'}{' '}
                        <strong className="text-slate-700 dark:text-slate-200">{t.maxExitDate}</strong>
                        {typeof t.tradingDaysRemaining === 'number' && (
                          <span className="ml-1 text-indigo-400">
                            ({t.tradingDaysRemaining}d {isTr ? 'kaldı' : 'left'})
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })()}
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right">
                  <div className="font-mono num-tabular text-lg font-semibold text-slate-900 dark:text-white">
                    {currSym}{livePrice.toFixed(2)} <span className="text-xs font-normal text-slate-400">{selectedSignal.currency}</span>
                  </div>
                  <div
                    className={`font-mono num-tabular text-xs font-medium ${
                      (selectedSignal.changePercent ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {(selectedSignal.changePercent ?? 0) >= 0 ? '+' : ''}
                    {(selectedSignal.changePercent ?? 0).toFixed(2)}%
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pl-2 border-l border-slate-200 dark:border-[#1E293B]">
                  <button
                    type="button"
                    onClick={() => onSelectTicker(selectedSignal.symbol)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-[#162238] hover:bg-slate-200 dark:hover:bg-[#1E293B] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#1E293B] transition-colors cursor-pointer"
                  >
                    <BarChart2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>{isTr ? 'Temel & Detay' : 'Fundamentals'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenCoPilot(selectedSignal)}
                    aria-label={isTr ? 'YZ Analiz & Planı' : 'AI Analysis & Plan'}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-500 dark:text-indigo-300 border border-indigo-500/25 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>AI Copilot</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Monafy-Inspired Return-Annotated Horizon Strip + Visual Period Range Bar */}
            {chartBars.length >= 2 && (() => {
              const latestBar = chartBars[chartBars.length - 1];
              const latestClose = latestBar.close;
              const calcRet = (lookback: number) => {
                if (chartBars.length <= lookback) return null;
                const prev = chartBars[chartBars.length - 1 - lookback].close;
                if (!prev || prev <= 0) return null;
                return ((latestClose - prev) / prev) * 100;
              };
              const horizons = [
                { label: '1W', ret: calcRet(5) },
                { label: '1M', ret: calcRet(21) },
                { label: '3M', ret: calcRet(Math.min(63, chartBars.length - 1)) },
              ].filter((h): h is { label: string; ret: number } => h.ret !== null);

              const lows = chartBars.map((b) => b.low);
              const highs = chartBars.map((b) => b.high);
              const periodLow = Math.min(...lows);
              const periodHigh = Math.max(...highs);
              const rangePct =
                periodHigh > periodLow
                  ? Math.max(0, Math.min(100, ((latestClose - periodLow) / (periodHigh - periodLow)) * 100))
                  : 50;

              return (
                <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-slate-50/80 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B]">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {horizons.map((h) => (
                      <span
                        key={h.label}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold border ${
                          h.ret >= 0
                            ? 'bg-emerald-500/10 text-emerald-500 dark:text-emerald-400 border-emerald-500/20'
                            : 'bg-rose-500/10 text-rose-500 dark:text-rose-400 border-rose-500/20'
                        }`}
                      >
                        <span className="text-slate-500 dark:text-slate-400 font-sans font-medium">{h.label}</span>
                        <span>
                          {h.ret >= 0 ? '+' : ''}
                          {h.ret.toFixed(1)}%
                        </span>
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 min-w-[180px] sm:max-w-[240px] flex-1">
                    <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                      {currSym}{periodLow.toFixed(2)}
                    </span>
                    <div className="relative h-1.5 flex-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-rose-500 via-blue-500 to-emerald-400"
                        style={{ width: `${rangePct}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                      {currSym}{periodHigh.toFixed(2)}
                    </span>
                  </div>
                </div>
              );
            })()}

            {/* Live Candlestick Chart */}
            {isLoadingBars ? (
              <div className="h-[340px] rounded-xl bg-[#0A0F1A] border border-[#1E293B] flex items-center justify-center text-xs text-slate-400">
                {isTr ? 'Fiyat grafiği yükleniyor...' : 'Loading price action...'}
              </div>
            ) : (
              <InteractiveCanvasChart
                data={chartBars}
                symbol={selectedSignal.symbol}
                currency={selectedSignal.currency}
                entryPrice={selectedSignal.entryPrice}
                stopLoss={selectedSignal.stopLoss}
                targetPrice={selectedSignal.targetPrice}
                height={340}
              />
            )}

            {/* Visual Stop -> Entry -> Target Range Bar */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-4 flex-wrap">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 mr-1.5">Stop:</span>
                    <span className="font-mono num-tabular font-semibold text-rose-400">
                      {currSym}{stopVal.toFixed(2)} (-{riskDownsidePct.toFixed(1)}%)
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 mr-1.5">
                      {isTr ? 'Giriş:' : 'Entry:'}
                    </span>
                    <span className="font-mono num-tabular font-semibold text-blue-400">
                      {currSym}{entryVal.toFixed(2)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 mr-1.5">
                      {isTr ? 'Hedef:' : 'Target:'}
                    </span>
                    <span className="font-mono num-tabular font-semibold text-emerald-400">
                      {currSym}{targetVal.toFixed(2)} (+{upsidePct.toFixed(1)}%)
                    </span>
                  </div>
                </div>
                <span className="font-mono num-tabular text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-500/12 text-emerald-400">
                  R:R {rrRatio.toFixed(2)}x · {isTr ? 'Güven' : 'Conviction'} {Math.round(convictionScore)}%
                </span>
              </div>

              <div className="relative h-1.5 rounded-full bg-slate-200 dark:bg-[#1E293B] overflow-visible">
                <div
                  className="absolute top-0 bottom-0 left-0 rounded-l-full bg-rose-500/50"
                  style={{ width: `${entryPctPos}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 right-0 rounded-r-full bg-emerald-500/50"
                  style={{ left: `${entryPctPos}%` }}
                />
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-blue-500 border-2 border-white dark:border-[#0A0F1A]"
                  style={{ left: `${entryPctPos}%` }}
                />
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white border-2 border-teal-400 shadow-sm"
                  style={{ left: `${currentPctPos}%` }}
                />
              </div>
            </div>
          </div>

          {/* Bottom 2-Column Strip matching sample */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Card 1: AI Conviction & Technical Rationale */}
            <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4 flex flex-col justify-between space-y-3">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" strokeWidth={1.75} />
                    <span>{isTr ? 'AI Gerekçe & Teknik Onaylar' : 'AI Conviction & Technical Rationale'}</span>
                  </h3>
                  <span className="font-mono num-tabular text-[11px] font-semibold text-emerald-400">
                    {Math.round(convictionScore)}/100
                  </span>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {selectedSignal.rationale}
                </p>

                {selectedSignal.triggerReasons && selectedSignal.triggerReasons.length > 0 && (
                  <ul className="space-y-1.5 pt-1">
                    {selectedSignal.triggerReasons.slice(0, isSimpleMode ? 2 : 3).map((reason, rIdx) => (
                      <li key={rIdx} className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" strokeWidth={2} />
                        <span>{reason}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {selectedSignal.invalidation && (
                <div className="p-2.5 rounded-lg bg-rose-500/8 border border-rose-500/20 flex items-start gap-2 text-[11px] text-rose-400">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2} />
                  <span>{selectedSignal.invalidation}</span>
                </div>
              )}
            </div>

            {/* Card 2: Quick Position Size Calculator (2x2 key-value + bottom CTA matching sample) */}
            <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4 flex flex-col justify-between space-y-3">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Calculator className="w-4 h-4 text-blue-400" strokeWidth={1.75} />
                    <span>{isTr ? 'Hızlı Pozisyon Hesaplayıcı' : 'Quick Position Size Calculator'}</span>
                  </h3>
                  <div className="inline-flex items-center gap-1">
                    {[1, 1.5, 2].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setRiskPct(pct)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono num-tabular font-medium border transition-colors cursor-pointer ${
                          riskPct === pct
                            ? 'bg-blue-600 text-white border-blue-500 font-semibold'
                            : 'bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-[#1E293B]'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                {/* 2x2 Key-Value Grid + Editable Capital */}
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">{isTr ? 'Sermaye' : 'Capital'}</span>
                    <input
                      type="number"
                      value={capitalInput}
                      onChange={(e) => setCapitalInput(e.target.value)}
                      className="w-24 px-2 py-0.5 rounded text-right text-xs font-mono num-tabular bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">{isTr ? 'Hedef Fiyat' : 'Target Price'}</span>
                    <span className="font-mono num-tabular font-semibold text-slate-900 dark:text-white">
                      {currSym}{targetVal.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">{isTr ? 'Giriş Fiyatı' : 'Entry Price'}</span>
                    <span className="font-mono num-tabular font-semibold text-slate-900 dark:text-white">
                      {currSym}{entryVal.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Stop-Loss</span>
                    <span className="font-mono num-tabular font-semibold text-rose-400">
                      {currSym}{stopVal.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-[#1E293B] flex items-center justify-between gap-3">
                <div className="text-xs font-mono num-tabular">
                  <span className="text-slate-500 dark:text-slate-400">Risk </span>
                  <span className="text-emerald-400 font-semibold">{riskPct}%</span>
                  <span className="text-slate-400"> → </span>
                  <span className="text-slate-900 dark:text-white font-semibold">
                    {recommendedShares.toLocaleString()} {isTr ? 'adet' : 'shares'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (matchedHolding) {
                      onTradeHolding(matchedHolding);
                    } else {
                      onCalcSize(selectedSignal);
                    }
                  }}
                  className="py-1.5 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <TrendingUp className="w-3.5 h-3.5" strokeWidth={2} />
                  <span>{matchedHolding ? (isTr ? 'Pozisyon Yönet' : 'Manage') : (isTr ? 'İşlem Planla' : 'Log Trade')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
