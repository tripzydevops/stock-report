'use client';

import React, { useState } from 'react';
import {
  FileBarChart2,
  Coins,
  AlertTriangle,
  Plus,
  Briefcase,
  Wallet,
  TrendingUp,
  BarChart2,
  Calculator,
  Info,
  ArrowRight,
} from 'lucide-react';
import { PortfolioItem, RealizedTrade, ExecutedOrder, CapitalTransfer, DividendAsset, OpeningDirectionItem } from '../lib/supabaseClient';
import PortfolioCommandBento from './PortfolioCommandBento';
import { calculateExitDate } from '../lib/tradeTiming';
import { calculateSectorRisk } from '../lib/sectorRisk';
import { useLanguage } from '../context/LanguageContext';

import { TradeSignal } from './TradeCard';
import { DateRangeFilter, isDateInRange, formatFilterDisplay } from '../lib/dateFilter';
import DcaOffsetEngine from './DcaOffsetEngine';
import PortfolioBriefModal from './PortfolioBriefModal';
import TradePlaybookModal from './TradePlaybookModal';
import { calculateLedgerCash, isValidTransfer } from '../lib/cashLedger';
import { deriveDividendsFromPortfolio } from '../lib/dividendForecastMath';
import {
  aggregateConfirmedDividendsBySymbol,
  computeHoldingTotalReturn,
  normalizeTickerKey,
} from '../lib/totalReturnMath';
import Pagination from './Pagination';
import { PortfolioMutation, PortfolioActionStatus } from '../types/portfolioMutation';
import type { PendingDepositEntry } from '../lib/pendingDeposits';
import type { PendingWithdrawalEntry } from '../lib/pendingWithdrawals';
import type { PendingBuyEntry } from '../lib/pendingBuys';
import type { PendingSellEntry } from '../lib/pendingSells';
import type { PendingDeletePosition } from '../lib/pendingDeletes';
import { SyncStateBanner } from './SyncStateBanner';
import { ActionErrorCard } from './ActionErrorCard';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import { getOfflineMutationQueue, getFailedMutationList } from '../lib/portfolioMutationStorage';
import StaleMutationsBanner from './StaleMutationsBanner';

interface PortfolioViewProps {
  portfolio: PortfolioItem[];
  signals?: TradeSignal[];
  realizedTrades?: RealizedTrade[];
  orders?: ExecutedOrder[];
  transfers?: CapitalTransfer[];
  usdTryRate: number;
  cashBalanceTRY?: number;
  cashBalanceUSD?: number;
  dateFilter?: DateRangeFilter;
  orbItems?: OpeningDirectionItem[];
  onRemoveHolding?: (positionId: string, symbol: string) => void;
  onAddHoldingClick?: () => void;
  onTradeHolding?: (holding: PortfolioItem, initialTab?: 'BUY' | 'SELL') => void;
  onAddTransfer?: (transfer: CapitalTransfer) => void;
  onUpdateStopLoss?: (symbol: string, newStopPrice: number) => void;
  onOpenCoPilot?: (holding: PortfolioItem) => void;
  onToggleStrategyType?: (symbol: string) => void;
  onSelectTicker?: (symbol: string) => void;
  onUpdateTargetPrice?: (symbol: string, newTargetPrice: number) => void;
  isSimpleMode?: boolean;
  portfolioDividends?: DividendAsset[];
  isGuest?: boolean;
  userEmail?: string | null;
  isGuestCustomized?: boolean;
  syncStatus?: 'synced' | 'syncing' | 'offline_queued' | 'offline' | 'local_only';
  offlineQueueCount?: number;
  mutationStatus?: PortfolioActionStatus;
  pendingDeposits?: PendingDepositEntry[];
  pendingWithdrawals?: PendingWithdrawalEntry[];
  pendingBuys?: PendingBuyEntry[];
  pendingSells?: PendingSellEntry[];
  pendingDeletes?: PendingDeletePosition[];
  failedMutations?: PortfolioMutation[];
  onRetryFailedMutation?: (mutation: PortfolioMutation) => void;
  onDiscardFailedMutation?: (clientOrderId: string) => void;
  onDiscardAllFailedMutations?: () => void;
  onDrainQueue?: () => void;
  onTriggerSync?: () => void;
  onOpenAuthModal?: () => void;
  onResetToModelPortfolio?: () => void;
  onQuickAdminLogin?: () => void;
}

function computeDaysHeld(entryDate?: string): number | null {
  if (!entryDate) return null;
  const entryTime = new Date(entryDate).getTime();
  if (isNaN(entryTime)) return null;
  return Math.max(1, Math.round((Date.now() - entryTime) / 86400000));
}

function renderHoldingSparkline(symbol: string, entryPrice: number, currentPrice: number) {
  const seed = symbol.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const start = entryPrice > 0 ? entryPrice : currentPrice || 100;
  const end = currentPrice > 0 ? currentPrice : start;
  const isUp = end >= start;
  const stroke = isUp ? '#2DD4BF' : '#38BDF8';
  const pts: number[] = [];

  for (let i = 0; i < 10; i++) {
    const t = i / 9;
    const wave = i === 0 || i === 9 ? 0 : Math.sin((i + seed) * 1.15) * 0.035 * Math.max(start, end);
    pts.push(start + (end - start) * t + wave);
  }
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = Math.max(0.0001, max - min);
  const w = 72;
  const h = 22;

  const coords = pts
    .map((v, idx) => {
      const x = (idx / (pts.length - 1)) * (w - 4) + 2;
      const y = h - 3 - ((v - min) / span) * (h - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="inline-block overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
}

export default function PortfolioView({
  portfolio,
  signals = [],
  realizedTrades = [],
  orders = [],
  transfers = [],
  usdTryRate,
  cashBalanceTRY,
  cashBalanceUSD,
  dateFilter,
  orbItems = [],
  portfolioDividends,
  onRemoveHolding,
  onAddHoldingClick,
  onTradeHolding,
  onAddTransfer,
  onUpdateStopLoss,
  onUpdateTargetPrice,
  onOpenCoPilot,
  onToggleStrategyType,
  onSelectTicker,
  isSimpleMode = false,
  isGuest = true,
  userEmail = null,
  isGuestCustomized = false,
  syncStatus = 'synced',
  offlineQueueCount = 0,
  mutationStatus,
  pendingDeposits = [],
  pendingWithdrawals = [],
  pendingBuys = [],
  pendingSells = [],
  pendingDeletes = [],
  failedMutations = [],
  onRetryFailedMutation,
  onDiscardFailedMutation,
  onDiscardAllFailedMutations,
  onDrainQueue,
  onTriggerSync,
  onOpenAuthModal,
  onResetToModelPortfolio,
  onQuickAdminLogin,
}: PortfolioViewProps) {
  const { t, language } = useLanguage();
  const [currencyMode, setCurrencyMode] = useState<'TRY' | 'USD'>('TRY');
  const [portfolioSubTab, setPortfolioSubTab] = useState<'holdings' | 'ledger' | 'realized' | 'dca'>('holdings');

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromUrl = () => {
      const sec = new URLSearchParams(window.location.search).get('section');
      if (sec === 'holdings' || sec === 'ledger' || sec === 'realized' || sec === 'dca') {
        setPortfolioSubTab(sec);
      }
    };
    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);

  const selectPortfolioSubTab = (nextTab: 'holdings' | 'ledger' | 'realized' | 'dca') => {
    setPortfolioSubTab(nextTab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('section', nextTab);
      window.history.pushState(null, '', url.toString());
    }
  };
  const [dcaSelectedSymbol, setDcaSelectedSymbol] = useState<string>('');
  const [dcaSimulatePrice, setDcaSimulatePrice] = useState<number>(0);
  const [dcaSimulateShares, setDcaSimulateShares] = useState<number>(10);
  const [transferFilterType, setTransferFilterType] = useState<'ALL' | 'DEPOSIT' | 'WITHDRAWAL' | 'DIVIDEND'>('ALL');
  const [showRealized, setShowRealized] = useState(true);
  const [showTransfers, setShowTransfers] = useState(false);
  const [showSectorRisk, setShowSectorRisk] = useState(true);
  const [orderSideFilter, setOrderSideFilter] = useState<'ALL' | 'BUY' | 'SELL'>('ALL');
  const [orderAssetFilter, setOrderAssetFilter] = useState<string>('ALL');

  const availableOrderSymbols = React.useMemo(() => {
    const unique = new Set<string>();
    for (const o of orders) {
      const clean = (o.symbol || '').replace('.IS', '').trim().toUpperCase();
      if (clean) unique.add(clean);
    }
    return ['ALL', ...Array.from(unique).sort()];
  }, [orders]);
  const [editingStopSymbol, setEditingStopSymbol] = useState<string | null>(null);
  const [editStopValue, setEditStopValue] = useState<string>('');
  const [editingTargetSymbol, setEditingTargetSymbol] = useState<string | null>(null);
  const [editTargetValue, setEditTargetValue] = useState<string>('');
  const [expandedLots, setExpandedLots] = useState<{ [symbol: string]: boolean }>({});
  const [lotSortOrder, setLotSortOrder] = useState<'asc' | 'desc'>('asc');
  const [isCompactTable, setIsCompactTable] = useState<boolean>(true);
  const [isPortfolioBriefOpen, setIsPortfolioBriefOpen] = useState(false);
  const [realizedPage, setRealizedPage] = useState<number>(1);
  const [realizedPageSize, setRealizedPageSize] = useState<number>(10);
  const [ordersPage, setOrdersPage] = useState<number>(1);
  const [ordersPageSize, setOrdersPageSize] = useState<number>(10);
  const [selectedPlaybookHolding, setSelectedPlaybookHolding] = useState<PortfolioItem | null>(null);

  const getOrbForSymbol = (symbol: string): OpeningDirectionItem | undefined => {
    if (!orbItems || orbItems.length === 0) return undefined;
    const clean = symbol.replace('.IS', '').toUpperCase();
    return orbItems.find(o => o.symbol.replace('.IS', '').toUpperCase() === clean);
  };

  const toggleLots = (sym: string) => {
    setExpandedLots(prev => ({ ...prev, [sym]: !prev[sym] }));
  };

  const parseOrderTimestamp = (order: ExecutedOrder): number => {
    if (order.executedAt) {
      const t = new Date(order.executedAt).getTime();
      if (!isNaN(t) && t > 0) return t;
    }
    if (order.dateTime) {
      const direct = new Date(order.dateTime).getTime();
      if (!isNaN(direct) && direct > 0) return direct;

      // Match 'DD.MM.YY - HH:mm' or 'DD.MM.YYYY HH:mm'
      const match = order.dateTime.match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4})(?:[^\d]+(\d{1,2}):(\d{1,2}))?/);
      if (match) {
        const day = parseInt(match[1], 10);
        const month = parseInt(match[2], 10) - 1;
        let year = parseInt(match[3], 10);
        if (year < 100) year += 2000;
        const hour = match[4] ? parseInt(match[4], 10) : 0;
        const min = match[5] ? parseInt(match[5], 10) : 0;
        return new Date(year, month, day, hour, min).getTime();
      }
    }
    return 0;
  };

  const getTranchesForHolding = (item: PortfolioItem) => {
    const cleanSym = item.symbol.replace('.IS', '').trim().toUpperCase();

    // 1. Sort all BUY orders by timestamp ASCENDING (oldest to newest)
    const allBuys = orders
      .filter(o => o.side === 'BUY' && o.symbol.replace('.IS', '').trim().toUpperCase() === cleanSym)
      .sort((a, b) => parseOrderTimestamp(a) - parseOrderTimestamp(b));

    // 2. Sort all SELL orders by timestamp ASCENDING
    const allSells = orders
      .filter(o => o.side === 'SELL' && o.symbol.replace('.IS', '').trim().toUpperCase() === cleanSym)
      .sort((a, b) => parseOrderTimestamp(a) - parseOrderTimestamp(b));

    const buyTrackers = allBuys.map(bo => ({
      order: bo,
      activeShares: bo.quantity,
    }));

    const closedLots: {
      id: string;
      date: string;
      shares: number;
      buyPrice: number;
      sellPrice: number;
      realizedPnl: number;
      realizedPnlPct: number;
      note: string;
    }[] = [];
    const unmatchedSells: ExecutedOrder[] = [];

    // Phase 1: Specific Tranche Identification & Intraday Scalp Matching
    for (const so of allSells) {
      let matched = false;

      // Check if sell note explicitly refers to a tranche buy: e.g. "Tranche Buy: 151 @ ₺3.07"
      const trancheMatch = so.dcaNote?.match(/tranche buy:\s*(\d+(?:\.\d+)?)\s*@\s*₺?([\d\.]+)/i);
      if (trancheMatch) {
        const targetShares = parseFloat(trancheMatch[1]);
        const targetPrice = parseFloat(trancheMatch[2]);
        const targetBuy = buyTrackers.find(b => 
          b.activeShares >= targetShares && Math.abs(b.order.price - targetPrice) < 0.05
        );
        if (targetBuy) {
          targetBuy.activeShares -= targetShares;
          const pnl = (so.price - targetBuy.order.price) * targetShares;
          const pnlPct = targetBuy.order.price > 0 ? (pnl / (targetBuy.order.price * targetShares)) * 100 : 0;
          closedLots.push({
            id: `closed-${so.id}`,
            date: so.dateTime,
            shares: targetShares,
            buyPrice: targetBuy.order.price,
            sellPrice: so.price,
            realizedPnl: pnl,
            realizedPnlPct: pnlPct,
            note: so.dcaNote || 'Specific Tranche Scalp Matched'
          });
          matched = true;
        }
      }

      // Check for same-day scalp round-trip (same execution date, same quantity)
      if (!matched) {
        const soDate = so.dateTime.slice(0, 10);
        const intradayBuy = buyTrackers.find(b => 
          b.order.dateTime.slice(0, 10) === soDate && b.activeShares === so.quantity
        );
        if (intradayBuy) {
          intradayBuy.activeShares -= so.quantity;
          const pnl = (so.price - intradayBuy.order.price) * so.quantity;
          const pnlPct = intradayBuy.order.price > 0 ? (pnl / (intradayBuy.order.price * so.quantity)) * 100 : 0;
          closedLots.push({
            id: `closed-${so.id}`,
            date: so.dateTime,
            shares: so.quantity,
            buyPrice: intradayBuy.order.price,
            sellPrice: so.price,
            realizedPnl: pnl,
            realizedPnlPct: pnlPct,
            note: so.dcaNote || 'Intraday Scalp Matched'
          });
          matched = true;
        }
      }

      if (!matched) {
        unmatchedSells.push(so);
      }
    }

    // Phase 2: Standard FIFO consumption for general position reductions
    for (const so of unmatchedSells) {
      let remainingToSell = so.quantity;
      for (const b of buyTrackers) {
        if (b.activeShares <= 0) continue;
        const take = Math.min(b.activeShares, remainingToSell);
        b.activeShares -= take;
        remainingToSell -= take;
        const pnl = (so.price - b.order.price) * take;
        const pnlPct = b.order.price > 0 ? (pnl / (b.order.price * take)) * 100 : 0;
        closedLots.push({
          id: `closed-fifo-${so.id}-${b.order.id}`,
          date: so.dateTime,
          shares: take,
          buyPrice: b.order.price,
          sellPrice: so.price,
          realizedPnl: pnl,
          realizedPnlPct: pnlPct,
          note: so.dcaNote || `FIFO matched against Lot @ ${formatCurr(b.order.price, item.currency)}`
        });
        if (remainingToSell <= 0) break;
      }
    }

    // Phase 3: Active buys mapping
    const activeBuys = buyTrackers.filter(b => b.activeShares > 0);
    if (activeBuys.length > 0) {
      const mappedLots = activeBuys.map((entry, idx) => {
        const bo = entry.order;
        const lotShares = entry.activeShares;
        const lotValue = lotShares * item.currentPrice;
        const lotCost = lotShares * bo.price;
        const lotPnl = lotValue - lotCost;
        const lotPnlPct = lotCost > 0 ? (lotPnl / lotCost) * 100 : 0;
        const isInitial = idx === 0;
        const isLatest = idx === activeBuys.length - 1 && activeBuys.length > 1;

        return {
          id: bo.id,
          ref: bo.ref,
          lotNumber: idx + 1,
          isInitial: isInitial,
          isLatest: isLatest,
          date: bo.dateTime,
          shares: lotShares,
          price: bo.price,
          totalCost: lotCost,
          currentValue: lotValue,
          pnl: lotPnl,
          pnlPct: lotPnlPct,
          note: bo.dcaNote || (isInitial ? 'Initial Position Outlay' : `DCA Accumulation Tranche #${idx + 1}`),
          timestamp: parseOrderTimestamp(bo)
        };
      });

      const sortedActive = lotSortOrder === 'desc' ? [...mappedLots].reverse() : mappedLots;
      return { activeLots: sortedActive, closedLots };
    }

    const lotCost = item.shares * item.entryPrice;
    const lotValue = item.shares * item.currentPrice;
    const lotPnl = lotValue - lotCost;
    const lotPnlPct = lotCost > 0 ? (lotPnl / lotCost) * 100 : 0;
    return {
      activeLots: [{
        id: `lot-init-${item.symbol}`,
        ref: `#INIT-${cleanSym}`,
        lotNumber: 1,
        isInitial: true,
        isLatest: false,
        date: item.entryDate 
          ? new Date(item.entryDate).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' })
          : 'Initial',
        shares: item.shares,
        price: item.entryPrice,
        totalCost: lotCost,
        currentValue: lotValue,
        pnl: lotPnl,
        pnlPct: lotPnlPct,
        note: 'Core Holding Outlay',
        timestamp: 0
      }],
      closedLots
    };
  };

  const getBuyLotsForHolding = (item: PortfolioItem) => getTranchesForHolding(item).activeLots;
  const getClosedLotsForHolding = (item: PortfolioItem) => getTranchesForHolding(item).closedLots;

  // Defensive portfolio sanitization: purge any placeholder UNKNOWN/UNDEFINED/NULL symbols and non-positive shares
  const cleanPortfolio = React.useMemo(() => {
    const INVALID = new Set(['UNKNOWN', 'UNDEFINED', 'NULL', 'NONE', 'N/A', 'NA', 'INVALID']);
    return (portfolio || []).filter(item => {
      if (!item || !item.symbol) return false;
      const clean = item.symbol.replace('.IS', '').trim().toUpperCase();
      return clean && !INVALID.has(clean) && !clean.includes('UNKNOWN') && Number(item.shares) > 0;
    });
  }, [portfolio]);

  // Sector concentration and risk profile
  const sectorRisk = calculateSectorRisk(cleanPortfolio, usdTryRate);

  // Deposit modal state
  const [isDepositModalOpen, setIsDepositModalOpen] = useState(false);
  const [modalTransferType, setModalTransferType] = useState<'DEPOSIT' | 'WITHDRAWAL' | 'DIVIDEND'>('DEPOSIT');
  const [modalAmount, setModalAmount] = useState('');
  const [modalDate, setModalDate] = useState(new Date().toISOString().slice(0, 10));
  const [modalNotes, setModalNotes] = useState('');
  const [modalCurrency, setModalCurrency] = useState<'TRY' | 'USD'>('TRY');
  const [modalTransferError, setModalTransferError] = useState<string | null>(null);

  // Active portfolio calculations
  const totalCostTRY = cleanPortfolio.reduce((acc, item) => {
    return acc + (item.currency === 'USD' ? item.totalCost * usdTryRate : item.totalCost);
  }, 0);

  const totalStockValTRY = cleanPortfolio.reduce((acc, item) => {
    return acc + (item.currency === 'USD' ? item.currentValue * usdTryRate : item.currentValue);
  }, 0);

  // Defensive transfer sanitization: validate positive amount and valid transfer type
  const cleanTransfers = React.useMemo(() => {
    return (transfers || []).filter(isValidTransfer);
  }, [transfers]);

  // User Rule: Compute cash strictly as (All Deposits + All Sells - All Buys)
  const ledgerCash = React.useMemo(() => {
    return calculateLedgerCash(orders, cleanTransfers, usdTryRate);
  }, [orders, cleanTransfers, usdTryRate]);

  const totalDepositedTRY = ledgerCash.totalDepositsTRY;
  const totalDepositedUSD = ledgerCash.totalDepositsUSD;
  const cashValTRY = cashBalanceTRY !== undefined ? cashBalanceTRY : ledgerCash.availableCashTRY;
  const cashValUSD = cashBalanceUSD !== undefined ? cashBalanceUSD : ledgerCash.availableCashUSD;
  const totalValTRY = totalStockValTRY + (cashValTRY + (cashValUSD * usdTryRate));

  // Conditional USD Visibility: Only reveal USD Wallet when user currently holds US stocks/ETFs (shares > 0) or has positive USD cash
  const hasUsAssets = React.useMemo(() => {
    const hasUsHoldings = cleanPortfolio.some(
      p => p.market === 'US' && Number(p.shares) > 0
    );
    return hasUsHoldings || cashValUSD > 0;
  }, [cleanPortfolio, cashValUSD]);

  const recordedDepositsTRY = React.useMemo(() => {
    return cleanTransfers
      .filter(t => t.currency?.toUpperCase() !== 'USD' && t.transferType === 'DEPOSIT')
      .reduce((acc, t) => acc + t.amount, 0);
  }, [cleanTransfers]);

  const recordedWithdrawalsTRY = React.useMemo(() => {
    return cleanTransfers
      .filter(t => t.currency?.toUpperCase() !== 'USD' && t.transferType === 'WITHDRAWAL')
      .reduce((acc, t) => acc + t.amount, 0);
  }, [cleanTransfers]);

  const recordedDepositsUSD = React.useMemo(() => {
    return cleanTransfers
      .filter(t => t.currency?.toUpperCase() === 'USD' && t.transferType === 'DEPOSIT')
      .reduce((acc, t) => acc + t.amount, 0);
  }, [cleanTransfers]);

  const recordedWithdrawalsUSD = React.useMemo(() => {
    return cleanTransfers
      .filter(t => t.currency?.toUpperCase() === 'USD' && t.transferType === 'WITHDRAWAL')
      .reduce((acc, t) => acc + t.amount, 0);
  }, [cleanTransfers]);

  const recordedDepositsUsdCostTRY = React.useMemo(() => {
    return cleanTransfers
      .filter(t => t.currency?.toUpperCase() === 'USD' && t.transferType === 'DEPOSIT')
      .reduce((acc, t) => acc + t.amount * (t.fxRate && t.fxRate > 0 ? t.fxRate : usdTryRate), 0);
  }, [cleanTransfers, usdTryRate]);

  const usdFxGainTRY = React.useMemo(() => {
    if (recordedDepositsUSD <= 0) return 0;
    return (recordedDepositsUSD * usdTryRate) - recordedDepositsUsdCostTRY;
  }, [recordedDepositsUSD, usdTryRate, recordedDepositsUsdCostTRY]);

  const autoInjectedCapitalTRY = Math.max(0, totalDepositedTRY - recordedDepositsTRY);
  const autoInjectedCapitalUSD = Math.max(0, totalDepositedUSD - recordedDepositsUSD);
  const inferredFundingTRY = ledgerCash.inferredFundingTRY || autoInjectedCapitalTRY;
  const inferredFundingUSD = ledgerCash.inferredFundingUSD || autoInjectedCapitalUSD;

  const consolidatedTotalDepositedTRY =
    totalDepositedTRY + recordedDepositsUsdCostTRY + (autoInjectedCapitalUSD * usdTryRate);
  const consolidatedTotalWithdrawalsTRY = (ledgerCash.totalWithdrawalsTRY || 0) + ((ledgerCash.totalWithdrawalsUSD || 0) * usdTryRate);
  const consolidatedNetDepositedTRY = Math.max(0, consolidatedTotalDepositedTRY - consolidatedTotalWithdrawalsTRY);
  const consolidatedInferredFundingTRY = inferredFundingTRY + (inferredFundingUSD * usdTryRate);
  const consolidatedRecordedDepositsTRY = recordedDepositsTRY + recordedDepositsUsdCostTRY;

  // Active Portfolio Dividend Stream & Annual Income Run-Rate
  const dividendAssets = React.useMemo(() => {
    return portfolioDividends && portfolioDividends.length > 0
      ? portfolioDividends
      : deriveDividendsFromPortfolio(cleanPortfolio);
  }, [cleanPortfolio, portfolioDividends]);

  // Confirmed net dividends aggregated per ticker (payment-time FX, never double-counted into portfolio ROI)
  const confirmedDividendsSummary = React.useMemo(
    () => aggregateConfirmedDividendsBySymbol(transfers || [], usdTryRate),
    [transfers, usdTryRate]
  );

  // Cumulative swing gains per symbol from realized trades (used for Maliyet Düşürme / House Money tracking)
  const swingGainsBySymbol = React.useMemo(() => {
    const map: { [sym: string]: number } = {};
    (realizedTrades || []).forEach(rt => {
      const sym = rt.symbol.replace('.IS', '').trim().toUpperCase();
      map[sym] = (map[sym] || 0) + (rt.realizedPnl || 0);
    });
    return map;
  }, [realizedTrades]);

  const totalAnnualDivTRY = React.useMemo(() => {
    return dividendAssets.reduce((acc, d) => {
      const payout = d.annualPayout || 0;
      const p = d.currency === 'USD' ? payout * usdTryRate : payout;
      return acc + p;
    }, 0);
  }, [dividendAssets, usdTryRate]);

  const excludedDivCount = React.useMemo(() => {
    return dividendAssets.filter(d => d.annualPayout === null || d.dividendYield === null).length;
  }, [dividendAssets]);

  const totalAnnualDivDisplay = currencyMode === 'USD' ? (totalAnnualDivTRY / usdTryRate) : totalAnnualDivTRY;

  // Realized profit calculation
  const totalRealizedPnlTRY = realizedTrades.reduce((acc, trade) => {
    return acc + (trade.currency === 'USD' ? trade.realizedPnl * usdTryRate : trade.realizedPnl);
  }, 0);

  const totalPnlTRY = totalStockValTRY - totalCostTRY;
  const totalPnlPct = totalCostTRY > 0 ? (totalPnlTRY / totalCostTRY) * 100 : 0;

  // True Lifetime Return:
  // Net Return = Total Current Value + Total Withdrawals - Total Gross Deposited
  // (Mathematically identical to: Total Current Value - Net Capital Deposited)
  const trueRoiAmountTRY = (totalValTRY + consolidatedTotalWithdrawalsTRY) - consolidatedTotalDepositedTRY;
  const roiDenominator = consolidatedNetDepositedTRY > 0 ? consolidatedNetDepositedTRY : consolidatedTotalDepositedTRY;
  const trueRoiPercent = roiDenominator > 0 ? (trueRoiAmountTRY / roiDenominator) * 100 : 0;

  const totalCashTRY = cashValTRY + (cashValUSD * usdTryRate);
  const totalValDisplay = currencyMode === 'USD' ? (totalValTRY / usdTryRate) : totalValTRY;
  const totalStockDisplay = currencyMode === 'USD' ? (totalStockValTRY / usdTryRate) : totalStockValTRY;
  const totalCostDisplay = currencyMode === 'USD' ? (totalCostTRY / usdTryRate) : totalCostTRY;
  const totalRealizedDisplay = currencyMode === 'USD' ? (totalRealizedPnlTRY / usdTryRate) : totalRealizedPnlTRY;
  const cashDisplay = currencyMode === 'USD' ? (totalCashTRY / usdTryRate) : totalCashTRY;
  const totalDepositedDisplay = currencyMode === 'USD' ? (consolidatedTotalDepositedTRY / usdTryRate) : consolidatedTotalDepositedTRY;
  const totalWithdrawnDisplay = currencyMode === 'USD' ? (consolidatedTotalWithdrawalsTRY / usdTryRate) : consolidatedTotalWithdrawalsTRY;
  const netDepositedDisplay = currencyMode === 'USD' ? (consolidatedNetDepositedTRY / usdTryRate) : consolidatedNetDepositedTRY;
  const trueRoiDisplay = currencyMode === 'USD' ? (trueRoiAmountTRY / usdTryRate) : trueRoiAmountTRY;

  // Date-filtered collections
  const effectiveRealizedTrades = React.useMemo(() => {
    if (!dateFilter || dateFilter.preset === 'ALL') return realizedTrades;
    return realizedTrades.filter(t => isDateInRange(t.closeDate, dateFilter));
  }, [realizedTrades, dateFilter]);

  const effectiveOrders = React.useMemo(() => {
    if (!dateFilter || dateFilter.preset === 'ALL') return orders;
    return orders.filter(o => isDateInRange(o.executedAt, dateFilter));
  }, [orders, dateFilter]);

  const effectiveTransfers = React.useMemo(() => {
    if (!dateFilter || dateFilter.preset === 'ALL') return cleanTransfers;
    return cleanTransfers.filter(t => isDateInRange(t.transferDate, dateFilter));
  }, [cleanTransfers, dateFilter]);

  const filteredTransfers = React.useMemo(() => {
    if (transferFilterType === 'ALL') return effectiveTransfers;
    return effectiveTransfers.filter(t => t.transferType === transferFilterType);
  }, [effectiveTransfers, transferFilterType]);

  const dcaEligibleHoldings = React.useMemo(() => {
    return cleanPortfolio.filter(item => {
      const lots = getBuyLotsForHolding(item);
      return lots.length > 1 || item.pnlPercent < 0;
    });
  }, [cleanPortfolio]);

  const activeDcaHolding = React.useMemo(() => {
    if (dcaSelectedSymbol) {
      const found = cleanPortfolio.find(p => p.symbol === dcaSelectedSymbol);
      if (found) return found;
    }
    return dcaEligibleHoldings[0] || cleanPortfolio[0] || null;
  }, [dcaSelectedSymbol, cleanPortfolio, dcaEligibleHoldings]);

  // Reset pages when date filter or collections change
  React.useEffect(() => {
    setRealizedPage(1);
  }, [dateFilter, realizedTrades]);

  React.useEffect(() => {
    setOrdersPage(1);
  }, [orderSideFilter, orderAssetFilter, dateFilter, orders]);

  // Paginated realized trades
  const paginatedRealizedTrades = React.useMemo(() => {
    const start = (realizedPage - 1) * realizedPageSize;
    return effectiveRealizedTrades.slice(start, start + realizedPageSize);
  }, [effectiveRealizedTrades, realizedPage, realizedPageSize]);

  // Filtered & Paginated orders
  const filteredOrders = React.useMemo(() => {
    return effectiveOrders.filter(ord => {
      const matchesSide = orderSideFilter === 'ALL' || ord.side === orderSideFilter;
      const matchesAsset = orderAssetFilter === 'ALL' || ord.symbol === orderAssetFilter;
      return matchesSide && matchesAsset;
    });
  }, [effectiveOrders, orderSideFilter, orderAssetFilter]);

  const paginatedOrders = React.useMemo(() => {
    const start = (ordersPage - 1) * ordersPageSize;
    return filteredOrders.slice(start, start + ordersPageSize);
  }, [filteredOrders, ordersPage, ordersPageSize]);

  // Counterfactual & Execution Discipline Metrics (Filtered by Date if active)
  const totalTargetPnlTRY = effectiveRealizedTrades.reduce((acc, trade) => {
    const tPnl = trade.targetPnl !== undefined ? trade.targetPnl : trade.realizedPnl;
    return acc + (trade.currency === 'USD' ? tPnl * usdTryRate : tPnl);
  }, 0);

  const totalCapitalProtectedTRY = effectiveRealizedTrades.reduce((acc, trade) => {
    if ((trade.leftOnTableAmount || 0) < 0) {
      const saved = Math.abs(trade.leftOnTableAmount || 0);
      return acc + (trade.currency === 'USD' ? saved * usdTryRate : saved);
    }
    return acc;
  }, 0);

  const totalMissedGainsTRY = effectiveRealizedTrades.reduce((acc, trade) => {
    if ((trade.leftOnTableAmount || 0) > 0) {
      const missed = trade.leftOnTableAmount || 0;
      return acc + (trade.currency === 'USD' ? missed * usdTryRate : missed);
    }
    return acc;
  }, 0);

  const totalPeriodRealizedPnlTRY = effectiveRealizedTrades.reduce((acc, trade) => {
    return acc + (trade.currency === 'USD' ? trade.realizedPnl * usdTryRate : trade.realizedPnl);
  }, 0);
  const totalPeriodRealizedDisplay = currencyMode === 'USD' ? (totalPeriodRealizedPnlTRY / usdTryRate) : totalPeriodRealizedPnlTRY;

  const avgDisciplineCapturePct = effectiveRealizedTrades.length > 0 && totalTargetPnlTRY > 0
    ? Math.max(0, Math.min(150, (totalPeriodRealizedPnlTRY / totalTargetPnlTRY) * 100))
    : 100;

  const totalTargetDisplay = currencyMode === 'USD' ? (totalTargetPnlTRY / usdTryRate) : totalTargetPnlTRY;
  const totalMissedDisplay = currencyMode === 'USD' ? (totalMissedGainsTRY / usdTryRate) : totalMissedGainsTRY;
  const totalProtectedDisplay = currencyMode === 'USD' ? (totalCapitalProtectedTRY / usdTryRate) : totalCapitalProtectedTRY;

  const formatCurr = (val: number | null | undefined, curr?: string) => {
    if (val === null || val === undefined) return '—';
    const c = curr || currencyMode;
    const symbol = c === 'USD' ? '$' : '₺';
    return `${symbol}${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const [deleteTarget, setDeleteTarget] = useState<{ positionId: string; symbol: string } | null>(null);
  const [showPendingDrawer, setShowPendingDrawer] = useState(false);
  const [drawerSyncState, setDrawerSyncState] = useState<'idle' | 'syncing' | 'reconciled' | 'partial' | 'failed'>('idle');
  const deleteSheetRef = React.useRef<HTMLDivElement | null>(null);
  const cancelDeleteBtnRef = React.useRef<HTMLButtonElement | null>(null);
  const pendingDrawerRef = React.useRef<HTMLDivElement | null>(null);
  const closePendingDrawerBtnRef = React.useRef<HTMLButtonElement | null>(null);
  const depositModalRef = React.useRef<HTMLDivElement | null>(null);

  const closeDeleteSheet = () => setDeleteTarget(null);
  const closePendingDrawer = () => {
    setShowPendingDrawer(false);
    setDrawerSyncState('idle');
  };

  useModalFocusTrap({
    isOpen: Boolean(deleteTarget),
    containerRef: deleteSheetRef,
    initialFocusRef: cancelDeleteBtnRef,
    onClose: closeDeleteSheet,
  });

  useModalFocusTrap({
    isOpen: showPendingDrawer && !deleteTarget,
    containerRef: pendingDrawerRef,
    initialFocusRef: closePendingDrawerBtnRef,
    onClose: closePendingDrawer,
  });

  useModalFocusTrap({
    isOpen: isDepositModalOpen,
    containerRef: depositModalRef,
    onClose: () => {
      setModalTransferError(null);
      setIsDepositModalOpen(false);
    },
  });

  const getReservedSellSharesForHolding = (positionId?: string, symbol?: string): number => {
    const cleanPosId = typeof positionId === 'string' ? positionId.trim() : '';
    const cleanSymUpper = String(symbol || '').replace(/\.IS$/i, '').trim().toUpperCase();
    return (pendingSells || [])
      .filter((entry) => {
        if (entry?.status !== 'PENDING_SERVER_CONFIRMATION') return false;
        const entryPosId = typeof entry.order?.positionId === 'string' ? entry.order.positionId.trim() : '';
        if (cleanPosId && entryPosId) return entryPosId === cleanPosId;
        const entrySym = String(entry.order?.symbol || '').replace(/\.IS$/i, '').trim().toUpperCase();
        return Boolean(cleanSymUpper && entrySym === cleanSymUpper);
      })
      .reduce((sum, entry) => sum + (Number(entry.order?.shares) || 0), 0);
  };

  const renderReservedSharesBadge = (item: PortfolioItem) => {
    const reserved = getReservedSellSharesForHolding(item.id, item.symbol);
    if (reserved <= 0) return null;
    const cleanSymUpper = item.symbol.replace(/\.IS$/i, '').trim().toUpperCase();
    const available = Math.max(0, Number((item.shares - reserved).toFixed(8)));
    return (
      <span
        data-testid={`holding-reserved-shares-${cleanSymUpper}`}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800/80 font-mono"
        title={
          language === 'tr'
            ? `${reserved} adet satış rezerve · ${available} adet satılabilir`
            : `${reserved} share(s) reserved pending sell · ${available} available`
        }
      >
        ⏳ {language === 'tr' ? `${reserved} rez · ${available} açık` : `${reserved} rsv · ${available} avail`}
      </span>
    );
  };

  const handleRemove = (positionId: string | undefined, symbol: string) => {
    if (!isGuest && !positionId) {
      return;
    }
    setDeleteTarget({ positionId: positionId || '', symbol });
  };

  const confirmDeleteTarget = () => {
    if (!deleteTarget) return;
    onRemoveHolding?.(deleteTarget.positionId, deleteTarget.symbol);
    closeDeleteSheet();
  };

  const handleSaveTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(modalAmount);
    if (!parsed || parsed <= 0 || isNaN(parsed)) {
      setModalTransferError(
        language === 'tr' ? 'Lütfen geçerli ve pozitif bir tutar girin.' : 'Please enter a valid positive amount.'
      );
      return;
    }
    const newTrans: CapitalTransfer = {
      id: `trans-${Date.now()}`,
      transferType: modalTransferType,
      amount: parsed,
      currency: modalCurrency,
      transferDate: modalDate,
      fxRate: modalCurrency === 'USD' ? usdTryRate : undefined,
      notes:
        modalNotes.trim() ||
        (modalTransferType === 'DEPOSIT'
          ? language === 'tr' ? 'Nakit yatırımı' : 'Brokerage capital deposit'
          : modalTransferType === 'WITHDRAWAL'
          ? language === 'tr' ? 'Nakit çekimi' : 'Brokerage capital withdrawal'
          : language === 'tr' ? 'Temettü nakit girişi' : 'Dividend cash credit'),
    };
    onAddTransfer?.(newTrans);
    setModalTransferError(null);
    setIsDepositModalOpen(false);
    setModalAmount('');
    setModalNotes('');
  };

  // Pending (unconfirmed) deposits are shown in the ledger but are NOT part of `transfers`,
  // so they never count toward spendable cash, deposited totals, or ROI.
  const visiblePendingDeposits = React.useMemo(
    () => (pendingDeposits || []).filter(() => transferFilterType === 'ALL' || transferFilterType === 'DEPOSIT'),
    [pendingDeposits, transferFilterType]
  );

  const visiblePendingWithdrawals = React.useMemo(
    () => (pendingWithdrawals || []).filter(() => transferFilterType === 'ALL' || transferFilterType === 'WITHDRAWAL'),
    [pendingWithdrawals, transferFilterType]
  );

  const renderPendingDepositBadge = (p: PendingDepositEntry) => {
    const rejected = p.status === 'REJECTED';
    const label = rejected
      ? (language === 'tr' ? 'Sunucu reddetti — inceleyin veya silin' : 'Rejected by server — review or discard')
      : (language === 'tr' ? 'Sunucu onayı bekleniyor' : 'Pending server confirmation');
    const tooltip = rejected
      ? (language === 'tr'
          ? 'Bu yatırım sunucu tarafından reddedildi ve kullanılabilir nakde dahil edilmedi.'
          : 'The server rejected this deposit. It is not counted as available cash.')
      : (language === 'tr'
          ? 'Bu yatırım yerel olarak kaydedildi; sunucu onaylayana kadar işlem için kullanılamaz.'
          : 'This deposit is saved locally and is not yet available for trading until the server confirms it.');
    return (
      <span
        data-testid={`pending-deposit-badge-${p.clientOrderId}`}
        title={tooltip}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black w-fit ${
          rejected
            ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
        }`}
      >
        <span aria-hidden="true">{rejected ? '⛔' : '⏳'}</span>
        <span>{label}</span>
        <span className="font-semibold opacity-80">
          · {language === 'tr' ? 'kullanılamaz' : 'not spendable'}
        </span>
      </span>
    );
  };

  const focusPendingDeposit = (clientOrderId: string) => {
    selectPortfolioSubTab('ledger');
    if (typeof window === 'undefined') return;
    window.setTimeout(() => {
      const el =
        document.getElementById(`pending-deposit-${clientOrderId}`) ||
        document.getElementById(`pending-deposit-m-${clientOrderId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  };

  return (
    <div data-testid="portfolio-view" className="space-y-6 pb-20 sm:pb-8">
      {/* Mobile-First Sticky Portfolio Summary Bar */}
      {(() => {
        const totalPendingActions =
          (pendingDeposits?.length || 0) +
          (pendingWithdrawals?.length || 0) +
          (pendingBuys?.length || 0) +
          (pendingSells?.length || 0) +
          (pendingDeletes?.length || 0);
        const mobilePrimaryCash = currencyMode === 'USD' ? cashValUSD : cashValTRY;
        const mobileSecondaryCash = currencyMode === 'USD' ? cashValTRY : cashValUSD;
        const mobileSecondaryCurr = currencyMode === 'USD' ? 'TRY' : 'USD';
        return (
          <div
            data-testid="mobile-portfolio-summary"
            className="sm:hidden sticky top-0 z-20 -mx-2 px-3 py-2.5 bg-white/95 dark:bg-gray-900/95 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 shadow-xs flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                {language === 'tr' ? 'Kullanılabilir Nakit' : 'Spendable Cash'} · {portfolio.length}{' '}
                {language === 'tr' ? 'Varlık' : 'Holdings'}
              </div>
              <div className="text-sm font-black font-mono text-gray-900 dark:text-white truncate flex items-center gap-1.5">
                <span>{formatCurr(mobilePrimaryCash, currencyMode === 'USD' ? 'USD' : 'TRY')}</span>
                {mobileSecondaryCash > 0.005 && (
                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    + {formatCurr(mobileSecondaryCash, mobileSecondaryCurr)}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {totalPendingActions > 0 && (
                <button
                  type="button"
                  data-testid="mobile-pending-actions-badge"
                  onClick={() => setShowPendingDrawer(true)}
                  className="min-h-[36px] px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 dark:bg-amber-950/80 dark:text-amber-200 border border-amber-300 dark:border-amber-700 cursor-pointer"
                >
                  ⏳ {totalPendingActions} {language === 'tr' ? 'Bekleyen' : 'Pending'}
                </button>
              )}
              {onAddHoldingClick && (
                <button
                  type="button"
                  data-testid="mobile-quick-add-btn"
                  onClick={onAddHoldingClick}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  + {language === 'tr' ? 'Ekle' : 'Add'}
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* Touch-Friendly Delete Confirmation Bottom Sheet */}
      {deleteTarget && (() => {
        const deleteTargetReservedShares = getReservedSellSharesForHolding(
          deleteTarget.positionId,
          deleteTarget.symbol
        );
        const isDeleteBlockedByPendingSells = deleteTargetReservedShares > 0;
        return (
        <div
          ref={deleteSheetRef}
          data-testid="delete-confirm-sheet"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-gray-900 border-t sm:border border-gray-200 dark:border-gray-700 p-5 pb-8 sm:pb-5 shadow-2xl space-y-4">
            <div className="w-10 h-1 rounded-full bg-gray-300 dark:bg-gray-700 mx-auto sm:hidden" />
            <div className="space-y-1.5">
              <h3 id="delete-confirm-title" className="text-base font-black text-gray-900 dark:text-white">
                {language === 'tr'
                  ? `${deleteTarget.symbol} pozisyonunu sil?`
                  : `Delete ${deleteTarget.symbol} position?`}
              </h3>
              <p
                data-testid="delete-confirm-copy"
                className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed"
              >
                {language === 'tr'
                  ? `${deleteTarget.symbol} portföyünüzden silinsin mi? Geçmiş emir ve transfer kayıtlarınız korunacaktır. Sunucu onaylayana kadar pozisyon listede kalır.`
                  : `Delete ${deleteTarget.symbol} from your portfolio? Its historical orders and transfers will remain in your ledger. The position stays visible until the server confirms.`}
              </p>
              {isDeleteBlockedByPendingSells && (
                <div
                  data-testid="delete-blocked-pending-sells"
                  className="mt-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-xs font-bold text-amber-900 dark:text-amber-200"
                >
                  ⏳{' '}
                  {language === 'tr'
                    ? `${deleteTarget.symbol} silinemez: ${deleteTargetReservedShares} adet bekleyen satış emri önce eşitlenmeli veya iptal edilmelidir.`
                    : `Cannot delete ${deleteTarget.symbol}: ${deleteTargetReservedShares} share(s) reserved by pending sell orders. Wait for sync or cancel pending sells first.`}
                </div>
              )}
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <button
                ref={cancelDeleteBtnRef}
                type="button"
                data-testid="cancel-delete-btn"
                onClick={closeDeleteSheet}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 text-sm font-bold hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
              >
                {language === 'tr' ? 'Vazgeç' : 'Cancel'}
              </button>
              <button
                type="button"
                data-testid="confirm-delete-btn"
                disabled={isDeleteBlockedByPendingSells}
                onClick={confirmDeleteTarget}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {language === 'tr' ? 'Pozisyonu Sil' : 'Delete Position'}
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Unified Pending-Actions Mobile Drawer */}
      {showPendingDrawer && (
        <div
          ref={pendingDrawerRef}
          data-testid="mobile-pending-drawer"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-pending-drawer-title"
          aria-describedby="mobile-pending-drawer-description"
        >
          <div className="w-full sm:max-w-md max-h-[80vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-gray-900 border-t sm:border border-gray-200 dark:border-gray-700 p-5 pb-8 sm:pb-5 shadow-2xl space-y-4">
            <div className="w-10 h-1 rounded-full bg-gray-300 dark:bg-gray-700 mx-auto sm:hidden" />
            <div className="flex items-center justify-between gap-2">
              <h3 id="mobile-pending-drawer-title" className="text-base font-black text-gray-900 dark:text-white">
                {language === 'tr' ? '⏳ Sunucu Onayı Bekleyen İşlemler' : '⏳ Pending Server Confirmation'}
              </h3>
              <button
                ref={closePendingDrawerBtnRef}
                type="button"
                data-testid="close-pending-drawer-btn"
                onClick={closePendingDrawer}
                className="min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
              >
                {language === 'tr' ? 'Kapat' : 'Close'}
              </button>
            </div>
            <p id="mobile-pending-drawer-description" className="text-[11px] text-gray-500 dark:text-gray-400">
              {language === 'tr'
                ? 'Bu işlemler yerelde saklanır ve onaylı bakiye/portföyünüzü güncellemek için sunucu onayı gerektirir.'
                : 'These actions are saved locally and require server confirmation before updating confirmed holdings or cash.'}
            </p>
            {drawerSyncState !== 'idle' && (
              <div
                data-testid="drawer-sync-status"
                role="status"
                className={`px-3 py-2 rounded-lg text-xs font-bold ${
                  drawerSyncState === 'reconciled'
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : drawerSyncState === 'failed'
                    ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                    : 'bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                }`}
              >
                {drawerSyncState === 'syncing'
                  ? (language === 'tr' ? 'Eşitleniyor…' : 'Syncing…')
                  : drawerSyncState === 'reconciled'
                  ? (language === 'tr' ? 'Tüm bekleyen işlemler onaylandı.' : 'All pending actions reconciled.')
                  : drawerSyncState === 'failed'
                  ? (language === 'tr' ? 'Eşitleme başarısız; işlemler kuyrukta kaldı.' : 'Sync failed; actions remain queued.')
                  : (language === 'tr' ? 'Bazı işlemler hâlâ onay bekliyor.' : 'Some actions still pending.')}
              </div>
            )}

            <div className="space-y-3 text-xs">
              {(pendingDeposits?.length || 0) > 0 && (
                <div data-testid="drawer-pending-deposits" className="space-y-1">
                  <div className="font-bold text-amber-800 dark:text-amber-300">
                    {language === 'tr' ? `Nakit Yatırımları (${pendingDeposits.length})` : `Deposits (${pendingDeposits.length})`}
                  </div>
                  {pendingDeposits.map((d) => (
                    <div key={d.clientOrderId} className="px-3 py-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold">{formatCurr(d.transfer.amount, d.transfer.currency)}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">{d.status}</span>
                          {onDiscardFailedMutation && d.status === 'REJECTED' && (
                            <button
                              type="button"
                              onClick={() => onDiscardFailedMutation(d.clientOrderId)}
                              className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-semibold cursor-pointer"
                            >
                              {language === 'tr' ? 'Kaldır' : 'Dismiss'}
                            </button>
                          )}
                        </div>
                      </div>
                      {(d as { lastError?: string }).lastError && (
                        <div className="text-[10px] text-rose-600 dark:text-rose-400 break-words">
                          {(d as { lastError?: string }).lastError}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {(pendingWithdrawals?.length || 0) > 0 && (
                <div data-testid="drawer-pending-withdrawals" className="space-y-1">
                  <div className="font-bold text-amber-800 dark:text-amber-300">
                    {language === 'tr' ? `Nakit Çekimleri (${pendingWithdrawals.length})` : `Withdrawals (${pendingWithdrawals.length})`}
                  </div>
                  {pendingWithdrawals.map((w) => (
                    <div key={w.clientOrderId} className="px-3 py-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold">-{formatCurr(w.transfer.amount, w.transfer.currency)}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">{w.status}</span>
                          {onDiscardFailedMutation && w.status === 'REJECTED' && (
                            <button
                              type="button"
                              onClick={() => onDiscardFailedMutation(w.clientOrderId)}
                              className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-semibold cursor-pointer"
                            >
                              {language === 'tr' ? 'Kaldır' : 'Dismiss'}
                            </button>
                          )}
                        </div>
                      </div>
                      {(w as { lastError?: string }).lastError && (
                        <div className="text-[10px] text-rose-600 dark:text-rose-400 break-words">
                          {(w as { lastError?: string }).lastError}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {(pendingBuys?.length || 0) > 0 && (
                <div data-testid="drawer-pending-buys" className="space-y-1">
                  <div className="font-bold text-amber-800 dark:text-amber-300">
                    {language === 'tr' ? `Alım Emirleri (${pendingBuys.length})` : `Buys (${pendingBuys.length})`}
                  </div>
                  {pendingBuys.map((b) => (
                    <div key={b.clientOrderId} className="px-3 py-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">{b.holding.symbol} +{b.holding.shares}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">{b.status}</span>
                          {onDiscardFailedMutation && b.status === 'REJECTED' && (
                            <button
                              type="button"
                              onClick={() => onDiscardFailedMutation(b.clientOrderId)}
                              className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-semibold cursor-pointer"
                            >
                              {language === 'tr' ? 'Kaldır' : 'Dismiss'}
                            </button>
                          )}
                        </div>
                      </div>
                      {(b as { lastError?: string }).lastError && (
                        <div className="text-[10px] text-rose-600 dark:text-rose-400 break-words">
                          {(b as { lastError?: string }).lastError}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {(pendingSells?.length || 0) > 0 && (
                <div data-testid="drawer-pending-sells" className="space-y-1">
                  <div className="font-bold text-amber-800 dark:text-amber-300">
                    {language === 'tr' ? `Satış Emirleri (${pendingSells.length})` : `Sells (${pendingSells.length})`}
                  </div>
                  {pendingSells.map((s) => (
                    <div key={s.clientOrderId} className="px-3 py-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">{s.order.symbol} -{s.order.shares}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">{s.status}</span>
                          {onDiscardFailedMutation && s.status === 'REJECTED' && (
                            <button
                              type="button"
                              onClick={() => onDiscardFailedMutation(s.clientOrderId)}
                              className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-semibold cursor-pointer"
                            >
                              {language === 'tr' ? 'Kaldır' : 'Dismiss'}
                            </button>
                          )}
                        </div>
                      </div>
                      {(s as { lastError?: string }).lastError && (
                        <div className="text-[10px] text-rose-600 dark:text-rose-400 break-words">
                          {(s as { lastError?: string }).lastError}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {(pendingDeletes?.length || 0) > 0 && (
                <div data-testid="drawer-pending-deletes" className="space-y-1">
                  <div className="font-bold text-rose-800 dark:text-rose-300">
                    {language === 'tr' ? `Pozisyon Silmeleri (${pendingDeletes.length})` : `Position Deletions (${pendingDeletes.length})`}
                  </div>
                  {pendingDeletes.map((del) => (
                    <div key={del.clientOrderId} className="px-3 py-2 rounded-lg bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">{del.target.symbol}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300">{del.status}</span>
                          {onDiscardFailedMutation && del.status === 'REJECTED' && (
                            <button
                              type="button"
                              onClick={() => onDiscardFailedMutation(del.clientOrderId)}
                              className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-semibold cursor-pointer"
                            >
                              {language === 'tr' ? 'Kaldır' : 'Dismiss'}
                            </button>
                          )}
                        </div>
                      </div>
                      {(del as { lastError?: string }).lastError && (
                        <div className="text-[10px] text-rose-600 dark:text-rose-400 break-words">
                          {(del as { lastError?: string }).lastError}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {onDrainQueue && (
              <button
                type="button"
                data-testid="drawer-sync-now-btn"
                disabled={drawerSyncState === 'syncing'}
                onClick={async () => {
                  setDrawerSyncState('syncing');
                  try {
                    await onDrainQueue();
                    const remainingQueued = getOfflineMutationQueue().length;
                    const failedCount = getFailedMutationList().length;
                    if (remainingQueued === 0 && failedCount === 0) {
                      setDrawerSyncState('reconciled');
                    } else if (failedCount > 0 && remainingQueued === 0) {
                      setDrawerSyncState('failed');
                    } else {
                      setDrawerSyncState('partial');
                    }
                  } catch {
                    setDrawerSyncState('failed');
                  }
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
              >
                {drawerSyncState === 'syncing'
                  ? (language === 'tr' ? 'Eşitleniyor…' : 'Syncing…')
                  : (language === 'tr' ? 'Şimdi Eşitle' : 'Sync Now')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Portfolio Mode & Storage Sync Status Banner */}
      <div>
        {/* Unified Sync State Banner */}
        <SyncStateBanner
          status={
            (failedMutations?.length || 0) > 0 || mutationStatus === 'FAILED'
              ? 'FAILED'
              : syncStatus === 'offline' || mutationStatus === 'OFFLINE'
                ? 'OFFLINE'
                : mutationStatus === 'RETRYABLE'
                  ? 'RETRYABLE'
                  : (syncStatus === 'syncing' || mutationStatus === 'PENDING')
                    ? 'PENDING'
                    : ((offlineQueueCount || 0) > 0 ? 'OFFLINE' : 'IDLE')
          }
          pendingCount={offlineQueueCount || 0}
          failedCount={failedMutations?.length || 0}
          onSyncNow={onDrainQueue}
          language={language}
        />

        {/* Stale Queued Mutations Banner (24h+ require explicit Apply / Discard) */}
        <StaleMutationsBanner
          onApply={(item) => onRetryFailedMutation && onRetryFailedMutation(item as any)}
          onDiscard={(clientOrderId) => onDiscardFailedMutation && onDiscardFailedMutation(clientOrderId)}
        />

        {/* Failed Mutations Actionable Alert Banner */}
        {failedMutations && failedMutations.length > 0 && (
          <div data-testid="failed-mutations-banner" className="mb-3 p-3 rounded-xl bg-gradient-to-r from-rose-500/15 via-red-500/15 to-orange-500/15 border border-rose-400/80 dark:border-rose-500/60 shadow-xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-base">⚠️</span>
                <span className="font-black text-rose-900 dark:text-rose-200">
                  {failedMutations.length} {language === 'tr' ? 'İşlem Eşitlenemedi' : 'Action(s) Could Not Be Synced'}
                </span>
              </div>
              {onDiscardAllFailedMutations && failedMutations.length > 1 && (
                <button
                  type="button"
                  data-testid="discard-all-failed-actions"
                  onClick={onDiscardAllFailedMutations}
                  className="text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
                >
                  {language === 'tr' ? 'Tümünü Temizle' : 'Discard All'}
                </button>
              )}
            </div>

            <div className="space-y-1.5 pt-1">
              {failedMutations.map((item) => (
                <div key={item.clientOrderId} className="space-y-1">
                  <ActionErrorCard
                    action={item}
                    onRetry={() => onRetryFailedMutation && onRetryFailedMutation(item)}
                    onDiscard={() => onDiscardFailedMutation && onDiscardFailedMutation(item.clientOrderId)}
                    language={language}
                  />
                  {(pendingDeposits || []).some((p) => p.clientOrderId === item.clientOrderId) && (
                    <button
                      type="button"
                      data-testid={`show-pending-deposit-${item.clientOrderId}`}
                      onClick={() => focusPendingDeposit(item.clientOrderId)}
                      className="text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
                    >
                      {language === 'tr' ? 'Defterde göster' : 'Show in ledger'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {pendingBuys && pendingBuys.length > 0 && (
          <div
            data-testid="pending-buys-panel"
            className="mb-3 p-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300/80 dark:border-amber-600/50 shadow-xs space-y-2"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                <span>⏳</span>
                {language === 'tr'
                  ? `Sunucu Onayı Bekleyen Alışlar (${pendingBuys.length})`
                  : `Pending Buy Orders (${pendingBuys.length})`}
              </span>
              <span className="text-[11px] text-amber-700 dark:text-amber-300">
                {language === 'tr'
                  ? 'Onaylanana kadar işlem yapılamaz'
                  : 'Not tradable until server confirms'}
              </span>
            </div>
            <div className="space-y-1.5">
              {pendingBuys.map((p) => {
                const currSym = p.holding.currency === 'USD' ? '$' : '₺';
                const total = p.holding.shares * p.holding.entryPrice;
                const isRejected = p.status === 'REJECTED';
                const tooltip = isRejected
                  ? (language === 'tr'
                      ? 'Sunucu bu alış emrini reddetti. İnceleyin veya silin.'
                      : 'Rejected by server — review or discard.')
                  : (language === 'tr'
                      ? 'Bu alış yerel olarak kaydedildi ve sunucu onaylayana kadar işlem yapılamaz veya onaylı portföye dahil edilmez.'
                      : 'This buy is saved locally and is not tradable or counted as confirmed holdings until the server confirms it.');
                return (
                  <div
                    key={p.clientOrderId}
                    data-testid={`pending-buy-row-${p.clientOrderId}`}
                    data-status={p.status}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/80 dark:bg-gray-900/60 border border-amber-200/80 dark:border-amber-700/40 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-black text-gray-900 dark:text-white">{p.holding.symbol}</span>
                      <span className="font-mono text-gray-600 dark:text-gray-300">
                        {p.holding.shares} × {currSym}{p.holding.entryPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span className="font-mono font-bold text-gray-800 dark:text-gray-200">
                        ({currSym}{total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                      </span>
                    </div>
                    <span
                      data-testid={`pending-buy-badge-${p.clientOrderId}`}
                      title={tooltip}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        isRejected
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200'
                          : 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200'
                      }`}
                    >
                      {isRejected
                        ? (language === 'tr' ? 'Sunucu reddetti' : 'Rejected by server')
                        : (language === 'tr' ? 'Sunucu onayı bekleniyor' : 'Pending server confirmation')}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {pendingSells && pendingSells.length > 0 && (
          <div
            data-testid="pending-sells-panel"
            className="mb-3 p-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300/80 dark:border-amber-600/50 shadow-xs space-y-2"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                <span>⏳</span>
                {language === 'tr'
                  ? `Sunucu Onayı Bekleyen Satışlar (${pendingSells.length})`
                  : `Pending Sell Orders (${pendingSells.length})`}
              </span>
              <span className="text-[11px] text-amber-700 dark:text-amber-300">
                {language === 'tr'
                  ? 'Onaylanana kadar bakiye ve nakit güncellenmez'
                  : 'Holdings and cash update after server confirms'}
              </span>
            </div>
            <div className="space-y-1.5">
              {pendingSells.map((p) => {
                const currSym = p.order.currency === 'USD' ? '$' : '₺';
                const total = p.order.shares * p.order.sellPrice;
                const isRejected = p.status === 'REJECTED';
                const tooltip = isRejected
                  ? (language === 'tr'
                      ? 'Sunucu bu satış emrini reddetti. İnceleyin veya silin.'
                      : 'Rejected by server — review or discard.')
                  : (language === 'tr'
                      ? 'Bu satış yerel olarak kaydedildi; sunucu onaylayana kadar portföy ve kullanılabilir nakit değişmez.'
                      : 'This sell is saved locally; holdings and spendable cash do not change until the server confirms it.');
                return (
                  <div
                    key={p.clientOrderId}
                    data-testid={`pending-sell-row-${p.clientOrderId}`}
                    data-status={p.status}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/80 dark:bg-gray-900/60 border border-amber-200/80 dark:border-amber-700/40 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-black text-gray-900 dark:text-white">{p.order.symbol}</span>
                      <span className="font-mono text-gray-600 dark:text-gray-300">
                        -{p.order.shares} × {currSym}{p.order.sellPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span className="font-mono font-bold text-gray-800 dark:text-gray-200">
                        ({currSym}{total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                      </span>
                    </div>
                    <span
                      data-testid={`pending-sell-badge-${p.clientOrderId}`}
                      title={tooltip}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        isRejected
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200'
                          : 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200'
                      }`}
                    >
                      {isRejected
                        ? (language === 'tr' ? 'Sunucu reddetti' : 'Rejected by server')
                        : (language === 'tr' ? 'Sunucu onayı bekleniyor' : 'Pending server confirmation')}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {pendingDeletes && pendingDeletes.length > 0 && (
          <div
            data-testid="pending-deletes-panel"
            className="mb-3 p-3 rounded-xl bg-rose-50/90 dark:bg-rose-950/30 border border-rose-300/80 dark:border-rose-600/50 shadow-xs space-y-2"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-rose-900 dark:text-rose-200 flex items-center gap-1.5">
                <span>⏳</span>
                {language === 'tr'
                  ? `Sunucu Onayı Bekleyen Silme İşlemleri (${pendingDeletes.length})`
                  : `Pending Position Deletions (${pendingDeletes.length})`}
              </span>
              <span className="text-[11px] text-rose-700 dark:text-rose-300">
                {language === 'tr'
                  ? 'Onaylanana kadar pozisyon listede kalır; geçmiş emir ve transferler korunur'
                  : 'Position remains visible until confirmed; orders and transfers are preserved'}
              </span>
            </div>
            <div className="space-y-1.5">
              {pendingDeletes.map((p) => {
                const isRejected = p.status === 'REJECTED';
                const tooltip = isRejected
                  ? (language === 'tr'
                      ? 'Sunucu bu silme isteğini reddetti. İnceleyin veya silin.'
                      : 'Rejected by server — review or discard.')
                  : (language === 'tr'
                      ? 'Bu silme isteği yerel olarak kaydedildi; sunucu onaylayana kadar pozisyon kaldırılmaz.'
                      : 'This deletion is saved locally; the position is not removed until the server confirms it.');
                return (
                  <div
                    key={p.clientOrderId}
                    data-testid={`pending-delete-row-${p.clientOrderId}`}
                    data-status={p.status}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/80 dark:bg-gray-900/60 border border-rose-200/80 dark:border-rose-700/40 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-black text-gray-900 dark:text-white">{p.target.symbol}</span>
                      {p.target.shares ? (
                        <span className="font-mono text-gray-600 dark:text-gray-300">
                          ({p.target.shares} {language === 'tr' ? 'lot' : 'shares'})
                        </span>
                      ) : null}
                    </div>
                    <span
                      data-testid={`pending-delete-badge-${p.clientOrderId}`}
                      title={tooltip}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        isRejected
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200'
                          : 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200'
                      }`}
                    >
                      {isRejected
                        ? (language === 'tr' ? 'Sunucu reddetti' : 'Rejected by server')
                        : (language === 'tr' ? 'Sunucu onayı bekleniyor' : 'Pending server confirmation')}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {!isGuest ? (
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 sm:p-3 rounded-xl bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 text-xs text-blue-900 dark:text-blue-200 shadow-xs">
            <div className="flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${syncStatus === 'syncing' ? 'bg-amber-400 animate-spin' : 'bg-emerald-500 animate-pulse'}`}></span>
              <span className="font-bold">
                {language === 'tr' ? '☁️ Bulut Hesabınızla Senkronize' : '☁️ Cloud Synchronized'}
              </span>
              <span className="font-mono text-[11px] text-blue-700 dark:text-blue-300">
                ({userEmail || 'Aktif'})
              </span>
            </div>
            <div className="flex items-center gap-2">
              {syncStatus === 'syncing' ? (
                <span className="px-2 py-0.5 rounded bg-blue-200 dark:bg-blue-900 text-blue-800 dark:text-blue-200 text-[11px] font-bold flex items-center gap-1">
                  <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
                  {language === 'tr' ? 'Eşitleniyor...' : 'Syncing...'}
                </span>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-blue-600 dark:text-blue-400 font-medium hidden sm:inline">
                    {language === 'tr' ? 'Tüm cihazlarınızdan otomatik güncellenir' : 'Auto-synced across all your devices'}
                  </span>
                  {onTriggerSync && (
                    <button
                      type="button"
                      onClick={onTriggerSync}
                      className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-[11px] font-bold transition-all flex items-center gap-1 shadow-xs cursor-pointer select-none"
                      title={language === 'tr' ? 'Portföyü Bulutla Şimdi Eşitle' : 'Sync Portfolio with Cloud Now'}
                    >
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                      </svg>
                      <span>{language === 'tr' ? 'Şimdi Eşitle' : 'Sync Now'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : isGuestCustomized ? (
          <div className="flex flex-wrap items-center justify-between gap-2 py-1.5 px-3 rounded-lg bg-slate-100/80 dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] text-[11px] text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-500"></span>
              <span className="font-medium">
                {language === 'tr' ? 'Cihaz Portföyü (Misafir)' : 'Local Device Portfolio (Guest)'}
              </span>
            </div>
            <div className="flex items-center gap-2 ml-auto sm:ml-0">
              {onQuickAdminLogin && (
                <button
                  type="button"
                  onClick={onQuickAdminLogin}
                  className="px-2 py-0.5 text-[11px] font-medium rounded-md bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 hover:bg-emerald-600/25 transition-colors cursor-pointer"
                >
                  {language === 'tr' ? '1-Tık Yönetici' : '1-Tap Admin'}
                </button>
              )}
              {onOpenAuthModal && (
                <button
                  type="button"
                  onClick={onOpenAuthModal}
                  className="px-2 py-0.5 text-[11px] font-medium rounded-md bg-blue-600/15 text-blue-600 dark:text-blue-400 border border-blue-500/25 hover:bg-blue-600/25 transition-colors cursor-pointer"
                >
                  {language === 'tr' ? 'Buluta Yedekle' : 'Backup to Cloud'}
                </button>
              )}
              {onResetToModelPortfolio && (
                <button
                  type="button"
                  onClick={onResetToModelPortfolio}
                  className="px-2 py-0.5 text-[11px] font-medium rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                >
                  {language === 'tr' ? 'Sıfırla' : 'Reset'}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 py-1.5 px-3 rounded-lg bg-slate-100/80 dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] text-[11px] text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-500"></span>
              <span className="font-medium">
                {language === 'tr' ? 'Model Portföy (Örnek)' : 'Model Portfolio (Demo)'}
              </span>
            </div>
            <div className="flex items-center gap-2 ml-auto sm:ml-0">
              {onQuickAdminLogin && (
                <button
                  type="button"
                  onClick={onQuickAdminLogin}
                  className="px-2 py-0.5 text-[11px] font-medium rounded-md bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 hover:bg-emerald-600/25 transition-colors cursor-pointer"
                >
                  {language === 'tr' ? '1-Tık Yönetici' : '1-Tap Admin'}
                </button>
              )}
              {onOpenAuthModal && (
                <button
                  type="button"
                  onClick={onOpenAuthModal}
                  className="px-2 py-0.5 text-[11px] font-medium rounded-md bg-blue-600/15 text-blue-600 dark:text-blue-400 border border-blue-500/25 hover:bg-blue-600/25 transition-colors cursor-pointer"
                >
                  {language === 'tr' ? 'Giriş Yap / Kaydol' : 'Sign In / Register'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 4-Card Hero Verdict Row matching sample */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Card 1: Total Portfolio Value */}
        <div
          className="col-span-2 sm:col-span-1 bg-white dark:bg-[#0F1624] rounded-xl p-4 sm:p-5 border border-slate-200 dark:border-[#1E293B] flex flex-col justify-between"
        >
          <div>
            <div className="flex justify-between items-center text-xs font-medium text-slate-500 dark:text-slate-400 gap-2">
              <button
                type="button"
                onClick={() => selectPortfolioSubTab('holdings')}
                className="text-left hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer truncate"
              >
                {language === 'tr' ? 'Toplam Portföy Değeri' : 'Total Portfolio Value'}
              </button>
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
            <button
              type="button"
              onClick={() => selectPortfolioSubTab('holdings')}
              className="mt-2.5 text-2xl font-semibold font-mono num-tabular text-slate-900 dark:text-white text-left w-full cursor-pointer tracking-tight"
            >
              {formatCurr(totalValDisplay)}
            </button>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-3 flex items-center justify-between gap-2 font-mono num-tabular">
            <span>
              {language === 'tr' ? 'Hisse:' : 'Eq:'} {formatCurr(totalStockDisplay)}
            </span>
            {totalAnnualDivTRY > 0 && (
              <span className="text-emerald-400 font-medium">
                +{formatCurr(totalAnnualDivDisplay)}/{language === 'tr' ? 'yıl' : 'yr'}
              </span>
            )}
          </div>
        </div>

        {/* Card 2: Net P&L & Invested Capital */}
        <div className="col-span-1 bg-white dark:bg-[#0F1624] rounded-xl p-4 sm:p-5 border border-slate-200 dark:border-[#1E293B] flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center text-xs font-medium text-slate-500 dark:text-slate-400 gap-2">
              <span className="truncate">{language === 'tr' ? 'Net Getiri' : 'Net P&L'}</span>
              <button
                type="button"
                onClick={() => setIsDepositModalOpen(true)}
                className="text-[11px] font-medium text-blue-500 hover:underline shrink-0 inline-flex items-center gap-0.5 cursor-pointer"
                title={language === 'tr' ? 'Sermaye girişi veya çekimi kaydet' : 'Record capital deposit or withdrawal'}
              >
                <Plus className="w-3 h-3" strokeWidth={2} />
                <span>{language === 'tr' ? 'Yatır' : 'Deposit'}</span>
              </button>
            </div>
            <div className="mt-2.5 flex items-baseline gap-2 flex-wrap">
              <span className={`text-2xl font-semibold font-mono num-tabular tracking-tight ${trueRoiAmountTRY >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {trueRoiAmountTRY >= 0 ? '+' : ''}{formatCurr(trueRoiDisplay)}
              </span>
              <span className={`text-xs font-mono num-tabular font-medium ${trueRoiAmountTRY >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                ({trueRoiPercent >= 0 ? '+' : ''}{trueRoiPercent.toFixed(2)}%)
              </span>
            </div>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-3 flex items-center justify-between gap-1 font-mono num-tabular">
            <span className="truncate">
              {language === 'tr' ? 'Yatırılan Sermaye: ' : 'Deposited: '}{formatCurr(totalDepositedDisplay)}
            </span>
            <button
              type="button"
              onClick={() => setShowTransfers(!showTransfers)}
              className="text-[10px] text-blue-500 hover:underline shrink-0 cursor-pointer font-sans"
            >
              {showTransfers ? (language === 'tr' ? 'Gizle' : 'Hide') : (language === 'tr' ? 'Detay' : 'Inflows')}
            </button>
          </div>
        </div>

        {/* Card 3: Available Cash */}
        <div className="col-span-1 bg-white dark:bg-[#0F1624] rounded-xl p-4 sm:p-5 border border-slate-200 dark:border-[#1E293B] flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center text-xs font-medium text-slate-500 dark:text-slate-400 gap-2">
              <button
                type="button"
                onClick={() => selectPortfolioSubTab('ledger')}
                className="truncate text-left hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                {language === 'tr' ? 'Kullanılabilir Nakit' : 'Available Cash'}
              </button>
              <button
                type="button"
                onClick={() => setIsDepositModalOpen(true)}
                className="text-[11px] font-medium text-blue-500 hover:underline shrink-0 cursor-pointer inline-flex items-center gap-0.5"
              >
                <Plus className="w-3 h-3" strokeWidth={2} />
                <span>Transfer</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => selectPortfolioSubTab('ledger')}
              className="mt-2.5 text-left w-full cursor-pointer"
            >
              {ledgerCash.isLedgerEmpty ? (
                <span data-testid="spendable-cash" className="text-2xl font-semibold font-mono num-tabular text-slate-900 dark:text-white tracking-tight">
                  —
                </span>
              ) : (hasUsAssets || Math.abs(cashValUSD) >= 0.01) ? (
                <div data-testid="spendable-cash" className="space-y-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 font-mono num-tabular tracking-tight">
                    <span
                      className={`text-xl font-semibold ${
                        Math.abs(cashValTRY) >= 0.01
                          ? 'text-slate-900 dark:text-white'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {formatCurr(cashValTRY, 'TRY')}
                    </span>
                    <span className="text-xs text-slate-400 dark:text-slate-600">+</span>
                    <span
                      className={`text-xl font-semibold ${
                        Math.abs(cashValUSD) >= 0.01
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {formatCurr(cashValUSD, 'USD')}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono num-tabular text-slate-400 dark:text-slate-500">
                    {language === 'tr' ? 'Toplam' : 'Total'} ≈ {formatCurr(cashDisplay)}
                  </div>
                </div>
              ) : (
                <span data-testid="spendable-cash" className="text-2xl font-semibold font-mono num-tabular text-slate-900 dark:text-white tracking-tight">
                  {formatCurr(cashValTRY, 'TRY')}
                </span>
              )}
            </button>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-3 flex justify-between items-center font-mono num-tabular">
            <span>
              {totalValTRY > 0 ? ((totalCashTRY / totalValTRY) * 100).toFixed(0) : 0}% {language === 'tr' ? 'likit' : 'liquid'}
            </span>
            {recordedDepositsUSD > 0 && Math.abs(usdFxGainTRY) >= 1 && (
              <span
                className={`text-[10px] font-mono num-tabular ${
                  usdFxGainTRY >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
                title={
                  language === 'tr'
                    ? `USD giriş maliyeti: ₺${recordedDepositsUsdCostTRY.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}`
                    : `USD entry cost basis: ₺${recordedDepositsUsdCostTRY.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
                }
              >
                {language === 'tr' ? 'Kur' : 'FX'}: {usdFxGainTRY >= 0 ? '+' : ''}
                {formatCurr(usdFxGainTRY, 'TRY')}
              </span>
            )}
            {!ledgerCash.hasRecordHistory && !ledgerCash.isLedgerEmpty && (
              <span className="text-[10px] text-amber-400 font-sans inline-flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" />
                <span>{language === 'tr' ? 'Emirden' : 'Inferred'}</span>
              </span>
            )}
          </div>
        </div>

        {/* Card 4: Realized YTD */}
        <div className="col-span-2 sm:col-span-1 bg-white dark:bg-[#0F1624] rounded-xl p-4 sm:p-5 border border-slate-200 dark:border-[#1E293B] flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center text-xs font-medium text-slate-500 dark:text-slate-400 gap-2">
              <button
                type="button"
                onClick={() => selectPortfolioSubTab('realized')}
                className="truncate text-left hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                {language === 'tr' ? 'Gerçekleşen Kâr (YTD)' : 'Realized YTD'}
              </button>
              <button
                type="button"
                onClick={() => {
                  selectPortfolioSubTab('realized');
                  setShowRealized(true);
                }}
                className="text-[11px] text-blue-500 hover:underline font-medium cursor-pointer shrink-0 inline-flex items-center gap-0.5"
              >
                <span>{language === 'tr' ? 'Defter' : 'Journal'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => selectPortfolioSubTab('realized')}
              className={`mt-2.5 text-2xl font-semibold font-mono num-tabular truncate text-left w-full cursor-pointer tracking-tight ${totalRealizedPnlTRY > 0 ? 'text-emerald-400' : totalRealizedPnlTRY < 0 ? 'text-rose-400' : 'text-slate-900 dark:text-white'}`}
            >
              {totalRealizedPnlTRY > 0 ? '+' : ''}{formatCurr(totalRealizedDisplay)}
            </button>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-3 font-mono num-tabular flex items-center justify-between">
            <span>
              {realizedTrades.length > 0
                ? (language === 'tr' ? `${realizedTrades.length} İşlem Kapatıldı` : `${realizedTrades.length} Closed Trades`)
                : (language === 'tr' ? 'İşlem Yok' : 'None Yet')}
            </span>
          </div>
        </div>
      </div>

      {/* Quiet Institutional Sub-Tab Strip */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-[#1E293B] overflow-x-auto no-scrollbar touch-pan-x">
        <button
          type="button"
          onClick={() => selectPortfolioSubTab('holdings')}
          className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer border-b-2 -mb-px ${
            portfolioSubTab === 'holdings'
              ? 'border-blue-500 text-slate-900 dark:text-white font-semibold'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Briefcase className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
          <span>{language === 'tr' ? 'Varlıklar' : 'Holdings'}</span>
          <span className="font-mono num-tabular text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#162238] text-slate-600 dark:text-slate-300">
            {cleanPortfolio.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectPortfolioSubTab('ledger')}
          className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer border-b-2 -mb-px ${
            portfolioSubTab === 'ledger'
              ? 'border-blue-500 text-slate-900 dark:text-white font-semibold'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Wallet className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
          <span>{language === 'tr' ? 'Nakit Defteri' : 'Cash Ledger'}</span>
          <span className="font-mono num-tabular text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#162238] text-slate-600 dark:text-slate-300">
            {effectiveTransfers.length + effectiveOrders.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectPortfolioSubTab('realized')}
          className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer border-b-2 -mb-px ${
            portfolioSubTab === 'realized'
              ? 'border-blue-500 text-slate-900 dark:text-white font-semibold'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <TrendingUp className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
          <span>{language === 'tr' ? 'Gerçekleşen K/Z' : 'Realized Journal'}</span>
          <span className="font-mono num-tabular text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#162238] text-slate-600 dark:text-slate-300">
            {effectiveRealizedTrades.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectPortfolioSubTab('dca')}
          className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer border-b-2 -mb-px ${
            portfolioSubTab === 'dca'
              ? 'border-blue-500 text-slate-900 dark:text-white font-semibold'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <Calculator className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
          <span>{language === 'tr' ? 'DCA Motoru' : 'DCA Engine'}</span>
          <span className="font-mono num-tabular text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#162238] text-slate-600 dark:text-slate-300">
            {dcaEligibleHoldings.length > 0 ? dcaEligibleHoldings.length : 'Lab'}
          </span>
        </button>
      </div>

      {/* SUB-TAB 1: HOLDINGS & TRANCHES */}
      {portfolioSubTab === 'holdings' && (
        <div className="space-y-4 animate-in fade-in duration-200">
          {/* Portfolio Performance & Allocation Bento Row */}
          <PortfolioCommandBento
            portfolio={cleanPortfolio}
            orders={orders}
            totalValDisplay={totalValDisplay}
            totalStockDisplay={totalStockDisplay}
            cashDisplay={cashDisplay}
            totalCostDisplay={totalCostDisplay}
            currencyMode={currencyMode}
            usdTryRate={usdTryRate}
            sectorProfiles={sectorRisk.profiles}
            language={language}
          />

      {/* Sector Concentration & Risk Matrix (Pro Mode Only) */}
      {!isSimpleMode && (
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm overflow-hidden p-5 space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 pb-3 border-b border-gray-100 dark:border-gray-700">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                <span>📊</span>
                <span>Sector Risk & Concentration Matrix</span>
              </h3>
              {sectorRisk.isHighConcentration ? (
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-400 border border-rose-300 dark:border-rose-800 animate-pulse">
                  ⚠️ High Sector Concentration
                </span>
              ) : (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800">
                  ✅ Balanced Exposure
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Risk control threshold: single sector exposure exceeding 35% of total invested capital.
            </p>
          </div>
          <button
            onClick={() => setShowSectorRisk(!showSectorRisk)}
            className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
          >
            {showSectorRisk ? 'Collapse Matrix' : 'Expand Matrix'}
          </button>
        </div>

        {showSectorRisk && (
          <div className="space-y-4 pt-1">
            {sectorRisk.isHighConcentration && sectorRisk.highestSector && (
              <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs flex items-start gap-2.5">
                <span className="text-base">⚠️</span>
                <div className="text-amber-900 dark:text-amber-200 leading-relaxed">
                  <span className="font-bold">Portfolio Concentration Alert: </span>
                  Your holdings in <span className="font-black text-amber-950 dark:text-white underline">{sectorRisk.highestSector.sector}</span> represent <span className="font-black text-rose-600 dark:text-rose-400">{sectorRisk.highestSector.weightPercent.toFixed(1)}%</span> of total portfolio equity ({sectorRisk.highestSector.symbols.join(', ')}). A systemic rate or policy shock causes synchronized portfolio drawdown. Consider reallocating cash toward non-correlated sectors (e.g., BIMAS, THYAO, ASELS, TUPRS).
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {sectorRisk.profiles.map((sec, idx) => (
                <div key={idx} className="p-3.5 rounded-xl bg-gray-50 dark:bg-gray-750 border border-gray-200/70 dark:border-gray-700 flex flex-col justify-between">
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <span className="font-bold text-gray-900 dark:text-white text-xs block">
                         {sec.sector}
                       </span>
                       <div className="text-[10px] text-gray-400 flex flex-wrap gap-1 mt-0.5">
                         {sec.symbols.map((sym, sIdx) => (
                           <button
                             key={sIdx}
                             onClick={() => onSelectTicker?.(sym)}
                             className="hover:text-blue-500 hover:underline cursor-pointer transition-colors"
                             title={`Click to view ${sym} chart & indicators`}
                           >
                             {sym}{sIdx < sec.symbols.length - 1 ? ' ·' : ''}
                           </button>
                         ))}
                       </div>
                    </div>
                    <span className={`text-xs font-black px-2 py-0.5 rounded-md ${
                      sec.isOverweight
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-400 font-black'
                        : 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 font-bold'
                    }`}>
                      {sec.weightPercent.toFixed(1)}%
                    </span>
                  </div>

                  <div className="space-y-1 mt-1">
                    <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(100, sec.weightPercent)}%`,
                          backgroundColor: sec.color
                        }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] text-gray-500">
                      <span>Allocation Basis:</span>
                      <span className="font-mono font-semibold">{formatCurr(currencyMode === 'USD' ? sec.totalMarketValTRY / usdTryRate : sec.totalMarketValTRY)}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      )}

      {/* Holdings Table (Sample-Faithful Clean Institutional Card) */}
      <div className="bg-white dark:bg-[#0F1624] rounded-xl border border-slate-200 dark:border-[#1E293B] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B] flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div className="flex items-center gap-2.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {language === 'tr' ? 'Varlıklarım' : 'Holdings'}
            </h3>
            <span className="font-mono num-tabular text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#162238] text-slate-500 dark:text-slate-400">
              {cleanPortfolio.length}
            </span>
          </div>
          <div className="flex items-center flex-wrap sm:flex-nowrap gap-2 w-full sm:w-auto justify-between sm:justify-end">
            {/* View Mode Toggle: Compact vs Detailed */}
            <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B]">
              <button
                type="button"
                onClick={() => setIsCompactTable(true)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                  isCompactTable
                    ? 'bg-white dark:bg-[#162238] text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {language === 'tr' ? 'Özet' : 'Compact'}
              </button>
              <button
                type="button"
                onClick={() => setIsCompactTable(false)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                  !isCompactTable
                    ? 'bg-white dark:bg-[#162238] text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {language === 'tr' ? 'Detaylı' : 'Detailed'}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsPortfolioBriefOpen(true)}
              className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer bg-slate-100 dark:bg-[#162238] hover:bg-slate-200 dark:hover:bg-[#1E293B] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#1E293B] shrink-0"
              title={language === 'tr' ? 'Bütünsel portföy yönetici özeti ve AI değerlendirmesi' : 'Whole-portfolio executive brief & AI health analysis'}
            >
              <FileBarChart2 className="w-3.5 h-3.5 text-blue-400" strokeWidth={1.75} />
              <span>{language === 'tr' ? 'Portföy Özeti' : 'Brief'}</span>
            </button>

            {onAddHoldingClick && (
              <button
                data-testid="open-add-holding-modal"
                onClick={onAddHoldingClick}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                <span>{language === 'tr' ? 'Pozisyon Ekle' : 'Add Holding'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile View: Dedicated Card List (< 768px, eliminates horizontal scroll completely) */}
        <div className="md:hidden divide-y divide-slate-200 dark:divide-[#1E293B]">
          {cleanPortfolio.map((item, idx) => {
            const isProfit = item.pnlPercent >= 0;
            const formattedBoughtDate = item.entryDate 
              ? new Date(item.entryDate).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' })
              : '24.09.2026';
            const daysHeld = computeDaysHeld(item.entryDate);
            const lots = getBuyLotsForHolding(item);
            const isExpanded = !!expandedLots[item.symbol];
            const cleanSym = item.symbol.replace('.IS', '').trim().toUpperCase();
            const symbolSwingGains = swingGainsBySymbol[cleanSym] || 0;
            const isHouseMoney = item.entryPrice <= 0.05 || (item.shares > 0 && symbolSwingGains > 0 && (item.shares * item.entryPrice) <= symbolSwingGains);
            const matchedSig = signals?.find(s => s.symbol.replace('.IS', '').trim().toUpperCase() === cleanSym);
            const effTarget = item.targetPrice && item.targetPrice > 0
              ? item.targetPrice
              : (item.stopLoss > 0 && item.entryPrice > item.stopLoss
                  ? Number((item.entryPrice + 2 * (item.entryPrice - item.stopLoss)).toFixed(2))
                  : Number((item.entryPrice * 1.10).toFixed(2)));
            const timing = calculateExitDate(item.entryDate, item.strategyType || 'SWING', item.isDividend);

            return (
              <div key={`m-${item.symbol || idx}`} className="p-4 space-y-3 bg-white dark:bg-[#0F1624]">
                {/* Header: Symbol, Market, Date & Total Value */}
                <div className="flex justify-between items-start gap-2">
                  <div 
                    onClick={() => onSelectTicker?.(item.symbol)}
                    className="cursor-pointer group/holding select-none touch-manipulation flex-1 min-w-0"
                    title={language === 'tr' ? `${item.symbol} grafik ve indikatörleri görüntüle` : `View ${item.symbol} chart & indicators`}
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTicker?.(item.symbol);
                        }}
                        className="font-semibold text-base text-slate-900 dark:text-white group-hover/holding:text-blue-600 dark:group-hover/holding:text-blue-400 flex items-center gap-1 py-0.5 cursor-pointer"
                      >
                        <span className="group-hover/holding:underline underline-offset-2">{item.symbol}</span>
                        <TrendingUp className="w-3.5 h-3.5 text-blue-500" strokeWidth={1.75} />
                      </button>
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#162238] text-slate-600 dark:text-slate-300">
                        {item.market}
                      </span>
                      {/* Prominent Mobile Chart Quick-Tap Pill */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTicker?.(item.symbol);
                        }}
                        className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/12 dark:hover:bg-blue-500/20 text-blue-600 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30 inline-flex items-center gap-1 cursor-pointer transition-colors"
                        title={language === 'tr' ? `${item.symbol} grafiğini aç` : `Open ${item.symbol} chart`}
                      >
                        <BarChart2 className="w-3 h-3" strokeWidth={1.75} />
                        <span>{language === 'tr' ? 'Grafik' : 'Chart'}</span>
                      </button>
                      {/* Interactive Strategy Mode Toggle: Trade ⇄ Recovery/DCA ⇄ Core ⇄ Dividend */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleStrategyType?.(item.symbol);
                        }}
                        className={`text-[10px] font-black px-2 py-0.5 rounded-lg border flex items-center gap-1 cursor-pointer transition-all active:scale-95 shadow-xs ${
                          item.strategyType === 'RECOVERY_DCA'
                            ? 'bg-orange-100 hover:bg-orange-200 dark:bg-orange-950/70 dark:hover:bg-orange-900/80 text-orange-800 dark:text-orange-300 border-orange-300 dark:border-orange-700'
                            : item.strategyType === 'CORE'
                              ? 'bg-indigo-100 hover:bg-indigo-200 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/80 text-indigo-800 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700'
                              : item.isDividend
                                ? 'bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/70 dark:hover:bg-amber-900/80 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                                : 'bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/70 dark:hover:bg-blue-900/80 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                        }`}
                        title={
                          item.strategyType === 'RECOVERY_DCA'
                            ? (language === 'tr' ? "Kurtarma / DCA (başabaş çıkış hedefi). Core'a çevirmek için dokunun" : "Recovery / DCA (breakeven exit goal). Tap to switch to Core")
                            : item.strategyType === 'CORE'
                              ? (language === 'tr' ? "Uzun vadeli Core pozisyon. Temettü'ye çevirmek için dokunun" : "Long-term Core position. Tap to switch to Dividend")
                              : item.isDividend
                                ? (language === 'tr' ? "Şu an Temettü modunda. Swing Trade'e çevirmek için dokunun" : "Currently Dividend. Tap to switch to Swing Trade")
                                : (language === 'tr' ? "Şu an Swing Trade modunda. Kurtarma / DCA'ya çevirmek için dokunun" : "Currently Swing Trade. Tap to switch to Recovery / DCA")
                        }
                      >
                        <span>
                          {item.strategyType === 'RECOVERY_DCA'
                            ? (language === 'tr' ? '🛟 Kurtarma/DCA' : '🛟 Recovery/DCA')
                            : item.strategyType === 'CORE'
                              ? '💎 Core'
                              : item.isDividend
                                ? (language === 'tr' ? '💰 Temettü' : '💰 Dividend')
                                : '⚡ Trade'}
                        </span>
                        <span className="text-[9px] opacity-60">⇄</span>
                      </button>
                      {item.strategyType === 'RECOVERY_DCA' && item.entryPrice > 0 && (
                        <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md border ${
                          item.currentPrice >= item.entryPrice
                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                            : 'bg-orange-500/10 text-orange-300 border-orange-500/25'
                        }`}>
                          {item.currentPrice >= item.entryPrice
                            ? (language === 'tr' ? '✅ Başabaş (Çıkışa Hazır)' : '✅ At Breakeven')
                            : `🎯 ${language === 'tr' ? 'Çıkış' : 'Exit'}: ${item.market === 'US' ? '$' : '₺'}${item.entryPrice.toFixed(2)} (+${(((item.entryPrice - item.currentPrice) / Math.max(item.currentPrice, 0.0001)) * 100).toFixed(1)}%)`}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                      <span className="truncate max-w-[150px] group-hover/holding:underline">{item.name}</span>
                      <span>·</span>
                      <span className="text-gray-400 font-mono text-[11px]">{formattedBoughtDate} {daysHeld ? `(${daysHeld}g)` : ''}</span>
                      {(() => {
                        const orb = getOrbForSymbol(item.symbol);
                        if (!orb || orb.gapPercent === null || orb.gapPercent === undefined) return null;
                        const isUp = orb.gapPercent >= 0;
                        return (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded border inline-flex items-center gap-1 ${
                              orb.orbStatus === 'Broke High'
                                ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300 border-blue-300 dark:border-blue-700 animate-pulse'
                                : isUp
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                  : 'bg-rose-50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                            }`}
                            title={`10:00 ORB Açılış: ${orb.orbStatus} (${orb.gapType})`}
                          >
                            <span>{orb.orbStatus === 'Broke High' ? '⚡ 15m Zirve' : (isUp ? '🟢 10:00' : '🔴 10:00')}</span>
                            <span>{isUp ? '+' : ''}{orb.gapPercent.toFixed(1)}%</span>
                          </span>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-base font-black text-gray-900 dark:text-white font-mono">
                      {formatCurr(item.currentValue, item.currency)}
                    </div>
                    <div className="text-xs font-bold text-gray-500">
                      {item.shares.toLocaleString()} lot
                    </div>
                    {renderReservedSharesBadge(item)}
                  </div>
                </div>

                {/* Metrics Grid: Fiyat/Maliyet & Net K/Z */}
                <div className="grid grid-cols-2 gap-2 bg-gray-50 dark:bg-gray-750/70 p-2.5 rounded-xl border border-gray-100 dark:border-gray-700 text-xs">
                  <div 
                    onClick={() => onSelectTicker?.(item.symbol)}
                    className="cursor-pointer group/price select-none touch-manipulation"
                    title={language === 'tr' ? `${item.symbol} grafiği ve indikatörleri aç` : `Open ${item.symbol} chart & indicators`}
                  >
                    <div className="text-[10px] uppercase font-bold text-gray-400 flex items-center justify-between">
                      <span>Güncel / Maliyet</span>
                      <span className="text-[9px] text-blue-500 font-mono group-hover/price:underline">Grafik ↗</span>
                    </div>
                    <div className="font-bold text-gray-900 dark:text-white mt-0.5 group-hover/price:text-blue-600 dark:group-hover/price:text-blue-400 transition-colors">
                      {formatCurr(item.currentPrice, item.currency)}
                    </div>
                    <div className="text-[11px] text-gray-500 flex items-center gap-1 flex-wrap">
                      <span>Mal: {formatCurr(item.entryPrice, item.currency)}</span>
                      {item.adjustedBreakEven !== undefined && item.adjustedBreakEven !== null && item.adjustedBreakEven < item.entryPrice && (
                        <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400" title="Düzeltilmiş Net Başabaş">
                          (Net: {formatCurr(item.adjustedBreakEven, item.currency)})
                        </span>
                      )}
                      {symbolSwingGains > 0 && (item.adjustedBreakEven === undefined || item.adjustedBreakEven === null) && (
                        <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-1 py-0.5 rounded border border-emerald-200 dark:border-emerald-800" title={language === 'tr' ? 'Kâr İndirimi ile Düşürülmüş Maliyet' : 'Cost reduced by realized swing gains'}>
                          (-{formatCurr(symbolSwingGains, item.currency)})
                        </span>
                      )}
                    </div>
                    {isHouseMoney && (
                      <span className="inline-flex items-center gap-1 text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 animate-pulse mt-0.5">
                        👑 Bedava Hisse (House Money)
                      </span>
                    )}
                  </div>

                  <div className="text-right">
                    <div className="text-[10px] uppercase font-bold text-gray-400">Net Kâr / Zarar</div>
                    <div className={`font-black mt-0.5 ${isProfit ? 'text-emerald-500' : 'text-rose-500'}`}>
                      {isProfit ? '+' : ''}{formatCurr(item.pnlAmount, item.currency)}
                    </div>
                    <span className={`inline-block text-[10px] font-black px-1.5 py-0.5 rounded mt-0.5 ${
                      isProfit ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400' : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400'
                    }`}>
                      {isProfit ? '▲ +' : '▼ '}{item.pnlPercent.toFixed(2)}%
                    </span>
                  </div>
                </div>

                {/* Risk & Target Badges */}
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs pt-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {/* Stop Loss status */}
                    {item.isDividend ? (
                      <span className="text-[10px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 px-2 py-0.5 rounded border border-purple-200 dark:border-purple-800">
                        💎 DCA Modu
                      </span>
                    ) : item.stopLoss >= item.entryPrice ? (
                      <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-300 dark:border-emerald-700">
                        🛡️ Stop: {formatCurr(item.stopLoss, item.currency)} (Free)
                      </span>
                    ) : (
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                        item.distanceToStop < 3 && item.stopLoss > 0
                          ? 'bg-rose-500 text-white border-rose-600 animate-pulse'
                          : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-600'
                      }`}>
                        🛑 Stop: {item.stopLoss > 0 ? formatCurr(item.stopLoss, item.currency) : 'Trailing'}
                      </span>
                    )}

                    {/* Target */}
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 font-mono">
                      🎯 {formatCurr(effTarget, item.currency)}
                    </span>

                    {/* Personal TP Target T0 */}
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded border font-mono ${
                      item.pnlPercent >= 3.0 && item.pnlPercent <= 5.0
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border-amber-300 dark:border-amber-700 animate-pulse'
                        : item.pnlPercent > 5.0
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                          : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border-amber-200 dark:border-amber-800/60'
                    }`} title="Kişisel Hızlı Kâr Hedefi (+%3-%4)">
                      ⚡ T0 (%3-4): {formatCurr(item.entryPrice * 1.035, item.currency)}
                      {item.pnlPercent >= 3.0 && <span className="ml-0.5">✓</span>}
                    </span>

                    {/* Effective R:R Badge */}
                    {(() => {
                      const effRisk = item.stopLoss > 0 && item.entryPrice > item.stopLoss ? (item.entryPrice - item.stopLoss) : 0;
                      const effReward = effTarget > item.entryPrice ? (effTarget - item.entryPrice) : 0;
                      const effectiveRR = effRisk > 0 ? (effReward / effRisk).toFixed(1) : null;
                      if (!effectiveRR || item.isDividend) return null;
                      return (
                        <span className="text-[9px] font-black px-1.5 py-0.5 rounded border bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800">
                          ⚡ R:R {effectiveRR}x
                        </span>
                      );
                    })()}
                  </div>

                  {/* Vade / DCA Zone Badge */}
                  <div>
                    {item.dcaZone === 'BUY' ? (
                      <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950 px-2 py-0.5 rounded border border-emerald-300 dark:border-emerald-700">
                        🎯 ALIM BÖLGESİ
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-700/60 px-2 py-0.5 rounded">
                        ⏳ {timing.label}
                      </span>
                    )}
                  </div>
                </div>

                {/* Mobile Action Buttons & Lot Accordion */}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-gray-100 dark:border-gray-750">
                  <button
                    type="button"
                    onClick={() => toggleLots(item.symbol)}
                    className="text-xs font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1 cursor-pointer py-1"
                  >
                    <span>📦 {lots.length} Lot</span>
                    <svg className={`w-3 h-3 transform transition-transform ${isExpanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      data-testid={`mobile-trade-holding-${cleanSym}`}
                      onClick={() => onTradeHolding?.(item, 'BUY')}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-black bg-blue-600 hover:bg-blue-700 active:scale-95 text-white shadow-xs flex items-center gap-1 cursor-pointer"
                      title={language === 'tr' ? 'Alım Ekle (DCA)' : 'Buy More (DCA)'}
                    >
                      <span>⚡ Al / DCA</span>
                    </button>
                    <button
                      type="button"
                      data-testid={`mobile-sell-holding-${cleanSym}`}
                      onClick={() => onTradeHolding?.(item, 'SELL')}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-black bg-rose-600 hover:bg-rose-700 active:scale-95 text-white shadow-xs flex items-center gap-1 cursor-pointer"
                      title={language === 'tr' ? 'Hisse Sat / Pozisyon Kapat' : 'Sell Shares / Close Position'}
                    >
                      <span>🔴 Sat</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenCoPilot?.(item)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 flex items-center gap-1 cursor-pointer"
                      title="Detaylı Brifing & Pozisyon Analizi"
                    >
                      <span>📋</span>
                      <span>Brief</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedPlaybookHolding(item)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-black bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 flex items-center gap-1 cursor-pointer transition-all active:scale-95 shadow-xs"
                      title={language === 'tr' ? 'Otonom Kâr Al & Geri Toplama (Playbook)' : 'Scale-Out & Pullback Rebuy Playbook'}
                    >
                      <span>📋</span>
                      <span>Playbook</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleStrategyType?.(item.symbol)}
                      className={`px-2 py-1.5 rounded-lg text-xs font-bold border flex items-center gap-1 cursor-pointer transition-all active:scale-95 shadow-xs ${
                        item.isDividend
                          ? 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                          : 'bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                      }`}
                      title={item.isDividend ? (language === 'tr' ? "Swing Trade moduna çevir" : "Switch to Swing Trade") : (language === 'tr' ? "Temettü (DCA) moduna çevir" : "Switch to Dividend")}
                    >
                      <span>⇄</span>
                      <span>{item.isDividend ? (language === 'tr' ? 'Trade' : 'Swing') : (language === 'tr' ? 'Temettü' : 'Div')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid={`mobile-remove-holding-${item.symbol}`}
                      disabled={!isGuest && !item.id}
                      onClick={() => handleRemove(item.id, item.symbol)}
                      className="p-1.5 text-gray-400 hover:text-rose-600 rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      title="Sil"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </div>
                </div>

                {/* Mobile Expanded Lots View */}
                {isExpanded && (
                  <div className="bg-blue-50/40 dark:bg-blue-950/30 p-2.5 rounded-xl border border-blue-200 dark:border-blue-900/60 space-y-2 mt-2">
                    <div className="text-xs font-black text-gray-800 dark:text-gray-200 flex justify-between items-center">
                      <span>📦 {language === 'tr' ? 'Alım Kademeleri & Lot Dağılımı' : 'Purchase Tranches Breakdown'}</span>
                      <button
                        type="button"
                        onClick={() => onTradeHolding?.(item)}
                        className="text-[11px] text-blue-600 font-bold hover:underline"
                      >
                        + {language === 'tr' ? 'Yeni Kademe' : 'New Tranche'}
                      </button>
                    </div>

                    {/* Mobile DCA Offset & Breakeven Engine */}
                    {lots.length > 1 && (
                      <DcaOffsetEngine
                        symbol={item.symbol}
                        name={item.name}
                        currency={item.currency}
                        totalShares={item.shares}
                        avgEntryPrice={item.entryPrice}
                        currentPrice={item.currentPrice}
                        totalCost={item.totalCost}
                        currentValue={item.currentValue}
                        isDividend={item.isDividend}
                        lots={lots}
                        formatCurr={formatCurr}
                        onTradeHolding={() => onTradeHolding?.(item)}
                      />
                    )}

                    <div className="space-y-1.5">
                      {lots.map(lot => (
                        <div key={lot.id} className="bg-white dark:bg-gray-800 p-2 rounded-lg border border-gray-100 dark:border-gray-700 flex justify-between items-center text-[11px]">
                          <div>
                            <div className="font-bold text-gray-900 dark:text-white">
                              Lot #{lot.lotNumber}: +{lot.shares} lot @ {formatCurr(lot.price, item.currency)}
                            </div>
                            <div className="text-gray-400 text-[10px]">{lot.date}</div>
                          </div>
                          <div className="text-right">
                            <div className="font-bold font-mono">{formatCurr(lot.currentValue, item.currency)}</div>
                            <div className="text-[10px] text-gray-400 font-mono">
                              {language === 'tr' ? 'Maliyet:' : 'Cost:'} {formatCurr(lot.totalCost, item.currency)}
                            </div>
                            <div className={`font-bold ${lot.pnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                              {lot.pnl >= 0 ? '+' : ''}{lot.pnlPct.toFixed(2)}%
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Mobile Closed Lots / Realized Scalps Section */}
                    {(() => {
                      const closedLots = getClosedLotsForHolding(item);
                      if (!closedLots || closedLots.length === 0) return null;
                      return (
                        <div className="mt-2.5 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
                          <div className="flex justify-between items-center text-[11px] font-bold text-slate-700 dark:text-slate-300">
                            <span className="flex items-center gap-1">
                              <span>🏷️</span>
                              <span>{language === 'tr' ? 'Kapatılan Satışlar / Scalp' : 'Closed Sells / Scalps'}</span>
                            </span>
                            <span className="text-[10px] text-emerald-600 font-mono">
                              {closedLots.length} {language === 'tr' ? 'İşlem' : 'Trades'}
                            </span>
                          </div>
                          <div className="space-y-1">
                            {closedLots.map((cLot, cIdx) => (
                              <div key={cIdx} className="bg-white dark:bg-gray-800 p-2 rounded border border-gray-100 dark:border-gray-700 flex justify-between items-center text-[10px]">
                                <div>
                                  <div className="font-bold text-gray-900 dark:text-white">
                                    {cLot.shares} lot: Alış {formatCurr(cLot.buyPrice, item.currency)} ➔ Satış {formatCurr(cLot.sellPrice, item.currency)}
                                  </div>
                                  <div className="text-gray-400 text-[9px]">{cLot.date} · {cLot.note}</div>
                                </div>
                                <div className="text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                  +{formatCurr(cLot.realizedPnl, item.currency)} (+{cLot.realizedPnlPct.toFixed(1)}%)
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            );
          })}
          {cleanPortfolio.length === 0 && (
            <div className="p-8 text-center space-y-3 bg-gray-50/50 dark:bg-gray-850/50">
              <div className="w-12 h-12 mx-auto rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xl">
                💼
              </div>
              <div>
                <p className="font-bold text-sm text-gray-900 dark:text-white">
                  {language === 'tr' ? 'Portföyde aktif pozisyon bulunmuyor' : 'No active holdings in portfolio'}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  {language === 'tr' ? 'Hisse eklemek ve anlık takibe başlamak için aşağıdaki butona dokunun.' : 'Tap below to add your first position and track live P&L.'}
                </p>
              </div>
              {onAddHoldingClick && (
                <button
                  type="button"
                  onClick={onAddHoldingClick}
                  className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs shadow-md shadow-blue-500/30 active:scale-95 transition-all inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>➕</span>
                  <span>{language === 'tr' ? '+ Pozisyon Ekle' : '+ Add Position'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Desktop / Tablet Table View (hidden md:block) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-[#0A0F1A]/60 text-[11px] font-medium text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#1E293B]">
              {isCompactTable ? (
                /* Sample-Faithful 6-Column Layout */
                <tr>
                  <th className="px-5 py-3 font-medium">{language === 'tr' ? 'Hisse' : 'Ticker'}</th>
                  <th className="px-4 py-3 text-right font-medium">{language === 'tr' ? 'Fiyat' : 'Price'}</th>
                  <th className="px-4 py-3 text-right font-medium">{language === 'tr' ? 'Ort. Maliyet' : 'Avg Cost'}</th>
                  <th className="px-4 py-3 text-center font-medium">{language === 'tr' ? 'Trend' : 'Mini Sparkline'}</th>
                  <th className="px-5 py-3 text-center font-medium">{language === 'tr' ? 'Stop-Loss — Hedef Aralığı' : 'Stop-Loss-to-Target Progress Range'}</th>
                  <th className="px-5 py-3 text-right font-medium">{language === 'tr' ? 'Gerçekleşmemiş K/Z' : 'Unrealized P&L'}</th>
                </tr>
              ) : (
                /* Detailed 12-Column Layout */
                <tr>
                  <th className="px-5 py-3 sticky left-0 bg-slate-50 dark:bg-[#0A0F1A] z-10">{t.portfolio.holdingsTable.symbol}</th>
                  <th className="px-4 py-3 text-center">{language === 'tr' ? 'Alış Tarihi' : 'Date Bought'}</th>
                  <th className="px-5 py-3 text-right">{t.portfolio.holdingsTable.shares}</th>
                  <th className="px-5 py-3 text-right">{t.portfolio.holdingsTable.entryPrice}</th>
                  <th className="px-5 py-3 text-right">{t.portfolio.holdingsTable.currentPrice}</th>
                  <th className="px-5 py-3 text-right">{t.portfolio.holdingsTable.currentValue}</th>
                  <th className="px-5 py-3 text-right">{t.portfolio.holdingsTable.pnl}</th>
                  <th className="px-5 py-3 text-center">{language === 'tr' ? 'Zarar Kes / Mod' : 'Stop Loss / Mode'}</th>
                  <th className="px-5 py-3 text-center">{language === 'tr' ? 'Hedef / Çıkış' : 'Target / Exit Price'}</th>
                  <th className="px-5 py-3 text-center">{language === 'tr' ? 'Tahmini Çıkış / Vade' : 'Est. Exit / Horizon'}</th>
                  <th className="px-5 py-3 text-center">{t.portfolio.holdingsTable.statusDca}</th>
                  <th className="px-4 py-3 text-center">{t.portfolio.holdingsTable.actions}</th>
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B]">
              {cleanPortfolio.map((item, idx) => {
                const isProfit = item.pnlPercent >= 0;
                const formattedBoughtDate = item.entryDate 
                  ? new Date(item.entryDate).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' })
                  : '24.09.2026';
                const daysHeld = computeDaysHeld(item.entryDate);
                const cleanSym = item.symbol.replace('.IS', '').trim().toUpperCase();
                const symbolSwingGains = swingGainsBySymbol[cleanSym] || 0;
                const isHouseMoney = item.entryPrice <= 0.05 || (item.shares > 0 && symbolSwingGains > 0 && (item.shares * item.entryPrice) <= symbolSwingGains);
                const matchedSig = signals?.find(s => s.symbol.replace('.IS', '').trim().toUpperCase() === cleanSym);
                const defaultStop = item.stopLoss > 0 ? item.stopLoss : Number((item.entryPrice * 0.95).toFixed(2));
                const calcT2 = Number((item.entryPrice + 2 * Math.abs(item.entryPrice - defaultStop)).toFixed(2));
                const effT2 = item.targetPrice && item.targetPrice > 0 ? item.targetPrice : calcT2;
                const effT1 = matchedSig && matchedSig.targetPrice > 0 ? matchedSig.targetPrice : null;
                const t1Shares = Math.max(1, Math.ceil(item.shares * 0.5));
                const t2Shares = Math.max(0, item.shares - t1Shares);
                const effTarget = effT2;
                const upsidePct = item.entryPrice > 0 ? ((effTarget - item.entryPrice) / item.entryPrice) * 100 : 0;
                const distFromCurr = item.currentPrice > 0 ? ((effTarget - item.currentPrice) / item.currentPrice) * 100 : 0;
                const hasT1 = Boolean(matchedSig && matchedSig.targetPrice > 0 && Math.abs(matchedSig.targetPrice - effTarget) > 0.05);
                const isT1Hit = Boolean(hasT1 && item.currentPrice >= matchedSig!.targetPrice);
                const lots = getBuyLotsForHolding(item);
                const isExpanded = !!expandedLots[item.symbol];
                const timing = calculateExitDate(item.entryDate, item.strategyType || 'SWING', item.isDividend);
                const holdingTR = computeHoldingTotalReturn({
                  shares: item.shares,
                  entryPrice: item.entryPrice,
                  currentPrice: item.currentPrice,
                  currency: item.currency,
                  confirmedDividends: confirmedDividendsSummary.bySymbol[normalizeTickerKey(item.symbol)],
                });
                const isTotalProfit = holdingTR.totalReturn >= 0;

                // Stop-Loss-to-Target progress calculation for Compact sample bar
                const barMin = defaultStop > 0 ? defaultStop : item.entryPrice * 0.92;
                const barMax = effTarget > barMin ? effTarget : barMin * 1.15;
                const barProgressPct = Math.max(4, Math.min(96, ((item.currentPrice - barMin) / Math.max(0.01, barMax - barMin)) * 100));

                return (
                  <React.Fragment key={item.symbol || idx}>
                    <tr className="hover:bg-slate-50 dark:hover:bg-[#162238]/50 transition-colors">
                      {isCompactTable ? (
                        <>
                          {/* Col 1: Ticker */}
                          <td className="px-5 py-3.5 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onSelectTicker?.(item.symbol)}
                                className="font-semibold text-sm text-slate-900 dark:text-white hover:text-blue-400 transition-colors cursor-pointer"
                                title={`View ${item.symbol} chart & indicators`}
                              >
                                {item.symbol}
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleLots(item.symbol)}
                                className={`text-[10px] font-mono px-1.5 py-0.5 rounded border transition-colors cursor-pointer ${
                                  isExpanded
                                    ? 'bg-blue-600 text-white border-blue-500'
                                    : 'bg-slate-100 dark:bg-[#162238] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-[#1E293B] hover:text-slate-900 dark:hover:text-white'
                                }`}
                                title={language === 'tr' ? 'Alım kademelerini göster/gizle' : 'Toggle lot tranches'}
                              >
                                {isExpanded ? (language === 'tr' ? 'Gizle' : 'Hide') : `${lots.length} Lot`}
                              </button>
                              {renderReservedSharesBadge(item)}
                            </div>
                          </td>

                          {/* Col 2: Price */}
                          <td className="px-4 py-3.5 text-right whitespace-nowrap font-mono num-tabular text-sm font-medium text-slate-900 dark:text-slate-100">
                            {formatCurr(item.currentPrice, item.currency)}
                          </td>

                          {/* Col 3: Avg Cost */}
                          <td className="px-4 py-3.5 text-right whitespace-nowrap font-mono num-tabular text-sm text-slate-500 dark:text-slate-400">
                            {formatCurr(item.entryPrice, item.currency)}
                          </td>

                          {/* Col 4: Mini Sparkline */}
                          <td className="px-4 py-3.5 text-center whitespace-nowrap">
                            {renderHoldingSparkline(item.symbol, item.entryPrice, item.currentPrice)}
                          </td>

                          {/* Col 5: Stop-Loss-to-Target Progress Range */}
                          <td className="px-5 py-3.5 whitespace-nowrap">
                            <div className="flex items-center justify-center gap-2.5 max-w-[230px] mx-auto">
                              <span className="font-mono num-tabular text-[11px] text-slate-400 w-12 text-right shrink-0">
                                {barMin.toFixed(2)}
                              </span>
                              <div className="relative flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-[#1E293B]">
                                <div
                                  className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-blue-500 to-teal-400"
                                  style={{ width: `${barProgressPct}%` }}
                                />
                                <div
                                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white border-2 border-teal-400 shadow-sm"
                                  style={{ left: `${barProgressPct}%` }}
                                />
                              </div>
                              <span className="font-mono num-tabular text-[11px] text-slate-400 w-12 text-left shrink-0">
                                {barMax.toFixed(2)}
                              </span>
                            </div>
                          </td>

                          {/* Col 6: Unrealized P&L + Subtle Trade Action */}
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-2">
                              <div className="flex flex-col items-end">
                                <span
                                  className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-mono num-tabular font-medium border ${
                                    isProfit
                                      ? 'bg-emerald-500/12 text-emerald-400 border-emerald-500/25'
                                      : 'bg-rose-500/12 text-rose-400 border-rose-500/25'
                                  }`}
                                >
                                  {isProfit ? '+' : ''}{formatCurr(item.pnlAmount, item.currency)} ({isProfit ? '+' : ''}{item.pnlPercent.toFixed(2)}%)
                                </span>
                                {holdingTR.dividendsNative > 0 && (
                                  <span
                                    className={`mt-1 text-[10px] font-mono num-tabular font-semibold ${
                                      isTotalProfit ? 'text-emerald-500 dark:text-emerald-400' : 'text-rose-500 dark:text-rose-400'
                                    }`}
                                    title={
                                      language === 'tr'
                                        ? `Toplam Getiri (Fiyat K/Z + Onaylı Net Temettü ÷ Kalan Maliyet): +${formatCurr(holdingTR.dividendsNative, item.currency)} net temettü`
                                        : `Total Return (Price P&L + Confirmed Net Dividends ÷ Remaining Cost Basis): +${formatCurr(holdingTR.dividendsNative, item.currency)} net div`
                                    }
                                  >
                                    {language === 'tr' ? 'Toplam:' : 'Total:'} {isTotalProfit ? '+' : ''}{formatCurr(holdingTR.totalReturn, item.currency)} ({isTotalProfit ? '+' : ''}{holdingTR.totalReturnPct.toFixed(2)}%) · +{formatCurr(holdingTR.dividendsNative, item.currency)} {language === 'tr' ? 'temettü' : 'div'}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                data-testid={`open-trade-modal-${item.symbol.replace('.IS', '').toUpperCase()}`}
                                onClick={() => onTradeHolding?.(item)}
                                className="px-2 py-1 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-[#162238] hover:bg-blue-600 hover:text-white text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1E293B] transition-colors cursor-pointer"
                                title={language === 'tr' ? 'Al veya Sat' : 'Buy or Sell'}
                              >
                                Trade
                              </button>
                              <button
                                type="button"
                                data-testid={`remove-holding-${item.symbol.replace('.IS', '').trim().toUpperCase()}`}
                                disabled={!isGuest && !item.id}
                                onClick={() => handleRemove(item.id, item.symbol)}
                                className="p-1 text-slate-400 hover:text-rose-500 rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                title={`Remove ${item.symbol} from portfolio`}
                              >
                                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                              </button>
                            </div>
                          </td>
                        </>
                      ) : (
                        <>
                          {/* Column 1: Symbol & Info (Detailed Mode) */}
                          <td className="px-5 py-4">
                            <div className="flex items-center space-x-2">
                              <button
                                onClick={() => onSelectTicker?.(item.symbol)}
                                className="font-bold text-gray-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer text-left transition-colors group"
                                title={`Click to view ${item.symbol} chart & indicators`}
                              >
                                <span className="group-hover:underline">{item.symbol}</span>
                              </button>
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                                {item.market}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleStrategyType?.(item.symbol);
                                }}
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-lg border flex items-center gap-1 cursor-pointer transition-colors ${
                                  item.strategyType === 'RECOVERY_DCA'
                                    ? 'bg-orange-500/15 text-orange-400 border-orange-500/35'
                                    : item.strategyType === 'CORE'
                                      ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35'
                                      : item.isDividend
                                        ? 'bg-amber-500/12 text-amber-400 border-amber-500/30'
                                        : 'bg-blue-500/12 text-blue-400 border-blue-500/30'
                                }`}
                              >
                                <span>
                                  {item.strategyType === 'RECOVERY_DCA'
                                    ? (language === 'tr' ? '🛟 Kurtarma' : '🛟 Recovery')
                                    : item.strategyType === 'CORE'
                                      ? '💎 Core'
                                      : item.isDividend
                                        ? (language === 'tr' ? 'Temettü' : 'Div')
                                        : 'Trade'}
                                </span>
                              </button>
                            </div>
                            <div className="text-xs text-gray-500 flex items-center space-x-1.5 mt-0.5 flex-wrap gap-1">
                              <span className="truncate max-w-[120px]">{item.name}</span>
                            </div>
                            <div className="flex items-center gap-2 mt-1">
                              <button
                                type="button"
                                onClick={() => toggleLots(item.symbol)}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                                  isExpanded
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'text-blue-400 bg-blue-500/10 border-blue-500/25'
                                }`}
                              >
                                <span>{isExpanded ? (language === 'tr' ? 'Gizle' : 'Hide') : (language === 'tr' ? `${lots.length} Lot` : `${lots.length} Lots`)}</span>
                              </button>
                            </div>
                          </td>
                        </>
                      )}
                      {!isCompactTable && (
                        /* Detailed 12-Column Layout (Remaining 11 Columns) */
                        <>
                          <td className="px-4 py-4 text-center whitespace-nowrap">
                            <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900/40 text-blue-700 dark:text-blue-300 font-bold text-xs shadow-sm">
                              <span>🗓️</span>
                              <span>{formattedBoughtDate}</span>
                            </span>
                            {daysHeld && (
                              <div className="text-[10px] text-gray-400 font-medium mt-0.5">
                                {daysHeld}d held
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-4 text-right font-medium text-gray-900 dark:text-white">
                            <div>{item.shares.toLocaleString()}</div>
                            {renderReservedSharesBadge(item)}
                          </td>
                          <td className="px-5 py-4 text-right text-gray-600 dark:text-gray-400">
                            <div>{formatCurr(item.entryPrice, item.currency)}</div>
                            {item.adjustedBreakEven !== undefined && item.adjustedBreakEven !== null && item.adjustedBreakEven < item.entryPrice && (
                              <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400" title={language === 'tr' ? 'Kâr İndirimi ile Düzeltilmiş Başabaş' : 'Adjusted Breakeven'}>
                                Net: {formatCurr(item.adjustedBreakEven, item.currency)}
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-4 text-right font-bold text-gray-900 dark:text-white">
                            {formatCurr(item.currentPrice, item.currency)}
                          </td>
                          <td className="px-5 py-4 text-right font-semibold text-gray-900 dark:text-white">
                            {formatCurr(item.currentValue, item.currency)}
                          </td>
                          <td className="px-5 py-4 text-right">
                            <div className={`font-bold ${isProfit ? 'text-emerald-500' : 'text-rose-500'}`}>
                              {isProfit ? '+' : ''}{formatCurr(item.pnlAmount, item.currency)}
                            </div>
                            <span className={`inline-block text-xs font-semibold px-1.5 py-0.5 rounded mt-0.5 ${
                              isProfit ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400' : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400'
                            }`}>
                              {isProfit ? '▲ +' : '▼ '}{item.pnlPercent.toFixed(2)}%
                            </span>
                            {holdingTR.dividendsNative > 0 && (
                              <div
                                className={`text-[10px] font-mono num-tabular font-semibold mt-1 ${
                                  isTotalProfit ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                                }`}
                                title={
                                  language === 'tr'
                                    ? `Toplam Getiri (Fiyat K/Z + Onaylı Net Temettü ÷ Kalan Maliyet)`
                                    : `Total Return (Price P&L + Confirmed Net Dividends ÷ Remaining Cost Basis)`
                                }
                              >
                                {language === 'tr' ? 'Toplam:' : 'Total:'} {isTotalProfit ? '+' : ''}{formatCurr(holdingTR.totalReturn, item.currency)} ({isTotalProfit ? '+' : ''}{holdingTR.totalReturnPct.toFixed(2)}%)
                                <span className="block text-[9px] text-purple-600 dark:text-purple-400">
                                  +{formatCurr(holdingTR.dividendsNative, item.currency)} {language === 'tr' ? 'net temettü' : 'net div'}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-4 text-center">
                            {editingStopSymbol === item.symbol ? (
                              <div className="inline-flex items-center gap-1 bg-white dark:bg-gray-800 p-1 rounded-lg border border-blue-400 dark:border-blue-600 shadow-md">
                                <span className="text-[10px] text-gray-500 font-bold">{item.currency === 'USD' ? '$' : '₺'}</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={editStopValue}
                                  onChange={(e) => setEditStopValue(e.target.value)}
                                  className="w-16 px-1 py-0.5 text-xs text-center border rounded bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white border-gray-300 dark:border-gray-600 focus:outline-none focus:ring-1 focus:ring-blue-500 font-bold"
                                  autoFocus
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      const val = parseFloat(editStopValue);
                                      if (!isNaN(val) && val >= 0) {
                                        onUpdateStopLoss?.(item.symbol, val);
                                      }
                                      setEditingStopSymbol(null);
                                    } else if (e.key === 'Escape') {
                                      setEditingStopSymbol(null);
                                    }
                                  }}
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const val = parseFloat(editStopValue);
                                    if (!isNaN(val) && val >= 0) {
                                      onUpdateStopLoss?.(item.symbol, val);
                                    }
                                    setEditingStopSymbol(null);
                                  }}
                                  className="px-1.5 py-0.5 text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 rounded cursor-pointer"
                                  title="Save Stop Loss"
                                >
                                  ✓
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingStopSymbol(null)}
                                  className="px-1.5 py-0.5 text-xs font-black text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 rounded cursor-pointer"
                                  title="Cancel"
                                >
                                  ✕
                                </button>
                              </div>
                            ) : item.isDividend ? (
                              <div className="inline-flex flex-col items-center">
                                <span className="text-xs font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 px-2 py-0.5 rounded border border-purple-200 dark:border-purple-800 flex items-center gap-1 shadow-sm">
                                  <span>💎</span>
                                  <span>DCA Mode</span>
                                </span>
                                <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5">
                                  Accumulate on Dips
                                </span>
                                {item.currentPrice > item.entryPrice && (
                                  <button
                                    type="button"
                                    onClick={() => onUpdateStopLoss?.(item.symbol, item.entryPrice)}
                                    className="mt-1 px-2 py-0.5 rounded text-[10px] font-black text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950 hover:bg-blue-100 border border-blue-200 dark:border-blue-800 transition-colors shadow-sm block mx-auto cursor-pointer"
                                    title="Set stop loss to entry price to eliminate risk (Free Trade)"
                                  >
                                    🛡️ Breakeven
                                  </button>
                                )}
                              </div>
                            ) : item.stopLoss >= item.entryPrice ? (
                              <div className="inline-flex flex-col items-center">
                                <div className="flex items-center gap-1">
                                  <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                    <span>🛡️</span>
                                    <span>{formatCurr(item.stopLoss, item.currency)}</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingStopSymbol(item.symbol);
                                      setEditStopValue(item.stopLoss.toString());
                                    }}
                                    className="text-gray-400 hover:text-blue-500 text-[10px] p-0.5 cursor-pointer"
                                    title="Edit stop loss price manually"
                                  >
                                    ✏️
                                  </button>
                                </div>
                                <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 mt-0.5 shadow-sm">
                                  FREE TRADE
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onUpdateStopLoss?.(item.symbol, Number((item.entryPrice * 0.95).toFixed(2)))}
                                  className="mt-1 px-1.5 py-0.5 rounded text-[9px] font-bold text-gray-500 hover:text-rose-600 dark:text-gray-400 dark:hover:text-rose-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors border border-gray-200 dark:border-gray-700 shadow-xs cursor-pointer flex items-center gap-0.5"
                                  title="Revert stop loss back to original technical level (5% below entry)"
                                >
                                  <span>↺ Revert Stop ({formatCurr(item.entryPrice * 0.95, item.currency)})</span>
                                </button>
                              </div>
                            ) : (
                              <div>
                                <div className="flex items-center justify-center gap-1">
                                  <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                                    {item.stopLoss > 0 ? formatCurr(item.stopLoss, item.currency) : 'Trailing'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingStopSymbol(item.symbol);
                                      setEditStopValue(item.stopLoss > 0 ? item.stopLoss.toString() : (item.entryPrice * 0.95).toFixed(2));
                                    }}
                                    className="text-gray-400 hover:text-blue-500 text-[10px] p-0.5 cursor-pointer"
                                    title="Edit stop loss price manually"
                                  >
                                    ✏️
                                  </button>
                                </div>
                                {item.currentPrice > item.entryPrice ? (
                                  <button
                                    type="button"
                                    onClick={() => onUpdateStopLoss?.(item.symbol, item.entryPrice)}
                                    className="mt-1 px-2 py-0.5 rounded text-[10px] font-black text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950 hover:bg-blue-100 border border-blue-200 dark:border-blue-800 transition-colors shadow-sm block mx-auto cursor-pointer"
                                    title="Set stop loss to entry price to eliminate risk (Free Trade)"
                                  >
                                    🛡️ Breakeven
                                  </button>
                                ) : item.stopLoss > 0 && item.currentPrice <= item.stopLoss ? (
                                  <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-600 text-white animate-pulse block mt-0.5" title={language === 'tr' ? "Fiyat stop seviyesini kırdı — pozisyon portföyünüzde korunmaktadır" : "Price breached stop loss — position remains protected in your portfolio"}>
                                    {language === 'tr' ? '⚠️ STOP DELİNDİ' : '⚠️ STOP BREACHED'}
                                  </span>
                                ) : item.distanceToStop < 3 && item.stopLoss > 0 ? (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500 text-white animate-pulse block mt-0.5">
                                    {language === 'tr' ? '⚠️ STOP RİSKİ' : '⚠️ STOP RISK'}
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-gray-500 block mt-0.5">
                                    {item.distanceToStop > 0 ? `+${item.distanceToStop.toFixed(1)}% buffer` : 'Safe'}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-4 text-center whitespace-nowrap">
                            {editingTargetSymbol === item.symbol ? (
                              <div className="inline-flex items-center gap-1 bg-white dark:bg-gray-800 p-1 rounded-lg border border-blue-400 dark:border-blue-600 shadow-md">
                                <span className="text-[10px] text-gray-500 font-bold">{item.currency === 'USD' ? '$' : '₺'}</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={editTargetValue}
                                  onChange={(e) => setEditTargetValue(e.target.value)}
                                  className="w-16 px-1 py-0.5 text-xs text-center border rounded bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white border-gray-300 dark:border-gray-600 focus:outline-none focus:ring-1 focus:ring-blue-500 font-bold"
                                  autoFocus
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      const val = parseFloat(editTargetValue);
                                      if (!isNaN(val) && val >= 0) {
                                        onUpdateTargetPrice?.(item.symbol, val);
                                      }
                                      setEditingTargetSymbol(null);
                                    } else if (e.key === 'Escape') {
                                      setEditingTargetSymbol(null);
                                    }
                                  }}
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const val = parseFloat(editTargetValue);
                                    if (!isNaN(val) && val >= 0) {
                                      onUpdateTargetPrice?.(item.symbol, val);
                                    }
                                    setEditingTargetSymbol(null);
                                  }}
                                  className="px-1.5 py-0.5 text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 rounded cursor-pointer"
                                  title="Save Target Exit Price"
                                >
                                  ✓
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingTargetSymbol(null)}
                                  className="px-1.5 py-0.5 text-xs font-black text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 rounded cursor-pointer"
                                  title="Cancel"
                                >
                                  ✕
                                </button>
                              </div>
                            ) : item.isDividend ? (
                              <div className="inline-flex flex-col items-center">
                                {item.targetPrice && item.targetPrice > 0 ? (
                                  <>
                                    <div className="flex items-center gap-1">
                                      <span className="text-xs font-bold text-purple-700 dark:text-purple-300 font-mono">
                                        🎯 {formatCurr(item.targetPrice, item.currency)}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingTargetSymbol(item.symbol);
                                          setEditTargetValue(item.targetPrice!.toString());
                                        }}
                                        className="text-gray-400 hover:text-blue-500 text-[10px] p-0.5 cursor-pointer"
                                        title="Edit target exit price"
                                      >
                                        ✏️
                                      </button>
                                    </div>
                                    <span className="text-[10px] text-purple-600 dark:text-purple-400 font-semibold mt-0.5">
                                      +{(((item.targetPrice - item.entryPrice) / item.entryPrice) * 100).toFixed(1)}% target
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    {(() => {
                                      const cleanSymUpper = item.symbol.replace('.IS', '').trim().toUpperCase();
                                      const divItem = dividendAssets.find(d => d.symbol.replace('.IS', '').trim().toUpperCase() === cleanSymUpper);
                                      return (
                                        <span className="text-[11px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 px-2 py-0.5 rounded border border-purple-200 dark:border-purple-800 flex items-center gap-1 shadow-xs" title={language === 'tr' ? 'Tahmini yıllık temettü nakit akışı' : 'Estimated annual dividend payout'}>
                                          <span>💎</span>
                                          <span>{divItem ? `${divItem.dividendYield !== null && divItem.dividendYield !== undefined ? `%${divItem.dividendYield.toFixed(1)}` : 'Verim'} (${divItem.annualPayout !== null ? `+${formatCurr(divItem.annualPayout, item.currency)}/yıl` : '—'})` : 'Yield / Core'}</span>
                                        </span>
                                      );
                                    })()}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingTargetSymbol(item.symbol);
                                        setEditTargetValue(item.entryPrice > 0 ? (item.entryPrice * 1.25).toFixed(2) : '');
                                      }}
                                      className="text-[10px] text-gray-400 hover:text-purple-600 dark:hover:text-purple-400 hover:underline mt-0.5 cursor-pointer"
                                      title="Set an optional take-profit target for this compounder"
                                    >
                                      + Set Exit Target
                                    </button>
                                  </>
                                )}
                              </div>
                            ) : (
                              <div className="inline-flex flex-col items-center">
                                <div className="flex items-center gap-1">
                                  <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 font-mono flex items-center gap-1">
                                    <span>🎯 {hasT1 ? 'T2:' : ''}</span>
                                    <span>{formatCurr(effTarget, item.currency)}</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTargetSymbol(item.symbol);
                                      setEditTargetValue(effTarget.toString());
                                    }}
                                    className="text-gray-400 hover:text-blue-500 text-[10px] p-0.5 cursor-pointer"
                                    title="Edit target exit price"
                                  >
                                    ✏️
                                  </button>
                                </div>

                                {hasT1 && (
                                  <div className="text-[10px] flex items-center gap-1 mt-0.5">
                                    <span className="text-gray-500 dark:text-gray-400 font-medium">T1: {formatCurr(matchedSig!.targetPrice, item.currency)}</span>
                                    {isT1Hit ? (
                                      <span className="px-1 py-0.5 rounded text-[9px] font-black bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                                        ✓ Hit
                                      </span>
                                    ) : (
                                      <span className="text-gray-400 text-[9px]">
                                        ({((matchedSig!.targetPrice - item.currentPrice) / item.currentPrice * 100).toFixed(1)}%)
                                      </span>
                                    )}
                                  </div>
                                )}

                                <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 mt-0.5 shadow-xs">
                                  +{upsidePct.toFixed(1)}% {hasT1 ? 'T2 runner' : 'target'} {distFromCurr > 0 ? `(${distFromCurr >= 0 ? '+' : ''}${distFromCurr.toFixed(1)}% left)` : '🎯 Target Hit!'}
                                </span>

                                <div className="mt-1 text-[10px] bg-gray-50 dark:bg-gray-900/60 px-2 py-1 rounded-md border border-gray-200 dark:border-gray-700/60 text-center w-full">
                                  <div className="text-[9px] font-semibold text-gray-500 dark:text-gray-400">Scale-Out ({item.shares} shs):</div>
                                  <div className="flex items-center justify-center gap-1.5 font-mono mt-0.5">
                                    <span className={isT1Hit ? "text-emerald-600 dark:text-emerald-400 font-bold" : "text-gray-700 dark:text-gray-300"}>
                                      T1: <strong>{t1Shares}</strong> shs {isT1Hit && '✓'}
                                    </span>
                                    <span className="text-gray-400">|</span>
                                    <span className="text-purple-600 dark:text-purple-400 font-medium">
                                      T2: <strong>{t2Shares > 0 ? t2Shares : item.shares}</strong> shs
                                    </span>
                                  </div>
                                  {isT1Hit && (
                                    <button
                                      type="button"
                                      onClick={() => onTradeHolding?.(item)}
                                      className="mt-1 w-full px-1.5 py-0.5 rounded text-[9px] font-black text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/80 hover:bg-emerald-200 border border-emerald-300 dark:border-emerald-700 transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-1"
                                    >
                                      <span>⚡ Sell T1 ({t1Shares} shs)</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-4 text-center whitespace-nowrap">
                            {timing.isDividend ? (
                              <div className="inline-flex flex-col items-center">
                                <span className="text-[11px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 px-2 py-0.5 rounded-full border border-purple-200 dark:border-purple-800 shadow-xs">
                                  💎 Core Compounder
                                </span>
                                <span className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
                                  Indefinite · Yield Focus
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleStrategyType?.(item.symbol);
                                  }}
                                  className="mt-1 text-[10px] font-bold text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 flex items-center justify-center gap-1 mx-auto cursor-pointer underline transition-colors"
                                  title="Swing Trade moduna çevir"
                                >
                                  <span>⇄ {language === 'tr' ? "Trade'e Çevir" : 'Switch to Trade'}</span>
                                </button>
                              </div>
                            ) : item.strategyType === 'RECOVERY_DCA' ? (
                              <div className="inline-flex flex-col items-center">
                                <span className="text-[11px] font-bold text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/60 px-2 py-0.5 rounded-full border border-orange-200 dark:border-orange-800 shadow-xs">
                                  🛟 {language === 'tr' ? 'Kurtarma / DCA' : 'Recovery / DCA'}
                                </span>
                                <span className={`text-[10px] font-mono font-bold mt-0.5 ${
                                  item.currentPrice >= item.entryPrice
                                    ? 'text-emerald-500'
                                    : 'text-orange-400'
                                }`}>
                                  {item.currentPrice >= item.entryPrice
                                    ? (language === 'tr' ? '✅ Başabaş — Çıkışa Hazır' : '✅ At Breakeven — Ready')
                                    : `🎯 ${item.market === 'US' ? '$' : '₺'}${item.entryPrice.toFixed(2)} (+${(((item.entryPrice - item.currentPrice) / Math.max(item.currentPrice, 0.0001)) * 100).toFixed(1)}%)`}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleStrategyType?.(item.symbol);
                                  }}
                                  className="mt-1 text-[10px] font-bold text-slate-500 hover:text-indigo-500 flex items-center justify-center gap-1 mx-auto cursor-pointer underline transition-colors"
                                >
                                  <span>⇄ {language === 'tr' ? "Core'a Çevir" : 'Switch to Core'}</span>
                                </button>
                              </div>
                            ) : item.strategyType === 'CORE' ? (
                              <div className="inline-flex flex-col items-center">
                                <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-800 shadow-xs">
                                  💎 Core
                                </span>
                                <span className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
                                  {language === 'tr' ? 'Uzun Vadeli Büyüme' : 'Long-Term Hold'}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleStrategyType?.(item.symbol);
                                  }}
                                  className="mt-1 text-[10px] font-bold text-slate-500 hover:text-amber-500 flex items-center justify-center gap-1 mx-auto cursor-pointer underline transition-colors"
                                >
                                  <span>⇄ {language === 'tr' ? "Temettü'ye Çevir" : 'Switch to Dividend'}</span>
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex flex-col items-center">
                                <span className="text-xs font-mono font-bold text-gray-900 dark:text-white">
                                  {timing.maxExitDateFormatted}
                                </span>
                                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full mt-0.5 ${
                                  timing.statusColor === 'green'
                                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                                    : timing.statusColor === 'amber'
                                    ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                                    : 'bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 border border-rose-200 dark:border-rose-800 animate-pulse'
                                }`}>
                                  ⏳ {timing.label}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleStrategyType?.(item.symbol);
                                  }}
                                  className="mt-1 text-[10px] font-bold text-slate-500 hover:text-orange-600 dark:hover:text-orange-400 flex items-center justify-center gap-1 mx-auto cursor-pointer underline transition-colors"
                                  title={language === 'tr' ? 'Kurtarma / DCA moduna çevir' : 'Switch to Recovery / DCA'}
                                >
                                  <span>⇄ {language === 'tr' ? "Kurtarma/DCA'ya Çevir" : 'Switch to Recovery/DCA'}</span>
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-4 text-center">
                            {item.dcaZone === 'BUY' ? (
                              <div className="inline-flex flex-col items-center">
                                <span className="px-2.5 py-1 rounded-full text-xs font-black bg-emerald-500 text-white shadow-sm shadow-emerald-500/30">
                                  🎯 PRIME BUY ZONE
                                </span>
                                <span className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-1">{item.dcaRationale}</span>
                              </div>
                            ) : item.dcaZone === 'PAUSE' ? (
                              <div className="inline-flex flex-col items-center">
                                <span className="px-2.5 py-1 rounded-full text-xs font-black bg-amber-500 text-white">
                                  ⚠️ OVERBOUGHT (Pause)
                                </span>
                                <span className="text-[10px] text-amber-600 dark:text-amber-400 mt-1">{item.dcaRationale}</span>
                              </div>
                            ) : (
                              <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300">
                                HOLD / ACCUMULATE
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-4 text-center whitespace-nowrap">
                            <div className="inline-flex items-center space-x-1.5">
                              <button
                                onClick={() => onOpenCoPilot?.(item)}
                                className="px-2.5 py-1 rounded-lg text-xs font-black bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/60 dark:hover:bg-purple-900/60 text-purple-600 dark:text-purple-300 transition-colors border border-purple-200 dark:border-purple-800 flex items-center space-x-1 cursor-pointer"
                                title="Open AI Trade Co-Pilot Analysis & Blueprint"
                              >
                                <span>💡 Co-Pilot</span>
                              </button>
                              <button
                                onClick={() => setSelectedPlaybookHolding(item)}
                                className="px-2.5 py-1 rounded-lg text-xs font-black bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 transition-colors border border-indigo-200 dark:border-indigo-800 flex items-center space-x-1 cursor-pointer active:scale-95 shadow-xs"
                                title="Open AI Trade Playbook"
                              >
                                <span>📋 Playbook</span>
                              </button>
                              <button
                                onClick={() => onTradeHolding?.(item, 'BUY')}
                                className="px-2 py-1 rounded-lg text-xs font-black bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-600 dark:text-blue-300 transition-colors border border-blue-200 dark:border-blue-800 flex items-center space-x-1 cursor-pointer"
                                title="Alım Ekle (DCA)"
                              >
                                <span>⚡ Al / DCA</span>
                              </button>
                              <button
                                data-testid={`open-sell-modal-${item.symbol.replace('.IS', '').toUpperCase()}`}
                                onClick={() => onTradeHolding?.(item, 'SELL')}
                                className="px-2 py-1 rounded-lg text-xs font-black bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-300 transition-colors border border-rose-200 dark:border-rose-800 flex items-center space-x-1 cursor-pointer"
                                title="Hisse Sat / Pozisyon Kapat"
                              >
                                <span>🔴 Sat</span>
                              </button>
                              <button
                                onClick={() => onToggleStrategyType?.(item.symbol)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center space-x-1 active:scale-95 shadow-xs ${
                                  item.isDividend
                                    ? 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                                    : 'bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                                }`}
                                title={item.isDividend ? (language === 'tr' ? "Swing Trade moduna çevir" : "Switch to Swing Trade") : (language === 'tr' ? "Temettü (DCA) moduna çevir" : "Switch to Dividend")}
                              >
                                <span>⇄</span>
                                <span>{item.isDividend ? (language === 'tr' ? 'Trade' : 'Swing') : (language === 'tr' ? 'Temettü' : 'Div')}</span>
                              </button>
                              <button
                                type="button"
                                data-testid={`remove-holding-${item.symbol.replace('.IS', '').trim().toUpperCase()}`}
                                disabled={!isGuest && !item.id}
                                onClick={() => handleRemove(item.id, item.symbol)}
                                className="p-1 text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                title={`Remove ${item.symbol} from portfolio`}
                              >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                              </button>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>

                    {/* Expanded Buy Lots breakdown row */}
                    {isExpanded && (
                      <tr key={`${item.symbol}-lots`} className="bg-blue-50/25 dark:bg-blue-950/20 border-b border-blue-100 dark:border-blue-900/40">
                        <td colSpan={isCompactTable ? 8 : 12} className="px-3 py-3 sm:px-5">
                          <div className="bg-white dark:bg-gray-850 rounded-xl p-3 sm:p-4 border border-blue-200 dark:border-blue-800/70 shadow-xs space-y-3">
                            <div className="flex flex-wrap justify-between items-center gap-2 border-b border-gray-100 dark:border-gray-750 pb-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-black text-gray-900 dark:text-white flex items-center gap-1.5">
                                  <span>📦</span>
                                  <span>{language === 'tr' ? 'Alım Kademeleri & Lot Dağılımı' : 'Purchase Tranches & Buy Lots Breakdown'}: <span className="text-blue-600 dark:text-blue-400 font-mono">{item.symbol}</span></span>
                                </span>
                                <span className="text-[11px] text-gray-500">
                                  {language === 'tr' ? 'Toplam' : 'Total'}: <strong className="text-gray-900 dark:text-white">{item.shares.toLocaleString()} {language === 'tr' ? 'lot' : 'shares'}</strong> @ {language === 'tr' ? 'ort.' : 'avg'} <strong className="text-gray-900 dark:text-white">{formatCurr(item.entryPrice, item.currency)}</strong>
                                </span>
                              </div>
                              <div className="flex items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => setLotSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')}
                                  className="text-[10px] font-bold text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 bg-gray-100 dark:bg-gray-750 hover:bg-gray-200 dark:hover:bg-gray-700 px-2 py-0.5 rounded border border-gray-200 dark:border-gray-700 flex items-center gap-1 cursor-pointer transition-colors"
                                  title={language === 'tr' ? 'Sıralamayı değiştir' : 'Change sort order'}
                                >
                                  <span>{lotSortOrder === 'asc' ? '⬆️' : '⬇️'}</span>
                                  <span>
                                    {language === 'tr'
                                      ? (lotSortOrder === 'asc' ? 'Kronolojik (İlk Alım Üstte)' : 'En Yeni Alım Üstte')
                                      : (lotSortOrder === 'asc' ? 'Chronological (Oldest First)' : 'Newest First')
                                    }
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onTradeHolding?.(item)}
                                  className="text-[11px] font-black text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                                >
                                  <span>+ {language === 'tr' ? 'Kademeli Ekle / Al' : 'Buy More / Scale In'}</span>
                                </button>
                              </div>
                            </div>

                            {/* DCA Offset & Breakeven Compression Engine */}
                            {lots.length > 1 && (
                              <DcaOffsetEngine
                                symbol={item.symbol}
                                name={item.name}
                                currency={item.currency}
                                totalShares={item.shares}
                                avgEntryPrice={item.entryPrice}
                                currentPrice={item.currentPrice}
                                totalCost={item.totalCost}
                                currentValue={item.currentValue}
                                isDividend={item.isDividend}
                                lots={lots}
                                formatCurr={formatCurr}
                                onTradeHolding={() => onTradeHolding?.(item)}
                              />
                            )}

                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-xs">
                                <thead className="text-[10px] font-bold uppercase text-gray-400 dark:text-gray-500 border-b border-gray-100 dark:border-gray-750">
                                  <tr>
                                    <th className="py-1.5 px-2">{language === 'tr' ? 'Kademe / Lot' : 'Tranche / Lot'}</th>
                                    <th className="py-1.5 px-2">{language === 'tr' ? 'İşlem Tarihi' : 'Execution Date'}</th>
                                    <th className="py-1.5 px-2 text-right">{language === 'tr' ? 'Lot Adedi' : 'Shares'}</th>
                                    <th className="py-1.5 px-2 text-right">{language === 'tr' ? 'Alış Fiyatı' : 'Fill Price'}</th>
                                    <th className="py-1.5 px-2 text-right">{language === 'tr' ? 'Maliyet Tutarı' : 'Cost Outlay'}</th>
                                    <th className="py-1.5 px-2 text-right">{language === 'tr' ? 'Güncel Değer' : 'Current Value'}</th>
                                    <th className="py-1.5 px-2 text-right">{language === 'tr' ? 'Kademe K/Z' : 'Tranche P&L'}</th>
                                    <th className="py-1.5 px-2">{language === 'tr' ? 'DCA Notu / Gerekçe' : 'DCA Note / Purpose'}</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                                  {lots.map((lot) => {
                                    const isLotProfit = lot.pnl >= 0;
                                    return (
                                      <tr key={lot.id} className="hover:bg-blue-50/30 dark:hover:bg-blue-900/20 transition-colors">
                                        <td className="py-2 px-2 whitespace-nowrap">
                                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-black ${
                                            lot.isInitial
                                              ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300'
                                              : lot.isLatest
                                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
                                              : 'bg-purple-100 text-purple-800 dark:bg-purple-950/80 dark:text-purple-300'
                                          }`}>
                                            <span>{lot.isInitial ? '🟢' : lot.isLatest ? '⚡' : '🎯'}</span>
                                            <span>
                                              Lot #{lot.lotNumber} {
                                                lot.isInitial
                                                  ? (language === 'tr' ? '(İlk Alım)' : '(Initial)')
                                                  : lot.isLatest
                                                  ? (language === 'tr' ? '(Son Kademeli Alım)' : '(Latest DCA)')
                                                  : (language === 'tr' ? '(Kademeli Alım)' : '(DCA Tranche)')
                                              }
                                            </span>
                                          </span>
                                        </td>
                                        <td className="py-2 px-2 whitespace-nowrap font-mono text-gray-600 dark:text-gray-300 text-[11px]">
                                          {lot.date}
                                        </td>
                                        <td className="py-2 px-2 text-right font-bold text-gray-900 dark:text-white">
                                          +{lot.shares.toLocaleString()}
                                        </td>
                                        <td className="py-2 px-2 text-right font-mono font-semibold text-gray-800 dark:text-gray-200">
                                          {formatCurr(lot.price, item.currency)}
                                        </td>
                                        <td className="py-2 px-2 text-right font-mono text-gray-600 dark:text-gray-400">
                                          {formatCurr(lot.totalCost, item.currency)}
                                        </td>
                                        <td className="py-2 px-2 text-right font-mono font-bold text-gray-900 dark:text-white">
                                          {formatCurr(lot.currentValue, item.currency)}
                                        </td>
                                        <td className="py-2 px-2 text-right whitespace-nowrap">
                                          <span className={`font-mono font-bold ${isLotProfit ? 'text-emerald-500' : 'text-rose-500'}`}>
                                            {isLotProfit ? '+' : ''}{formatCurr(lot.pnl, item.currency)}
                                          </span>
                                          <span className={`ml-1 text-[10px] font-bold px-1 py-0.5 rounded ${
                                            isLotProfit ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400' : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                                          }`}>
                                            {isLotProfit ? '+' : ''}{lot.pnlPct.toFixed(2)}%
                                          </span>
                                        </td>
                                        <td className="py-2 px-2 text-gray-500 dark:text-gray-400 text-[11px] truncate max-w-xs">
                                          {lot.note}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>

                            {/* Closed Tranches & Realized Sells Section */}
                            {(() => {
                              const closedLots = getClosedLotsForHolding(item);
                              if (!closedLots || closedLots.length === 0) return null;
                              return (
                                <div className="mt-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
                                  <div className="flex items-center justify-between text-xs font-black text-slate-800 dark:text-slate-200">
                                    <span className="flex items-center gap-1.5">
                                      <span>🏷️</span>
                                      <span>{language === 'tr' ? 'Satışlar & Kapatılan Mahsuplaşma Kademeleri' : 'Executed Sells & Closed Tranches'}</span>
                                    </span>
                                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono font-bold">
                                      {closedLots.length} {language === 'tr' ? 'İşlem' : 'Trades'}
                                    </span>
                                  </div>
                                  <div className="overflow-x-auto">
                                    <table className="w-full text-left text-xs">
                                      <thead className="text-[10px] font-bold uppercase text-gray-400 dark:text-gray-500 border-b border-gray-200 dark:border-gray-800">
                                        <tr>
                                          <th className="py-1 px-2">{language === 'tr' ? 'İşlem Türü' : 'Type'}</th>
                                          <th className="py-1 px-2">{language === 'tr' ? 'Tarih' : 'Date'}</th>
                                          <th className="py-1 px-2 text-right">{language === 'tr' ? 'Lot Adedi' : 'Shares'}</th>
                                          <th className="py-1 px-2 text-right">{language === 'tr' ? 'Alış Fiyatı' : 'Buy Price'}</th>
                                          <th className="py-1 px-2 text-right">{language === 'tr' ? 'Satış Fiyatı' : 'Sell Price'}</th>
                                          <th className="py-1 px-2 text-right">{language === 'tr' ? 'Net Kâr' : 'Realized P&L'}</th>
                                          <th className="py-1 px-2">{language === 'tr' ? 'Mahsuplaşma Notu' : 'Netting Note'}</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                                        {closedLots.map((cLot, cIdx) => (
                                          <tr key={cIdx} className="hover:bg-emerald-50/20 dark:hover:bg-emerald-950/20">
                                            <td className="py-1.5 px-2">
                                              <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                                                ⚡ {language === 'tr' ? 'Kapatılan Scalp' : 'Closed Scalp'}
                                              </span>
                                            </td>
                                            <td className="py-1.5 px-2 font-mono text-[11px] text-gray-600 dark:text-gray-300">{cLot.date}</td>
                                            <td className="py-1.5 px-2 text-right font-bold text-gray-900 dark:text-white font-mono">{cLot.shares}</td>
                                            <td className="py-1.5 px-2 text-right font-mono text-gray-600 dark:text-gray-400">{formatCurr(cLot.buyPrice, item.currency)}</td>
                                            <td className="py-1.5 px-2 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">{formatCurr(cLot.sellPrice, item.currency)}</td>
                                            <td className="py-1.5 px-2 text-right font-mono font-black text-emerald-600 dark:text-emerald-400">
                                              +{formatCurr(cLot.realizedPnl, item.currency)} (+{cLot.realizedPnlPct.toFixed(2)}%)
                                            </td>
                                            <td className="py-1.5 px-2 text-[10px] text-gray-500 dark:text-gray-400 truncate max-w-xs">{cLot.note}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {cleanPortfolio.length === 0 && (
                <tr>
                  <td colSpan={isCompactTable ? 8 : 12} className="px-6 py-12 text-center text-gray-500 dark:text-gray-400">
                    <p className="text-base font-semibold">No active holdings in portfolio.</p>
                    <p className="text-xs mt-1">Use the "+ Add Position" button above to add positions.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )}

      {/* SUB-TAB 3: REALIZED TRADES JOURNAL */}
      {portfolioSubTab === 'realized' && (
        <div id="realized-trades-section" className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm overflow-hidden animate-in fade-in duration-200">
          {/* Card Header */}
          <div className="p-5 border-b border-gray-200 dark:border-gray-700 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-gray-50/50 dark:bg-gray-850">
            <div>
              <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center space-x-2">
                <span>🏆</span>
                <span>{language === 'tr' ? 'Gerçekleşen İşlemler & Erken Çıkış Denetimi' : 'Realized Trades & Discipline Audit'}</span>
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                {language === 'tr' 
                  ? 'Erken kâr alımlarınızı AI sistem hedefleriyle karşılaştırın, masada kalan kârları ve düşüşten korunan sermayeyi denetleyin.' 
                  : 'Compare your realized exits against AI system targets to track money left on the table and pullbacks avoided.'}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <span className={`text-base font-black ${totalRealizedPnlTRY > 0 ? 'text-emerald-500' : totalRealizedPnlTRY < 0 ? 'text-rose-500' : 'text-gray-900 dark:text-white'}`}>
                  {totalRealizedPnlTRY > 0 ? '+' : ''}{formatCurr(totalRealizedDisplay)}
                </span>
                <div className="text-[10px] text-gray-400 font-medium">
                  {language === 'tr' ? 'Toplam Kilitlenen Kâr' : 'Total Realized'}
                </div>
              </div>
              <div className="h-8 w-px bg-gray-200 dark:bg-gray-700 hidden sm:block" />
              <div className="px-2.5 py-1 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-800/50 text-right hidden sm:block">
                <span className="text-xs font-black text-blue-600 dark:text-blue-400">
                  %{avgDisciplineCapturePct.toFixed(1)}
                </span>
                <div className="text-[10px] text-blue-500/80 font-medium">
                  {language === 'tr' ? 'Hedef Yakalama' : 'Target Capture'}
                </div>
              </div>
              <div className="h-8 w-px bg-gray-200 dark:bg-gray-700 hidden sm:block" />
              {(() => {
                const wins = effectiveRealizedTrades.filter(t => t.realizedPnl > 0).length;
                const losses = effectiveRealizedTrades.filter(t => t.realizedPnl < 0).length;
                const total = effectiveRealizedTrades.length;
                const winRate = total > 0 ? Math.round((wins / total) * 100) : 0;
                return (
                  <div className="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/50 text-right hidden sm:block">
                    <span className={`text-xs font-black ${winRate >= 50 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {wins}W / {losses}L
                    </span>
                    <div className="text-[10px] text-emerald-500/80 font-medium">
                      {winRate}% {language === 'tr' ? 'Kazanma' : 'Win Rate'}
                    </div>
                  </div>
                );
              })()}
          </div>
          </div>

          {/* Execution Discipline KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-4 bg-gray-50/70 dark:bg-gray-900/40 border-b border-gray-200 dark:border-gray-700 text-xs">
            <div className="p-3 rounded-xl bg-white dark:bg-gray-800 border border-gray-200/80 dark:border-gray-700 shadow-xs">
              <div className="text-gray-500 dark:text-gray-400 font-semibold flex items-center gap-1.5">
                <span>💰</span>
                <span>{language === 'tr' ? 'Kilitlenen Net Kâr' : 'Actual Realized Profit'}</span>
              </div>
              <div className={`text-base sm:text-lg font-black mt-1 ${totalRealizedPnlTRY >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                {totalRealizedPnlTRY > 0 ? '+' : ''}{formatCurr(totalRealizedDisplay)}
              </div>
              <div className="text-[11px] text-gray-400 mt-0.5">
                {realizedTrades.length} {language === 'tr' ? 'kapalı işlem' : 'closed trades'}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white dark:bg-gray-800 border border-gray-200/80 dark:border-gray-700 shadow-xs">
              <div className="text-gray-500 dark:text-gray-400 font-semibold flex items-center gap-1.5">
                <span>🎯</span>
                <span>{language === 'tr' ? 'AI Sistem Hedef Kârı' : 'AI Target Potential'}</span>
              </div>
              <div className="text-base sm:text-lg font-black mt-1 text-blue-600 dark:text-blue-400">
                {totalTargetPnlTRY > 0 ? '+' : ''}{formatCurr(totalTargetDisplay)}
              </div>
              <div className="text-[11px] text-gray-400 mt-0.5">
                {language === 'tr' ? 'Hedefe kadar beklenseydi' : 'If held to full targets'}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white dark:bg-gray-800 border border-gray-200/80 dark:border-gray-700 shadow-xs">
              <div className="text-gray-500 dark:text-gray-400 font-semibold flex items-center gap-1.5">
                <span>⚠️</span>
                <span>{language === 'tr' ? 'Masada Kalan Kâr' : 'Left on the Table'}</span>
              </div>
              <div className="text-base sm:text-lg font-black mt-1 text-amber-500 dark:text-amber-400">
                {totalMissedGainsTRY > 0 ? `-${formatCurr(totalMissedDisplay)}` : '₺0.00'}
              </div>
              <div className="text-[11px] text-gray-400 mt-0.5">
                {language === 'tr' ? 'Erken çıkış fırsat maliyeti' : 'Opportunity cost from exit'}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white dark:bg-gray-800 border border-gray-200/80 dark:border-gray-700 shadow-xs">
              <div className="text-gray-500 dark:text-gray-400 font-semibold flex items-center gap-1.5">
                <span>🛡️</span>
                <span>{language === 'tr' ? 'Korunan Sermaye' : 'Drawdown Protected'}</span>
              </div>
              <div className="text-base sm:text-lg font-black mt-1 text-emerald-500 dark:text-emerald-400">
                +{formatCurr(totalProtectedDisplay)}
              </div>
              <div className="text-[11px] text-gray-400 mt-0.5">
                {language === 'tr' ? 'Düşüş öncesi kâr kilitleme' : 'Gains saved before pullback'}
              </div>
            </div>
          </div>

          {effectiveRealizedTrades.length === 0 ? (
            <div className="px-5 py-10 text-center text-gray-500 dark:text-gray-400">
              <p className="font-semibold text-sm">
                {dateFilter && dateFilter.preset !== 'ALL'
                  ? (language === 'tr' ? 'Seçilen tarih aralığında kapatılmış işlem bulunmuyor.' : 'No closed trades in the selected date window.')
                  : (language === 'tr' ? 'Henüz kapatılan işlem yok.' : 'No executed sales or closed tranches yet.')}
              </p>
              <p className="text-xs mt-1">
                {dateFilter && dateFilter.preset !== 'ALL'
                  ? (language === 'tr' ? 'Tüm işlemleri görmek için tarih filtresini sıfırlayabilirsiniz.' : 'Reset date filter to view all historical closed trades.')
                  : (language === 'tr' ? 'Hisse sattığınızda gerçekleşen kâr ve AI hedef analizleri burada listelenir.' : 'When you sell or trim shares via the ⚡ Trade button, your executed sales and realized P&L will be tracked here.')}
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50 dark:bg-gray-900/60 text-xs font-semibold text-gray-500 uppercase tracking-wider border-b border-gray-200 dark:border-gray-700">
                    <tr>
                      <th className="px-5 py-3">Asset</th>
                      <th className="px-4 py-3 text-right">Shares & Entry</th>
                      <th className="px-4 py-3 text-right">Exit Price</th>
                      <th className="px-4 py-3 text-right">Your Realized P&L</th>
                      <th className="px-4 py-3 text-center">AI Target & Potential</th>
                      <th className="px-4 py-3 text-right">Current Market</th>
                      <th className="px-5 py-3 text-center">Discipline & Left-on-Table</th>
                      <th className="px-4 py-3 text-center">Date Closed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                    {paginatedRealizedTrades.map((trade) => {
                      const isProfit = trade.realizedPnl >= 0;
                      const hasTarget = Boolean(trade.recommendedTargetPrice && trade.recommendedTargetPrice > 0);
                      const targetPotentialPnl = trade.targetPnl !== undefined ? trade.targetPnl : 0;
                      const targetPotentialPct = trade.targetPnlPercent !== undefined ? trade.targetPnlPercent : 0;
                      const leftAmount = trade.leftOnTableAmount || 0;
                      const livePrice = trade.currentPrice || trade.exitPrice;
                      const priceDiff = livePrice - trade.exitPrice;
                      const priceDiffPct = trade.exitPrice > 0 ? (priceDiff / trade.exitPrice) * 100 : 0;

                      return (
                        <tr key={trade.id} className="hover:bg-gray-50 dark:hover:bg-gray-750 transition-colors">
                          <td className="px-5 py-3.5">
                            <div className="flex items-center space-x-2">
                              <button
                                onClick={() => onSelectTicker?.(trade.symbol)}
                                className="font-bold text-gray-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer text-left transition-colors group"
                                title={`Click to view ${trade.symbol} chart & indicators`}
                              >
                                <span className="group-hover:underline">{trade.symbol}</span>
                                <span className="text-[10px] text-blue-500 opacity-60 group-hover:opacity-100">📈</span>
                              </button>
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                                {trade.market}
                              </span>
                            </div>
                            <div className="text-xs text-gray-500 truncate max-w-[140px]">{trade.name}</div>
                          </td>

                          <td className="px-4 py-3.5 text-right font-medium">
                            <div className="text-gray-900 dark:text-white font-bold">{trade.sharesSold.toLocaleString()} lot</div>
                            <div className="text-xs text-gray-400">@ {formatCurr(trade.entryPrice, trade.currency)}</div>
                          </td>

                          <td className="px-4 py-3.5 text-right font-black text-gray-900 dark:text-white">
                            {formatCurr(trade.exitPrice, trade.currency)}
                          </td>

                          <td className="px-4 py-3.5 text-right font-black">
                            <div className={isProfit ? 'text-emerald-500' : 'text-rose-500'}>
                              {isProfit ? '+' : ''}{formatCurr(trade.realizedPnl, trade.currency)}
                            </div>
                            <span className={`inline-block text-[11px] font-bold px-1.5 py-0.5 rounded mt-0.5 ${
                              isProfit ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400' : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400'
                            }`}>
                              {isProfit ? '▲ +' : '▼ '}{trade.realizedPnlPercent.toFixed(2)}%
                            </span>
                          </td>

                          <td className="px-4 py-3.5 text-center">
                            {hasTarget ? (
                              <div className="inline-block text-left bg-blue-50/60 dark:bg-blue-950/40 px-2.5 py-1 rounded-xl border border-blue-200/60 dark:border-blue-800/40">
                                <div className="text-xs font-black text-blue-600 dark:text-blue-400 flex items-center gap-1">
                                  <span>🎯</span>
                                  <span>{formatCurr(trade.recommendedTargetPrice || 0, trade.currency)}</span>
                                </div>
                                <div className="text-[10px] text-blue-500 font-semibold">
                                  {targetPotentialPnl >= 0 ? '+' : ''}{formatCurr(targetPotentialPnl, trade.currency)} ({targetPotentialPct >= 0 ? '+' : ''}{targetPotentialPct.toFixed(1)}%)
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-gray-400">—</span>
                            )}
                          </td>

                          <td className="px-4 py-3.5 text-right font-medium">
                            <div className="text-gray-900 dark:text-white font-bold">{formatCurr(livePrice, trade.currency)}</div>
                            <div className={`text-[10px] font-semibold ${priceDiff >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                              {priceDiff >= 0 ? '+' : ''}{formatCurr(priceDiff, trade.currency)} ({priceDiff >= 0 ? '+' : ''}{priceDiffPct.toFixed(1)}%)
                            </div>
                          </td>

                          <td className="px-5 py-3.5 text-center">
                            <div className="flex flex-col items-center gap-1">
                              {trade.executionVerdict === 'TARGET_HIT' && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                                  <span>⚠️ Masada:</span>
                                  <span>-{formatCurr(Math.abs(leftAmount), trade.currency)}</span>
                                </span>
                              )}
                              {trade.executionVerdict === 'PULLBACK_PROTECTED' && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                                  <span>🛡️ Korundu:</span>
                                  <span>+{formatCurr(Math.abs(leftAmount), trade.currency)}</span>
                                </span>
                              )}
                              {trade.executionVerdict === 'RUNNING' && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border border-blue-300 dark:border-blue-800">
                                  <span>⏳ Ralli Sürüyor</span>
                                  {leftAmount > 0 && <span className="text-[10px]">(-{formatCurr(leftAmount, trade.currency)})</span>}
                                </span>
                              )}
                              {trade.disciplineCapturePct !== undefined && trade.disciplineCapturePct > 0 && (
                                <span className="text-[10px] text-gray-500 dark:text-gray-400 font-semibold">
                                  {language === 'tr' ? 'Hedef Yakalama' : 'Capture'}: %{trade.disciplineCapturePct.toFixed(0)}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-4 py-3.5 text-center whitespace-nowrap">
                            <span className="inline-flex items-center space-x-1.5 px-2 py-0.5 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 font-bold text-xs border border-gray-200 dark:border-gray-700">
                              <span>🗓️</span>
                              <span>{trade.closeDate}</span>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card View (< 768px) */}
              <div className="md:hidden divide-y divide-gray-200 dark:divide-gray-700">
                {paginatedRealizedTrades.map((trade) => {
                  const isProfit = trade.realizedPnl >= 0;
                  const hasTarget = Boolean(trade.recommendedTargetPrice && trade.recommendedTargetPrice > 0);
                  const targetPotentialPnl = trade.targetPnl !== undefined ? trade.targetPnl : 0;
                  const leftAmount = trade.leftOnTableAmount || 0;
                  const livePrice = trade.currentPrice || trade.exitPrice;

                  return (
                    <div key={trade.id} className="p-4 space-y-3 bg-white dark:bg-gray-800">
                      <div className="flex justify-between items-start">
                        <div>
                          <div className="flex items-center space-x-2">
                            <button
                              onClick={() => onSelectTicker?.(trade.symbol)}
                              className="font-bold text-gray-900 dark:text-white hover:text-blue-600 text-base flex items-center gap-1"
                            >
                              <span>{trade.symbol}</span>
                              <span className="text-[10px] text-blue-500">📈</span>
                            </button>
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                              {trade.market}
                            </span>
                          </div>
                          <div className="text-xs text-gray-500 mt-0.5">{trade.name}</div>
                        </div>
                        <div className="text-right">
                          <span className={`text-sm font-black ${isProfit ? 'text-emerald-500' : 'text-rose-500'}`}>
                            {isProfit ? '+' : ''}{formatCurr(trade.realizedPnl, trade.currency)}
                          </span>
                          <div className={`text-xs font-bold ${isProfit ? 'text-emerald-600' : 'text-rose-600'}`}>
                            {isProfit ? '▲ +' : '▼ '}{trade.realizedPnlPercent.toFixed(2)}%
                          </div>
                        </div>
                      </div>

                      {/* Trade Execution vs AI Target Comparison */}
                      <div className="grid grid-cols-2 gap-2 text-xs bg-gray-50 dark:bg-gray-900/50 p-2.5 rounded-xl border border-gray-100 dark:border-gray-750">
                        <div>
                          <span className="text-gray-400 block text-[10px] uppercase font-semibold">
                            {language === 'tr' ? 'Satış İşleminiz' : 'Your Execution'}
                          </span>
                          <span className="font-bold text-gray-900 dark:text-white">
                            {trade.sharesSold.toLocaleString()} lot @ {formatCurr(trade.exitPrice, trade.currency)}
                          </span>
                          <div className="text-[11px] text-gray-500 mt-0.5">
                            {language === 'tr' ? 'Maliyet' : 'Cost'}: {formatCurr(trade.entryPrice, trade.currency)}
                          </div>
                        </div>
                        <div>
                          <span className="text-gray-400 block text-[10px] uppercase font-semibold">
                            {language === 'tr' ? 'AI Sistem Hedefi' : 'AI System Target'}
                          </span>
                          {hasTarget ? (
                            <>
                              <span className="font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1">
                                <span>🎯</span>
                                <span>{formatCurr(trade.recommendedTargetPrice || 0, trade.currency)}</span>
                              </span>
                              <div className="text-[11px] text-blue-500/90 mt-0.5 font-medium">
                                {targetPotentialPnl >= 0 ? '+' : ''}{formatCurr(targetPotentialPnl, trade.currency)} ({language === 'tr' ? 'Potansiyel' : 'Target'})
                              </div>
                            </>
                          ) : (
                            <span className="text-xs text-gray-400">—</span>
                          )}
                        </div>
                      </div>

                      {/* Live Market & Discipline Audit Pill */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="text-xs">
                          <span className="text-gray-400 mr-1">{language === 'tr' ? 'Güncel:' : 'Live:'}</span>
                          <span className="font-bold text-gray-900 dark:text-white">{formatCurr(livePrice, trade.currency)}</span>
                        </div>

                        <div>
                          {trade.executionVerdict === 'TARGET_HIT' && leftAmount > 0 && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                              <span>⚠️ Masada:</span>
                              <strong>-{formatCurr(leftAmount, trade.currency)}</strong>
                            </span>
                          )}
                          {trade.executionVerdict === 'PULLBACK_PROTECTED' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                              <span>🛡️ Korundu:</span>
                              <strong>+{formatCurr(Math.abs(leftAmount), trade.currency)}</strong>
                            </span>
                          )}
                          {trade.executionVerdict === 'RUNNING' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border border-blue-300 dark:border-blue-800">
                              <span>⏳ Ralli Sürüyor</span>
                              {leftAmount > 0 && <span className="text-[10px]">(-{formatCurr(leftAmount, trade.currency)})</span>}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-gray-500 pt-1 border-t border-gray-100 dark:border-gray-750">
                        <span>🗓️ {trade.closeDate}</span>
                        {trade.disciplineCapturePct !== undefined && trade.disciplineCapturePct > 0 && (
                          <span className="font-semibold text-blue-600 dark:text-blue-400">
                            {language === 'tr' ? 'Hedef Yakalama' : 'Target Capture'}: %{trade.disciplineCapturePct.toFixed(0)}
                          </span>
                        )}
                      </div>

                      {trade.aiTargetNote && (
                        <div className="text-[11px] text-gray-500 italic bg-gray-50/60 dark:bg-gray-850 p-2 rounded-lg border border-gray-100 dark:border-gray-800">
                          💡 {trade.aiTargetNote}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* Realized Trades Pagination */}
          {effectiveRealizedTrades.length > 0 && (
            <Pagination
              currentPage={realizedPage}
              totalItems={effectiveRealizedTrades.length}
              pageSize={realizedPageSize}
              onPageChange={setRealizedPage}
              onPageSizeChange={setRealizedPageSize}
              pageSizeOptions={[10, 20, 50]}
            />
          )}
        </div>
      )}

      {/* SUB-TAB 2: CASH LEDGER & TRANSFERS */}
      {portfolioSubTab === 'ledger' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Cash Ledger Executive Summary Strip */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-gray-100 dark:border-gray-700">
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
                  <span>🏦</span>
                  <span>{language === 'tr' ? 'Kasa Özeti & Likidite Durumu' : 'Cash Vault & Liquidity Overview'}</span>
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {language === 'tr'
                    ? 'Yatırılan ana para, çekimler, temettü nakitleri ve hisse alım/satımları sonrası güncel kullanılabilir nakit.'
                    : 'Live available cash after deposits, withdrawals, auto-credited dividends, and executed orders.'}
                </p>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    setModalTransferType('DEPOSIT');
                    setModalTransferError(null);
                    setIsDepositModalOpen(true);
                  }}
                  className="flex-1 sm:flex-initial min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white shadow-sm shadow-emerald-500/20 transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <span>↓</span>
                  <span>{language === 'tr' ? 'Nakit Yatır' : 'Deposit'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalTransferType('WITHDRAWAL');
                    setModalTransferError(null);
                    setIsDepositModalOpen(true);
                  }}
                  className="flex-1 sm:flex-initial min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 active:scale-95 text-white shadow-sm shadow-rose-500/20 transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <span>↑</span>
                  <span>{language === 'tr' ? 'Nakit Çek' : 'Withdraw'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4">
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50">
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                  {language === 'tr' ? 'Kullanılabilir Nakit (₺)' : 'Available Cash (₺)'}
                </div>
                <div className="text-base sm:text-lg font-black text-gray-900 dark:text-white mt-1 font-mono">
                  {ledgerCash.isLedgerEmpty ? '—' : formatCurr(cashValTRY, 'TRY')}
                </div>
                {hasUsAssets && (
                  <div className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80 font-mono mt-0.5">
                    USD: {formatCurr(cashValUSD, 'USD')}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl bg-gray-50 dark:bg-gray-850 border border-gray-200/70 dark:border-gray-700">
                <div className="text-[11px] font-bold text-gray-500 dark:text-gray-400">
                  {language === 'tr' ? 'Net Ana Para Girişi' : 'Net Capital Deposited'}
                </div>
                <div className="text-base sm:text-lg font-black text-gray-900 dark:text-white mt-1 font-mono">
                  {formatCurr(netDepositedDisplay)}
                </div>
                <div className="text-[11px] text-gray-400 mt-0.5">
                  {language === 'tr' ? 'Giriş:' : 'In:'} {formatCurr(totalDepositedDisplay)} · {language === 'tr' ? 'Çıkış:' : 'Out:'} {formatCurr(totalWithdrawnDisplay)}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200/70 dark:border-purple-800/50">
                <div className="text-[11px] font-bold text-purple-700 dark:text-purple-400">
                  {language === 'tr' ? 'Hesaba Geçen Temettü' : 'Dividends Credited'}
                </div>
                <div className="text-base sm:text-lg font-black text-purple-700 dark:text-purple-300 mt-1 font-mono">
                  +{formatCurr(
                    currencyMode === 'USD'
                      ? (ledgerCash.totalDividendsReceivedTRY / usdTryRate) + ledgerCash.totalDividendsReceivedUSD
                      : ledgerCash.totalDividendsReceivedTRY + (ledgerCash.totalDividendsReceivedUSD * usdTryRate)
                  )}
                </div>
                <div className="text-[11px] text-purple-600/80 dark:text-purple-400/80 mt-0.5">
                  {language === 'tr' ? 'Onaylı net temettü ödemeleri' : 'Confirmed net payouts'}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-800/50">
                <div className="text-[11px] font-bold text-blue-700 dark:text-blue-400">
                  {language === 'tr' ? 'Gerçek Yaşam Boyu ROI' : 'True Lifetime ROI'}
                </div>
                <div className={`text-base sm:text-lg font-black mt-1 font-mono ${trueRoiAmountTRY >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                  {trueRoiAmountTRY >= 0 ? '+' : ''}{formatCurr(trueRoiDisplay)}
                </div>
                <div className="text-[11px] text-blue-600/80 dark:text-blue-400/80 mt-0.5 font-mono">
                  {trueRoiPercent >= 0 ? '+' : ''}{trueRoiPercent.toFixed(2)}%
                </div>
              </div>
            </div>
          </div>

          {/* Capital Transfers & Funding Inflows History */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-gray-200 dark:border-gray-700 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-gray-50/50 dark:bg-gray-850">
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center space-x-2">
                  <span>💸</span>
                  <span>{language === 'tr' ? 'Nakit Transferleri & Fonlama Geçmişi' : 'Capital Deposits & Transfers History'}</span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                    {filteredTransfers.length} {language === 'tr' ? 'Kayıt' : 'Records'}
                  </span>
                  {visiblePendingDeposits.length > 0 && (
                    <span
                      data-testid="pending-deposits-count"
                      className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
                    >
                      {visiblePendingDeposits.length} {language === 'tr' ? 'onay bekliyor' : 'pending'}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {language === 'tr'
                    ? 'Kasa nakit giriş ve çıkışları: Gerçek yatırım kârlılığını (ROI) hesaplamak için yatırılan ana para, temettü nakitleri ve çekilen tutarlar.'
                    : 'Every bank transfer into or out of your brokerage account to track true lifetime ROI.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                {/* Transfer Type Filter */}
                <div className="inline-flex rounded-lg bg-gray-100 dark:bg-gray-700 p-0.5 text-xs">
                  {(['ALL', 'DEPOSIT', 'WITHDRAWAL', 'DIVIDEND'] as const).map((tType) => (
                    <button
                      key={tType}
                      type="button"
                      onClick={() => setTransferFilterType(tType)}
                      className={`px-2.5 py-1 font-bold rounded-md transition-all cursor-pointer ${
                        transferFilterType === tType
                          ? tType === 'DEPOSIT'
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : tType === 'WITHDRAWAL'
                            ? 'bg-rose-600 text-white shadow-xs'
                            : tType === 'DIVIDEND'
                            ? 'bg-purple-600 text-white shadow-xs'
                            : 'bg-blue-600 text-white shadow-xs'
                          : 'text-gray-600 dark:text-gray-300 hover:text-gray-900'
                      }`}
                    >
                      {tType === 'ALL'
                        ? (language === 'tr' ? 'Tümü' : 'All')
                        : tType === 'DEPOSIT'
                        ? (language === 'tr' ? 'Girişler' : 'Deposits')
                        : tType === 'WITHDRAWAL'
                        ? (language === 'tr' ? 'Çıkışlar' : 'Withdrawals')
                        : (language === 'tr' ? 'Temettüler' : 'Dividends')}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  data-testid="open-transfer-modal"
                  onClick={() => setIsDepositModalOpen(true)}
                  className="px-3.5 py-1.5 text-xs font-black text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-all shadow-md shadow-blue-500/20 cursor-pointer flex items-center gap-1 shrink-0"
                >
                  <span>+</span>
                  <span>{language === 'tr' ? 'Transfer Kaydet' : 'Record Transfer'}</span>
                </button>
              </div>
            </div>

            {/* Mobile Transfers List (md:hidden) */}
            <div className="md:hidden divide-y divide-gray-100 dark:divide-gray-750 p-2.5 space-y-2">
              {visiblePendingDeposits.map((p) => (
                <div
                  key={`pending-m-${p.clientOrderId}`}
                  id={`pending-deposit-m-${p.clientOrderId}`}
                  data-testid={`pending-deposit-card-${p.clientOrderId}`}
                  data-status={p.status}
                  className={`rounded-xl p-3 border space-y-1.5 ${p.status === 'REJECTED' ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-300/70 dark:border-rose-800/60' : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-300/70 dark:border-amber-800/60'}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-400">
                      ↓ GİRİŞ (Deposit)
                    </span>
                    <span className="font-black text-sm text-gray-500 dark:text-gray-400 italic">
                      +{p.transfer.currency === 'USD' ? '$' : '₺'}{p.transfer.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div>{renderPendingDepositBadge(p)}</div>
                  <div className="flex items-center justify-between text-xs text-gray-500">
                    <span>{p.transfer.notes || (language === 'tr' ? 'Kasa transferi' : 'Brokerage funding')}</span>
                    <span className="font-mono text-[11px]">{p.transfer.transferDate}</span>
                  </div>
                </div>
              ))}
              {visiblePendingWithdrawals.map((w) => (
                <div
                  key={`pending-w-${w.clientOrderId}`}
                  id={`pending-withdrawal-m-${w.clientOrderId}`}
                  data-testid={`pending-withdrawal-card-${w.clientOrderId}`}
                  data-status={w.status}
                  className="rounded-xl p-3 border space-y-1.5 bg-amber-50/70 dark:bg-amber-950/20 border-amber-300/70 dark:border-amber-800/60"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-black bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-400">
                      ↑ ÇIKIŞ (Withdrawal)
                    </span>
                    <span className="font-black text-sm text-gray-500 dark:text-gray-400 italic">
                      -{w.transfer.currency === 'USD' ? '$' : '₺'}{w.transfer.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                    ⏳ {language === 'tr' ? 'Sunucu onayı bekleniyor (Rezerve)' : 'Pending server confirmation (Reserved)'}
                  </div>
                  <div className="flex items-center justify-between text-xs text-gray-500">
                    <span>{w.transfer.notes || (language === 'tr' ? 'Kasa çekimi' : 'Capital withdrawal')}</span>
                    <span className="font-mono text-[11px]">{w.transfer.transferDate}</span>
                  </div>
                </div>
              ))}
              {filteredTransfers.length === 0 && visiblePendingDeposits.length === 0 && visiblePendingWithdrawals.length === 0 ? (
                <div className="py-6 text-center text-gray-500 text-xs">
                  {language === 'tr' ? 'Filtreye uygun transfer kaydı bulunamadı.' : 'No transfers recorded yet.'}
                </div>
              ) : (
                filteredTransfers.map((t) => (
                  <div key={t.id} className="bg-gray-50/70 dark:bg-gray-850/80 rounded-xl p-3 border border-gray-200/60 dark:border-gray-700 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-black ${
                        t.transferType === 'DIVIDEND'
                          ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300'
                          : t.transferType === 'DEPOSIT'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-400'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-400'
                      }`}>
                        {t.transferType === 'DIVIDEND' ? '💰 TEMETTÜ' : t.transferType === 'DEPOSIT' ? '↓ GİRİŞ (Deposit)' : '↑ ÇIKIŞ (Withdrawal)'}
                      </span>
                      <span className="font-black text-sm text-gray-900 dark:text-white">
                        {t.transferType === 'WITHDRAWAL' ? '-' : '+'}{t.currency === 'USD' ? '$' : '₺'}{t.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-gray-500">
                      <span>{t.notes || (language === 'tr' ? 'Kasa transferi' : 'Brokerage funding')}</span>
                      <span className="font-mono text-[11px]">{t.transferDate}</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Transfers Table (hidden md:block) */}
            <div className="hidden md:block overflow-x-auto touch-pan-x">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 dark:bg-gray-900/60 text-xs font-semibold text-gray-500 uppercase tracking-wider border-b border-gray-200 dark:border-gray-700">
                  <tr>
                    <th className="px-5 py-3 whitespace-nowrap">{language === 'tr' ? 'Transfer Türü' : 'Transfer Type'}</th>
                    <th className="px-5 py-3 text-right whitespace-nowrap">{language === 'tr' ? 'Tutar' : 'Amount'}</th>
                    <th className="px-5 py-3 whitespace-nowrap">{language === 'tr' ? 'Açıklama / Not' : 'Notes / Purpose'}</th>
                    <th className="px-5 py-3 text-right whitespace-nowrap">{language === 'tr' ? 'Tarih' : 'Date'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                  {visiblePendingDeposits.map((p) => (
                    <tr
                      key={`pending-${p.clientOrderId}`}
                      id={`pending-deposit-${p.clientOrderId}`}
                      data-testid={`pending-deposit-row-${p.clientOrderId}`}
                      data-status={p.status}
                      className={p.status === 'REJECTED' ? 'bg-rose-50/60 dark:bg-rose-950/20' : 'bg-amber-50/60 dark:bg-amber-950/20'}
                    >
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <div className="flex flex-col gap-1">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-400 w-fit">
                            ↓ GİRİŞ (Deposit)
                          </span>
                          {renderPendingDepositBadge(p)}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-right font-black text-gray-500 dark:text-gray-400 whitespace-nowrap italic">
                        +{p.transfer.currency === 'USD' ? '$' : '₺'}{p.transfer.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-gray-600 dark:text-gray-300">
                        {p.transfer.notes || (language === 'tr' ? 'Kasa transferi' : 'Brokerage funding')}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap font-mono text-xs">{p.transfer.transferDate}</td>
                    </tr>
                  ))}
                  {visiblePendingWithdrawals.map((w) => (
                    <tr
                      key={`pending-w-${w.clientOrderId}`}
                      id={`pending-withdrawal-${w.clientOrderId}`}
                      data-testid={`pending-withdrawal-row-${w.clientOrderId}`}
                      data-status={w.status}
                      className="bg-amber-50/60 dark:bg-amber-950/20"
                    >
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <div className="flex flex-col gap-1">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-black bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-400 w-fit">
                            ↑ ÇIKIŞ (Withdrawal)
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold w-fit bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                            ⏳ {language === 'tr' ? 'Sunucu onayı bekleniyor' : 'Pending server confirmation'}
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-right font-black text-gray-500 dark:text-gray-400 whitespace-nowrap italic">
                        -{w.transfer.currency === 'USD' ? '$' : '₺'}{w.transfer.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-gray-600 dark:text-gray-300">
                        {w.transfer.notes || (language === 'tr' ? 'Kasa çekimi' : 'Capital withdrawal')}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap font-mono text-xs">{w.transfer.transferDate}</td>
                    </tr>
                  ))}
                  {filteredTransfers.length === 0 && visiblePendingDeposits.length === 0 && visiblePendingWithdrawals.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-6 text-center text-gray-500">
                        {language === 'tr' ? 'Filtreye uygun transfer kaydı bulunamadı.' : 'No transfers recorded yet.'}
                      </td>
                    </tr>
                  ) : (
                    filteredTransfers.map((t) => (
                      <tr key={t.id} className="hover:bg-gray-50 dark:hover:bg-gray-750 transition-colors">
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-black ${
                            t.transferType === 'DIVIDEND'
                              ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300'
                              : t.transferType === 'DEPOSIT'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-400'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-400'
                          }`}>
                            {t.transferType === 'DIVIDEND' ? '💰 TEMETTÜ' : t.transferType === 'DEPOSIT' ? '↓ GİRİŞ (Deposit)' : '↑ ÇIKIŞ (Withdrawal)'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right font-black text-gray-900 dark:text-white whitespace-nowrap">
                          {t.transferType === 'WITHDRAWAL' ? '-' : '+'}{t.currency === 'USD' ? '$' : '₺'}{t.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="px-5 py-3.5 text-xs text-gray-600 dark:text-gray-300">
                          {t.notes || (language === 'tr' ? 'Kasa transferi' : 'Brokerage funding')}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-gray-700 text-gray-900 dark:text-white font-bold text-xs border border-gray-200 dark:border-gray-600 shadow-xs font-mono">
                            <span>🗓️</span>
                            <span>{t.transferDate}</span>
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Executed Orders & Broker Trade History */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-gray-200 dark:border-gray-700 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-gray-50/50 dark:bg-gray-850">
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center space-x-2">
                  <span>📜</span>
                  <span>{language === 'tr' ? 'Gerçekleşen Borsa Emirleri & İşlem Defteri' : 'Executed Orders & DCA Accumulation Log'}</span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400">
                    {effectiveOrders.length} {language === 'tr' ? 'İşlem' : 'Executed'}
                  </span>
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {language === 'tr'
                    ? 'Aracı kurum standartlarında canlı işlem kaydı: Açık pozisyonlar ağırlıklı ortalama ile birleştirilirken, tüm münferit kademeli alım ve satım lotları fill saatleri, fiyatları ve referans kodlarıyla burada saklanır.'
                    : 'Live synchronization with your brokerage executed orders, showing individual fills, timestamps, ref IDs, and DCA lot history.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Side filter */}
                <div className="inline-flex rounded-lg bg-gray-100 dark:bg-gray-700 p-0.5 text-xs">
                  {(['ALL', 'BUY', 'SELL'] as const).map((side) => (
                    <button
                      key={side}
                      type="button"
                      onClick={() => setOrderSideFilter(side)}
                      className={`px-2.5 py-1 font-bold rounded-md transition-all cursor-pointer ${
                        orderSideFilter === side
                          ? side === 'BUY'
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : side === 'SELL'
                            ? 'bg-purple-600 text-white shadow-xs'
                            : 'bg-blue-600 text-white shadow-xs'
                          : 'text-gray-600 dark:text-gray-300 hover:text-gray-900'
                      }`}
                    >
                      {side === 'ALL' ? (language === 'tr' ? 'Tümü' : 'All') : side === 'BUY' ? (language === 'tr' ? 'Alışlar' : 'Buys') : (language === 'tr' ? 'Satışlar' : 'Sells')}
                    </button>
                  ))}
                </div>

                {/* Asset filter */}
                <div className="inline-flex flex-wrap rounded-lg bg-gray-100 dark:bg-gray-700 p-0.5 text-xs">
                  {availableOrderSymbols.map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => setOrderAssetFilter(sym)}
                      className={`px-2 py-1 font-semibold rounded-md transition-all cursor-pointer ${
                        orderAssetFilter === sym
                          ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-xs font-bold'
                          : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'
                      }`}
                    >
                      {sym === 'ALL' ? (language === 'tr' ? 'Tümü' : 'All') : sym}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Mobile View: Executed Orders Cards (md:hidden) */}
            <div className="md:hidden divide-y divide-gray-100 dark:divide-gray-750 p-2.5 space-y-2.5">
              {filteredOrders.length === 0 ? (
                <div className="py-8 text-center text-gray-500 text-xs">
                  {language === 'tr' ? 'Filtreye uygun işlem bulunamadı.' : 'No orders matching filter.'}
                </div>
              ) : (
                paginatedOrders.map((ord) => {
                  const isBuy = ord.side === 'BUY';
                  const ordCurr = ord.currency || (ord.market === 'US' ? 'USD' : 'TRY');
                  return (
                    <div
                      key={ord.id}
                      className="bg-gray-50/70 dark:bg-gray-850/80 rounded-xl p-3 border border-gray-200/60 dark:border-gray-700 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectTicker?.(ord.symbol)}
                            className="font-black text-base text-gray-900 dark:text-white hover:text-blue-600 flex items-center gap-1 cursor-pointer"
                          >
                            <span>{ord.symbol}</span>
                            <span className="text-[10px] text-blue-500">📈</span>
                          </button>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-gray-200/70 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                            {ord.market}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-black ${
                            isBuy 
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800' 
                              : 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-400 border border-purple-300 dark:border-purple-800'
                          }`}>
                            {isBuy ? 'BUY' : 'SELL'} {ord.orderType}
                          </span>
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                            ✓ {ord.status}
                          </span>
                        </div>
                      </div>

                      <div className="text-xs text-gray-500 truncate">{ord.name}</div>

                      <div className="grid grid-cols-3 gap-1.5 text-center text-xs">
                        <div className="bg-white dark:bg-gray-800 p-2 rounded-lg border border-gray-200/60 dark:border-gray-700">
                          <div className="text-[10px] text-gray-400 font-semibold uppercase">{language === 'tr' ? 'Miktar' : 'Qty'}</div>
                          <div className="font-bold text-gray-900 dark:text-white mt-0.5">{ord.quantity.toLocaleString()} lot</div>
                        </div>
                        <div className="bg-white dark:bg-gray-800 p-2 rounded-lg border border-gray-200/60 dark:border-gray-700">
                          <div className="text-[10px] text-gray-400 font-semibold uppercase">{language === 'tr' ? 'Fiyat' : 'Price'}</div>
                          <div className="font-bold text-gray-900 dark:text-white mt-0.5">{formatCurr(ord.price, ordCurr)}</div>
                        </div>
                        <div className="bg-white dark:bg-gray-800 p-2 rounded-lg border border-gray-200/60 dark:border-gray-700">
                          <div className="text-[10px] text-blue-600 dark:text-blue-400 font-semibold uppercase">{language === 'tr' ? 'Tutar' : 'Total'}</div>
                          <div className="font-bold text-blue-600 dark:text-blue-400 mt-0.5">{formatCurr(ord.totalValue, ordCurr)}</div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1 text-[11px] text-gray-500">
                        <span className="font-mono">🗓️ {ord.dateTime}</span>
                        {ord.dcaNote && (
                          <span className="text-[10px] bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 px-1.5 py-0.5 rounded truncate max-w-[150px]">
                            {ord.dcaNote}
                          </span>
                        )}
                        <span className="text-[10px] font-mono text-gray-400">{ord.ref}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop View: Full Table (hidden md:block) */}
            <div className="hidden md:block overflow-x-auto touch-pan-x">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 dark:bg-gray-900/60 text-xs font-semibold text-gray-500 uppercase tracking-wider border-b border-gray-200 dark:border-gray-700">
                  <tr>
                    <th className="px-5 py-3 whitespace-nowrap">{language === 'tr' ? 'Varlık' : 'Asset'}</th>
                    <th className="px-5 py-3 text-center whitespace-nowrap">{language === 'tr' ? 'Yön / Tip' : 'Side / Order'}</th>
                    <th className="px-5 py-3 text-center whitespace-nowrap">{language === 'tr' ? 'Durum' : 'Status'}</th>
                    <th className="px-5 py-3 text-right whitespace-nowrap">{language === 'tr' ? 'Miktar' : 'Quantity'}</th>
                    <th className="px-5 py-3 text-right whitespace-nowrap">{language === 'tr' ? 'Gerçekleşen Fiyat' : 'Price'}</th>
                    <th className="px-5 py-3 text-right whitespace-nowrap">{language === 'tr' ? 'Toplam Tutar' : 'Total Amount'}</th>
                    <th className="px-5 py-3 whitespace-nowrap">{language === 'tr' ? 'DCA Notu / Gerekçe' : 'DCA Note'}</th>
                    <th className="px-5 py-3 text-right whitespace-nowrap">{language === 'tr' ? 'Tarih & Saat' : 'Date & Time'}</th>
                    <th className="px-5 py-3 text-right whitespace-nowrap">{language === 'tr' ? 'Ref No' : 'Ref ID'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-gray-500 text-xs">
                        {language === 'tr' ? 'Filtreye uygun işlem bulunamadı.' : 'No orders matching filter.'}
                      </td>
                    </tr>
                  ) : (
                    paginatedOrders.map((ord) => {
                      const isBuy = ord.side === 'BUY';
                      const ordCurr = ord.currency || (ord.market === 'US' ? 'USD' : 'TRY');
                      return (
                        <tr key={ord.id} className="hover:bg-gray-50 dark:hover:bg-gray-750 transition-colors">
                          <td className="px-5 py-3.5 whitespace-nowrap">
                            <div className="flex items-center space-x-2">
                              <button
                                type="button"
                                onClick={() => onSelectTicker?.(ord.symbol)}
                                className="font-bold text-gray-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer text-left transition-colors group"
                                title={`Click to view ${ord.symbol} chart & indicators`}
                              >
                                <span className="group-hover:underline">{ord.symbol}</span>
                                <span className="text-[10px] text-blue-500 opacity-60 group-hover:opacity-100">📈</span>
                              </button>
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                                {ord.market}
                              </span>
                            </div>
                            <div className="text-xs text-gray-500">{ord.name}</div>
                          </td>
                          <td className="px-5 py-3.5 whitespace-nowrap text-center">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-black ${
                              isBuy 
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800' 
                                : 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-400 border border-purple-300 dark:border-purple-800'
                            }`}>
                              {isBuy ? 'BUY' : 'SELL'} {ord.orderType}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 whitespace-nowrap text-center">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                              ✓ {ord.status}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 whitespace-nowrap text-right font-medium text-gray-900 dark:text-white">
                            {ord.quantity.toLocaleString()}
                          </td>
                          <td className="px-5 py-3.5 whitespace-nowrap text-right font-bold text-gray-900 dark:text-white">
                            {formatCurr(ord.price, ordCurr)}
                          </td>
                          <td className="px-5 py-3.5 whitespace-nowrap text-right font-bold text-gray-900 dark:text-white">
                            {formatCurr(ord.totalValue, ordCurr)}
                          </td>
                          <td className="px-5 py-3.5 text-xs text-gray-600 dark:text-gray-300">
                            {ord.dcaNote || '-'}
                          </td>
                          <td className="px-5 py-3.5 whitespace-nowrap text-right">
                            <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 border border-blue-200 dark:border-blue-900/50 font-bold text-xs font-mono shadow-xs">
                              <span>🗓️</span>
                              <span>{ord.dateTime}</span>
                            </span>
                          </td>
                          <td className="px-5 py-3.5 whitespace-nowrap text-right text-xs font-mono text-gray-400">
                            {ord.ref}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Executed Orders Pagination */}
            {filteredOrders.length > 0 && (
              <Pagination
                currentPage={ordersPage}
                totalItems={filteredOrders.length}
                pageSize={ordersPageSize}
                onPageChange={setOrdersPage}
                onPageSizeChange={setOrdersPageSize}
                pageSizeOptions={[10, 20, 50]}
              />
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: DCA BREAKEVEN ENGINE STUDIO */}
      {portfolioSubTab === 'dca' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Header & Asset Selection Bar */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-gray-100 dark:border-gray-700">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                  <span>🧮</span>
                  <span>{language === 'tr' ? 'DCA Başa Baş & Kademe Eritme Stüdyosu' : 'DCA Breakeven & Tranche Absorption Studio'}</span>
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {language === 'tr'
                    ? 'Yüksekten alınan kademeleri başa başa getirmek veya kâra geçirmek için gereken yeni alım miktarını ve hedef çıkış fiyatlarını simüle edin.'
                    : 'Calculate exact shares and target prices required to neutralize drawdowns or absorb overhead tranches.'}
                </p>
              </div>
              {activeDcaHolding && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    {activeDcaHolding.symbol} · {formatCurr(activeDcaHolding.currentPrice, activeDcaHolding.currency)}
                  </span>
                </div>
              )}
            </div>

            {/* Asset Selection Pills */}
            {cleanPortfolio.length > 0 ? (
              <div className="pt-3">
                <div className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-2">
                  {language === 'tr' ? 'Simüle Edilecek Varlık:' : 'Select Asset for DCA Breakdown:'}
                </div>
                <div className="flex flex-wrap gap-1.5 sm:gap-2">
                  {cleanPortfolio.map((item) => {
                    const lots = getBuyLotsForHolding(item);
                    const isSelected = activeDcaHolding?.symbol === item.symbol;
                    const isLoss = item.pnlPercent < 0;

                    return (
                      <button
                        key={item.symbol}
                        type="button"
                        onClick={() => setDcaSelectedSymbol(item.symbol)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                          isSelected
                            ? 'bg-amber-500 text-white shadow-xs shadow-amber-500/30 ring-2 ring-amber-400/50'
                            : 'bg-gray-100 dark:bg-gray-750 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                        }`}
                      >
                        <span>{item.symbol.replace('.IS', '')}</span>
                        <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                          isSelected 
                            ? 'bg-amber-600 text-white' 
                            : isLoss 
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' 
                            : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                        }`}>
                          {lots.length} {language === 'tr' ? 'kademe' : 'lots'} {isLoss ? `(${item.pnlPercent.toFixed(1)}%)` : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-gray-500">
                {language === 'tr' ? 'Portföyünüzde henüz hisse bulunmuyor.' : 'No holdings in portfolio.'}
              </div>
            )}
          </div>

          {/* DcaOffsetEngine Component Instance */}
          {activeDcaHolding ? (
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm p-4 sm:p-5">
              <DcaOffsetEngine
                symbol={activeDcaHolding.symbol}
                name={activeDcaHolding.name}
                currency={activeDcaHolding.currency}
                totalShares={activeDcaHolding.shares}
                avgEntryPrice={activeDcaHolding.entryPrice}
                currentPrice={activeDcaHolding.currentPrice}
                totalCost={activeDcaHolding.shares * activeDcaHolding.entryPrice}
                currentValue={activeDcaHolding.shares * activeDcaHolding.currentPrice}
                isDividend={activeDcaHolding.isDividend}
                lots={getBuyLotsForHolding(activeDcaHolding)}
                formatCurr={formatCurr}
                onTradeHolding={() => onTradeHolding?.(activeDcaHolding, 'BUY')}
              />
            </div>
          ) : null}
        </div>
      )}

      {/* Record Deposit / Withdrawal Modal */}
      {isDepositModalOpen && (
        <div
          onClick={() => {
            setModalTransferError(null);
            setIsDepositModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div
            ref={depositModalRef}
            role="dialog"
            aria-modal="true"
            aria-label={language === 'tr' ? 'Kasa Transferi Kaydet' : 'Record Capital Transfer'}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-gray-800 rounded-2xl max-w-md w-full p-5 sm:p-6 border border-gray-200 dark:border-gray-700 shadow-2xl relative"
          >
            <div className="flex justify-between items-center pb-4 border-b border-gray-100 dark:border-gray-700">
              <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <span>💸</span>
                <span>{language === 'tr' ? 'Kasa Transferi Kaydet' : 'Record Capital Transfer'}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalTransferError(null);
                  setIsDepositModalOpen(false);
                }}
                aria-label={language === 'tr' ? 'Kapat' : 'Close'}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 text-lg font-bold cursor-pointer transition-colors"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveTransfer} className="mt-4 space-y-4">
              {modalTransferError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                  ⚠️ {modalTransferError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                  {language === 'tr' ? 'Transfer Türü' : 'Transfer Type'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    data-testid="transfer-type-deposit"
                    onClick={() => setModalTransferType('DEPOSIT')}
                    className={`min-h-[44px] py-2 text-xs font-bold rounded-xl transition-all border cursor-pointer ${
                      modalTransferType === 'DEPOSIT'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-transparent hover:bg-gray-200 dark:hover:bg-gray-600'
                    }`}
                  >
                    {language === 'tr' ? '↓ Yatırım' : '↓ Deposit'}
                  </button>
                  <button
                    type="button"
                    data-testid="transfer-type-withdrawal"
                    onClick={() => setModalTransferType('WITHDRAWAL')}
                    className={`min-h-[44px] py-2 text-xs font-bold rounded-xl transition-all border cursor-pointer ${
                      modalTransferType === 'WITHDRAWAL'
                        ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                        : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-transparent hover:bg-gray-200 dark:hover:bg-gray-600'
                    }`}
                  >
                    {language === 'tr' ? '↑ Çekim' : '↑ Withdraw'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalTransferType('DIVIDEND')}
                    className={`min-h-[44px] py-2 text-xs font-bold rounded-xl transition-all border cursor-pointer ${
                      modalTransferType === 'DIVIDEND'
                        ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                        : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-transparent hover:bg-gray-200 dark:hover:bg-gray-600'
                    }`}
                  >
                    {language === 'tr' ? '💰 Temettü' : '💰 Dividend'}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                  {language === 'tr' ? 'Cüzdan / Para Birimi' : 'Wallet / Currency'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setModalCurrency('TRY')}
                    className={`min-h-[44px] py-2 text-xs font-bold rounded-xl transition-all border cursor-pointer ${
                      modalCurrency === 'TRY'
                        ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                        : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-transparent hover:bg-gray-200 dark:hover:bg-gray-600'
                    }`}
                  >
                    🇹🇷 ₺ TRY
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalCurrency('USD')}
                    className={`min-h-[44px] py-2 text-xs font-bold rounded-xl transition-all border cursor-pointer ${
                      modalCurrency === 'USD'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-transparent hover:bg-gray-200 dark:hover:bg-gray-600'
                    }`}
                  >
                    🇺🇸 $ USD
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                  {language === 'tr' ? 'Tutar' : 'Amount'} ({modalCurrency === 'USD' ? '$ USD' : '₺ TRY'})
                </label>
                <input
                  type="number"
                  data-testid="transfer-amount-input"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder={modalCurrency === 'USD' ? (language === 'tr' ? 'ör. 500.00' : 'e.g. 500.00') : (language === 'tr' ? 'ör. 5000.00' : 'e.g. 5000.00')}
                  value={modalAmount}
                  onChange={(e) => {
                    setModalAmount(e.target.value);
                    if (modalTransferError) setModalTransferError(null);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                  {language === 'tr' ? 'Transfer Tarihi' : 'Transfer Date'}
                </label>
                <input
                  type="date"
                  required
                  value={modalDate}
                  onChange={(e) => setModalDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                  {language === 'tr' ? 'Not / Açıklama (İsteğe Bağlı)' : 'Notes / Description (Optional)'}
                </label>
                <input
                  type="text"
                  data-testid="transfer-notes-input"
                  placeholder={language === 'tr' ? 'ör. Aylık birikim aktarımı' : 'e.g. Monthly salary savings top-up'}
                  value={modalNotes}
                  onChange={(e) => setModalNotes(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {modalTransferType === 'WITHDRAWAL' && (() => {
                const confirmedModalCash = Number(modalCurrency === 'USD' ? cashBalanceUSD : cashBalanceTRY) || 0;
                const reservedModalCash = (pendingWithdrawals || [])
                  .filter(
                    (w) =>
                      w.status === 'PENDING_SERVER_CONFIRMATION' &&
                      (w.transfer?.currency || 'TRY').toUpperCase() === modalCurrency
                  )
                  .reduce((sum, w) => sum + (Number(w.transfer?.amount) || 0), 0);
                const availModalCash = Math.max(0, Number((confirmedModalCash - reservedModalCash).toFixed(2)));
                const parsedWithdrawAmt = parseFloat(modalAmount) || 0;
                const sym = modalCurrency === 'USD' ? '$' : '₺';
                return (
                  <div className="space-y-2">
                    <div
                      data-testid="withdrawal-reservation-banner"
                      className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200"
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span>⏳ {language === 'tr' ? 'Çekilebilir Bakiye' : 'Withdrawable Cash'}</span>
                        <span data-testid="withdrawal-available-cash" className="font-mono font-black">
                          {sym}{availModalCash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                      {reservedModalCash > 0 && (
                        <div className="text-[11px] opacity-90 mt-0.5">
                          {language === 'tr'
                            ? `Onaylı: ${sym}${confirmedModalCash.toFixed(2)} · Rezerve bekleyen: ${sym}${reservedModalCash.toFixed(2)}`
                            : `Confirmed: ${sym}${confirmedModalCash.toFixed(2)} · Reserved pending: ${sym}${reservedModalCash.toFixed(2)}`}
                        </div>
                      )}
                    </div>
                    {parsedWithdrawAmt > availModalCash + 1e-6 && (
                      <div
                        data-testid="withdrawal-insolvency-warning"
                        className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300"
                      >
                        ⚠️{' '}
                        {language === 'tr'
                          ? `Çekim tutarı çekilebilir bakiyeyi (${sym}${availModalCash.toFixed(2)}) aşıyor.`
                          : `Requested withdrawal exceeds available cash (${sym}${availModalCash.toFixed(2)}).`}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setModalTransferError(null);
                    setIsDepositModalOpen(false);
                  }}
                  className="flex-1 min-h-[44px] py-2 text-xs font-bold text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-xl cursor-pointer transition-colors"
                >
                  {language === 'tr' ? 'Vazgeç' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  data-testid="save-transfer-submit"
                  className="flex-1 min-h-[44px] py-2 text-xs font-black text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-md shadow-blue-500/20 cursor-pointer transition-colors"
                >
                  {language === 'tr' ? 'Transferi Kaydet' : 'Save Transfer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Whole-Portfolio Executive Brief Modal */}
      <PortfolioBriefModal
        isOpen={isPortfolioBriefOpen}
        onClose={() => setIsPortfolioBriefOpen(false)}
        portfolio={cleanPortfolio}
        realizedTrades={realizedTrades}
        orders={orders}
        transfers={transfers}
        usdTryRate={usdTryRate}
        cashBalanceTRY={cashValTRY}
        onSelectTicker={onSelectTicker}
      />

      {/* Autonomous Trade Playbook Modal (Multi-Tier Scale Out & Pullback Rebuy) */}
      <TradePlaybookModal
        isOpen={!!selectedPlaybookHolding}
        onClose={() => setSelectedPlaybookHolding(null)}
        holding={selectedPlaybookHolding}
        onUpdateStopLoss={onUpdateStopLoss}
        onSelectTicker={onSelectTicker}
      />

      {/* Mobile Floating Action Button (FAB) for Quick Add Position */}
      {onAddHoldingClick && (
        <div className="md:hidden fixed bottom-20 right-4 z-40 animate-in fade-in duration-200">
          <button
            type="button"
            onClick={onAddHoldingClick}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs shadow-lg shadow-blue-600/30 active:scale-95 transition-all border border-blue-400/50 cursor-pointer"
            title={language === 'tr' ? 'Portföye Yeni Pozisyon Ekle' : 'Add Position to Portfolio'}
          >
            <Plus className="w-4 h-4" strokeWidth={2.25} />
            <span>{language === 'tr' ? 'Pozisyon Ekle' : 'Add Holding'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
