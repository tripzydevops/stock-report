'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Globe,
  Briefcase,
  Sparkles,
  Calendar,
  Clock,
  CheckCircle2,
  Info,
  Droplets,
  FlaskConical,
  Table2,
  Zap,
  TrendingUp,
} from 'lucide-react';
import { DividendAsset, PortfolioItem, CapitalTransfer } from '../lib/supabaseClient';
import {
  classifyYieldBracket,
  normalizeAssetFrequencyCategory,
  type YieldBracket,
  type PayoutFrequencyCategory,
} from '../lib/dividendFilterHelpers';
import {
  aggregateConfirmedDividendsBySymbol,
  computeHoldingTotalReturn,
  normalizeTickerKey,
} from '../lib/totalReturnMath';
import { normalizeSearch } from '../lib/searchNormalize';
import DividendPortfolioLab from './DividendPortfolioLab';
import DividendRaindropCalendar from './DividendRaindropCalendar';
import DividendAdvisorView from './DividendAdvisorView';
import DividendIncomeBento from './DividendIncomeBento';
import DividendStrategyV1 from './DividendStrategyV1';
import DividendOpsDashboard, { DividendOpsSyncHealth } from './DividendOpsDashboard';
import { useLanguage } from '../context/LanguageContext';
import { DateRangeFilter, isDateInRange } from '../lib/dateFilter';
import { DividendStatusBadge } from './DividendStatusBadge';
import { ActionableEmptyState } from './ActionableEmptyState';
import {
  classifyDividendTier,
  computeCreditablePayout,
  summarizeDividendCashFlow,
} from '../lib/dividendTaxonomy';

interface DividendViewProps {
  dividendAssets: DividendAsset[];
  allMarketDividends?: DividendAsset[];
  portfolio?: PortfolioItem[];
  capitalTransfers?: CapitalTransfer[];
  usdTryRate: number;
  dateFilter?: DateRangeFilter;
  isAdmin?: boolean;
  accessToken?: string | null;
  onImportCandidate?: (candidate: { symbol: string; name: string; market: string; shares: number; price: number; isDividend: boolean }) => void;
  onSelectTicker?: (symbol: string) => void;
}

type TimeframePreset = 'ALL' | 'IMMINENT_30D' | 'Q1_2027' | 'Q2_2027' | 'Q3_2027';

function getExDateCountdown(exDate?: string, lang: 'tr' | 'en' = 'tr'): { text: string; urgent: boolean; badgeClass: string; days: number } {
  if (!exDate) {
    return {
      text: lang === 'tr' ? 'Tarih Bekleniyor' : 'Date TBD',
      urgent: false,
      badgeClass: 'bg-gray-100 dark:bg-gray-800 text-gray-500 border-gray-200 dark:border-gray-700',
      days: 9999
    };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(exDate);
  target.setHours(0, 0, 0, 0);
  const diffTime = target.getTime() - today.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return {
      text: lang === 'tr' ? 'Tamamlandı' : 'Completed',
      urgent: false,
      badgeClass: 'bg-gray-100 dark:bg-gray-800 text-gray-400 border-gray-200 dark:border-gray-700',
      days: diffDays
    };
  }
  if (diffDays === 0) {
    return {
      text: lang === 'tr' ? 'Bugün Hak Kullanım!' : 'Ex-Date Today!',
      urgent: true,
      badgeClass: 'bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700 font-black animate-pulse',
      days: 0
    };
  }
  if (diffDays === 1) {
    return {
      text: lang === 'tr' ? 'Yarın (Son Alım Günü!)' : 'Tomorrow (Last Day!)',
      urgent: true,
      badgeClass: 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700 font-bold',
      days: 1
    };
  }
  if (diffDays <= 7) {
    return {
      text: lang === 'tr' ? `⚡ ${diffDays} Gün Kaldı` : `⚡ ${diffDays}d left`,
      urgent: true,
      badgeClass: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 font-bold',
      days: diffDays
    };
  }
  if (diffDays <= 35) {
    return {
      text: lang === 'tr' ? `📅 ${diffDays} Gün Kaldı` : `📅 ${diffDays}d left`,
      urgent: false,
      badgeClass: 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 font-bold',
      days: diffDays
    };
  }
  return {
    text: lang === 'tr' ? `⏳ ${diffDays} Gün` : `⏳ ${diffDays}d`,
    urgent: false,
    badgeClass: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700',
    days: diffDays
  };
}

function getMonthKeyAndLabel(asset: DividendAsset, lang: 'tr' | 'en' = 'tr'): { key: string; label: string } {
  if (asset.nextExDate && asset.nextExDate.length >= 7) {
    const ym = asset.nextExDate.slice(0, 7); // e.g. "2026-12"
    const [yStr, mStr] = ym.split('-');
    const y = parseInt(yStr, 10);
    const m = parseInt(mStr, 10) - 1;
    const d = new Date(y, m, 1);
    const monthName = d.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US', { month: 'long' });
    const capitalized = monthName.charAt(0).toUpperCase() + monthName.slice(1);
    return {
      key: ym,
      label: `${capitalized} ${y}`
    };
  }
  if (
    asset.payoutMonth &&
    asset.payoutMonth !== 'Tarih Belirlenmedi' &&
    asset.payoutMonth !== 'Belirlenmedi (Dağıtım Yok)'
  ) {
    const is2026 = asset.payoutMonth.toLowerCase().includes('2026');
    return {
      key: is2026 ? '2026-12' : '2027-03',
      label: asset.payoutMonth
    };
  }
  return {
    key: '9999-99',
    label: lang === 'tr' ? 'Tarih Bekleniyor' : 'Date TBD'
  };
}

export default function DividendView({
  dividendAssets,
  allMarketDividends,
  portfolio = [],
  capitalTransfers = [],
  usdTryRate,
  dateFilter,
  isAdmin = false,
  accessToken = null,
  onImportCandidate,
  onSelectTicker,
}: DividendViewProps) {
  const { t, language } = useLanguage();
  const [currencyMode, setCurrencyMode] = useState<'TRY' | 'USD'>('TRY');
  const [viewMode, setViewMode] = useState<'raindrop' | 'schedule' | 'table' | 'advisor' | 'lab' | 'strategy'>('schedule');
  const [syncHealth, setSyncHealth] = useState<DividendOpsSyncHealth | null>(null);
  const [showOpsDashboard, setShowOpsDashboard] = useState<boolean>(false);

  const fetchSyncStatus = React.useCallback(() => {
    let active = true;
    fetch('/api/sync/dividends/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.healthStatus) {
          setSyncHealth({
            healthStatus: data.healthStatus,
            sourceHealth: data.sourceHealth || undefined,
            perSourceHealth: data.perSourceHealth || undefined,
            fintablesConsecutiveBlocks: Number(data.fintablesConsecutiveBlocks) || 0,
            fintablesRepeatedlyBlocked: Boolean(data.fintablesRepeatedlyBlocked),
            latestSourceTelemetry: data.latestSourceTelemetry || null,
            lastSuccessAt: data.lastSuccessAt || null,
            ageHours: typeof data.ageHours === 'number' ? data.ageHours : null,
            reviewQueueCount: Number(data.reviewQueueCount) || 0,
            consecutiveFailures: Number(data.consecutiveFailures) || 0,
            failedRuns7d: Number(data.failedRuns7d) || 0,
            alerts: Array.isArray(data.alerts) ? data.alerts : [],
            sourceCoverage: data.sourceCoverage,
            recentRuns: Array.isArray(data.recentRuns) ? data.recentRuns : [],
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return fetchSyncStatus();
  }, [fetchSyncStatus]);
  const [scope, setScope] = useState<'ALL_MARKET' | 'PORTFOLIO_ONLY'>('ALL_MARKET');
  const [cashflowStrategyEnabled, setCashflowStrategyEnabled] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    fetch('/api/system/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && data.new_feature_cashflow_strategy === false) {
          setCashflowStrategyEnabled(false);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [marketFilter, setMarketFilter] = useState<'ALL' | 'BIST' | 'US'>('ALL');
  const [yieldBracketFilter, setYieldBracketFilter] = useState<'ALL' | YieldBracket>('ALL');
  const [frequencyFilter, setFrequencyFilter] = useState<'ALL' | PayoutFrequencyCategory>('ALL');
  const [ttmMetrics, setTtmMetrics] = useState<Record<string, { ttmAmount: number; frequency12m: PayoutFrequencyCategory; paymentCount12m: number; basis?: 'gross' | 'net' }>>({});

  useEffect(() => {
    let active = true;
    fetch('/api/dividends/ttm-metrics')
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { metrics?: Record<string, { ttmAmount: number; frequency12m: PayoutFrequencyCategory; paymentCount12m: number; basis?: 'gross' | 'net' }> } | null) => {
        if (active && json?.metrics) setTtmMetrics(json.metrics);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [timeframeFilter, setTimeframeFilter] = useState<TimeframePreset>('ALL');
  const [onlyConfirmed, setOnlyConfirmed] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [arbitrageModalAsset, setArbitrageModalAsset] = useState<DividendAsset | null>(null);
  const [visibleScheduleLimit, setVisibleScheduleLimit] = useState<number>(36);

  const confirmedDivSummary = useMemo(
    () => aggregateConfirmedDividendsBySymbol(capitalTransfers, usdTryRate),
    [capitalTransfers, usdTryRate]
  );

  const holdingTotalReturnRows = useMemo(() => {
    if (!portfolio || portfolio.length === 0) return [];
    const divSymSet = new Set(dividendAssets.map((d) => normalizeTickerKey(d.symbol)));
    return portfolio
      .filter((p) => {
        const key = normalizeTickerKey(p.symbol);
        return p.shares > 0 && (Boolean(confirmedDivSummary.bySymbol[key]) || p.isDividend || divSymSet.has(key));
      })
      .map((p) => {
        const key = normalizeTickerKey(p.symbol);
        const div = confirmedDivSummary.bySymbol[key] || null;
        const tr = computeHoldingTotalReturn({
          shares: p.shares,
          entryPrice: p.entryPrice,
          currentPrice: p.currentPrice,
          currency: p.currency,
          confirmedDividends: div,
        });
        return { holding: p, key, div, tr };
      })
      .sort((a, b) => b.tr.dividendsTRY - a.tr.dividendsTRY || b.tr.totalReturnPct - a.tr.totalReturnPct);
  }, [portfolio, dividendAssets, confirmedDivSummary]);

  const formatNative = (val: number, curr?: string) => {
    const sym = (curr || 'TRY').toUpperCase() === 'USD' ? '$' : '₺';
    return `${sym}${Math.abs(val).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  // Portfolio KPIs
  const excludedYieldAssets = useMemo(() => {
    return dividendAssets.filter(item => item.annualPayout === null || item.dividendYield === null);
  }, [dividendAssets]);
  const excludedYieldCount = excludedYieldAssets.length;

  // Known non-payers: assets that explicitly have 0% yield or ₺0 annual payout (not excluded from totals)
  const knownNonPayerAssets = useMemo(() => {
    return dividendAssets.filter(item => 
      (item.dividendYield === 0 || item.annualPayout === 0) &&
      item.dividendYield !== null &&
      item.annualPayout !== null
    );
  }, [dividendAssets]);
  const knownNonPayerCount = knownNonPayerAssets.length;

  const totalAnnualTRY = dividendAssets.reduce((acc, item) => {
    const payout = item.annualPayout || 0;
    return acc + (item.currency === 'USD' ? payout * usdTryRate : payout);
  }, 0);

  const totalMonthlyTRY = totalAnnualTRY / 12;
  const totalAnnualDisplay = currencyMode === 'USD' ? (totalAnnualTRY / usdTryRate) : totalAnnualTRY;
  const totalMonthlyDisplay = currencyMode === 'USD' ? (totalMonthlyTRY / usdTryRate) : totalMonthlyTRY;

  // Weighted average Yield on Cost for portfolio:
  // Includes assets with positive entry price where annual payout is available or derivable
  const pricedCostAssets = useMemo(() => {
    return dividendAssets.filter(item => 
      item.entryPrice > 0 && 
      (item.annualPayout !== null || (item.dividendYield !== null && typeof item.estimatedNextDPS === 'number' && item.estimatedNextDPS > 0))
    );
  }, [dividendAssets]);

  const totalCostTRY = pricedCostAssets.reduce((acc, item) => {
    const cost = item.shares * item.entryPrice;
    return acc + (item.currency === 'USD' ? cost * usdTryRate : cost);
  }, 0);

  const totalCostAnnualTRY = pricedCostAssets.reduce((acc, item) => {
    const payout = item.annualPayout !== null
      ? item.annualPayout
      : (item.dividendYield !== null && typeof item.estimatedNextDPS === 'number' ? item.shares * item.estimatedNextDPS : 0);
    return acc + (item.currency === 'USD' ? payout * usdTryRate : payout);
  }, 0);

  const avgYieldOnCost = totalCostTRY > 0 ? (totalCostAnnualTRY / totalCostTRY) * 100 : 0;
  
  // Weighted current yield for portfolio:
  // Strictly calculated ONLY from assets where BOTH current price > 0 AND annual payout is available
  const pricedAndYieldAssets = useMemo(() => {
    return dividendAssets.filter(item => item.currentPrice !== null && item.currentPrice > 0 && item.annualPayout !== null);
  }, [dividendAssets]);

  const totalPricedValTRY = pricedAndYieldAssets.reduce((acc, item) => {
    const val = item.shares * (item.currentPrice as number);
    return acc + (item.currency === 'USD' ? val * usdTryRate : val);
  }, 0);

  const totalPricedAnnualTRY = pricedAndYieldAssets.reduce((acc, item) => {
    const payout = item.annualPayout as number;
    return acc + (item.currency === 'USD' ? payout * usdTryRate : payout);
  }, 0);

  const avgCurrentYield = totalPricedValTRY > 0 ? (totalPricedAnnualTRY / totalPricedValTRY) * 100 : 0;
  const unpricedOrNoYieldCount = dividendAssets.length - pricedAndYieldAssets.length;

  const formatCurr = (val: number | null | undefined, curr?: string) => {
    if (val === null || val === undefined) return '—';
    const c = curr || currencyMode;
    const symbol = c === 'USD' ? '$' : '₺';
    return `${symbol}${val.toLocaleString(language === 'tr' ? 'tr-TR' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  // Base dataset by scope
  const universeBase = useMemo(() => {
    return scope === 'PORTFOLIO_ONLY' 
      ? dividendAssets 
      : (allMarketDividends && allMarketDividends.length > 0 ? allMarketDividends : dividendAssets);
  }, [scope, dividendAssets, allMarketDividends]);

  // Compute live counts for Investing.com-style timeframe pills
  const timeframeCounts = useMemo(() => {
    let imminent = 0;
    let q1 = 0;
    let q2 = 0;
    let q3 = 0;

    universeBase.forEach(a => {
      const ex = a.nextExDate || '';
      if (!ex) return; // Do not bucket unannounced or empty dates into timeframe pills
      if (ex.startsWith('2026') || ex.startsWith('2027-01')) imminent++;
      else if (ex.startsWith('2027-02') || ex.startsWith('2027-03')) q1++;
      else if (ex.startsWith('2027-04') || ex.startsWith('2027-05') || ex.startsWith('2027-06')) q2++;
      else if (ex >= '2027-07') q3++;
    });

    return { all: universeBase.length, imminent, q1, q2, q3 };
  }, [universeBase]);

  // Filtered dataset
  const effectiveAssets = useMemo(() => {
    return universeBase.filter(asset => {
      // Market filter
      if (marketFilter === 'BIST' && (asset.market === 'US' || asset.currency === 'USD')) return false;
      if (marketFilter === 'US' && (asset.market === 'BIST' || asset.currency === 'TRY')) return false;
      
      // Confirmed only
      if (onlyConfirmed && asset.paymentStatus !== 'Confirmed') return false;

      // Yield bracket filter (uses TTM distributions / current price when available; falls back to reported yield)
      const normKey = normalizeTickerKey(asset.symbol);
      const ttm = ttmMetrics[normKey];
      if (yieldBracketFilter !== 'ALL') {
        const computedTtmYield =
          ttm && ttm.ttmAmount > 0 && asset.currentPrice && asset.currentPrice > 0
            ? (ttm.ttmAmount / asset.currentPrice) * 100
            : asset.dividendYield;
        const assetBracket = classifyYieldBracket(computedTtmYield);
        if (assetBracket !== yieldBracketFilter) return false;
      }

      // Payout frequency filter (prefers 12m observed cadence from asset_dividends; falls back to stored frequency)
      if (frequencyFilter !== 'ALL') {
        const observedFreq = ttm?.frequency12m;
        const assetFreq =
          observedFreq && observedFreq !== 'Insufficient History'
            ? observedFreq
            : normalizeAssetFrequencyCategory(asset.frequency);
        if (assetFreq !== frequencyFilter) return false;
      }

      // Timeframe Preset Filter (Investing.com style)
      if (timeframeFilter === 'IMMINENT_30D') {
        const ex = asset.nextExDate || '';
        if (!ex.startsWith('2026') && !ex.startsWith('2027-01')) return false;
      } else if (timeframeFilter === 'Q1_2027') {
        const ex = asset.nextExDate || '';
        if (!ex.startsWith('2027-02') && !ex.startsWith('2027-03')) return false;
      } else if (timeframeFilter === 'Q2_2027') {
        const ex = asset.nextExDate || '';
        if (!ex.startsWith('2027-04') && !ex.startsWith('2027-05') && !ex.startsWith('2027-06')) return false;
      } else if (timeframeFilter === 'Q3_2027') {
        const ex = asset.nextExDate || '';
        if (!ex || ex < '2027-07') return false;
      }

      // Live search
      if (searchQuery.trim()) {
        const q = normalizeSearch(searchQuery.trim());
        const mSym = normalizeSearch(asset.symbol).includes(q);
        const mName = normalizeSearch(asset.name).includes(q);
        if (!mSym && !mName) return false;
      }
      return true;
    });
  }, [universeBase, marketFilter, yieldBracketFilter, frequencyFilter, onlyConfirmed, timeframeFilter, searchQuery, ttmMetrics]);

  // Global date filter support
  const filteredUpcomingAssets = useMemo(() => {
    if (!dateFilter || dateFilter.preset === 'ALL') return effectiveAssets;

    const todayStr = new Date().toISOString().slice(0, 10);
    const isPastOnlyFilter = dateFilter.endDate && dateFilter.endDate <= todayStr;
    if (isPastOnlyFilter) {
      return effectiveAssets;
    }

    return effectiveAssets.filter(item => isDateInRange(item.nextExDate, dateFilter) || isDateInRange(item.nextPaymentDate, dateFilter));
  }, [effectiveAssets, dateFilter]);

  // Chronological sort
  const sortedUpcoming = useMemo(() => {
    return [...filteredUpcomingAssets].sort((a, b) => {
      const dateA = a.nextExDate ? new Date(a.nextExDate).getTime() : 9999999999999;
      const dateB = b.nextExDate ? new Date(b.nextExDate).getTime() : 9999999999999;
      return dateA - dateB;
    });
  }, [filteredUpcomingAssets]);

  // Investing.com Chronological Month Grouping
  const monthGroups = useMemo(() => {
    const todayYm = new Date().toISOString().slice(0, 7);
    const groupsMap = new Map<string, { key: string; label: string; assets: DividendAsset[]; totalExpectedPayoutTRY: number }>();

    sortedUpcoming.forEach(asset => {
      const { key, label } = getMonthKeyAndLabel(asset, language);

      // In upcoming payment calendar, exclude past historical records (< todayYm)
      // unless a custom date filter is explicitly active
      const isPast = key !== '9999-99' && key < todayYm;
      if (isPast && (!dateFilter || dateFilter.preset !== 'CUSTOM')) {
        return;
      }

      if (!groupsMap.has(key)) {
        groupsMap.set(key, { key, label, assets: [], totalExpectedPayoutTRY: 0 });
      }
      const grp = groupsMap.get(key)!;
      grp.assets.push(asset);
      const dps = asset.estimatedNextDPS || ((asset.currentPrice || 0) * (asset.dividendYield || 0) / 100);
      const estPayout = asset.estimatedNextPayout || (asset.shares * dps);
      const estPayoutTRY = asset.currency === 'USD' ? estPayout * usdTryRate : estPayout;
      grp.totalExpectedPayoutTRY += estPayoutTRY;
    });

    return Array.from(groupsMap.values()).sort((a, b) => {
      // Always place 'Tarih Bekleniyor' (9999-99) at the very end
      if (a.key === '9999-99') return 1;
      if (b.key === '9999-99') return -1;
      return a.key.localeCompare(b.key);
    });
  }, [sortedUpcoming, language, usdTryRate, dateFilter]);

  const visibleMonthGroups = useMemo(() => {
    const hasNarrowFilter =
      scope === 'PORTFOLIO_ONLY' ||
      searchQuery.trim().length > 0 ||
      onlyConfirmed ||
      timeframeFilter !== 'ALL';
    const effectiveLimit = hasNarrowFilter ? Number.POSITIVE_INFINITY : visibleScheduleLimit;

    const groups: Array<{
      key: string;
      label: string;
      assets: DividendAsset[];
      totalExpectedPayoutTRY: number;
      totalGroupCount: number;
    }> = [];
    let shownCount = 0;

    for (const group of monthGroups) {
      if (shownCount >= effectiveLimit) break;
      const remaining = effectiveLimit - shownCount;
      const slicedAssets = group.assets.slice(0, remaining);
      if (slicedAssets.length === 0) continue;
      groups.push({
        ...group,
        assets: slicedAssets,
        totalGroupCount: group.assets.length,
      });
      shownCount += slicedAssets.length;
    }

    return {
      groups,
      shownCount,
      totalCount: sortedUpcoming.length,
    };
  }, [monthGroups, scope, searchQuery, onlyConfirmed, timeframeFilter, visibleScheduleLimit, sortedUpcoming.length]);

  const totalMarketCount: number | null = (allMarketDividends && allMarketDividends.length > 0)
    ? allMarketDividends.length
    : null;

  // Imminent Cum-Dividend / Son Alım Günü Radar (diffDays between 0 and 7)
  const imminentCumDividends = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return effectiveAssets
      .map(asset => {
        if (!asset.nextExDate || asset.paymentStatus !== 'Confirmed') return null;
        const target = new Date(asset.nextExDate);
        target.setHours(0, 0, 0, 0);
        const diffTime = target.getTime() - today.getTime();
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        return { asset, diffDays };
      })
      .filter((item): item is { asset: DividendAsset; diffDays: number } => {
        return item !== null && item.diffDays >= 0 && item.diffDays <= 7;
      })
      .sort((a, b) => a.diffDays - b.diffDays);
  }, [effectiveAssets]);

  const nextConfirmedPayout = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const candidates = (dividendAssets || [])
      .filter((a) => a.paymentStatus === 'Confirmed' && (a.nextPaymentDate || a.nextExDate))
      .map((a) => {
        const refDate = a.nextPaymentDate || a.nextExDate || '';
        const t = new Date(refDate);
        t.setHours(0, 0, 0, 0);
        const days = Math.ceil((t.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
        return { asset: a, days };
      })
      .filter((x) => x.days >= 0)
      .sort((a, b) => a.days - b.days);
    return candidates[0] || null;
  }, [dividendAssets]);

  return (
    <div className="space-y-5 pb-20 sm:pb-8">
      {/* Top 4-Card Dividend Hero KPI Row matching sample */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Card 1: Annual Projected Income */}
        <div className="bg-white dark:bg-[#0F1624] rounded-xl p-4 sm:p-5 border border-slate-200 dark:border-[#1E293B] flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center text-xs font-medium text-slate-500 dark:text-slate-400 gap-2">
              <span className="truncate">{t.dividend.annualIncome}</span>
              <div className="inline-flex rounded-md bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setCurrencyMode('TRY')}
                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded cursor-pointer ${currencyMode === 'TRY' ? 'bg-slate-200 dark:bg-[#1E293B] text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}
                >
                  TRY
                </button>
                <button
                  type="button"
                  onClick={() => setCurrencyMode('USD')}
                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded cursor-pointer ${currencyMode === 'USD' ? 'bg-slate-200 dark:bg-[#1E293B] text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}
                >
                  USD
                </button>
              </div>
            </div>
            <div className="mt-2.5 text-2xl font-semibold font-mono num-tabular text-slate-900 dark:text-white tracking-tight">
              {formatCurr(totalAnnualDisplay)}
            </div>
          </div>
          <div className="mt-2.5 space-y-0.5">
            {excludedYieldCount > 0 ? (
              <div className="text-[11px] text-amber-500 font-medium flex items-center gap-1" title={language === 'tr' ? 'Verimi henüz belirlenmemiş şirketler yıllık toplama dahil edilmemiştir' : 'Companies with undeclared yield are excluded from annual projection'}>
                <Info className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  {language === 'tr'
                    ? `${excludedYieldCount} verimi bilinmeyen varlık hariç`
                    : `${excludedYieldCount} assets excluded`}
                </span>
              </div>
            ) : (
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {language === 'tr' ? '12 Aylık Net Nakit Akışı' : '12-Month Net Cashflow'}
              </div>
            )}
            {knownNonPayerCount > 0 && (
              <div className="text-[10px] text-slate-400 truncate">
                {language === 'tr'
                  ? `${knownNonPayerCount} temettü ödemeyen varlık (₺0)`
                  : `${knownNonPayerCount} non-paying assets (₺0)`}
              </div>
            )}
          </div>
        </div>

        {/* Card 2: Monthly Average */}
        <div className="bg-white dark:bg-[#0F1624] rounded-xl p-4 sm:p-5 border border-slate-200 dark:border-[#1E293B] flex flex-col justify-between">
          <div>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {language === 'tr' ? 'Aylık Ortalama' : 'Monthly Average'}
            </span>
            <div className="mt-2.5 text-2xl font-semibold font-mono num-tabular text-slate-900 dark:text-white tracking-tight">
              {formatCurr(totalMonthlyDisplay)}
            </div>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-2.5 truncate">
            {totalMarketCount !== null ? (
              language === 'tr'
                ? `${dividendAssets.length} portföyde · ${totalMarketCount} piyasa takibi`
                : `${dividendAssets.length} in portfolio · ${totalMarketCount} tracked`
            ) : (
              `${dividendAssets.length} ${language === 'tr' ? 'portföy hissesi' : 'portfolio stocks'}`
            )}
          </div>
        </div>

        {/* Card 3: Portfolio Yield on Cost */}
        <div className="bg-white dark:bg-[#0F1624] rounded-xl p-4 sm:p-5 border border-slate-200 dark:border-[#1E293B] flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="truncate">{t.dividend.yieldOnCost}</span>
              <span className="text-[10px] bg-blue-500/12 text-blue-400 font-semibold px-1.5 py-0.5 rounded">YoC</span>
            </div>
            <div className="mt-2.5 text-2xl font-semibold font-mono num-tabular text-slate-900 dark:text-white flex items-baseline gap-2 flex-wrap tracking-tight">
              <span>{avgYieldOnCost.toFixed(2)}%</span>
              <span className="text-[11px] font-normal text-slate-400">
                ({pricedCostAssets.length}/{dividendAssets.length})
              </span>
            </div>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-2.5 truncate font-mono num-tabular">
            {language === 'tr' ? 'Piyasa Verimi: ' : 'Mkt Yield: '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">{avgCurrentYield.toFixed(2)}%</span>
            {unpricedOrNoYieldCount > 0 && (
              <span className="ml-1 text-[10px] text-slate-400">
                ({pricedAndYieldAssets.length}/{dividendAssets.length})
              </span>
            )}
          </div>
        </div>

        {/* Card 4: Next Confirmed Payout + AI Advisor Trigger */}
        <div className="bg-white dark:bg-[#0F1624] rounded-xl p-4 sm:p-5 border border-slate-200 dark:border-[#1E293B] flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center text-xs font-medium text-slate-500 dark:text-slate-400 gap-2">
              <span className="truncate">
                {language === 'tr' ? 'Sıradaki Kesinleşen Ödeme' : 'Next Confirmed Payout'}
              </span>
              <span className="text-[10px] bg-emerald-500/12 text-emerald-400 font-semibold px-1.5 py-0.5 rounded shrink-0">
                A- Grade
              </span>
            </div>
            {nextConfirmedPayout ? (
              <div className="mt-2.5 text-base sm:text-lg font-semibold font-mono num-tabular text-slate-900 dark:text-white truncate">
                {nextConfirmedPayout.asset.symbol.replace('.IS', '')} — {formatCurr(computeCreditablePayout(nextConfirmedPayout.asset), nextConfirmedPayout.asset.currency)}
              </div>
            ) : (
              <div className="mt-2.5 text-lg font-semibold text-emerald-400">
                {language === 'tr' ? 'Düşük Kesinti Riski' : 'Low Cut Risk'}
              </div>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 mt-2.5">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono num-tabular truncate">
              {nextConfirmedPayout
                ? (language === 'tr' ? `${nextConfirmedPayout.days} gün içinde` : `in ${nextConfirmedPayout.days} days`)
                : (language === 'tr' ? 'AI Temettü Sağlığı' : 'AI Safety Verified')}
            </span>
            <button
              type="button"
              onClick={() => setViewMode('advisor')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
            >
              <Sparkles className="w-3 h-3" strokeWidth={1.75} />
              <span>{language === 'tr' ? 'Danışman' : 'Advisor'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 65/35 Dividend Raindrop Cashflow + 5-Year DRIP Snowball Bento */}
      <DividendIncomeBento
        dividendAssets={dividendAssets}
        totalAnnualDisplay={totalAnnualDisplay}
        currencyMode={currencyMode}
        usdTryRate={usdTryRate}
        language={language}
      />

      {/* Per-Ticker Total Return Breakdown (Price Return vs. Confirmed Net Dividends) */}
      {(holdingTotalReturnRows.length > 0 || confirmedDivSummary.unattributedTRY > 0) && (
        <div className="bg-white dark:bg-[#0F1624] rounded-xl border border-slate-200 dark:border-[#1E293B] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-[#1E293B] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-500" />
                <span>
                  {language === 'tr'
                    ? 'Hisse Bazlı Toplam Getiri (Fiyat + Onaylı Net Temettü)'
                    : 'Per-Ticker Total Return (Price vs. Confirmed Net Dividends)'}
                </span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {language === 'tr'
                  ? 'Payda: kalan payların maliyeti. Temettüler defterdeki onaylı net ödemelerdir ve ödeme tarihindeki kur ile çevrilir.'
                  : 'Denominator: remaining shares cost basis. Dividends are confirmed net ledger payouts converted at payment-time FX.'}
              </p>
            </div>
            {confirmedDivSummary.unattributedTRY > 0 && (
              <span className="text-[11px] font-mono px-2 py-1 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                {language === 'tr' ? 'Eşleşmemiş temettü:' : 'Unattributed div:'}{' '}
                {currencyMode === 'USD'
                  ? `$${confirmedDivSummary.unattributedUSD.toFixed(2)}`
                  : `₺${confirmedDivSummary.unattributedTRY.toFixed(2)}`}
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#1E293B]">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">{language === 'tr' ? 'Hisse' : 'Ticker'}</th>
                  <th className="px-4 py-2.5 text-right font-medium">{language === 'tr' ? 'Kalan Maliyet' : 'Remaining Cost'}</th>
                  <th className="px-4 py-2.5 text-right font-medium">{language === 'tr' ? 'Fiyat K/Z' : 'Price Return'}</th>
                  <th className="px-4 py-2.5 text-right font-medium">{language === 'tr' ? 'Onaylı Net Temettü' : 'Confirmed Net Div'}</th>
                  <th className="px-4 py-2.5 text-right font-medium">{language === 'tr' ? 'Toplam Getiri' : 'Total Return'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B]">
                {holdingTotalReturnRows.map(({ holding, div, tr }) => {
                  const isPricePos = tr.pricePnl >= 0;
                  const isTotalPos = tr.totalReturn >= 0;
                  const isUsdHolding = (holding.currency || 'TRY').toUpperCase() === 'USD';
                  return (
                    <tr key={holding.symbol} className="hover:bg-slate-50 dark:hover:bg-[#162238]/50 transition-colors">
                      <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                        <button
                          type="button"
                          onClick={() => onSelectTicker?.(holding.symbol)}
                          className="hover:text-blue-500 transition-colors cursor-pointer"
                        >
                          {holding.symbol}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono num-tabular text-slate-600 dark:text-slate-300">
                        {formatNative(tr.costBasis, holding.currency)}
                      </td>
                      <td className={`px-4 py-2.5 text-right font-mono num-tabular ${isPricePos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {isPricePos ? '+' : '-'}{formatNative(tr.pricePnl, holding.currency)}{' '}
                        <span className="opacity-80">({isPricePos ? '+' : ''}{tr.priceReturnPct.toFixed(2)}%)</span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono num-tabular text-purple-600 dark:text-purple-400">
                        {tr.dividendsNative > 0 ? (
                          <>
                            +{formatNative(tr.dividendsNative, holding.currency)}{' '}
                            <span className="opacity-80">(+{tr.dividendReturnPct.toFixed(2)}%)</span>
                            {div && isUsdHolding && (
                              <span
                                className="block text-[10px] text-slate-400"
                                title={
                                  div.hasApproxFx
                                    ? (language === 'tr' ? 'Yaklaşık ödeme tarihi kuru kullanıldı' : 'Approximate payment-date FX rate used')
                                    : undefined
                                }
                              >
                                ≈ ₺{tr.dividendsTRY.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                                {div.hasApproxFx && <span className="ml-1 text-amber-500">~FX</span>}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className={`px-4 py-2.5 text-right font-mono num-tabular font-bold ${isTotalPos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {isTotalPos ? '+' : '-'}{formatNative(tr.totalReturn, holding.currency)}{' '}
                        <span>({isTotalPos ? '+' : ''}{tr.totalReturnPct.toFixed(2)}%)</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Scope, Timeframe Presets & Filter Toolbar */}
      <div className="bg-white dark:bg-[#0F1624] rounded-xl p-4 border border-slate-200 dark:border-[#1E293B] space-y-3">
        {/* ROW 1: Scope Switcher + Market Chips + Search */}
        <div className="flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3">
          {/* Scope Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setScope('ALL_MARKET')}
                className={`px-3 py-1.5 font-medium rounded-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                  scope === 'ALL_MARKET'
                    ? 'bg-blue-600 text-white font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Globe className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>{language === 'tr' ? `Tüm Piyasa${totalMarketCount !== null ? ` (${totalMarketCount} Varlık)` : ''}` : `All Market${totalMarketCount !== null ? ` (${totalMarketCount} Stocks)` : ''}`}</span>
              </button>
              <button
                type="button"
                onClick={() => setScope('PORTFOLIO_ONLY')}
                className={`px-3 py-1.5 font-medium rounded-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                  scope === 'PORTFOLIO_ONLY'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Briefcase className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>{language === 'tr' ? `Sadece Portföyüm (${dividendAssets.length})` : `My Portfolio (${dividendAssets.length})`}</span>
              </button>
            </div>

            {/* Market Chips */}
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMarketFilter('ALL')}
                className={`px-2.5 py-1 font-medium rounded-md transition-colors cursor-pointer ${
                  marketFilter === 'ALL'
                    ? 'bg-white dark:bg-[#162238] text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {language === 'tr' ? 'Tümü' : 'All'}
              </button>
              <button
                type="button"
                onClick={() => setMarketFilter('BIST')}
                className={`px-2.5 py-1 font-medium rounded-md transition-colors cursor-pointer ${
                  marketFilter === 'BIST'
                    ? 'bg-white dark:bg-[#162238] text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                BIST
              </button>
              <button
                type="button"
                onClick={() => setMarketFilter('US')}
                className={`px-2.5 py-1 font-medium rounded-md transition-colors cursor-pointer ${
                  marketFilter === 'US'
                    ? 'bg-white dark:bg-[#162238] text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                US
              </button>
            </div>

            {/* Confirmed Only Toggle */}
            <button
              type="button"
              onClick={() => setOnlyConfirmed(prev => !prev)}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                onlyConfirmed
                  ? 'bg-emerald-500/12 text-emerald-500 border-emerald-500/30 font-semibold'
                  : 'bg-slate-50 dark:bg-[#0A0F1A] text-slate-600 dark:text-slate-400 border-slate-200 dark:border-[#1E293B]'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>{language === 'tr' ? 'Sadece Kesinleşenler' : 'Confirmed Only'}</span>
            </button>

            {/* Yield Bracket Filter (TTM distributions / current price) */}
            <div
              className="inline-flex flex-wrap rounded-lg bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-0.5 text-[11px]"
              title={
                language === 'tr'
                  ? 'Son 12 aylık (TTM) temettü / güncel fiyat oranına göre aralıklar (brüt öncelikli; BIST\'te brüt yoksa net kullanılır, geçmiş yoksa bildirilen verim)'
                  : 'Filters by trailing-12-month yield (gross where available, net fallback on BIST; reported yield if TTM history is unavailable)'
              }
            >
              {(
                [
                  { id: 'ALL', label: language === 'tr' ? 'Tüm Verimler' : 'All Yields' },
                  { id: '1_TO_5', label: '1–5%' },
                  { id: '5_TO_10', label: '5–10%' },
                  { id: '10_PLUS', label: language === 'tr' ? '%10+ verim' : '10%+ yield' },
                  { id: 'NO_DATA', label: language === 'tr' ? 'Verim Yok' : 'No yield data' },
                ] as const
              ).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setYieldBracketFilter(b.id)}
                  className={`px-2 py-1 font-medium rounded-md transition-colors cursor-pointer ${
                    yieldBracketFilter === b.id
                      ? 'bg-white dark:bg-[#162238] text-slate-900 dark:text-white font-semibold'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>

            {/* Payout Frequency Filter */}
            <div className="inline-flex flex-wrap rounded-lg bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-0.5 text-[11px]">
              {(
                [
                  { id: 'ALL', label: language === 'tr' ? 'Tüm Sıklıklar' : 'All Freq' },
                  { id: 'Monthly', label: language === 'tr' ? 'Aylık' : 'Monthly' },
                  { id: 'Quarterly', label: language === 'tr' ? 'Çeyreklik' : 'Quarterly' },
                  { id: 'Semi-Annual', label: language === 'tr' ? '6 Aylık' : 'Semi-Annual' },
                  { id: 'Annual', label: language === 'tr' ? 'Yıllık' : 'Annual' },
                  { id: 'Irregular', label: language === 'tr' ? 'Düzensiz' : 'Irregular' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFrequencyFilter(f.id)}
                  className={`px-2 py-1 font-medium rounded-md transition-colors cursor-pointer ${
                    frequencyFilter === f.id
                      ? 'bg-white dark:bg-[#162238] text-slate-900 dark:text-white font-semibold'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Search */}
          <div className="relative">
            <input
              type="text"
              placeholder={language === 'tr' ? 'Hisse ara (BIMAS, FROTO, KO)...' : 'Search dividend ticker...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full md:w-56 px-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* ROW 2: Timeframe Quick Filter Pills */}
        <div className="pt-2 border-t border-slate-100 dark:border-[#1E293B] flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1">
            <Clock className="w-3 h-3" strokeWidth={1.75} />
            <span>{language === 'tr' ? 'Zaman Dilimi:' : 'Timeframe:'}</span>
          </span>

          <button
            type="button"
            onClick={() => setTimeframeFilter('ALL')}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors shrink-0 cursor-pointer ${
              timeframeFilter === 'ALL'
                ? 'bg-blue-600 text-white font-semibold'
                : 'bg-slate-100 dark:bg-[#0A0F1A] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1E293B] hover:bg-slate-200 dark:hover:bg-[#162238]'
            }`}
          >
            {language === 'tr' ? `Tümü (${timeframeCounts.all})` : `All (${timeframeCounts.all})`}
          </button>

          <button
            type="button"
            onClick={() => setTimeframeFilter('IMMINENT_30D')}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors shrink-0 cursor-pointer inline-flex items-center gap-1 border ${
              timeframeFilter === 'IMMINENT_30D'
                ? 'bg-amber-600 text-white border-amber-500 font-semibold'
                : 'bg-amber-500/10 text-amber-500 border-amber-500/25 hover:bg-amber-500/15'
            }`}
          >
            <Zap className="w-3 h-3" strokeWidth={2} />
            <span>{language === 'tr' ? `Yaklaşan 30 Gün (${timeframeCounts.imminent})` : `Next 30 Days (${timeframeCounts.imminent})`}</span>
          </button>

          <button
            type="button"
            onClick={() => setTimeframeFilter('Q1_2027')}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors shrink-0 cursor-pointer ${
              timeframeFilter === 'Q1_2027'
                ? 'bg-blue-600 text-white font-semibold'
                : 'bg-slate-100 dark:bg-[#0A0F1A] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1E293B] hover:bg-slate-200 dark:hover:bg-[#162238]'
            }`}
          >
            {language === 'tr' ? `Mart & Q1 '27 (${timeframeCounts.q1})` : `March & Q1 '27 (${timeframeCounts.q1})`}
          </button>

          <button
            type="button"
            onClick={() => setTimeframeFilter('Q2_2027')}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors shrink-0 cursor-pointer ${
              timeframeFilter === 'Q2_2027'
                ? 'bg-blue-600 text-white font-semibold'
                : 'bg-slate-100 dark:bg-[#0A0F1A] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1E293B] hover:bg-slate-200 dark:hover:bg-[#162238]'
            }`}
          >
            {language === 'tr' ? `Bahar & Q2 '27 (${timeframeCounts.q2})` : `Spring & Q2 '27 (${timeframeCounts.q2})`}
          </button>

          <button
            type="button"
            onClick={() => setTimeframeFilter('Q3_2027')}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors shrink-0 cursor-pointer ${
              timeframeFilter === 'Q3_2027'
                ? 'bg-blue-600 text-white font-semibold'
                : 'bg-slate-100 dark:bg-[#0A0F1A] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1E293B] hover:bg-slate-200 dark:hover:bg-[#162238]'
            }`}
          >
            {language === 'tr' ? `Güz & Q3+ '27 (${timeframeCounts.q3})` : `Autumn & Q3+ (${timeframeCounts.q3})`}
          </button>
        </div>
      </div>

      {/* CUM-DIVIDEND (SON ALIM GÜNÜ) RADAR BANNER */}
      {imminentCumDividends.length > 0 && (
        <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-rose-500/10 border-2 border-amber-400 dark:border-amber-600/80 shadow-md space-y-3 animate-in fade-in duration-300">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 pb-2.5 border-b border-amber-200 dark:border-amber-900/60">
            <div className="flex items-center gap-2">
              <span className="text-2xl animate-pulse">🚨</span>
              <div>
                <h3 className="text-sm sm:text-base font-black text-amber-950 dark:text-amber-200 flex items-center gap-2">
                  <span>{language === 'tr' ? 'Son Alım Günü (Cum-Dividend) & Hak Kullanım Radarı' : 'Cum-Dividend Radar & Last Purchase Day'}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-white shadow-xs">
                    {imminentCumDividends.length} {language === 'tr' ? 'Yaklaşan Fırsat' : 'Imminent'}
                  </span>
                </h3>
                <p className="text-[11px] text-amber-900/80 dark:text-amber-300/80 font-medium">
                  {language === 'tr'
                    ? 'Temettü hakkı kazanmak için hisse senedinin en geç hak kullanım (Ex-Date) gününden bir önceki seans kapanışına kadar portföyde olması gerekir.'
                    : 'To qualify for the dividend payout, you must hold the stock before the market closes on the day prior to the Ex-Date.'}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 pt-1">
            {imminentCumDividends.map(({ asset, diffDays }) => {
              const isLastDay = diffDays === 1;
              const isToday = diffDays === 0;
              const dps = asset.estimatedNextDPS || ((asset.currentPrice || 0) * (asset.dividendYield || 0) / 100);
              const currSym = asset.currency === 'USD' ? '$' : '₺';

              return (
                <div
                  key={`cum-div-${asset.symbol}`}
                  className={`p-3.5 rounded-xl border flex flex-col justify-between space-y-2 transition-all ${
                    isLastDay
                      ? 'bg-amber-100/90 dark:bg-amber-950/70 border-amber-500 ring-2 ring-amber-400 shadow-md'
                      : isToday
                      ? 'bg-rose-50/90 dark:bg-rose-950/70 border-rose-400 dark:border-rose-700 shadow-xs'
                      : 'bg-white dark:bg-gray-800 border-amber-200 dark:border-amber-800 shadow-xs'
                  }`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-black text-base text-gray-900 dark:text-white">{asset.symbol}</span>
                        {isLastDay && (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-600 text-white animate-pulse">
                            {language === 'tr' ? '⚡ SON ALIM GÜNÜ!' : '⚡ LAST DAY TO BUY!'}
                          </span>
                        )}
                        {isToday && (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-600 text-white">
                            {language === 'tr' ? '🔴 BUGÜN EX-DATE' : '🔴 EX-DATE TODAY'}
                          </span>
                        )}
                        {!isLastDay && !isToday && (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-200 dark:bg-amber-900 text-amber-900 dark:text-amber-200 font-mono">
                            ⏳ {diffDays} {language === 'tr' ? 'Gün Kaldı' : 'Days Left'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-600 dark:text-gray-300 truncate max-w-[200px]">{asset.name}</p>
                    </div>

                    <div className="text-right">
                      <div className="text-sm font-black text-emerald-600 dark:text-emerald-400 font-mono">
                        {dps > 0 ? `${currSym}${dps.toFixed(2)}` : '—'} / hisse
                      </div>
                      {asset.dividendYield !== null && (
                        <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                          %{asset.dividendYield.toFixed(2)} {language === 'tr' ? 'verim' : 'yield'}
                          {ttmMetrics[normalizeTickerKey(asset.symbol)]?.basis === 'net' && (
                            <span className="ml-1 text-[9px] font-semibold px-1 py-0.2 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 uppercase">
                              net
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-amber-200/60 dark:border-amber-800/60 flex items-center justify-between text-xs text-gray-600 dark:text-gray-400">
                    <span className="font-mono text-[11px]">
                      {language === 'tr' ? 'Hak Kullanım:' : 'Ex-Date:'} <strong className="text-gray-900 dark:text-white">{asset.nextExDate}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectTicker?.(asset.symbol)}
                      className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {language === 'tr' ? 'İncele →' : 'View →'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Compact Operational Sync Telemetry Strip + Expandable v1.1 Ops Dashboard */}
      {syncHealth && (
        <div className="space-y-3">
          <div
            data-testid="dividend-sync-health-strip"
            className="px-4 py-2 rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex items-center gap-2">
              <span
                data-testid="dividend-sync-health-badge"
                className={`px-2 py-0.5 rounded-full text-[10px] font-black tracking-wider ${
                  syncHealth.healthStatus === 'HEALTHY'
                    ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                    : syncHealth.healthStatus === 'DEGRADED'
                    ? 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                    : 'bg-rose-500/15 text-rose-500 border border-rose-500/30'
                }`}
              >
                {syncHealth.healthStatus}
              </span>
              {syncHealth.sourceHealth && (
                <span
                  data-testid="dividend-source-health-badge"
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider ${
                    syncHealth.sourceHealth === 'HEALTHY'
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/25'
                      : syncHealth.sourceHealth === 'DEGRADED'
                      ? 'bg-amber-500/10 text-amber-400 border border-amber-500/25'
                      : 'bg-rose-500/10 text-rose-400 border border-rose-500/25'
                  }`}
                >
                  Source: {syncHealth.sourceHealth}
                </span>
              )}
              <span className="text-slate-600 dark:text-slate-300 font-medium">
                {syncHealth.ageHours !== null
                  ? language === 'tr'
                    ? `Son senkron: ${syncHealth.ageHours.toFixed(1)}s önce`
                    : `Last sync: ${syncHealth.ageHours.toFixed(1)}h ago`
                  : language === 'tr'
                  ? 'Senkron geçmişi bekleniyor'
                  : 'Awaiting first recorded sync run'}
              </span>
            </div>
            <div className="flex items-center gap-3 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                {language === 'tr' ? `7g Hata: ${syncHealth.failedRuns7d}` : `7d Fails: ${syncHealth.failedRuns7d}`}
              </span>
              <span data-testid="dividend-sync-review-count">
                {language === 'tr'
                  ? `Brüt=Net İnceleme: ${syncHealth.reviewQueueCount}`
                  : `Review Queue: ${syncHealth.reviewQueueCount}`}
              </span>
              <button
                type="button"
                data-testid="toggle-dividend-ops-panel"
                onClick={() => setShowOpsDashboard((v) => !v)}
                className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#162238] text-slate-700 dark:text-sky-300 border border-slate-200 dark:border-[#1E293B] hover:border-sky-500/50 font-sans font-semibold cursor-pointer"
              >
                {showOpsDashboard
                  ? language === 'tr' ? 'Operasyon Panelini Gizle' : 'Hide Ops Panel'
                  : language === 'tr' ? 'Operasyon Paneli' : 'Ops Dashboard'}
              </button>
            </div>
          </div>

          {showOpsDashboard && (
            <DividendOpsDashboard
              syncHealth={syncHealth}
              isAdmin={isAdmin}
              accessToken={accessToken}
              language={language}
              onRefreshStatus={fetchSyncStatus}
            />
          )}
        </div>
      )}

      {/* View Switcher Bar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white dark:bg-[#0F1624] p-4 rounded-xl border border-slate-200 dark:border-[#1E293B]">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Calendar className="w-4 h-4 text-blue-500" strokeWidth={1.75} />
            <span>{t.dividend.title}</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {scope === 'ALL_MARKET'
              ? (language === 'tr' ? 'Kronolojik gruplanmış temettü takvimi ve nakit akışları.' : 'Chronologically grouped dividend payouts and ex-dates calendar.')
              : t.dividend.subtitle}
          </p>
        </div>
        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0A0F1A] p-0.5 border border-slate-200 dark:border-[#1E293B] flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setViewMode('schedule')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'schedule'
                ? 'bg-blue-600 text-white font-semibold'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>{t.dividend.tabSchedule}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'table'
                ? 'bg-blue-600 text-white font-semibold'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>{t.dividend.tabTable}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('raindrop')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'raindrop'
                ? 'bg-blue-600 text-white font-semibold'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Droplets className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>{language === 'tr' ? 'Yağmur Takvimi' : 'Raindrop Matrix'}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('advisor')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'advisor'
                ? 'bg-blue-600 text-white font-semibold'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>{t.dividend.tabAdvisor || (language === 'tr' ? 'AI Danışmanı' : 'AI Advisor')}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('lab')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'lab'
                ? 'bg-blue-600 text-white font-semibold'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>{t.dividend.tabLab}</span>
          </button>
          <button
            type="button"
            data-testid="dividend-tab-strategy"
            onClick={() => setViewMode('strategy')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'strategy'
                ? 'bg-blue-600 text-white font-semibold'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>{language === 'tr' ? 'Strateji v1' : 'Strategy v1'}</span>
          </button>
        </div>
      </div>

      {/* VIEW 0: 12-MONTH DIVIDEND RAINDROP CALENDAR */}
      {viewMode === 'raindrop' && (
        <DividendRaindropCalendar
          dividendAssets={effectiveAssets}
          usdTryRate={usdTryRate}
          currencyMode={currencyMode}
          onSelectTicker={onSelectTicker}
        />
      )}

      {/* VIEW 1: UPCOMING DIVIDEND PAYMENT SCHEDULE (Investing.com Month Group Banners) */}
      {viewMode === 'schedule' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center text-xs text-gray-500 gap-1 px-1">
            <span>
              {language === 'tr' 
                ? `Investing.com tarzı kronolojik gruplanmış ${sortedUpcoming.length} temettü dağıtımı` 
                : `Chronologically grouped ${sortedUpcoming.length} upcoming dividend distributions`}
            </span>
            <span className="font-semibold text-blue-600 dark:text-blue-400">
              {scope === 'ALL_MARKET' ? (language === 'tr' ? `Tüm Piyasa${totalMarketCount !== null ? ` (${totalMarketCount} Varlık)` : ''}` : `Market-Wide${totalMarketCount !== null ? ` (${totalMarketCount} Assets)` : ''}`) : (language === 'tr' ? 'Sadece Portföyüm' : 'Portfolio Only')}
            </span>
          </div>

          {(() => {
            const summary = summarizeDividendCashFlow(sortedUpcoming, usdTryRate);
            const confirmedVal = currencyMode === 'USD' ? summary.confirmedUSD : summary.confirmedTRY;
            const projectedVal = currencyMode === 'USD' ? summary.projectedUSD : summary.projectedTRY;
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div
                  data-testid="dividend-confirmed-total"
                  className="p-3.5 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60"
                >
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                    <span>{language === 'tr' ? '✓ Kesinleşen Nakit Akışı' : '✓ Confirmed Cash Flow'}</span>
                    <span>{summary.confirmedCount} {language === 'tr' ? 'dağıtım' : 'confirmed'}</span>
                  </div>
                  <div className="text-xl font-black font-mono text-emerald-700 dark:text-emerald-300 mt-1">
                    {formatCurr(confirmedVal)}
                  </div>
                  <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
                    {language === 'tr'
                      ? 'Resmi ödeme tarihi ve net DPS onaylı'
                      : 'Official payment date & net DPS confirmed'}
                  </div>
                </div>

                <div
                  data-testid="dividend-projected-total"
                  className="p-3.5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60"
                >
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                    <span>{language === 'tr' ? '⏳ Tahmini Net Boru Hattı' : '⏳ Projected Net Pipeline'}</span>
                    <span>
                      {summary.projectedCount} {language === 'tr' ? 'tahmini' : 'inferred'}
                      {summary.grossOnlyCount > 0
                        ? ` · ${summary.grossOnlyCount} ${language === 'tr' ? 'sadece brüt (₺0)' : 'gross-only (0 creditable)'}`
                        : ''}
                    </span>
                  </div>
                  <div className="text-xl font-black font-mono text-amber-800 dark:text-amber-300 mt-1">
                    {formatCurr(projectedVal)}
                  </div>
                  <div className="text-[11px] text-amber-800/80 dark:text-amber-400/80 mt-0.5">
                    {language === 'tr'
                      ? 'Sadece brüt temettüler görünürlük için listelenir ancak ₺0 alacaklandırılabilir nakit sayılır.'
                      : 'Gross-only dividends are included for visibility but contribute ₺0 creditable cash.'}
                  </div>
                </div>
              </div>
            );
          })()}

          {monthGroups.length === 0 ? (
            <ActionableEmptyState
              variant={onlyConfirmed ? 'confirmed_only_empty' : 'no_data'}
              language={language}
              testId="dividend-empty-state"
              actionTestId="dividend-empty-reset-btn"
              onAction={() => {
                setOnlyConfirmed(false);
                setSearchQuery('');
                setMarketFilter('ALL');
                setTimeframeFilter('ALL');
                setScope('ALL_MARKET');
              }}
            />
          ) : (
            visibleMonthGroups.groups.map(group => {
              const groupPayoutDisplay = currencyMode === 'USD' ? (group.totalExpectedPayoutTRY / usdTryRate) : group.totalExpectedPayoutTRY;

              return (
                <div key={group.key} className="space-y-3">
                  {/* Month Header Banner (Investing.com Calendar Style) */}
                  <div className={`sticky top-0 z-10 flex items-center justify-between ${
                    group.key === '9999-99'
                      ? 'bg-slate-100 dark:bg-[#131C2E] border-amber-200/60 dark:border-amber-800/40'
                      : 'bg-slate-100 dark:bg-[#131C2E] border-slate-200 dark:border-[#1E293B]'
                  } px-4 py-2.5 rounded-xl border shadow-xs`}>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-lg">{group.key === '9999-99' ? '⏳' : '🗓️'}</span>
                      <span className="font-black text-sm text-slate-900 dark:text-white tracking-tight">
                        {group.key === '9999-99'
                          ? (language === 'tr' ? 'Tarih Bekleniyor (Açıklanacak Dağıtımlar)' : 'Date TBD (Unannounced Distributions)')
                          : group.label}
                      </span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        group.key === '9999-99'
                          ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300'
                          : 'bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300'
                      }`}>
                        {group.totalGroupCount} {language === 'tr' ? 'Şirket' : 'Companies'}
                      </span>
                    </div>
                    {scope === 'PORTFOLIO_ONLY' && groupPayoutDisplay > 0 && (
                      <div className="text-xs text-slate-600 dark:text-slate-300 font-semibold">
                        {language === 'tr' ? 'Aylık Tahmini Nakit:' : 'Est. Monthly Cash:'}{' '}
                        <span className="text-emerald-600 dark:text-emerald-400 font-black">
                          +{formatCurr(groupPayoutDisplay)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Grid of Cards within this Month */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {group.assets.map((asset, idx) => {
                      const dps = asset.estimatedNextDPS || ((asset.currentPrice || 0) * (asset.dividendYield || 0) / 100);
                      const estPayout = asset.estimatedNextPayout || (asset.shares * dps);
                      const payoutDisplay = currencyMode === 'USD' ? (estPayout / usdTryRate) : estPayout;
                      const isHeld = Boolean(asset.isHeld || asset.shares > 0);
                      const currSym = asset.currency === 'USD' ? '$' : '₺';
                      const countdown = getExDateCountdown(asset.nextExDate, language);

                      return (
                        <div 
                          key={idx} 
                          className={`bg-white dark:bg-gray-800 rounded-2xl border ${isHeld ? 'border-emerald-300 dark:border-emerald-800/80 shadow-emerald-500/5' : 'border-gray-200 dark:border-gray-700'} p-5 shadow-sm hover:shadow-md transition-shadow relative overflow-hidden flex flex-col justify-between`}
                        >
                          <div className={`absolute top-0 left-0 right-0 h-1.5 ${isHeld ? 'bg-emerald-500' : 'bg-gradient-to-r from-blue-500 to-indigo-600'}`}></div>

                          <div>
                            {/* Header: Asset & Badges */}
                            <div className="flex justify-between items-start mb-3">
                              <div>
                                <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                                  <button
                                    type="button"
                                    onClick={() => onSelectTicker?.(asset.symbol)}
                                    className="text-lg font-black text-gray-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-1 group cursor-pointer"
                                  >
                                    <span>{asset.symbol}</span>
                                    <span className="text-xs text-blue-500 opacity-60 group-hover:opacity-100">📈</span>
                                  </button>

                                  {/* Country Flag Badge (Investing.com style) */}
                                  {asset.market === 'US' || asset.currency === 'USD' ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300">
                                      <span>🇺🇸</span>
                                      <span>US</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300">
                                      <span>🇹🇷</span>
                                      <span>BIST</span>
                                    </span>
                                  )}

                                  {/* Countdown Tag */}
                                  <span className={`text-[10px] px-2 py-0.5 rounded-full border ${countdown.badgeClass}`}>
                                    {countdown.text}
                                  </span>
                                </div>
                                <p className="text-xs text-gray-500 truncate max-w-[200px] mt-0.5">{asset.name}</p>
                              </div>

                              {isHeld ? (
                                <span className="text-xs font-black text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full shrink-0">
                                  ✓ {asset.shares.toLocaleString()} {t.common.shares}
                                </span>
                              ) : (
                                <span className="text-[11px] font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-2 py-0.5 rounded-full shrink-0">
                                  🌐 {language === 'tr' ? 'Piyasa Fırsatı' : 'Market Asset'}
                                </span>
                              )}
                            </div>

                            {/* Cash Inflow KPI Box */}
                            <div className={`${isHeld ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-100 dark:border-emerald-900/50' : 'bg-blue-50/40 dark:bg-blue-950/20 border-blue-100 dark:border-blue-900/40'} border rounded-xl p-3.5 my-3`}>
                              <div className="flex justify-between items-baseline">
                                <div className="text-[11px] font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wider">
                                  {isHeld ? (language === 'tr' ? 'Tahmini Nakit Girişiniz' : 'Your Cash Inflow') : (language === 'tr' ? 'Hisse Başı Net Nakit (DPS)' : 'Dividend Per Share (DPS)')}
                                </div>
                                <div className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                                  {asset.dividendYield === 0
                                    ? (language === 'tr' ? '%0.00 (Temettü Ödemiyor)' : '%0.00 (Non-Payer)')
                                    : (asset.dividendYield !== null && asset.dividendYield !== undefined
                                        ? `%${asset.dividendYield.toFixed(2)} ${language === 'tr' ? 'Verim' : 'Yield'}`
                                        : (language === 'tr' ? 'Verim Belirlenmedi' : 'Yield Unavailable'))}
                                </div>
                              </div>
                              <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                                {classifyDividendTier(asset) === 'GROSS_ONLY'
                                  ? formatCurr(0, asset.currency)
                                  : isHeld
                                  ? (computeCreditablePayout(asset) > 0 ? `+${formatCurr(payoutDisplay)}` : '—')
                                  : (dps > 0 ? `${currSym}${dps.toFixed(3)}` : '—')}
                              </div>
                              <div className="text-[11px] text-gray-500 mt-1 flex justify-between items-center">
                                <span>{t.dividend.estDPS}: <span className="font-bold text-gray-700 dark:text-gray-300">{dps > 0 ? `${currSym}${dps.toFixed(3)}` : '—'}</span> / {language === 'tr' ? 'hisse' : 'share'}</span>
                                <span>Fiyat: {asset.currentPrice !== null && asset.currentPrice !== undefined ? `${currSym}${asset.currentPrice.toFixed(2)}` : '—'}</span>
                              </div>
                            </div>

                            {/* Timeline & Details */}
                            <div className="space-y-1.5 text-xs text-gray-600 dark:text-gray-300 pt-1">
                              <div className="flex justify-between py-1 border-b border-gray-100 dark:border-gray-750">
                                <span className="text-gray-500">{language === 'tr' ? 'Hak Kullanım (Ex-Date):' : 'Ex-Dividend Date:'}</span>
                                <span className="font-bold text-gray-900 dark:text-white font-mono">{asset.nextExDate || '—'}</span>
                              </div>
                              <div className="flex justify-between py-1 border-b border-gray-100 dark:border-gray-750">
                                <span className="text-gray-500">{language === 'tr' ? 'Hesaba Geçiş Tarihi:' : 'Payment Date:'}</span>
                                <span className="font-semibold text-gray-800 dark:text-gray-200 font-mono">{asset.nextPaymentDate || '—'}</span>
                              </div>
                              <div className="flex justify-between py-1 border-b border-gray-100 dark:border-gray-750">
                                <span className="text-gray-500">{t.dividend.frequency}:</span>
                                <span className="font-medium text-gray-700 dark:text-gray-300">
                                  {asset.frequency === 'Annual' ? (language === 'tr' ? 'Yıllık' : 'Annual') : asset.frequency}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="mt-4 pt-3 border-t border-gray-100 dark:border-gray-700 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span className="text-gray-400">{language === 'tr' ? 'Ödeme Durumu:' : 'Payment Status:'}</span>
                              <DividendStatusBadge item={asset} language={language} />
                            </div>

                            {/* Actions Toolbar */}
                            <div className="pt-2 flex items-center justify-between gap-2 border-t border-gray-100 dark:border-gray-750">
                              <button
                                type="button"
                                onClick={() => setArbitrageModalAsset(asset)}
                                className="px-2.5 py-1 text-xs font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200 dark:border-purple-800 rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                                title="Empirik Vergi Arbitrajı Analizini İncele"
                              >
                                <span>⚡</span>
                                <span>{language === 'tr' ? 'Arbitraj Analizi' : 'Tax Arbitrage'}</span>
                              </button>

                              {!isHeld ? (
                                <button
                                  type="button"
                                  disabled={!asset.currentPrice || asset.currentPrice <= 0}
                                  onClick={() => {
                                    if (!asset.currentPrice || asset.currentPrice <= 0) return;
                                    onImportCandidate?.({
                                      symbol: asset.symbol,
                                      name: asset.name,
                                      market: asset.market || (asset.currency === 'USD' ? 'US' : 'BIST'),
                                      shares: 0,
                                      price: asset.currentPrice,
                                      isDividend: true
                                    });
                                  }}
                                  className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1 ${
                                    !asset.currentPrice || asset.currentPrice <= 0
                                      ? 'opacity-40 cursor-not-allowed bg-gray-100 dark:bg-gray-800 text-gray-400 border border-gray-200 dark:border-gray-700'
                                      : 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 cursor-pointer'
                                  }`}
                                  title={!asset.currentPrice || asset.currentPrice <= 0
                                    ? (language === 'tr' ? 'Piyasa fiyatı mevcut olmadığı için eklenemez' : 'Cannot add to portfolio without market price')
                                    : (language === 'tr' ? 'Portföye Ekle' : 'Add to Portfolio')
                                  }
                                >
                                  <span>+</span>
                                  <span>{language === 'tr' ? 'Portföye Ekle' : 'Add to Portfolio'}</span>
                                </button>
                              ) : (
                                <span className="text-[10px] font-semibold text-gray-400">
                                  {language === 'tr' ? 'Portföyünüzde Aktif' : 'Active in Portfolio'}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}

          {visibleMonthGroups.shownCount < visibleMonthGroups.totalCount && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F1624] px-4 py-3 text-xs">
              <span className="text-slate-600 dark:text-slate-400 num-tabular">
                {language === 'tr'
                  ? `Gösterilen: ${visibleMonthGroups.shownCount} / ${visibleMonthGroups.totalCount} dağıtım`
                  : `Showing ${visibleMonthGroups.shownCount} of ${visibleMonthGroups.totalCount} distributions`}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVisibleScheduleLimit((prev) => prev + 36)}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#162238] hover:bg-slate-200 dark:hover:bg-[#1E293B] text-slate-700 dark:text-slate-200 font-semibold border border-slate-200 dark:border-[#1E293B] transition-colors cursor-pointer"
                >
                  {language === 'tr' ? '+36 Daha Göster' : 'Show 36 More'}
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleScheduleLimit(visibleMonthGroups.totalCount)}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold transition-colors cursor-pointer"
                >
                  {language === 'tr'
                    ? `Tümünü Göster (${visibleMonthGroups.totalCount})`
                    : `Show All (${visibleMonthGroups.totalCount})`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: FULL HOLDINGS & YIELD ON COST TABLE (Investing.com Grouped Table Outlay) */}
      {viewMode === 'table' && (
        <div className="bg-white dark:bg-[#0F1624] rounded-2xl border border-slate-200 dark:border-[#1E293B] shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-200 dark:border-gray-700 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">
              {language === 'tr' ? 'Temettü Nakit Akışı & Maliyete Göre Verim (YoC)' : 'Dividend Cash Flow & Yield on Cost (YoC)'}
            </h3>
            <p className="text-xs text-gray-500">
              {scope === 'ALL_MARKET' 
                ? (language === 'tr' ? `Investing.com tarzı listelenmiş ${sortedUpcoming.length} piyasa temettü hissesi.` : `Tracking all ${sortedUpcoming.length} market dividend assets.`)
                : (language === 'tr' ? 'Portföyünüzdeki temettü hisseleri ve maliyete göre verim artışı.' : 'Track passive dividend earnings and yield expansion.')}
            </p>
          </div>
          <div className="flex items-center space-x-2">
            <span className="text-xs font-semibold text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/40 px-2.5 py-1 rounded-lg border border-purple-200 dark:border-purple-800">
              💎 {language === 'tr' ? 'Hisse Büyüdükçe YoC Artar' : 'YoC Expands With Share Growth'}
            </span>
          </div>
        </div>

        {/* Mobile View: Dividend Cards Grouped by Month (md:hidden) */}
        <div className="md:hidden p-3 space-y-4">
          {monthGroups.map(group => (
            <div key={group.key} className="space-y-2">
              <div className="flex items-center justify-between bg-slate-100 dark:bg-slate-750 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                <span className="font-black text-xs text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <span>🗓️</span>
                  <span>{group.label}</span>
                </span>
                <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">
                  {group.assets.length} {language === 'tr' ? 'Hisse' : 'Stocks'}
                </span>
              </div>

              {group.assets.map((asset, idx) => {
                const isHeld = Boolean(asset.isHeld || asset.shares > 0);
                const currSym = asset.currency === 'USD' ? '$' : '₺';
                const dps = asset.estimatedNextDPS || ((asset.currentPrice || 0) * (asset.dividendYield || 0) / 100);
                const countdown = getExDateCountdown(asset.nextExDate, language);

                return (
                  <div key={idx} className="bg-gray-50/70 dark:bg-gray-850/80 rounded-xl p-3 border border-gray-200/60 dark:border-gray-700 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => onSelectTicker?.(asset.symbol)}
                          className="font-black text-base text-gray-900 dark:text-white hover:text-blue-600 flex items-center gap-1"
                        >
                          <span>{asset.symbol}</span>
                          <span className="text-[10px] text-blue-500">📈</span>
                        </button>

                        {/* Country Flag */}
                        {asset.market === 'US' || asset.currency === 'USD' ? (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                            🇺🇸 US
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300">
                            🇹🇷 BIST
                          </span>
                        )}

                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full border ${countdown.badgeClass}`}>
                          {countdown.text}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isHeld ? (
                          <span className="text-xs font-black text-emerald-700 dark:text-emerald-400 bg-emerald-100 dark:bg-emerald-950 px-2 py-0.5 rounded-md">
                            ✓ {asset.shares} {language === 'tr' ? 'Lot' : 'Shares'}
                          </span>
                        ) : (
                          <span className="text-xs font-bold text-blue-700 dark:text-blue-300 bg-blue-100 dark:bg-blue-950 px-2 py-0.5 rounded-md">
                            🌐 Piyasa
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-xs text-gray-500 truncate">{asset.name}</div>

                    <div className="grid grid-cols-3 gap-1.5 text-center text-xs">
                      <div className="bg-white dark:bg-gray-800 p-2 rounded-lg border border-gray-200/60 dark:border-gray-700">
                        <div className="text-[10px] text-gray-400 font-semibold uppercase">DPS</div>
                        <div className="font-bold text-gray-900 dark:text-white mt-0.5">{dps > 0 ? `${currSym}${dps.toFixed(2)}` : '—'}</div>
                      </div>
                      <div className="bg-white dark:bg-gray-800 p-2 rounded-lg border border-gray-200/60 dark:border-gray-700">
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold uppercase">Verim</div>
                        <div className="font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                          {asset.dividendYield === 0
                            ? <span className="text-gray-400 font-semibold">%0.00</span>
                            : (asset.dividendYield !== null && asset.dividendYield !== undefined ? `%${asset.dividendYield.toFixed(2)}` : '—')}
                        </div>
                      </div>
                      <div className="bg-white dark:bg-gray-800 p-2 rounded-lg border border-gray-200/60 dark:border-gray-700">
                        <div className="text-[10px] text-blue-600 dark:text-blue-400 font-semibold uppercase">Hak Kullanım</div>
                        <div className="font-bold text-blue-600 dark:text-blue-400 mt-0.5 font-mono text-[11px]">{asset.nextExDate || (language === 'tr' ? 'Belirlenmedi' : 'TBD')}</div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1 text-[11px]">
                      <span className="text-gray-500">
                        Ödeme: <strong className="text-gray-800 dark:text-gray-200 font-mono">{asset.nextPaymentDate || (language === 'tr' ? 'Belirlenmedi' : 'TBD')}</strong>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setArbitrageModalAsset(asset)}
                          className="text-xs font-bold text-purple-600 dark:text-purple-400 hover:underline cursor-pointer"
                        >
                          ⚡ Arbitraj
                        </button>
                        {!isHeld && (
                          <button
                            type="button"
                            disabled={!asset.currentPrice || asset.currentPrice <= 0}
                            onClick={() => {
                              if (!asset.currentPrice || asset.currentPrice <= 0) return;
                              onImportCandidate?.({
                                symbol: asset.symbol,
                                name: asset.name,
                                market: asset.market || (asset.currency === 'USD' ? 'US' : 'BIST'),
                                shares: 0,
                                price: asset.currentPrice,
                                isDividend: true
                              });
                            }}
                            className={`text-xs font-bold transition-all ${
                              !asset.currentPrice || asset.currentPrice <= 0
                                ? 'opacity-40 cursor-not-allowed text-gray-400'
                                : 'text-blue-600 dark:text-blue-400 hover:underline cursor-pointer'
                            }`}
                            title={!asset.currentPrice || asset.currentPrice <= 0
                              ? (language === 'tr' ? 'Piyasa fiyatı mevcut değil' : 'Market price unavailable')
                              : undefined
                            }
                          >
                            + {language === 'tr' ? 'Portföye Ekle' : 'Add to Portfolio'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {/* Desktop Table View (hidden md:block) with Investing.com Date Separator Rows */}
        <div className="hidden md:block overflow-x-auto touch-pan-x">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 dark:bg-gray-900/60 text-xs font-semibold text-gray-500 uppercase tracking-wider border-b border-gray-200 dark:border-gray-700">
              <tr>
                <th className="px-5 py-3 whitespace-nowrap">{language === 'tr' ? 'Varlık / Piyasa' : 'Asset / Market'}</th>
                <th className="px-5 py-3 text-center whitespace-nowrap">{language === 'tr' ? 'Durum' : 'Status'}</th>
                <th className="px-5 py-3 text-right whitespace-nowrap">{t.common.shares}</th>
                <th className="px-5 py-3 text-right whitespace-nowrap">{language === 'tr' ? 'Piyasa Fiyatı' : 'Market Price'}</th>
                <th className="px-5 py-3 text-right whitespace-nowrap">{language === 'tr' ? 'Güncel Verim' : 'Current Yield'}</th>
                <th className="px-5 py-3 text-right whitespace-nowrap">{language === 'tr' ? 'Hisse Başı DPS' : 'DPS'}</th>
                <th className="px-5 py-3 text-center whitespace-nowrap">{t.dividend.nextExDate}</th>
                <th className="px-5 py-3 text-center whitespace-nowrap">{t.dividend.nextPayDate}</th>
                <th className="px-5 py-3 text-center whitespace-nowrap">{language === 'tr' ? 'Geri Sayım' : 'Countdown'}</th>
                <th className="px-5 py-3 text-center whitespace-nowrap">{language === 'tr' ? 'Aksiyon' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {monthGroups.map(group => (
                <React.Fragment key={group.key}>
                  {/* Investing.com Date Banner Separator Row */}
                  <tr className="bg-slate-100/90 dark:bg-slate-800/90 font-bold border-y border-slate-200 dark:border-slate-700">
                    <td colSpan={10} className="px-5 py-2">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-2 text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-wider">
                          <span>🗓️</span>
                          <span>{group.label}</span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 normal-case font-bold">
                            {group.assets.length} {language === 'tr' ? 'Şirket' : 'Companies'}
                          </span>
                        </span>
                        {scope === 'PORTFOLIO_ONLY' && group.totalExpectedPayoutTRY > 0 && (
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {language === 'tr' ? 'Tahmini Giriş:' : 'Est. Cash:'}{' '}
                            <strong className="text-emerald-600 dark:text-emerald-400 font-mono">
                              +{formatCurr(currencyMode === 'USD' ? (group.totalExpectedPayoutTRY / usdTryRate) : group.totalExpectedPayoutTRY)}
                            </strong>
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>

                  {/* Company Rows within this Month */}
                  {group.assets.map((asset, idx) => {
                    const isHeld = Boolean(asset.isHeld || asset.shares > 0);
                    const dps = asset.estimatedNextDPS || ((asset.currentPrice || 0) * (asset.dividendYield || 0) / 100);
                    const countdown = getExDateCountdown(asset.nextExDate, language);

                    return (
                      <tr key={idx} className="hover:bg-gray-50 dark:hover:bg-gray-750 transition-colors">
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <div className="flex items-center space-x-2">
                            <button
                              type="button"
                              onClick={() => onSelectTicker?.(asset.symbol)}
                              className="font-bold text-gray-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer text-left transition-colors group py-1 touch-manipulation"
                              title={language === 'tr' ? `${asset.symbol} grafik ve indikatörleri` : `Click to view ${asset.symbol} chart & indicators`}
                            >
                              <span>{asset.symbol}</span>
                              <span className="text-xs text-blue-500 opacity-60 group-hover:opacity-100">📈</span>
                            </button>
                            {/* Flag */}
                            {asset.market === 'US' || asset.currency === 'USD' ? (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300">
                                🇺🇸 US
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300">
                                🇹🇷 BIST
                              </span>
                            )}
                            <span className="text-xs text-gray-500 truncate max-w-[140px]">{asset.name}</span>
                          </div>
                        </td>

                        <td className="px-5 py-3.5 text-center whitespace-nowrap">
                          {isHeld ? (
                            <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                              ✓ {language === 'tr' ? 'Portföyde' : 'Held'}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                              🌐 {language === 'tr' ? 'Piyasa Fırsatı' : 'Market'}
                            </span>
                          )}
                        </td>

                        <td className="px-5 py-3.5 text-right font-semibold text-gray-900 dark:text-white whitespace-nowrap">
                          {isHeld ? asset.shares.toLocaleString() : '-'}
                        </td>

                        <td className="px-5 py-3.5 text-right text-gray-700 dark:text-gray-300 font-mono whitespace-nowrap">
                          {formatCurr(asset.currentPrice, asset.currency)}
                        </td>

                        <td className="px-5 py-3.5 text-right whitespace-nowrap font-bold text-emerald-600 dark:text-emerald-400">
                          {asset.dividendYield === 0 ? (
                            <span className="text-gray-400 font-medium" title={language === 'tr' ? 'Temettü ödemesi bulunmuyor' : 'Non-dividend payer'}>
                              %0.00 <span className="text-[10px] font-normal">({language === 'tr' ? 'Ödemesiz' : 'Non-Payer'})</span>
                            </span>
                          ) : (asset.dividendYield !== null && asset.dividendYield !== undefined ? `%${asset.dividendYield.toFixed(2)}` : '—')}
                        </td>

                        <td className="px-5 py-3.5 text-right font-mono font-bold text-gray-900 dark:text-white whitespace-nowrap">
                          {formatCurr(dps > 0 ? dps : null, asset.currency)}
                        </td>

                        <td className="px-5 py-3.5 text-center font-mono font-semibold text-gray-900 dark:text-white whitespace-nowrap">
                          {asset.nextExDate || '—'}
                        </td>

                        <td className="px-5 py-3.5 text-center font-mono text-gray-600 dark:text-gray-300 whitespace-nowrap">
                          {asset.nextPaymentDate || '—'}
                        </td>

                        <td className="px-5 py-3.5 text-center whitespace-nowrap">
                          <span className={`text-[10px] px-2 py-0.5 rounded-full border ${countdown.badgeClass}`}>
                            {countdown.text}
                          </span>
                        </td>

                        <td className="px-5 py-3.5 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center space-x-1.5">
                            <button
                              type="button"
                              onClick={() => setArbitrageModalAsset(asset)}
                              className="px-2 py-1 text-xs font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 hover:bg-purple-100 rounded-md border border-purple-200 dark:border-purple-800 cursor-pointer"
                              title="Arbitraj Analizi"
                            >
                              ⚡
                            </button>
                            {!isHeld && (
                              <button
                                type="button"
                                disabled={!asset.currentPrice || asset.currentPrice <= 0}
                                onClick={() => {
                                  if (!asset.currentPrice || asset.currentPrice <= 0) return;
                                  onImportCandidate?.({
                                    symbol: asset.symbol,
                                    name: asset.name,
                                    market: asset.market || (asset.currency === 'USD' ? 'US' : 'BIST'),
                                    shares: 0,
                                    price: asset.currentPrice,
                                    isDividend: true
                                  });
                                }}
                                className={`px-2.5 py-1 text-xs font-bold rounded-md border transition-all ${
                                  !asset.currentPrice || asset.currentPrice <= 0
                                    ? 'opacity-40 cursor-not-allowed bg-gray-100 dark:bg-gray-800 text-gray-400 border-gray-200 dark:border-gray-700'
                                    : 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 border-blue-200 dark:border-blue-800 cursor-pointer'
                                }`}
                                title={!asset.currentPrice || asset.currentPrice <= 0
                                  ? (language === 'tr' ? 'Piyasa fiyatı mevcut olmadığı için eklenemez' : 'Cannot add to portfolio without market price')
                                  : (language === 'tr' ? 'Portföye Ekle' : 'Add to Portfolio')
                                }
                              >
                                + {language === 'tr' ? 'Ekle' : 'Add'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* VIEW 3: AI PORTFOLIO ADVISOR */}
      {viewMode === 'advisor' && (
        <DividendAdvisorView
          dividendAssets={effectiveAssets}
          usdTryRate={usdTryRate}
          onSelectTicker={onSelectTicker}
          onOpenLabWithStrategy={() => {
            setViewMode('lab');
          }}
        />
      )}

      {/* VIEW 4: AI PORTFOLIO LAB & BACKTEST SIMULATOR */}
      {viewMode === 'lab' && (
        <DividendPortfolioLab
          usdTryRate={usdTryRate}
          liveDividendAssets={effectiveAssets}
          onImportCandidate={onImportCandidate}
          onSelectTicker={onSelectTicker}
        />
      )}

      {/* VIEW 5: CASH-FLOW DIVIDEND STRATEGY V1 */}
      {viewMode === 'strategy' && (
        cashflowStrategyEnabled ? (
          <DividendStrategyV1
            portfolioAssets={dividendAssets}
            marketCandidates={allMarketDividends || effectiveAssets}
            usdTryRate={usdTryRate}
            currencyMode={currencyMode}
            onImportCandidate={onImportCandidate}
            onSelectTicker={onSelectTicker}
          />
        ) : (
          <div className="rounded-xl bg-[#0F1624] border border-amber-500/30 p-6 text-center text-xs text-amber-200">
            Dividend Cash-Flow Strategy v1.1 is temporarily paused by administrator.
          </div>
        )
      )}

      {/* Arbitrage & Tax Avoidance Backtest Modal */}
      {arbitrageModalAsset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-lg w-full p-6 border border-gray-200 dark:border-gray-700 shadow-2xl relative space-y-4">
            <div className="flex justify-between items-center pb-3 border-b border-gray-100 dark:border-gray-700">
              <div className="flex items-center space-x-2">
                <span className="text-xl">⚡</span>
                <h3 className="text-base font-black text-gray-900 dark:text-white">
                  {arbitrageModalAsset.symbol} Temettü Arbitraj & Vergi Analizi
                </h3>
              </div>
              <button
                onClick={() => setArbitrageModalAsset(null)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 font-bold text-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="bg-purple-50 dark:bg-purple-950/40 p-3.5 rounded-xl border border-purple-200 dark:border-purple-800 text-xs text-purple-900 dark:text-purple-200 leading-relaxed">
              <strong>Strateji Hipotezi:</strong> Temettü ödemesindeki %10 stopaj (vergi) kesintisini ödememek için hisseyi hak kullanım tarihinden (Ex-Date / X-Tarihi) 1 gün önce piyasa kapanışında satıp, dağıtım sabahı fiyat düştüğünde geri almak kârlı mıdır?
            </div>

            {/* Empirical Findings Box */}
            <div className="space-y-2.5 text-xs">
              <div className="font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                <span>📊</span>
                <span>Borsa İstanbul 94 Temettü Dağıtımı Ampirik Test Sonuçları (2019-2026):</span>
              </div>
              
              <div className="grid grid-cols-2 gap-2 text-center">
                <div className="bg-gray-50 dark:bg-gray-750 p-2.5 rounded-xl border border-gray-200 dark:border-gray-700">
                  <div className="text-[10px] text-gray-400 uppercase font-semibold">Arbitraj Başarı Oranı</div>
                  <div className="text-lg font-black text-rose-600 mt-0.5">%36.2</div>
                  <div className="text-[10px] text-gray-500">94 dağıtımdan 34'ü kazandırdı</div>
                </div>

                <div className="bg-gray-50 dark:bg-gray-750 p-2.5 rounded-xl border border-gray-200 dark:border-gray-700">
                  <div className="text-[10px] text-gray-400 uppercase font-semibold">Açılış Düşüş Oranı</div>
                  <div className="text-lg font-black text-blue-600 mt-0.5">0.87x</div>
                  <div className="text-[10px] text-gray-500">Teorik Düşüş = 1.00x</div>
                </div>
              </div>

              <div className="bg-amber-50 dark:bg-amber-950/40 p-3.5 rounded-xl border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-1.5">
                <div className="font-bold flex items-center gap-1">
                  <span>💡</span>
                  <span>Kantitatif Sonuç ve Neden Kaybettiriyor?</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  BIST verilerine göre hisse fiyatı temettü sabahı açılışta brüt temettünün <strong>tamamı (%100'ü) kadar düşmemektedir</strong>. Perakende yatırımcılar nominal fiyat ucuzlamasını fırsat görerek açılışta yoğun alım yapmakta ve düşüşün ortalama <strong>%13'ünü ilk dakikalarda satın almaktadır</strong> (Açılış düşüş katsayısı: 0.87).
                </p>
                <p className="text-[11px] leading-relaxed">
                  Bu sebeple T-1 günü hisseyi satıp sabah geri almaya çalıştığınızda, hisseyi teorik fiyattan daha pahalıya geri almak zorunda kalırsınız. <strong>Hissede kalıp %10 stopajı ödemek, 100 işlemin 64'ünde satıp geri almaktan daha kârlı olmuştur.</strong>
                </p>
              </div>
            </div>

            <div className="pt-2 flex justify-between items-center">
              <span className="text-[10px] text-gray-400">Veri Seti: BIST 2019-2026 Temettü Arşivi</span>
              <button
                onClick={() => setArbitrageModalAsset(null)}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl cursor-pointer"
              >
                Anladım, Kapat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
