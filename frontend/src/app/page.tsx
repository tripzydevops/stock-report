'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { buildStockDetailHref } from '../lib/stockWorkspaceHelpers';
import {
  sortTradeSignals,
  buildCachedSignalsEnvelope,
  parseFreshCachedSignals,
} from '../lib/signalSorting';
import {
  Menu,
  Search,
  Calendar,
  ChevronDown,
  RefreshCw,
  Sparkles,
  Plus,
  WifiOff,
  Activity,
  Droplets,
  Globe,
  ShieldCheck,
  History,
  SlidersHorizontal,
  AlertTriangle,
  CheckCircle2,
  Bot,
  Clock,
  TrendingUp,
} from 'lucide-react';
import NavigationTabs, { TabId } from '../components/NavigationTabs';
import SidebarNav from '../components/SidebarNav';
import NavIcon from '../components/NavIcon';
import TradeSignalsWorkspace from '../components/TradeSignalsWorkspace';
import DailyBriefingCard from '../components/DailyBriefingCard';
import HomeDashboardView from '../components/HomeDashboardView';
import LandingPage from '../components/LandingPage';
import { NavIconName } from '../config/navigation';
import { RegimeStatus } from '../lib/regime';
import MarketCorrectionBanner from '../components/MarketCorrectionBanner';
import type { TradeSignal } from '../components/TradeCard';
import AssetTable from '../components/AssetTable';
import PositionCalculator from '../components/PositionCalculator';
import PositionCalculatorModal from '../components/PositionCalculatorModal';
import AddAssetModal from '../components/AddAssetModal';
import AddHoldingModal, { HoldingPrefill } from '../components/AddHoldingModal';
import TradeHoldingModal from '../components/TradeHoldingModal';
import PortfolioView from '../components/PortfolioView';
import DividendView from '../components/DividendView';
import DividendForecastView from '../components/DividendForecastView';
import ScorecardView from '../components/ScorecardView';
import OpeningDirectionView from '../components/OpeningDirectionView';
import CatalystFeedView from '../components/CatalystFeedView';
import QuantHubView from '../components/QuantHubView';
import HelpCenterView from '../components/HelpCenterView';
import AiAssistantView from '../components/AiAssistantView';
import WatchlistView from '../components/WatchlistView';
import AssetHistoryModal from '../components/AssetHistoryModal';
import AiTradeCoPilotModal, { CoPilotAssetContext } from '../components/AiTradeCoPilotModal';
import { AuthModal } from '../components/AuthModal';
import SystemStatusBanner from '../components/SystemStatusBanner';
import DateFilterBar from '../components/DateFilterBar';
import MobileBottomNav from '../components/MobileBottomNav';
import KeyboardShortcutsModal from '../components/KeyboardShortcutsModal';
import ReportsArchiveModal from '../components/ReportsArchiveModal';
import OnboardingWizardModal, { UserProfileContext } from '../components/OnboardingWizardModal';
import CommandPaletteModal from '../components/CommandPaletteModal';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import { userSignalBuffer } from '../lib/userSignalBuffer';
import { DateRangeFilter, getDateRangeFromPreset, isDateInRange, formatFilterDisplay } from '../lib/dateFilter';
import { useLanguage } from '../context/LanguageContext';
import { useAuth, ADMIN_USER_ID } from '../context/AuthContext';
import { isAdminUser } from '../lib/dividendReviewHandler';
import {
  supabase,
  AssetData,
  PortfolioItem,
  DividendAsset,
  StrategyStat,
  OpeningDirectionItem,
  RealizedTrade,
  ExecutedOrder,
  CapitalTransfer,
  ScannedTradeSignal,
  MarketCatalyst,
} from '../lib/supabaseClient';
import {
  deriveDividendsFromPortfolio,
  deriveAllMarketDividends,
  generateMarketDividendCatalysts,
  MASTER_GROWTH_PROFILES,
  KNOWN_DIVIDEND_LIST
} from '../lib/dividendForecastMath';
import { calculateLedgerCash, isValidTransfer } from '../lib/cashLedger';
import { calculateExitDate } from '../lib/tradeTiming';
import { usePortfolioMutation } from '../hooks/usePortfolioMutation';
import { usePendingDeposits } from '../hooks/usePendingDeposits';
import { addPendingDeposit, removePendingDeposit, removePendingDeposits } from '../lib/pendingDeposits';
import { usePendingWithdrawals } from '../hooks/usePendingWithdrawals';
import { addPendingWithdrawal, removePendingWithdrawal, canReserveWithdrawal } from '../lib/pendingWithdrawals';
import { usePendingBuys } from '../hooks/usePendingBuys';
import { addPendingBuy, removePendingBuy } from '../lib/pendingBuys';
import { usePendingSells } from '../hooks/usePendingSells';
import { addPendingSell, removePendingSell } from '../lib/pendingSells';
import { canReserveSellShares, getPendingSellSharesForPosition } from '../lib/pendingSellReservations';
import { usePendingDeletes } from '../hooks/usePendingDeletes';
import { addPendingDelete, removePendingDelete, isPositionPendingDelete } from '../lib/pendingDeletes';
import { PortfolioMutation } from '../types/portfolioMutation';
import {
  getOfflineMutationQueue,
  saveOfflineMutationQueue,
  getFailedMutationList,
  saveFailedMutationList,
  recordFailedMutationItem,
  enqueueOfflineMutationItem,
  generateClientOrderId,
} from '../lib/portfolioMutationStorage';
import ScreenerView from '../components/ScreenerView';
import PortfolioRiskDesk from '../components/PortfolioRiskDesk';
import RegulatoryDisclaimer from '../components/RegulatoryDisclaimer';

const TAB_TITLES: Record<TabId, { icon: string; iconName: NavIconName; tr: string; en: string }> = {
  home: { icon: '🏠', iconName: 'home', tr: 'Genel Bakış', en: 'Home' },
  signals: { icon: '🎯', iconName: 'crosshair', tr: 'Sinyaller', en: 'Signals' },
  screener: { icon: '🔍', iconName: 'git-compare', tr: 'Tarayıcı & Karşılaştır', en: 'Screener & Compare' },
  assistant: { icon: '🤖', iconName: 'sparkles', tr: 'AI Asistan', en: 'AI Copilot' },
  watchlist: { icon: '⭐', iconName: 'bookmark', tr: 'Takip Listem & Radar', en: 'Watchlist & Favorites' },
  catalysts: { icon: '⚡', iconName: 'zap', tr: 'KAP', en: 'KAP' },
  quant: { icon: '🏛️', iconName: 'git-compare', tr: 'Quant', en: 'Quant' },
  portfolio: { icon: '💼', iconName: 'briefcase', tr: 'Portföy', en: 'Portfolio' },
  dividend: { icon: '💰', iconName: 'droplets', tr: 'Temettü', en: 'Dividend' },
  forecast: { icon: '🔮', iconName: 'trending-up', tr: 'Projeksiyon', en: 'Forecast' },
  scorecard: { icon: '📈', iconName: 'bar-chart', tr: 'Karne', en: 'Scorecard' },
  orb: { icon: '🔔', iconName: 'activity', tr: 'Açılış', en: 'Opening' },
  help: { icon: '📖', iconName: 'book-open', tr: 'Rehber & SSS', en: 'Guide & FAQ' },
};

const INITIAL_SIGNALS: TradeSignal[] = [
  {
    symbol: 'THYAO', name: 'Türk Hava Yolları', strategy: 'Volatility Breakout',
    entryPrice: 310.50, stopLoss: 295.00, targetPrice: 350.00,
    confidence: 80, rationale: 'Price broke above 20-day high with 2x average volume. RSI showing strong momentum without being overbought.',
    market: 'BIST', date: new Date().toISOString().slice(0, 10), currency: 'TRY',
    direction: 'LONG', entryMode: 'next_open', target1: 330.00, target2: 350.00,
    triggerReasons: [
      'Close broke above prior 20-day swing high at ₺308.20',
      'Volume was 2.1x its 20-day average (strong institutional flow)',
      'RSI(14) was 63.5, confirming momentum expansion without being overbought',
      'Price closed above EMA50 and EMA200 (Stage-2 uptrend confirmed)'
    ],
    failedChecks: [],
    invalidation: 'Close below ₺295.00 or failure to defend breakout level',
    marketContext: { benchmark: 'XU100', regime: 'BULLISH' },
    risk: { atr_14: 8.20, stop_distance_pct: 4.99, max_position_pct: 1.5, invalidation_level: 295.00 }
  },
  {
    symbol: 'NVDA', name: 'NVIDIA Corp', strategy: 'EMA Pullback',
    entryPrice: 125.40, stopLoss: 118.00, targetPrice: 145.00,
    confidence: 75, rationale: 'Retracement to 50-day EMA in confirmed uptrend. Bullish divergence on MACD with volume stabilization.',
    market: 'US', date: new Date().toISOString().slice(0, 10), currency: 'USD',
    direction: 'LONG', entryMode: 'next_open', target1: 135.00, target2: 145.00,
    triggerReasons: [
      'Retracement to 50-day EMA ($124.50) dynamic trend support',
      'RSI(14) reset to 47.5, within healthy bounce territory',
      'Bullish momentum turn on MACD histogram',
      'Candle confirmed lower wick buying absorption at support'
    ],
    failedChecks: [],
    invalidation: 'Close below $118.00 or loss of EMA50 support',
    marketContext: { benchmark: 'SPY', regime: 'BULLISH' },
    risk: { atr_14: 3.80, stop_distance_pct: 5.90, max_position_pct: 1.5, invalidation_level: 118.00 }
  },
  {
    symbol: 'TUPRS', name: 'Tüpraş', strategy: 'Pullback Reclaim',
    entryPrice: 165.20, stopLoss: 158.00, targetPrice: 182.00,
    confidence: 82, rationale: 'Trend Pullback Reclaim (BIST): Pulled back 3.8% from 20-day high over 3 sessions, reclaimed prior-day high (₺164.50) and EMA20 with upper range close.',
    market: 'BIST', date: new Date().toISOString().slice(0, 10), currency: 'TRY',
    direction: 'LONG', entryMode: 'next_open', target1: 174.20, target2: 182.00,
    triggerReasons: [
      'Controlled 3.8% pullback from 20-day high over 3 sessions',
      'Reclaimed prior-day high at ₺164.50',
      'Reclaimed EMA20 dynamic trend support',
      'Closed in upper 25% of daily candle range',
      'Volume was 1.6x its 20-day average'
    ],
    failedChecks: [],
    invalidation: 'Close below ₺158.00 or new low below the pullback swing low',
    marketContext: { benchmark: 'XU100', regime: 'BULLISH' },
    risk: { atr_14: 4.20, stop_distance_pct: 4.36, max_position_pct: 1.5, invalidation_level: 158.00 }
  },
  {
    symbol: 'SCHD', name: 'Schwab US Dividend Equity', strategy: 'Mean Reversion',
    entryPrice: 82.10, stopLoss: 79.50, targetPrice: 88.00,
    confidence: 88, rationale: 'RSI rebounded from oversold territory (RSI 32). Lower Bollinger Band tested and defended with hammer bounce.',
    market: 'US', date: new Date().toISOString().slice(0, 10), currency: 'USD',
    direction: 'LONG', entryMode: 'next_open', target1: 85.50, target2: 88.00,
    triggerReasons: [
      'RSI(14) was 32.1, in oversold capitulation territory (threshold <= 36)',
      'Tested lower Bollinger Band (2.0σ) support at $81.60',
      'Candle showed hammer rejection wick and green bounce',
      'Daily drop remained within safe limit thresholds'
    ],
    failedChecks: [],
    invalidation: 'Close below $79.50 or continuation below exhaustion low',
    marketContext: { benchmark: 'SPY', regime: 'NEUTRAL' },
    risk: { atr_14: 1.20, stop_distance_pct: 3.17, max_position_pct: 2.0, invalidation_level: 79.50 }
  },
  {
    symbol: 'BIMAS', name: 'BİM Birleşik Mağazalar', strategy: 'Anchored VWAP Bounce',
    entryPrice: 368.50, stopLoss: 356.00, targetPrice: 395.00,
    confidence: 90, rationale: 'Institutional retest and bullish absorption bounce at Quarter-to-Date Anchored VWAP (₺365.20). Low breached and quickly reclaimed with strong institutional buying wick.',
    market: 'BIST', date: new Date().toISOString().slice(0, 10), currency: 'TRY',
    direction: 'LONG', entryMode: 'next_open', target1: 382.00, target2: 395.00,
    triggerReasons: [
      'Tested Anchored VWAP support at ₺365.20 anchored from institutional pivot low',
      'Intraday low dipped to AVWAP and closed back above at ₺368.50 (absorption wick)',
      'RSI(14) was 52.0, confirming consolidation support',
      'Price closed above key moving averages (macro Stage-2 trend)'
    ],
    failedChecks: [],
    invalidation: 'Close below ₺356.00 or decisive loss of AVWAP support (₺365.20)',
    marketContext: { benchmark: 'XU100', regime: 'BULLISH' },
    risk: { atr_14: 9.50, stop_distance_pct: 3.39, max_position_pct: 1.5, invalidation_level: 356.00 }
  },
  {
    symbol: 'AAPL', name: 'Apple Inc.', strategy: 'Liquidity Sweep Reclaim',
    entryPrice: 338.50, stopLoss: 329.00, targetPrice: 358.00,
    confidence: 84, rationale: 'Flushed retail stop loss pool below 20-day swing low ($332.80) with a 45% absorption wick and reclaimed previous support on high volume.',
    market: 'US', date: new Date().toISOString().slice(0, 10), currency: 'USD',
    direction: 'LONG', entryMode: 'next_open', target1: 350.00, target2: 358.00,
    triggerReasons: [
      'Swept 20-day swing low at $332.80 (flushed retail stop pool)',
      'Reclaimed support with strong close back above prior swing low at $338.50',
      'Lower absorption wick comprised 45% of total daily range',
      'Volume ratio was 1.35x average (institutional accumulation flow)'
    ],
    failedChecks: [],
    invalidation: 'Close below $329.00 or new breakdown below sweep low ($330.50)',
    marketContext: { benchmark: 'SPY', regime: 'BULLISH' },
    risk: { atr_14: 4.80, stop_distance_pct: 2.81, max_position_pct: 1.5, invalidation_level: 329.00 }
  },
  {
    symbol: 'ASELS', name: 'Aselsan', strategy: 'Relative Strength Leader',
    entryPrice: 64.80, stopLoss: 61.50, targetPrice: 72.00,
    confidence: 89, rationale: 'Demonstrating significant Relative Strength (+6.2% vs XU100 -2.4% over 15 days). Holding firmly above 20 and 50 EMAs with institutional volume accumulation.',
    market: 'BIST', date: new Date().toISOString().slice(0, 10), currency: 'TRY',
    direction: 'LONG', entryMode: 'next_open', target1: 69.50, target2: 72.00,
    triggerReasons: [
      'Stock gained +6.2% over 15 sessions while XU100 index fell -2.4%',
      'Relative Strength ratio reached 1.09 (strong market divergence leader)',
      'Price held firmly above rising EMA20 and EMA50 dynamic support',
      'Candle showed positive buying accumulation on high turnover'
    ],
    failedChecks: [],
    invalidation: 'Close below ₺61.50 or trend failure below EMA50',
    marketContext: { benchmark: 'XU100', regime: 'BULLISH', relative_strength_20d: 1.09 },
    risk: { atr_14: 1.85, stop_distance_pct: 5.09, max_position_pct: 1.5, invalidation_level: 61.50 }
  }
];

const INITIAL_PORTFOLIO: PortfolioItem[] = [
  {
    symbol: 'ISMEN', name: 'İş Yatırım Menkul', market: 'BIST',
    shares: 298, entryPrice: 30.20, currentPrice: 28.78, currency: 'TRY',
    totalCost: 8999.08, currentValue: 8576.44, pnlAmount: -422.64, pnlPercent: -4.70,
    stopLoss: 0, targetPrice: 38.00, distanceToStop: 0, isDividend: true,
    dcaZone: 'BUY', dcaRationale: 'Flash discount below ₺29.00; Forward dividend yield surges to 8.55%. Prime DCA accumulation tranche.',
    entryDate: '2026-09-18', strategyType: 'CORE_DIVIDEND'
  },
  {
    symbol: 'TURSG', name: 'Türkiye Sigorta', market: 'BIST',
    shares: 3471, entryPrice: 4.62, currentPrice: 5.15, currency: 'TRY',
    totalCost: 16043.91, currentValue: 17875.65, pnlAmount: 1831.74, pnlPercent: 11.42,
    stopLoss: 0, targetPrice: 7.00, distanceToStop: 0, isDividend: true,
    dcaZone: 'BUY', dcaRationale: 'Prime DCA accumulation tranche; high forward yield.',
    entryDate: '2026-09-18', strategyType: 'CORE_DIVIDEND'
  },
  {
    symbol: 'AKBNK', name: 'Akbank T.A.Ş.', market: 'BIST',
    shares: 35, entryPrice: 71.20, currentPrice: 66.90, currency: 'TRY',
    totalCost: 2492.00, currentValue: 2341.50, pnlAmount: -150.50, pnlPercent: -6.04,
    stopLoss: 67.50, targetPrice: 82.00, distanceToStop: -0.9, isDividend: false,
    dcaZone: 'PAUSE', dcaRationale: 'Stop loss level (₺67.50) breached on index selloff; pause new buying.',
    entryDate: '2026-09-24', strategyType: 'SWING'
  },
  {
    symbol: 'AEFES', name: 'Anadolu Efes', market: 'BIST',
    shares: 53, entryPrice: 18.43, currentPrice: 18.50, currency: 'TRY',
    totalCost: 976.79, currentValue: 980.50, pnlAmount: 3.71, pnlPercent: 0.38,
    stopLoss: 17.50, targetPrice: 22.00, distanceToStop: 5.4, isDividend: false,
    dcaZone: 'HOLD', dcaRationale: 'Holding swing accumulation tranche.',
    entryDate: '2026-10-15', strategyType: 'SWING'
  },
  {
    symbol: 'AGHOL', name: 'AG Anadolu Grubu Holding', market: 'BIST',
    shares: 31, entryPrice: 32.16, currentPrice: 32.50, currency: 'TRY',
    totalCost: 996.96, currentValue: 1007.50, pnlAmount: 10.54, pnlPercent: 1.06,
    stopLoss: 30.50, targetPrice: 38.00, distanceToStop: 6.2, isDividend: false,
    dcaZone: 'HOLD', dcaRationale: 'Holding core conglomerate position.',
    entryDate: '2026-10-15', strategyType: 'SWING'
  },
  {
    symbol: 'ASELS', name: 'Aselsan', market: 'BIST',
    shares: 3, entryPrice: 338.25, currentPrice: 345.00, currency: 'TRY',
    totalCost: 1014.75, currentValue: 1035.00, pnlAmount: 20.25, pnlPercent: 2.00,
    stopLoss: 320.00, targetPrice: 390.00, distanceToStop: 7.2, isDividend: false,
    dcaZone: 'HOLD', dcaRationale: 'Defense electronics momentum holding.',
    entryDate: '2026-10-20', strategyType: 'SWING'
  },
  {
    symbol: 'BIMAS', name: 'BİM Mağazalar', market: 'BIST',
    shares: 6, entryPrice: 392.38, currentPrice: 395.00, currency: 'TRY',
    totalCost: 2354.28, currentValue: 2370.00, pnlAmount: 15.72, pnlPercent: 0.67,
    stopLoss: 0, targetPrice: 460.00, distanceToStop: 0, isDividend: true,
    dcaZone: 'HOLD', dcaRationale: 'Prime retail dividend compounder.',
    entryDate: '2026-10-10', strategyType: 'CORE_DIVIDEND'
  },
  {
    symbol: 'HALKB', name: 'Halkbank', market: 'BIST',
    shares: 21, entryPrice: 45.44, currentPrice: 45.50, currency: 'TRY',
    totalCost: 954.24, currentValue: 955.50, pnlAmount: 1.26, pnlPercent: 0.13,
    stopLoss: 42.00, targetPrice: 54.00, distanceToStop: 7.7, isDividend: false,
    dcaZone: 'HOLD', dcaRationale: 'Banking swing tranche.',
    entryDate: '2026-10-18', strategyType: 'SWING'
  },
  {
    symbol: 'KCHOL', name: 'Koç Holding', market: 'BIST',
    shares: 4, entryPrice: 212.00, currentPrice: 215.00, currency: 'TRY',
    totalCost: 848.00, currentValue: 860.00, pnlAmount: 12.00, pnlPercent: 1.42,
    stopLoss: 0, targetPrice: 260.00, distanceToStop: 0, isDividend: true,
    dcaZone: 'HOLD', dcaRationale: 'Prime holding conglomerate dividend compounder.',
    entryDate: '2026-10-10', strategyType: 'CORE_DIVIDEND'
  },
  {
    symbol: 'KRDMD', name: 'Kardemir D', market: 'BIST',
    shares: 22, entryPrice: 43.52, currentPrice: 43.80, currency: 'TRY',
    totalCost: 957.44, currentValue: 963.60, pnlAmount: 6.16, pnlPercent: 0.64,
    stopLoss: 40.50, targetPrice: 52.00, distanceToStop: 7.5, isDividend: false,
    dcaZone: 'HOLD', dcaRationale: 'Steel cyclical swing tranche.',
    entryDate: '2026-10-25', strategyType: 'SWING'
  },
  {
    symbol: 'PETKM', name: 'Petkim', market: 'BIST',
    shares: 108, entryPrice: 18.22, currentPrice: 18.30, currency: 'TRY',
    totalCost: 1967.76, currentValue: 1976.40, pnlAmount: 8.64, pnlPercent: 0.44,
    stopLoss: 17.00, targetPrice: 22.50, distanceToStop: 7.1, isDividend: false,
    dcaZone: 'HOLD', dcaRationale: 'Petrochemical turnaround swing tranche.',
    entryDate: '2026-10-22', strategyType: 'SWING'
  },
  {
    symbol: 'TCELL', name: 'Turkcell', market: 'BIST',
    shares: 11, entryPrice: 98.30, currentPrice: 99.00, currency: 'TRY',
    totalCost: 1081.30, currentValue: 1089.00, pnlAmount: 7.70, pnlPercent: 0.71,
    stopLoss: 0, targetPrice: 125.00, distanceToStop: 0, isDividend: true,
    dcaZone: 'HOLD', dcaRationale: 'Telecom cash generator compounder.',
    entryDate: '2026-10-12', strategyType: 'CORE_DIVIDEND'
  },
  {
    symbol: 'TUPRS', name: 'Tüpraş', market: 'BIST',
    shares: 4, entryPrice: 334.00, currentPrice: 335.00, currency: 'TRY',
    totalCost: 1336.00, currentValue: 1340.00, pnlAmount: 4.00, pnlPercent: 0.30,
    stopLoss: 0, targetPrice: 410.00, distanceToStop: 0, isDividend: true,
    dcaZone: 'HOLD', dcaRationale: 'Refinery prime dividend cash generator.',
    entryDate: '2026-10-08', strategyType: 'CORE_DIVIDEND'
  },
  {
    symbol: 'VAKBN', name: 'Vakıfbank', market: 'BIST',
    shares: 29, entryPrice: 33.70, currentPrice: 33.90, currency: 'TRY',
    totalCost: 977.30, currentValue: 983.10, pnlAmount: 5.80, pnlPercent: 0.59,
    stopLoss: 31.00, targetPrice: 42.00, distanceToStop: 8.5, isDividend: false,
    dcaZone: 'HOLD', dcaRationale: 'Public banking swing tranche.',
    entryDate: '2026-10-18', strategyType: 'SWING'
  },
  {
    symbol: 'ZBJ', name: 'Ziraat Portföy Başak Para Piyasası Fonu', market: 'TEFAS',
    shares: 1252, entryPrice: 5.59, currentPrice: 5.60, currency: 'TRY',
    totalCost: 6998.68, currentValue: 7011.20, pnlAmount: 12.52, pnlPercent: 0.18,
    stopLoss: 0, targetPrice: undefined, distanceToStop: 0, isDividend: false,
    dcaZone: 'HOLD', dcaRationale: 'Cash yield money market liquidity preservation.',
    entryDate: '2026-10-01', strategyType: 'CORE_DIVIDEND'
  }
];

const INITIAL_DIVIDENDS: DividendAsset[] = [
  {
    symbol: 'AKBNK', name: 'Akbank T.A.Ş.', shares: 35,
    entryPrice: 71.20, currentPrice: 66.90, currency: 'TRY',
    dividendYield: 4.73, yieldOnCost: 4.45, annualPayout: 110.80, monthlyPayout: 9.23,
    payoutRatio: 28.5, safetyRating: 'A', frequency: 'Annual',
    nextExDate: '2027-03-26', nextPaymentDate: '2027-03-30',
    estimatedNextDPS: 3.165, estimatedNextPayout: 110.80,
    payoutMonth: 'March 2027', paymentStatus: 'Estimated'
  },
  {
    symbol: 'ISMEN', name: 'İş Yatırım Menkul', shares: 215,
    entryPrice: 31.09, currentPrice: 28.78, currency: 'TRY',
    dividendYield: 8.55, yieldOnCost: 7.92, annualPayout: 529.27, monthlyPayout: 44.11,
    payoutRatio: 58.4, safetyRating: 'A', frequency: 'Annual',
    nextExDate: '2027-03-29', nextPaymentDate: '2027-04-02',
    estimatedNextDPS: 2.462, estimatedNextPayout: 529.33,
    payoutMonth: 'March / April 2027', paymentStatus: 'Estimated'
  },
  {
    symbol: 'TURSG', name: 'Türkiye Sigorta', shares: 1771,
    entryPrice: 5.62, currentPrice: 5.15, currency: 'TRY',
    dividendYield: 7.09, yieldOnCost: 6.50, annualPayout: 646.65, monthlyPayout: 53.89,
    payoutRatio: 52.1, safetyRating: 'A', frequency: 'Annual',
    nextExDate: '2027-08-25', nextPaymentDate: '2027-08-27',
    estimatedNextDPS: 0.3647, estimatedNextPayout: 645.88,
    payoutMonth: 'August 2027', paymentStatus: 'Estimated'
  },
  {
    symbol: 'TRGYO', name: 'Torunlar GYO', shares: 15,
    entryPrice: 84.50, currentPrice: 86.70, currency: 'TRY',
    dividendYield: 5.20, yieldOnCost: 5.34, annualPayout: 67.63, monthlyPayout: 5.64,
    payoutRatio: 52.0, safetyRating: 'A', frequency: 'Annual',
    nextExDate: '2027-05-21', nextPaymentDate: '2027-05-25',
    estimatedNextDPS: 4.508, estimatedNextPayout: 67.63,
    payoutMonth: 'Mayıs 2027', paymentStatus: 'Estimated'
  }
];

const INITIAL_STRATEGIES: StrategyStat[] = [
  { strategy: '50 EMA Pullback in Uptrend', totalTrades: 382, winRate: 68.4, profitFactor: 2.14, avgGain: 6.8, avgLoss: 2.9, expectancy: 0.85 },
  { strategy: 'Volatility Breakout (20D High + 2x Vol)', totalTrades: 426, winRate: 59.2, profitFactor: 1.86, avgGain: 8.4, avgLoss: 3.8, expectancy: 0.72 },
  { strategy: 'Anchored VWAP Bounce', totalTrades: 194, winRate: 71.1, profitFactor: 2.38, avgGain: 7.9, avgLoss: 2.7, expectancy: 0.96 },
  { strategy: 'Liquidity Sweep Reclaim', totalTrades: 168, winRate: 67.8, profitFactor: 2.22, avgGain: 9.1, avgLoss: 3.2, expectancy: 0.89 },
  { strategy: 'Relative Strength Leader', totalTrades: 142, winRate: 69.7, profitFactor: 2.45, avgGain: 10.4, avgLoss: 3.6, expectancy: 1.05 },
  { strategy: 'Mean Reversion (RSI < 30)', totalTrades: 215, winRate: 56.8, profitFactor: 1.62, avgGain: 5.2, avgLoss: 3.1, expectancy: 0.48 },
  { strategy: '200 EMA Trend Following', totalTrades: 150, winRate: 54.0, profitFactor: 1.58, avgGain: 11.2, avgLoss: 5.4, expectancy: 0.65 }
];

const INITIAL_ORB: OpeningDirectionItem[] = [
  { symbol: 'THYAO', market: 'BIST', gapPercent: 1.45, gapType: 'Gap Up & Go', orbStatus: 'Broke High', bias: 'Strong Bullish', volumeSpike: true },
  { symbol: 'ASELS', market: 'BIST', gapPercent: 0.85, gapType: 'Gap Up & Go', orbStatus: 'Broke High', bias: 'Bullish', volumeSpike: true },
  { symbol: 'TUPRS', market: 'BIST', gapPercent: -0.40, gapType: 'Flat Open', orbStatus: 'Inside Range', bias: 'Neutral', volumeSpike: false },
  { symbol: 'NVDA', market: 'US', gapPercent: 1.80, gapType: 'Gap Up & Go', orbStatus: 'Broke High', bias: 'Strong Bullish', volumeSpike: true },
  { symbol: 'SPY', market: 'US', gapPercent: 0.35, gapType: 'Flat Open', orbStatus: 'Broke High', bias: 'Bullish', volumeSpike: false },
  { symbol: 'QQQ', market: 'US', gapPercent: 0.55, gapType: 'Gap Up & Go', orbStatus: 'Broke High', bias: 'Bullish', volumeSpike: false },
  { symbol: 'ISMEN', market: 'BIST', gapPercent: -0.15, gapType: 'Flat Open', orbStatus: 'Inside Range', bias: 'Neutral', volumeSpike: false }
];

const INITIAL_REALIZED_TRADES: RealizedTrade[] = [
  {
    id: 'trade-000cr0',
    symbol: 'ISMEN',
    name: 'İş Yatırım Menkul Değerler',
    market: 'BIST',
    currency: 'TRY',
    sharesSold: 153,
    entryPrice: 32.56,
    exitPrice: 35.02,
    realizedPnl: 376.38,
    realizedPnlPercent: 7.56,
    closeDate: '2026-09-17',
    recommendedTargetPrice: 38.50,
    targetPnl: 908.82,
    targetPnlPercent: 18.24,
    currentPrice: 36.40,
    leftOnTableAmount: 211.14,
    disciplineCapturePct: 41.4,
    executionVerdict: 'RUNNING',
    aiTargetNote: "Hisse hedefe doğru ilerliyor (Güncel: ₺36.40). Kârın %41.4'ü erken realize edildi."
  }
];

const INITIAL_ORDERS: ExecutedOrder[] = [
  {
    id: 'ord-0006RC',
    ref: '#0006RC',
    symbol: 'ISMEN',
    name: 'İş Yatırım Menkul Değerler',
    market: 'BIST',
    side: 'BUY',
    orderType: 'Limit',
    quantity: 20,
    price: 29.20,
    totalValue: 584.00,
    currency: 'TRY',
    dateTime: '08.10.26 - 13:15',
    status: 'Filled',
    dcaNote: 'DCA Accumulation Tranche - Filled @ ₺29.20'
  },
  {
    id: 'ord-0006RA',
    ref: '#0006RA',
    symbol: 'ISMEN',
    name: 'İş Yatırım Menkul Değerler',
    market: 'BIST',
    side: 'BUY',
    orderType: 'Limit',
    quantity: 20,
    price: 29.30,
    totalValue: 586.00,
    currency: 'TRY',
    dateTime: '08.10.26 - 13:14',
    status: 'Filled',
    dcaNote: 'DCA Accumulation Tranche - Filled @ ₺29.30'
  },
  {
    id: 'ord-0003I3',
    ref: '#0003I3',
    symbol: 'ISMEN',
    name: 'İş Yatırım Menkul Değerler',
    market: 'BIST',
    side: 'BUY',
    orderType: 'Limit',
    quantity: 66,
    price: 31.08,
    totalValue: 2051.28,
    currency: 'TRY',
    dateTime: '28.09.26 - 11:37',
    status: 'Filled',
    dcaNote: 'DCA Tranche 2 - Lowered avg cost to ₺31.89'
  },
  {
    id: 'ord-0003FZ',
    ref: '#0003FZ',
    symbol: 'TURSG',
    name: 'Türkiye Sigorta',
    market: 'BIST',
    side: 'BUY',
    orderType: 'Limit',
    quantity: 186,
    price: 5.40,
    totalValue: 1004.40,
    currency: 'TRY',
    dateTime: '28.09.26 - 11:31',
    status: 'Filled',
    dcaNote: 'DCA Tranche 4 - Lowered avg cost to ₺5.85'
  },
  {
    id: 'ord-000F7P',
    ref: '#000F7P',
    symbol: 'TURSG',
    name: 'Türkiye Sigorta',
    market: 'BIST',
    side: 'BUY',
    orderType: 'Limit',
    quantity: 4,
    price: 5.90,
    totalValue: 23.60,
    currency: 'TRY',
    dateTime: '24.09.26 - 17:32',
    status: 'Filled',
    dcaNote: 'Odd-lot accumulation'
  },
  {
    id: 'ord-000B95',
    ref: '#000B95',
    symbol: 'ISMEN',
    name: 'İş Yatırım Menkul Değerler',
    market: 'BIST',
    side: 'BUY',
    orderType: 'Limit',
    quantity: 76,
    price: 32.60,
    totalValue: 2477.60,
    currency: 'TRY',
    dateTime: '24.09.26 - 14:35',
    status: 'Filled',
    dcaNote: 'Tranche 1 - Position initiation'
  },
  {
    id: 'ord-000B8L',
    ref: '#000B8L',
    symbol: 'AKBNK',
    name: 'Akbank T.A.Ş.',
    market: 'BIST',
    side: 'BUY',
    orderType: 'Limit',
    quantity: 35,
    price: 71.20,
    totalValue: 2492.00,
    currency: 'TRY',
    dateTime: '24.09.26 - 14:34',
    status: 'Filled',
    dcaNote: 'Position initiation at 50 EMA support'
  },
  {
    id: 'ord-0005ZE',
    ref: '#0005ZE',
    symbol: 'TURSG',
    name: 'Türkiye Sigorta',
    market: 'BIST',
    side: 'BUY',
    orderType: 'Limit',
    quantity: 906,
    price: 5.92,
    totalValue: 5363.52,
    currency: 'TRY',
    dateTime: '18.09.26 - 12:00',
    status: 'Filled',
    dcaNote: 'Core position build'
  },
  {
    id: 'ord-000CTC',
    ref: '#000CTC',
    symbol: 'TURSG',
    name: 'Türkiye Sigorta',
    market: 'BIST',
    side: 'BUY',
    orderType: 'Limit',
    quantity: 167,
    price: 5.99,
    totalValue: 1000.33,
    currency: 'TRY',
    dateTime: '17.09.26 - 16:09',
    status: 'Filled',
    dcaNote: 'Initial breakout entry tranche'
  },
  {
    id: 'ord-000CR0',
    ref: '#000CR0',
    symbol: 'ISMEN',
    name: 'İş Yatırım Menkul Değerler',
    market: 'BIST',
    side: 'SELL',
    orderType: 'Limit',
    quantity: 153,
    price: 35.02,
    totalValue: 5358.06,
    currency: 'TRY',
    dateTime: '17.09.26 - 16:00',
    status: 'Filled',
    dcaNote: 'Full swing profit taking (+₺376.38 / +7.56%)'
  },
  {
    id: 'ord-0009YP',
    ref: '#0009YP',
    symbol: 'ISMEN',
    name: 'İş Yatırım Menkul Değerler',
    market: 'BIST',
    side: 'BUY',
    orderType: 'Limit',
    quantity: 153,
    price: 32.56,
    totalValue: 4981.68,
    currency: 'TRY',
    dateTime: '16.09.26 - 15:42',
    status: 'Filled',
    dcaNote: 'Swing trade entry tranche'
  }
];

const INITIAL_TRANSFERS: CapitalTransfer[] = [
  {
    id: 'trans-001',
    transferType: 'DEPOSIT',
    amount: 17000.00,
    currency: 'TRY',
    transferDate: '2026-09-16',
    notes: 'Account capital funding & deposit'
  }
];

const INITIAL_SCANNED_SIGNALS: ScannedTradeSignal[] = [
  {
    id: 'sig-thyao-01',
    symbol: 'THYAO',
    name: 'Türk Hava Yolları',
    market: 'BIST',
    strategy: 'volatility_breakout',
    signalDate: '2026-09-15',
    entryPrice: 310.50,
    stopLoss: 295.00,
    targetPrice: 350.00,
    confidence: 8.5,
    riskReward: 2.55,
    aiRationale: 'Volatility breakout trigger above 20-day high with 2.4x volume surge.',
    status: 'target_hit',
    outcomePnlPct: 12.72,
    closedAt: '2026-09-24',
    currency: 'TRY'
  },
  {
    id: 'sig-nvda-01',
    symbol: 'NVDA',
    name: 'NVIDIA Corporation',
    market: 'US',
    strategy: 'ema_pullback',
    signalDate: '2026-09-16',
    entryPrice: 125.40,
    stopLoss: 118.00,
    targetPrice: 145.00,
    confidence: 9.0,
    riskReward: 2.65,
    aiRationale: 'Retracement to 50 EMA support in confirmed bull regime with MACD turn.',
    status: 'target_hit',
    outcomePnlPct: 15.63,
    closedAt: '2026-09-26',
    currency: 'USD'
  },
  {
    id: 'sig-pgsus-01',
    symbol: 'PGSUS',
    name: 'Pegasus',
    market: 'BIST',
    strategy: 'volatility_breakout',
    signalDate: '2026-09-12',
    entryPrice: 144.40,
    stopLoss: 138.20,
    targetPrice: 158.00,
    confidence: 8.0,
    riskReward: 2.19,
    aiRationale: 'Consolidation breakout with expanding ATR and bullish momentum.',
    status: 'target_hit',
    outcomePnlPct: 9.42,
    closedAt: '2026-09-22',
    currency: 'TRY'
  },
  {
    id: 'sig-tuprs-01',
    symbol: 'TUPRS',
    name: 'Tüpraş',
    market: 'BIST',
    strategy: 'mean_reversion',
    signalDate: '2026-09-11',
    entryPrice: 168.00,
    stopLoss: 161.00,
    targetPrice: 182.00,
    confidence: 7.5,
    riskReward: 2.00,
    aiRationale: 'RSI oversold rebound setup. Breakdown through support triggered disciplined stop loss.',
    status: 'stopped_out',
    outcomePnlPct: -4.17,
    closedAt: '2026-09-17',
    currency: 'TRY'
  },
  {
    id: 'sig-bimas-01',
    symbol: 'BIMAS',
    name: 'BİM Mağazalar',
    market: 'BIST',
    strategy: 'trend_following',
    signalDate: '2026-09-08',
    entryPrice: 472.00,
    stopLoss: 455.00,
    targetPrice: 510.00,
    confidence: 8.5,
    riskReward: 2.24,
    aiRationale: 'Supermarket compounder holding above 200 EMA with accumulation volume.',
    status: 'target_hit',
    outcomePnlPct: 8.05,
    closedAt: '2026-09-21',
    currency: 'TRY'
  },
  {
    id: 'sig-aapl-01',
    symbol: 'AAPL',
    name: 'Apple Inc.',
    market: 'US',
    strategy: 'trend_pullback',
    signalDate: '2026-09-14',
    entryPrice: 228.50,
    stopLoss: 222.00,
    targetPrice: 242.00,
    confidence: 8.0,
    riskReward: 2.08,
    aiRationale: 'Pullback to rising 20 EMA in strong US tech rally.',
    status: 'target_hit',
    outcomePnlPct: 5.91,
    closedAt: '2026-09-25',
    currency: 'USD'
  },
  {
    id: 'sig-sise-01',
    symbol: 'SISE',
    name: 'Şişecam',
    market: 'BIST',
    strategy: 'mean_reversion',
    signalDate: '2026-09-18',
    entryPrice: 46.20,
    stopLoss: 44.50,
    targetPrice: 50.00,
    confidence: 7.0,
    riskReward: 2.24,
    aiRationale: 'Oversold bounce failed to sustain above 20 EMA, executed risk mitigation stop.',
    status: 'stopped_out',
    outcomePnlPct: -3.68,
    closedAt: '2026-09-23',
    currency: 'TRY'
  },
  {
    id: 'sig-asels-01',
    symbol: 'ASELS',
    name: 'Aselsan',
    market: 'BIST',
    strategy: 'volatility_breakout',
    signalDate: '2026-09-15',
    entryPrice: 355.00,
    stopLoss: 342.00,
    targetPrice: 385.00,
    confidence: 8.5,
    riskReward: 2.31,
    aiRationale: 'Defense sector contract momentum breaking multi-week resistance on high volume.',
    status: 'target_hit',
    outcomePnlPct: 8.45,
    closedAt: '2026-09-26',
    currency: 'TRY'
  },
  {
    id: 'sig-krdmd-01',
    symbol: 'KRDMD',
    name: 'Kardemir D',
    market: 'BIST',
    strategy: '50_ema_pullback',
    signalDate: '2026-09-24',
    entryPrice: 43.76,
    stopLoss: 41.50,
    targetPrice: 45.24,
    confidence: 8.2,
    riskReward: 2.10,
    aiRationale: 'Clean bounce off 50-day EMA support in confirmed uptrend. Reached target tranche.',
    status: 'target_hit',
    outcomePnlPct: 3.38,
    closedAt: '2026-10-02',
    currency: 'TRY'
  },
  {
    id: 'sig-akbnk-01',
    symbol: 'AKBNK',
    name: 'Akbank T.A.Ş.',
    market: 'BIST',
    strategy: '50_ema_pullback',
    signalDate: '2026-09-10',
    entryPrice: 66.50,
    stopLoss: 63.80,
    targetPrice: 72.00,
    confidence: 8.4,
    riskReward: 2.04,
    aiRationale: 'Banking sector leadership with institutional accumulation at 50 EMA.',
    status: 'target_hit',
    outcomePnlPct: 8.27,
    closedAt: '2026-09-22',
    currency: 'TRY'
  },
  {
    id: 'sig-kchol-01',
    symbol: 'KCHOL',
    name: 'Koç Holding',
    market: 'BIST',
    strategy: 'trend_following',
    signalDate: '2026-09-09',
    entryPrice: 204.00,
    stopLoss: 196.00,
    targetPrice: 220.00,
    confidence: 8.1,
    riskReward: 2.00,
    aiRationale: 'Blue-chip conglomerate consolidation breakout above 20 EMA.',
    status: 'target_hit',
    outcomePnlPct: 7.84,
    closedAt: '2026-09-23',
    currency: 'TRY'
  },
  {
    id: 'sig-sahol-01',
    symbol: 'SAHOL',
    name: 'Sabancı Holding',
    market: 'BIST',
    strategy: '50_ema_pullback',
    signalDate: '2026-09-14',
    entryPrice: 92.50,
    stopLoss: 88.70,
    targetPrice: 100.00,
    confidence: 8.0,
    riskReward: 1.97,
    aiRationale: 'Healthy pullback to support with strong NAV discount catalyst.',
    status: 'target_hit',
    outcomePnlPct: 8.11,
    closedAt: '2026-09-25',
    currency: 'TRY'
  },
  {
    id: 'sig-eregl-01',
    symbol: 'EREGL',
    name: 'Erdemir',
    market: 'BIST',
    strategy: 'mean_reversion',
    signalDate: '2026-09-05',
    entryPrice: 48.20,
    stopLoss: 46.00,
    targetPrice: 52.80,
    confidence: 7.8,
    riskReward: 2.09,
    aiRationale: 'Steel cycle rebound from multi-month support channel.',
    status: 'target_hit',
    outcomePnlPct: 9.54,
    closedAt: '2026-09-19',
    currency: 'TRY'
  },
  {
    id: 'sig-froto-01',
    symbol: 'FROTO',
    name: 'Ford Otosan',
    market: 'BIST',
    strategy: 'trend_following',
    signalDate: '2026-09-03',
    entryPrice: 1040.00,
    stopLoss: 990.00,
    targetPrice: 1150.00,
    confidence: 8.8,
    riskReward: 2.20,
    aiRationale: 'Automotive export volume surge reaching all-time resistance breakout.',
    status: 'target_hit',
    outcomePnlPct: 10.58,
    closedAt: '2026-09-18',
    currency: 'TRY'
  },
  {
    id: 'sig-arclk-01',
    symbol: 'ARCLK',
    name: 'Arçelik',
    market: 'BIST',
    strategy: 'mean_reversion',
    signalDate: '2026-09-16',
    entryPrice: 165.00,
    stopLoss: 158.00,
    targetPrice: 178.00,
    confidence: 7.2,
    riskReward: 1.86,
    aiRationale: 'Reversal failed to hold above short-term pivot, executed risk limit.',
    status: 'stopped_out',
    outcomePnlPct: -4.24,
    closedAt: '2026-09-21',
    currency: 'TRY'
  },
  {
    id: 'sig-enkai-01',
    symbol: 'ENKAI',
    name: 'Enka İnşaat',
    market: 'BIST',
    strategy: '50_ema_pullback',
    signalDate: '2026-09-11',
    entryPrice: 42.40,
    stopLoss: 40.50,
    targetPrice: 46.20,
    confidence: 7.9,
    riskReward: 2.00,
    aiRationale: 'Net cash balance sheet defensive accumulation setup.',
    status: 'target_hit',
    outcomePnlPct: 8.96,
    closedAt: '2026-09-24',
    currency: 'TRY'
  },
  {
    id: 'sig-petkm-01',
    symbol: 'PETKM',
    name: 'Petkim',
    market: 'BIST',
    strategy: 'mean_reversion',
    signalDate: '2026-09-17',
    entryPrice: 22.80,
    stopLoss: 21.80,
    targetPrice: 24.80,
    confidence: 6.9,
    riskReward: 2.00,
    aiRationale: 'Petrochemical margin squeeze triggered protective stop exit.',
    status: 'stopped_out',
    outcomePnlPct: -4.39,
    closedAt: '2026-09-22',
    currency: 'TRY'
  },
  {
    id: 'sig-ykbnk-01',
    symbol: 'YKBNK',
    name: 'Yapı Kredi',
    market: 'BIST',
    strategy: 'volatility_breakout',
    signalDate: '2026-09-08',
    entryPrice: 28.40,
    stopLoss: 27.00,
    targetPrice: 31.50,
    confidence: 8.6,
    riskReward: 2.21,
    aiRationale: 'Banking momentum surge with heavy foreign institutional flows.',
    status: 'target_hit',
    outcomePnlPct: 10.92,
    closedAt: '2026-09-20',
    currency: 'TRY'
  },
  {
    id: 'sig-garan-01',
    symbol: 'GARAN',
    name: 'Garanti BBVA',
    market: 'BIST',
    strategy: 'trend_following',
    signalDate: '2026-09-10',
    entryPrice: 114.00,
    stopLoss: 108.50,
    targetPrice: 125.00,
    confidence: 8.7,
    riskReward: 2.00,
    aiRationale: 'Consistent outperformer holding expanding 20-day moving average.',
    status: 'target_hit',
    outcomePnlPct: 9.65,
    closedAt: '2026-09-23',
    currency: 'TRY'
  },
  {
    id: 'sig-msft-01',
    symbol: 'MSFT',
    name: 'Microsoft Corp',
    market: 'US',
    strategy: 'trend_following',
    signalDate: '2026-09-11',
    entryPrice: 428.00,
    stopLoss: 415.00,
    targetPrice: 455.00,
    confidence: 8.4,
    riskReward: 2.08,
    aiRationale: 'Cloud AI recurring revenue expansion holding 50 EMA trend support.',
    status: 'target_hit',
    outcomePnlPct: 6.31,
    closedAt: '2026-09-25',
    currency: 'USD'
  },
  {
    id: 'sig-amzn-01',
    symbol: 'AMZN',
    name: 'Amazon.com Inc',
    market: 'US',
    strategy: 'volatility_breakout',
    signalDate: '2026-09-09',
    entryPrice: 182.50,
    stopLoss: 175.00,
    targetPrice: 198.00,
    confidence: 8.3,
    riskReward: 2.07,
    aiRationale: 'E-commerce and cloud margins breakout above Q2 earnings gap.',
    status: 'target_hit',
    outcomePnlPct: 8.49,
    closedAt: '2026-09-24',
    currency: 'USD'
  },
  {
    id: 'sig-googl-01',
    symbol: 'GOOGL',
    name: 'Alphabet Inc',
    market: 'US',
    strategy: '50_ema_pullback',
    signalDate: '2026-09-15',
    entryPrice: 161.20,
    stopLoss: 155.00,
    targetPrice: 174.00,
    confidence: 8.1,
    riskReward: 2.06,
    aiRationale: 'Testing support following valuation reset, RSI turned up from 41.',
    status: 'target_hit',
    outcomePnlPct: 7.94,
    closedAt: '2026-09-28',
    currency: 'USD'
  },
  {
    id: 'sig-meta-01',
    symbol: 'META',
    name: 'Meta Platforms',
    market: 'US',
    strategy: 'volatility_breakout',
    signalDate: '2026-09-08',
    entryPrice: 512.00,
    stopLoss: 492.00,
    targetPrice: 560.00,
    confidence: 9.1,
    riskReward: 2.40,
    aiRationale: 'Ad monetization efficiency reaching clean all-time high expansion.',
    status: 'target_hit',
    outcomePnlPct: 9.38,
    closedAt: '2026-09-22',
    currency: 'USD'
  },
  {
    id: 'sig-tsla-01',
    symbol: 'TSLA',
    name: 'Tesla Inc',
    market: 'US',
    strategy: 'volatility_breakout',
    signalDate: '2026-09-18',
    entryPrice: 245.00,
    stopLoss: 232.00,
    targetPrice: 275.00,
    confidence: 6.8,
    riskReward: 2.31,
    aiRationale: 'Delivery volatility triggered disciplined stop loss at 232.',
    status: 'stopped_out',
    outcomePnlPct: -5.31,
    closedAt: '2026-09-23',
    currency: 'USD'
  },
  {
    id: 'sig-spy-01',
    symbol: 'SPY',
    name: 'SPDR S&P 500 ETF',
    market: 'US',
    strategy: 'trend_following',
    signalDate: '2026-09-10',
    entryPrice: 552.00,
    stopLoss: 542.00,
    targetPrice: 574.00,
    confidence: 8.9,
    riskReward: 2.20,
    aiRationale: 'Macro benchmark maintaining disciplined bull channel above 20 EMA.',
    status: 'target_hit',
    outcomePnlPct: 3.99,
    closedAt: '2026-09-27',
    currency: 'USD'
  },
  {
    id: 'sig-qqq-01',
    symbol: 'QQQ',
    name: 'Invesco QQQ Trust',
    market: 'US',
    strategy: 'trend_following',
    signalDate: '2026-09-10',
    entryPrice: 472.00,
    stopLoss: 461.00,
    targetPrice: 496.00,
    confidence: 8.8,
    riskReward: 2.18,
    aiRationale: 'Tech index expansion confirming higher lows on daily chart.',
    status: 'target_hit',
    outcomePnlPct: 5.08,
    closedAt: '2026-09-26',
    currency: 'USD'
  }
];

const VALID_TABS: TabId[] = ['home', 'signals', 'screener', 'assistant', 'watchlist', 'portfolio', 'dividend', 'forecast', 'scorecard', 'orb', 'catalysts', 'quant', 'help'];

const GUEST_CUSTOMIZED_KEY = 'marketpulse_guest_customized';
const GUEST_PORTFOLIO_KEY = 'marketpulse_guest_portfolio';
const GUEST_ORDERS_KEY = 'marketpulse_guest_orders';
const GUEST_TRANSFERS_KEY = 'marketpulse_guest_transfers';
const GUEST_REALIZED_KEY = 'marketpulse_guest_realized';

function checkIsGuestCustomized(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (localStorage.getItem(GUEST_CUSTOMIZED_KEY) === 'true') {
      return true;
    }
    const saved = localStorage.getItem(GUEST_PORTFOLIO_KEY) || localStorage.getItem('market_pulse_cached_portfolio');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const canonicalModelSymbols = new Set([
          'TKFEN', 'ISMEN', 'TURSG', 'AKBNK', 'AEFES', 'AGHOL', 'ASELS', 'BIMAS', 'HALKB',
          'KCHOL', 'KRDMD', 'PETKM', 'TCELL', 'TUPRS', 'VAKBN', 'ZBJ', 'TRGYO', 'THYAO',
          'FROTO', 'SISE', 'EREGL', 'YKBNK', 'SAHOL', 'ENKAI', 'CCOLA'
        ]);
        const hasCustomHolding = parsed.some((p: any) => {
          const sym = (p.symbol || '').replace('.IS', '').trim().toUpperCase();
          return sym && !canonicalModelSymbols.has(sym);
        });
        if (hasCustomHolding) {
          localStorage.setItem(GUEST_CUSTOMIZED_KEY, 'true');
          return true;
        }
      }
    }
  } catch {}
  return false;
}

function markGuestCustomized(): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(GUEST_CUSTOMIZED_KEY, 'true');
    } catch {}
  }
}

const OFFLINE_QUEUE_KEY = 'marketpulse_offline_mutation_queue';

const FAILED_MUTATIONS_KEY = 'marketpulse_failed_mutations';

export type OrderSide = 'BUY' | 'SELL';

export interface OfflineMutationPayload {
  symbol: string;
  shares: number;
  price: number;
  side?: OrderSide;
  market?: string;
  name?: string;
  currency?: string;
  notes?: string;
  orderType?: string;
  status?: string;
  autoFund?: boolean;
  reduceCostBasis?: boolean;
  costBasis?: number;
  client_order_id?: string;
  quantity?: number;
  [key: string]: unknown;
}

export interface OfflineMutation {
  id: string;
  clientOrderId: string;
  type: 'BUY' | 'SELL';
  body: OfflineMutationPayload;
  createdAt: string;
  retryCount?: number;
  lastError?: string;
  nextRetryAt?: number;
  status?: 'PENDING' | 'RETRYING' | 'FAILED';
}

const RETRY_BACKOFF_DELAYS_MS = [60_000, 300_000, 900_000, 3_600_000]; // 1m, 5m, 15m, 1h
const MAX_MUTATION_RETRIES = 4;

function getOfflineQueue(): OfflineMutation[] {
  return getOfflineMutationQueue() as any[];
}

function saveOfflineQueue(queue: OfflineMutation[]): void {
  saveOfflineMutationQueue(queue as any[]);
}

function getFailedMutations(): OfflineMutation[] {
  return getFailedMutationList() as any[];
}

function saveFailedMutations(list: OfflineMutation[]): void {
  saveFailedMutationList(list as any[]);
}

function recordFailedMutation(mutation: OfflineMutation, reason: string): void {
  recordFailedMutationItem(mutation as any, reason);
}

function enqueueOfflineMutation(mutation: OfflineMutation): void {
  enqueueOfflineMutationItem(mutation as any);
}

function sanitizeTransfers(transfersList: any[]): any[] {
  if (!Array.isArray(transfersList)) return [];
  return transfersList.filter(isValidTransfer);
}

const INVALID_PORTFOLIO_SYMBOLS = new Set([
  'UNKNOWN', 'UNDEFINED', 'NULL', 'NONE', 'N/A', 'NA', 'TBD', 'TEST', 'STOCK', 'EMPTY', 'INVALID'
]);

function sanitizePortfolioHoldings(holdings: any[]): PortfolioItem[] {
  if (!Array.isArray(holdings)) return [];
  return holdings.filter(h => {
    if (!h || !h.symbol) return false;
    const clean = String(h.symbol).replace('.IS', '').trim().toUpperCase();
    if (!clean || INVALID_PORTFOLIO_SYMBOLS.has(clean) || clean.includes('UNKNOWN')) return false;
    if (h.name && typeof h.name === 'string') {
      const cleanName = h.name.toUpperCase();
      if (cleanName.includes('UNKNOWN') || cleanName.includes('UNDEFINED')) return false;
    }
    if (!h.shares || Number(h.shares) <= 0) return false;
    return true;
  });
}

export default function Home() {
  const router = useRouter();
  const { language, setLanguage, t } = useLanguage();
  const { user, session, isLoading: isAuthLoading, isDemoMode, signOut, enterDemoMode } = useAuth();
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [geminiApiKey, setGeminiApiKey] = useState('');

  const [usRegime, setUsRegime] = useState<RegimeStatus | undefined>(undefined);
  const [bistRegime, setBistRegime] = useState<RegimeStatus | undefined>(undefined);
  const [signals, setSignals] = useState<TradeSignal[]>(INITIAL_SIGNALS);
  const [signalFilter, setSignalFilter] = useState<'ALL' | 'TODAY' | 'BUY_ZONE' | 'TARGET_HIT' | 'RECOVERED' | 'BIST' | 'US'>('ALL');
  const [selectedStrategyFilter, setSelectedStrategyFilter] = useState<string>('ALL');
  const [assets, setAssets] = useState<AssetData[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioItem[]>(INITIAL_PORTFOLIO);
  const [dividends, setDividends] = useState<DividendAsset[]>(INITIAL_DIVIDENDS);
  const [dividendSummaries, setDividendSummaries] = useState<any[]>([]);

  const dividendSummaryMap = useMemo(() => {
    const map = new Map<string, any>();
    dividendSummaries.forEach(d => {
      const sym = (d.symbol || '').replace('.IS', '').trim().toUpperCase();
      if (sym) {
        map.set(sym, d);
        map.set(`${sym}.IS`, d);
      }
    });
    return map;
  }, [dividendSummaries]);
  const [strategies, setStrategies] = useState<StrategyStat[]>(INITIAL_STRATEGIES);
  const [orbItems, setOrbItems] = useState<OpeningDirectionItem[]>(INITIAL_ORB);
  const [usdTryRate, setUsdTryRate] = useState<number>(50.43);
  const [cashBalance, setCashBalance] = useState<number>(() => calculateLedgerCash(INITIAL_ORDERS, INITIAL_TRANSFERS, 50.43).availableCashTRY);
  const [cashBalanceUSD, setCashBalanceUSD] = useState<number>(() => calculateLedgerCash(INITIAL_ORDERS, INITIAL_TRANSFERS, 50.43).availableCashUSD);

  const totalPortfolioValueTRY = useMemo(() => {
    const validHoldings = (portfolio || []).filter(item => item && Number(item.shares) > 0 && Number(item.currentValue) > 0);
    const stockVal = validHoldings.reduce((acc, item) => {
      const val = Number(item.currentValue);
      return acc + (item.currency === 'USD' ? val * usdTryRate : val);
    }, 0);
    const totalLiquidCash = (cashBalance > 0 ? cashBalance : 0) + ((cashBalanceUSD > 0 ? cashBalanceUSD : 0) * usdTryRate);
    return stockVal + totalLiquidCash;
  }, [portfolio, usdTryRate, cashBalance, cashBalanceUSD]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isHoldingModalOpen, setIsHoldingModalOpen] = useState(false);
  const [holdingPrefill, setHoldingPrefill] = useState<HoldingPrefill | null>(null);
  const [tradeModalOpen, setTradeModalOpen] = useState(false);
  const [tradeModalTab, setTradeModalTab] = useState<'BUY' | 'SELL'>('BUY');
  const [selectedHolding, setSelectedHolding] = useState<PortfolioItem | null>(null);
  const [selectedAssetForHistory, setSelectedAssetForHistory] = useState<AssetData | null>(null);
  const [isOnboardingModalOpen, setIsOnboardingModalOpen] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfileContext | null>(null);
  const [realizedTrades, setRealizedTrades] = useState<RealizedTrade[]>(INITIAL_REALIZED_TRADES);
  const [executedOrders, setExecutedOrders] = useState<ExecutedOrder[]>(INITIAL_ORDERS);
  const [transfers, setTransfers] = useState<CapitalTransfer[]>(INITIAL_TRANSFERS);
  const [scannedSignals, setScannedSignals] = useState<ScannedTradeSignal[]>(INITIAL_SCANNED_SIGNALS);
  const [catalysts, setCatalysts] = useState<MarketCatalyst[]>(() => generateMarketDividendCatalysts());
  const [calcTrade, setCalcTrade] = useState<{ entryPrice: number; stopLoss: number; targetPrice?: number; currency: 'USD' | 'TRY'; symbol?: string } | null>(null);
  const [isCalcModalOpen, setIsCalcModalOpen] = useState<boolean>(false);
  const [coPilotAsset, setCoPilotAsset] = useState<CoPilotAssetContext | null>(null);
  const [isCoPilotDrawerOpen, setIsCoPilotDrawerOpen] = useState<boolean>(false);

  // Lock background page scroll on mobile/desktop while CoPilot drawer is open so touch gestures scroll the chat, not the page behind it
  useEffect(() => {
    if (!isCoPilotDrawerOpen || typeof document === 'undefined') return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [isCoPilotDrawerOpen]);
  const coPilotDrawerRef = useRef<HTMLElement | null>(null);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);
  const [pipelineHealth, setPipelineHealth] = useState<{
    status: 'OPTIMAL' | 'NEEDS_ATTENTION' | 'CRITICAL' | 'CHECKING';
    isHealthy: boolean;
    openSignalsCount: number;
    totalSignalsCount: number;
    latestSignalDate: string | null;
    hoursSinceLastSignal: number | null;
    latestPriceDate: string | null;
    latestReportDate: string | null;
    activeAssetsCount: number;
    issues: string[];
    diagnostics?: {
      databaseConnected: boolean;
      hasActiveAssets: boolean;
      hasPriceHistory: boolean;
      hasOpenSignals: boolean;
      isMarketOpenToday: boolean;
    };
    checkedAt?: string;
  } | null>(null);
  const [isHealingPipeline, setIsHealingPipeline] = useState<boolean>(false);
  const [isOffline, setIsOffline] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return !navigator.onLine;
    }
    return false;
  });
  const [turmoilGuard, setTurmoilGuard] = useState<boolean>(false);
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>(getDateRangeFromPreset('ALL'));
  const [isDateFilterExpanded, setIsDateFilterExpanded] = useState<boolean>(false);
  const [isSettingsSheetOpen, setIsSettingsSheetOpen] = useState<boolean>(false);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState<boolean>(false);
  const [isReportsModalOpen, setIsReportsModalOpen] = useState<boolean>(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState<boolean>(false);
  const [isSimpleMode, setIsSimpleMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('marketpulse_simple_mode');
      return saved !== null ? saved === 'true' : true; // Default to true for beginners
    }
    return true;
  });

  const [isRightPanelOpen, setIsRightPanelOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('marketpulse_right_panel_open');
      return saved !== null ? saved === 'true' : true;
    }
    return true;
  });

  // Automatic migration: Sync locally saved guest holdings to Supabase when user/admin signs in
  useEffect(() => {
    if (!user || isDemoMode || !session?.access_token) return;

    const autoMigrateGuestHoldings = async () => {
      try {
        // Strict guard: ONLY migrate if the guest explicitly customized holdings and has a guest portfolio key.
        // NEVER migrate from the generic market_pulse_cached_portfolio UI cache.
        if (localStorage.getItem(GUEST_CUSTOMIZED_KEY) !== 'true') return;
        const rawGuest = localStorage.getItem(GUEST_PORTFOLIO_KEY);
        if (!rawGuest) {
          localStorage.removeItem(GUEST_CUSTOMIZED_KEY);
          return;
        }

        const parsed: PortfolioItem[] = JSON.parse(rawGuest);
        if (!Array.isArray(parsed) || parsed.length === 0) {
          localStorage.removeItem(GUEST_CUSTOMIZED_KEY);
          localStorage.removeItem(GUEST_PORTFOLIO_KEY);
          return;
        }

        // Fetch current user positions (both open AND closed) to prevent duplicates or re-opening sold holdings
        const { data: existingPositions } = await supabase
          .from('portfolio_positions')
          .select('asset_id, assets(symbol)')
          .eq('user_id', user.id);

        // Safety guard: NEVER auto-migrate localStorage guest holdings into an account that
        // already has cloud positions — stale device caches would resurrect deleted holdings
        // (e.g. ASELS) with brand-new order refs on every visit.
        if (existingPositions && existingPositions.length > 0) {
          localStorage.removeItem(GUEST_CUSTOMIZED_KEY);
          localStorage.removeItem(GUEST_PORTFOLIO_KEY);
          localStorage.removeItem(GUEST_ORDERS_KEY);
          localStorage.removeItem(GUEST_TRANSFERS_KEY);
          return;
        }

        const existingSymbols = new Set(
          (existingPositions || []).map((p: any) => {
            const sym = Array.isArray(p.assets) ? p.assets[0]?.symbol : p.assets?.symbol;
            return (sym || '').replace('.IS', '').trim().toUpperCase();
          }).filter(Boolean)
        );

        const itemsToMigrate = parsed.filter(item => {
          const sym = (item.symbol || '').replace('.IS', '').trim().toUpperCase();
          if (!sym || ['UNKNOWN', 'UNDEFINED', 'NULL', 'NONE'].includes(sym)) return false;
          if (existingSymbols.has(sym)) return false;
          if (!item.shares || item.shares <= 0 || !item.entryPrice || item.entryPrice <= 0) return false;
          return true;
        });

        if (itemsToMigrate.length === 0) {
          localStorage.removeItem(GUEST_CUSTOMIZED_KEY);
          localStorage.removeItem(GUEST_PORTFOLIO_KEY);
          localStorage.removeItem(GUEST_ORDERS_KEY);
          localStorage.removeItem(GUEST_TRANSFERS_KEY);
          return;
        }

        console.log(`Auto-migrating ${itemsToMigrate.length} guest holding(s) to cloud for ${user.email}:`, itemsToMigrate.map(i => i.symbol));

        for (const item of itemsToMigrate) {
          const cleanSym = item.symbol.replace('.IS', '').trim().toUpperCase();
          await fetch('/api/portfolio/positions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${session.access_token}`
            },
            body: JSON.stringify({
              symbol: cleanSym,
              shares: item.shares,
              price: item.entryPrice,
              stopLoss: item.stopLoss || null,
              targetPrice: item.targetPrice || null,
              market: item.market || 'BIST',
              name: item.name || cleanSym,
              currency: item.currency || 'TRY',
              notes: item.dcaRationale || 'Auto-migrated from local guest device',
              isDividend: Boolean(item.isDividend),
              status: 'Filled',
              isHistoricalImport: true,
              autoFund: true,
              client_order_id: `GUEST-MIG-${user.id.slice(0, 8)}-${cleanSym}-${item.shares}-${item.entryPrice}`
            })
          });
        }

        localStorage.removeItem(GUEST_CUSTOMIZED_KEY);
        localStorage.removeItem(GUEST_PORTFOLIO_KEY);
        localStorage.removeItem(GUEST_ORDERS_KEY);
        localStorage.removeItem(GUEST_TRANSFERS_KEY);

        await loadData(false);
      } catch (e) {
        console.warn('Auto-migration error:', e);
      }
    };

    autoMigrateGuestHoldings();
  }, [user?.id, session?.access_token, isDemoMode]);

  // Immediate early rehydration for guest customized portfolios to prevent initial flicker or data loss
  useEffect(() => {
    if (typeof window !== 'undefined' && checkIsGuestCustomized()) {
      try {
        const rawPort = localStorage.getItem(GUEST_PORTFOLIO_KEY) || localStorage.getItem('market_pulse_cached_portfolio');
        if (rawPort) {
          const parsed = JSON.parse(rawPort);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const cleaned = sanitizePortfolioHoldings(parsed);
            setPortfolio(cleaned);
            if (cleaned.length !== parsed.length) {
              try {
                localStorage.setItem(GUEST_PORTFOLIO_KEY, JSON.stringify(cleaned));
                localStorage.setItem('market_pulse_cached_portfolio', JSON.stringify(cleaned));
              } catch (e) {}
            }
          }
        }
        const rawOrd = localStorage.getItem(GUEST_ORDERS_KEY) || localStorage.getItem('market_pulse_cached_orders');
        if (rawOrd) {
          const parsed = JSON.parse(rawOrd);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setExecutedOrders(parsed);
          }
        }
        const rawTrans = localStorage.getItem(GUEST_TRANSFERS_KEY) || localStorage.getItem('marketpulse_cached_transfers');
        if (rawTrans) {
          const parsed = JSON.parse(rawTrans);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const clean = sanitizeTransfers(parsed);
            setTransfers(clean);
            if (clean.length !== parsed.length) {
              try {
                localStorage.setItem('marketpulse_cached_transfers', JSON.stringify(clean));
                localStorage.setItem(GUEST_TRANSFERS_KEY, JSON.stringify(clean));
              } catch (e) {}
            }
          }
        }
        const rawReal = localStorage.getItem(GUEST_REALIZED_KEY) || localStorage.getItem('market_pulse_cached_realized');
        if (rawReal) {
          const parsed = JSON.parse(rawReal);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setRealizedTrades(parsed);
          }
        }
      } catch (e) {
        console.warn('Early guest rehydration error:', e);
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setGeminiApiKey(localStorage.getItem('gemini_api_key') || '');
      const normalizeTabAlias = (raw?: string | null): TabId => {
        const val = raw?.trim().toLowerCase();
        if (val === 'dividends') return 'dividend';
        return val as TabId;
      };
      const params = new URLSearchParams(window.location.search);
      const addSym = params.get('addSymbol');
      if (addSym && addSym.trim()) {
        setActiveTab('portfolio');
        setHoldingPrefill({
          symbol: addSym.trim().toUpperCase(),
          name: params.get('addName') || addSym.trim().toUpperCase(),
          market: params.get('addMarket') === 'BIST' ? 'BIST' : 'US',
          price: Number(params.get('addPrice')) > 0 ? Number(params.get('addPrice')) : undefined,
          isDividend: false,
        });
        setIsHoldingModalOpen(true);
        window.history.replaceState({}, '', '/?tab=portfolio');
      } else {
        const queryTab = normalizeTabAlias(params.get('tab'));
        const hash = normalizeTabAlias(window.location.hash.replace('#', ''));
        if (VALID_TABS.includes(queryTab)) {
          setActiveTab(queryTab);
        } else if (VALID_TABS.includes(hash)) {
          setActiveTab(hash);
        } else {
          const savedTab = normalizeTabAlias(localStorage.getItem('market_pulse_active_tab'));
          if (VALID_TABS.includes(savedTab)) {
            setActiveTab(savedTab);
          }
        }
      }

      const handleHashChange = () => {
        const hash = window.location.hash.replace('#', '').trim().toLowerCase() as TabId;
        if (VALID_TABS.includes(hash)) {
          setActiveTab(hash);
        }
      };
      window.addEventListener('hashchange', handleHashChange);
      window.addEventListener('popstate', handleHashChange);
      return () => {
        window.removeEventListener('hashchange', handleHashChange);
        window.removeEventListener('popstate', handleHashChange);
      };
    }
  }, []);

  const handleTabChange = (newTab: TabId) => {
    userSignalBuffer.recordSignal({
      eventType: 'tab_switch',
      payload: { from: activeTab, to: newTab }
    });
    setActiveTab(newTab);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('market_pulse_active_tab', newTab);
        if (window.location.hash.replace('#', '').trim().toLowerCase() !== newTab) {
          window.history.replaceState(null, '', `#${newTab}`);
        }
      } catch (e) {
        // Ignore
      }
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const rawProfile = localStorage.getItem('market_pulse_user_profile');
        if (rawProfile) {
          setUserProfile(JSON.parse(rawProfile));
        }
      } catch {}
    }
  }, []);

  const handleToggleRightPanel = () => {
    setIsRightPanelOpen(prev => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem('marketpulse_right_panel_open', String(next));
      }
      return next;
    });
  };

  const handleToggleSimpleMode = () => {
    setIsSimpleMode(prev => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem('marketpulse_simple_mode', String(next));
      }
      return next;
    });
  };

  const handleDateFilterChange = (newFilter: DateRangeFilter) => {
    setDateFilter(newFilter);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('market_pulse_date_preset', newFilter.preset);
        if (newFilter.startDate) localStorage.setItem('market_pulse_date_start', newFilter.startDate);
        else localStorage.removeItem('market_pulse_date_start');
        if (newFilter.endDate) localStorage.setItem('market_pulse_date_end', newFilter.endDate);
        else localStorage.removeItem('market_pulse_date_end');
      } catch (e) {
        // Ignore
      }
    }
  };

  // Keep Dividend Cashflow automatically and 100% synchronized with live portfolio holdings
  useEffect(() => {
    setDividends(prev => deriveDividendsFromPortfolio(portfolio, prev, dividendSummaryMap));
  }, [portfolio, dividendSummaryMap]);

  // Derive market-wide dividend universe cross-referenced with live database records and portfolio holdings
  const allMarketDividends = useMemo(() => {
    const livePrices: Record<string, number> = {};
    assets.forEach(a => {
      if (a.price && a.price > 0) livePrices[a.symbol.replace('.IS', '').toUpperCase()] = a.price;
    });
    portfolio.forEach(p => {
      if (p.currentPrice && p.currentPrice > 0) livePrices[p.symbol.replace('.IS', '').toUpperCase()] = p.currentPrice;
    });
    return deriveAllMarketDividends(portfolio, livePrices, dividendSummaries);
  }, [portfolio, assets, dividendSummaries]);

  const handleSelectTicker = (symbol: string) => {
    if (!symbol) return;
    const clean = String(symbol).replace('.IS', '').trim().toUpperCase();
    if (!clean || INVALID_PORTFOLIO_SYMBOLS.has(clean)) return;
    const matched = assets.find(a => (a.symbol || '').replace('.IS', '').trim().toUpperCase() === clean);
    const portItem = portfolio.find(p => (p.symbol || '').replace('.IS', '').trim().toUpperCase() === clean);
    const sigItem = signals.find(s => (s.symbol || '').replace('.IS', '').trim().toUpperCase() === clean);

    const price = (matched?.price && matched.price > 0)
      ? matched.price
      : (portItem?.currentPrice && portItem.currentPrice > 0)
        ? portItem.currentPrice
        : (sigItem?.currentPrice && sigItem.currentPrice > 0)
          ? sigItem.currentPrice
          : (portItem?.entryPrice || 0);

    const changePct = matched?.changePercent !== undefined && matched.changePercent !== 0
      ? matched.changePercent
      : sigItem?.changePercent !== undefined
        ? sigItem.changePercent
        : (portItem?.pnlPercent || 0);

    const name = matched?.name || portItem?.name || sigItem?.name || clean;
    const market = matched?.market || portItem?.market || sigItem?.market || (clean.length === 5 || symbol.endsWith('.IS') ? 'BIST' : 'US');

    userSignalBuffer.recordAssetView(clean);

    // Desktop (>= 768px): open full-page /stock/[symbol] workspace
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      router.push(buildStockDetailHref(matched?.symbol || symbol, activeTab, market));
      return;
    }

    setSelectedAssetForHistory({
      id: matched?.id || symbol,
      symbol: clean,
      name: name,
      market: market,
      price: price,
      changePercent: changePct,
      rsi: matched?.rsi || 50,
      emaStatus: matched?.emaStatus || 'Active Signal',
      volumeRatio: matched?.volumeRatio || 1.0,
      high52w: matched?.high52w,
      low52w: matched?.low52w
    });
  };

  // Fetch real data from Supabase
  const loadData = async (isManualSync: boolean = false) => {
    try {
      if (isManualSync) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      // 1. Fetch Dynamic Real-Time Market Regimes via dedicated /api/market/regime with Supabase fallback
      try {
        const regimeApiRes = await fetch('/api/market/regime', {
          headers: { 'Content-Type': 'application/json' },
        });
        if (regimeApiRes.ok) {
          const regData = await regimeApiRes.json();
          if (regData.us) {
            setUsRegime({
              status: regData.us.status,
              close: Number(regData.us.close),
              trend: regData.us.trend,
              changePct: regData.us.changePct,
              return5d: regData.us.return5d,
              drawdownFromPeakPct: regData.us.drawdownFromPeakPct,
              high52w: regData.us.high52w,
              descriptionTr: regData.us.descriptionTr,
              descriptionEn: regData.us.descriptionEn,
              isCorrection: regData.us.isCorrection,
            });
          }
          if (regData.bist) {
            setBistRegime({
              status: regData.bist.status,
              close: Number(regData.bist.close),
              trend: regData.bist.trend,
              changePct: regData.bist.changePct,
              return5d: regData.bist.return5d,
              drawdownFromPeakPct: regData.bist.drawdownFromPeakPct,
              high52w: regData.bist.high52w,
              descriptionTr: regData.bist.descriptionTr,
              descriptionEn: regData.bist.descriptionEn,
              isCorrection: regData.bist.isCorrection,
            });
          }
        } else {
          throw new Error('API returned non-200');
        }
      } catch (err) {
        // Fallback: Read from Supabase market_regime table
        const [usRes, bistRes] = await Promise.all([
          supabase.from('market_regime').select('*').eq('market', 'US').order('date', { ascending: false }).limit(1),
          supabase.from('market_regime').select('*').eq('market', 'BIST').order('date', { ascending: false }).limit(1),
        ]);
        if (usRes.data && usRes.data.length > 0) {
          const us = usRes.data[0];
          const usStatus = us.regime === 'bullish' ? 'Bullish' : us.regime === 'bearish' ? 'Bearish' : 'Neutral';
          setUsRegime({
            status: usStatus,
            close: Number(us.index_close) || 735.29,
            trend: us.regime === 'bullish' ? 'up' : us.regime === 'bearish' ? 'down' : 'flat',
            descriptionTr: us.notes || (usStatus === 'Bearish' ? 'Düzeltme ve kâr satışı modu' : 'Dengeleme ve toparlanma'),
            descriptionEn: us.notes || (usStatus === 'Bearish' ? 'Correction & pullback mode' : 'Consolidation & recovery'),
            isCorrection: usStatus === 'Bearish',
          });
        }
        if (bistRes.data && bistRes.data.length > 0) {
          const bist = bistRes.data[0];
          const bistStatus = bist.regime === 'bullish' ? 'Bullish' : bist.regime === 'bearish' ? 'Bearish' : 'Neutral';
          setBistRegime({
            status: bistStatus,
            close: Number(bist.index_close) || 11530.18,
            trend: bist.regime === 'bullish' ? 'up' : bist.regime === 'bearish' ? 'down' : 'flat',
            descriptionTr: bist.notes || (bistStatus === 'Bearish' ? 'Düzeltme ve kâr satışı modu' : 'Dengeleme ve toparlanma'),
            descriptionEn: bist.notes || (bistStatus === 'Bearish' ? 'Correction & pullback mode' : 'Consolidation & recovery'),
            isCorrection: bistStatus === 'Bearish',
          });
        }
      }

      // 1.1 Fetch FX rate
      try {
        const fxRes = await supabase.from('fx_rates').select('rate').eq('pair', 'USDTRY').order('date', { ascending: false }).limit(1);
        if (fxRes.data && fxRes.data.length > 0 && fxRes.data[0].rate) {
          setUsdTryRate(Number(fxRes.data[0].rate));
        }
      } catch {
        // Ignore FX error
      }

        // 2. Fetch Assets & Indicators & Live Price Feeds directly from verified v_latest_prices
        // (Fetch in two 1,000-row ranges to bypass PostgREST max-rows cap)
        const [
          p1Res,
          p2Res,
          { data: orbRecords },
          { data: divSummaryData, error: divSummaryErr }
        ] = await Promise.all([
          supabase
            .from('v_latest_prices')
            .select(`
              asset_id, symbol, name, market, currency, sector,
              latest_price, latest_date, open, high, low, volume,
              rsi_14, volume_ratio, high_52w, low_52w, ema_200
            `)
            .order('symbol', { ascending: true })
            .order('asset_id', { ascending: true })
            .range(0, 999),
          supabase
            .from('v_latest_prices')
            .select(`
              asset_id, symbol, name, market, currency, sector,
              latest_price, latest_date, open, high, low, volume,
              rsi_14, volume_ratio, high_52w, low_52w, ema_200
            `)
            .order('symbol', { ascending: true })
            .order('asset_id', { ascending: true })
            .range(1000, 1999),
          supabase
            .from('opening_direction')
            .select('symbol, current_price, prev_close, gap_percent, gap_type, orb_status, bias, volume_spike, date')
            .order('date', { ascending: false })
            .limit(600),
          supabase
            .from('v_dividend_summary')
            .select('*')
            .limit(2000)
        ]);

        const latestPricesData = [...(p1Res.data || []), ...(p2Res.data || [])];
        const pricesFetchErr = p1Res.error || p2Res.error;

        if (divSummaryData && divSummaryData.length > 0) {
          setDividendSummaries(divSummaryData);
        }

        if (pricesFetchErr) {
          console.warn('Warning: Could not fetch v_latest_prices in page.tsx:', pricesFetchErr.message);
        }

        const orbBySymbol = new Map<string, { currentPrice: number; prevClose: number; changePercent: number; date: string }>();
        if (orbRecords) {
          for (const orb of orbRecords) {
            const sym = (orb.symbol || '').replace('.IS', '').toUpperCase();
            if (!orbBySymbol.has(sym)) {
              const curr = Number(orb.current_price) || 0;
              const prev = Number(orb.prev_close) || curr;
              const chg = typeof orb.gap_percent === 'number' ? orb.gap_percent : (prev > 0 ? ((curr - prev) / prev) * 100 : 0);
              orbBySymbol.set(sym, {
                currentPrice: curr,
                prevClose: prev,
                changePercent: chg,
                date: orb.date
              });
            }
          }
        }

        let loadedAssets: AssetData[] = [];
        if (latestPricesData && latestPricesData.length > 0) {
          const mapped: AssetData[] = latestPricesData.map((p: any) => {
            const cleanSym = (p.symbol || '').replace('.IS', '').toUpperCase();
            const latestPrice = Number(p.latest_price) || 0;
            const openPrice = Number(p.open) || latestPrice;
            const changePct = openPrice > 0 ? ((latestPrice - openPrice) / openPrice) * 100 : 0;
            const ema200 = Number(p.ema_200) || latestPrice;
            const emaStatus = latestPrice >= ema200 ? 'Above 200 EMA' : 'Below 200 EMA';

            return {
              id: p.asset_id,
              symbol: cleanSym,
              name: p.name || cleanSym,
              market: (p.market || 'BIST') as any,
              price: latestPrice,
              changePercent: Number(changePct.toFixed(2)),
              rsi: Number(p.rsi_14) || 50,
              emaStatus: emaStatus as any,
              volumeRatio: Number(p.volume_ratio) || 1.0,
              high52w: p.high_52w ? Number(p.high_52w) : undefined,
              low52w: p.low_52w ? Number(p.low_52w) : undefined
            };
          });
          loadedAssets = mapped;
          setAssets(mapped);
          try {
            if (typeof window !== 'undefined') {
              localStorage.setItem('market_pulse_cached_assets', JSON.stringify(mapped));
            }
          } catch (e) {}
        } else {
          generateFallbackAssets();
        }

        let allSignalsRegistry: ScannedTradeSignal[] = [...INITIAL_SCANNED_SIGNALS];

        // 3. Fetch All Trade Signals (paginated past Supabase's 1,000-row cap), Recovery Tracking Data & Open Holdings
        const fetchAllTradeSignals = async () => {
          const rows: any[] = [];
          const pageSize = 1000;
          for (let page = 0; page < 10; page++) {
            const from = page * pageSize;
            const { data, error } = await supabase
              .from('trade_signals')
              .select('*, assets(symbol, name, market)')
              .order('signal_date', { ascending: false })
              .order('id', { ascending: true })
              .range(from, from + pageSize - 1);
            if (error || !data) break;
            rows.push(...data);
            if (data.length < pageSize) break;
          }
          return { data: rows };
        };

        const [
          { data: allSigData },
          { data: recoveryTrackingData },
          { data: recoveryEventsData },
          { data: openHeldPositionsData }
        ] = await Promise.all([
          fetchAllTradeSignals(),
          supabase.from('signal_recovery_tracking').select('*'),
          supabase.from('signal_recovery_events').select('*'),
          supabase.from('portfolio_positions').select('assets(symbol)').eq('is_open', true).gt('quantity', 0),
        ]);

        const eventsBySignal: Record<string, any[]> = (recoveryEventsData || []).reduce((acc: any, ev: any) => {
          if (!acc[ev.signal_id]) acc[ev.signal_id] = [];
          acc[ev.signal_id].push({
            eventType: ev.event_type,
            eventDate: ev.event_date,
            referenceLevel: Number(ev.reference_level),
            observedPrice: Number(ev.observed_price),
            sessionsSinceSignal: Number(ev.sessions_since_signal),
            sessionsSinceExit: Number(ev.sessions_since_exit),
          });
          return acc;
        }, {});

        const trackingBySignal: Record<string, any> = (recoveryTrackingData || []).reduce((acc: any, tr: any) => {
          acc[tr.signal_id] = {
            originalExitDate: tr.original_exit_date,
            originalExitStatus: tr.original_exit_status,
            entryReference: Number(tr.entry_reference),
            prePullbackLevel: tr.pre_pullback_level ? Number(tr.pre_pullback_level) : null,
            originalTarget1: tr.original_target_1 ? Number(tr.original_target_1) : null,
            originalTarget2: tr.original_target_2 ? Number(tr.original_target_2) : null,
            trackingStatus: tr.tracking_status,
            hasRecoveredEntry: Boolean(tr.has_recovered_entry),
            hasRecoveredPrePullback: Boolean(tr.has_recovered_pre_pullback),
            hasReachedTargetAfterExit: Boolean(tr.has_reached_target_after_exit),
            events: eventsBySignal[tr.signal_id] || [],
          };
          return acc;
        }, {});

        if (allSigData && allSigData.length > 0) {
          const mappedAll: ScannedTradeSignal[] = allSigData.map((s: any) => {
            const cleanSym = s.assets?.symbol?.replace('.IS', '') || 'ASSET';
            const matchedAsset = loadedAssets.find((a: AssetData) => a.symbol.replace('.IS', '').toUpperCase() === cleanSym.toUpperCase());
            const safeEntry = Number(s.entry_price) > 0 ? Number(s.entry_price) : (matchedAsset ? matchedAsset.price : 81.15);
            const safeStop = Number(s.stop_loss) > 0 ? Number(s.stop_loss) : Number((safeEntry * 0.95).toFixed(2));
            const safeTarget = Number(s.target_1) > 0 ? Number(s.target_1) : Number((safeEntry + 2 * Math.abs(safeEntry - safeStop)).toFixed(2));

            let triggerReasons: string[] = s.trigger_reasons || [];
            let failedChecks: string[] = s.failed_checks || [];
            let invalidationRule: string | undefined = s.invalidation;
            let marketContextObj = s.market_context;
            let riskObj = s.risk;
            let displayRationale = s.ai_rationale || 'Autonomous strategy trigger confirmed.';
            let entryModeStr = s.entry_mode || 'next_open';
            let directionStr = s.direction || 'LONG';
            let isReconfirmed = false;
            let lastConfirmedDate: string | undefined = undefined;

            let aiConvictionVal: number | undefined = undefined;

            if (s.ai_rationale && s.ai_rationale.trim().startsWith('{')) {
              try {
                const parsed = JSON.parse(s.ai_rationale);
                if (Array.isArray(parsed.trigger_reasons)) triggerReasons = parsed.trigger_reasons;
                if (Array.isArray(parsed.failed_checks)) failedChecks = parsed.failed_checks;
                if (parsed.invalidation) invalidationRule = parsed.invalidation;
                if (parsed.market_context) marketContextObj = parsed.market_context;
                if (parsed.risk) riskObj = parsed.risk;
                if (parsed.rationale) displayRationale = parsed.rationale;
                if (parsed.entry_mode) entryModeStr = parsed.entry_mode;
                if (parsed.direction) directionStr = parsed.direction;
                if (parsed.last_reconfirmed_date) {
                  isReconfirmed = true;
                  lastConfirmedDate = parsed.last_reconfirmed_date;
                }
                if (parsed.ai_conviction_score !== undefined && parsed.ai_conviction_score !== null) {
                  const num = Number(parsed.ai_conviction_score);
                  if (Number.isFinite(num) && num > 0) {
                    aiConvictionVal = Math.min(100, Math.max(0, Math.round(num)));
                  }
                }
              } catch (e) {}
            }

            // Confidence score is standardized to 0-100 in database storage
            // Represents algorithmic Setup Quality ONLY.
            // Strict range validation with Number.isFinite(): reject NaN/Infinity/negative and clamp to [0, 100]
            const rawConf = s.confidence_score !== null && s.confidence_score !== undefined ? Number(s.confidence_score) : 0;
            const standardizedConf = typeof rawConf === 'number' && Number.isFinite(rawConf)
              ? Math.min(100, Math.max(0, Math.round(rawConf)))
              : 0;

            return {
              id: s.id,
              symbol: cleanSym,
              name: s.assets?.name || s.assets?.symbol || cleanSym,
              market: s.assets?.market || 'BIST',
              strategy: s.strategy,
              signalDate: s.signal_date,
              entryPrice: safeEntry,
              stopLoss: safeStop,
              targetPrice: safeTarget,
              riskReward: Number(s.risk_reward_ratio) || 2.0,
              confidence: standardizedConf,
              aiConvictionScore: aiConvictionVal,
              status: s.status,
              outcomePnlPct: s.outcome_pnl_pct !== null && s.outcome_pnl_pct !== undefined ? Number(s.outcome_pnl_pct) : null,
              closedAt: s.closed_at,
              recoveryTracking: trackingBySignal[s.id] || undefined,
              aiRationale: displayRationale,
              currency: s.assets?.market === 'US' ? 'USD' : 'TRY',
              direction: directionStr,
              entryMode: entryModeStr,
              target1: Number(s.target_1) || safeTarget,
              target2: Number(s.target_2) || undefined,
              triggerReasons: triggerReasons,
              failedChecks: failedChecks,
              invalidation: invalidationRule,
              marketContext: marketContextObj,
              risk: riskObj,
              isReconfirmed: isReconfirmed,
              lastConfirmedDate: lastConfirmedDate
            };
          });

          // Merge live database signals with comprehensive historical audit ledger
          const combinedSignals = [...mappedAll];
          INITIAL_SCANNED_SIGNALS.forEach(initSig => {
            const exists = combinedSignals.some(s =>
              s.id === initSig.id ||
              (s.symbol.replace('.IS', '').toUpperCase() === initSig.symbol.replace('.IS', '').toUpperCase() && s.strategy === initSig.strategy && s.signalDate === initSig.signalDate)
            );
            if (!exists) {
              combinedSignals.push(initSig);
            }
          });
          allSignalsRegistry = combinedSignals;
          setScannedSignals(combinedSignals);

          // Group open signals by cleanSymbol to merge multi-day triggers into persistent active trade setups
          const signalGroups: Record<string, typeof combinedSignals> = {};
          combinedSignals
            .filter(s => s.status === 'open')
            .forEach(s => {
              const cleanSym = s.symbol.replace('.IS', '').toUpperCase();
              if (!signalGroups[cleanSym]) signalGroups[cleanSym] = [];
              signalGroups[cleanSym].push(s);
            });

          const openSignals = Object.values(signalGroups).map(group => {
            // Sort by signalDate ascending: earliest is original trigger, latest is recent
            group.sort((a, b) => new Date(a.signalDate).getTime() - new Date(b.signalDate).getTime());
            const earliest = group[0];
            const latest = group[group.length - 1];

            const cleanSym = latest.symbol.replace('.IS', '').toUpperCase();
            const matchedAsset = loadedAssets.find((a: AssetData) => a.symbol.replace('.IS', '').toUpperCase() === cleanSym);

            const effEntry = latest.entryPrice > 0 ? latest.entryPrice : (matchedAsset ? matchedAsset.price : 81.15);
            const effStop = latest.stopLoss > 0 ? latest.stopLoss : Number((effEntry * 0.95).toFixed(2));
            const effTarget = latest.targetPrice > 0 ? latest.targetPrice : Number((effEntry + 2 * Math.abs(effEntry - effStop)).toFixed(2));

            const todayStr = new Date().toISOString().slice(0, 10);
            const originalDate = earliest.signalDate;
            const lastDate = latest.signalDate;
            const diffDays = Math.max(0, Math.round((new Date(todayStr).getTime() - new Date(originalDate).getTime()) / 86400000));
            const isMultiDay = Boolean(group.length > 1 || diffDays >= 1 || (latest.aiRationale && latest.aiRationale.includes('RE-CONFIRMED')));
            const daysInZone = isMultiDay ? Math.max(2, diffDays + 1) : 1;

            const triggerHistory = group.map((item, idx) => ({
              id: item.id || `trig-${idx}`,
              date: item.signalDate,
              entryPrice: item.entryPrice > 0 ? item.entryPrice : effEntry,
              stopLoss: item.stopLoss > 0 ? item.stopLoss : effStop,
              targetPrice: item.targetPrice > 0 ? item.targetPrice : effTarget,
              confidence: typeof item.confidence === 'number' && Number.isFinite(item.confidence) ? Math.min(100, Math.max(0, Math.round(item.confidence))) : 0,
              rationale: item.aiRationale
            }));

            return {
              id: latest.id,
              symbol: latest.symbol,
              name: latest.name,
              strategy: latest.strategy.replace('_', ' ').toUpperCase(),
              entryPrice: effEntry, // Keep validated entry price of the latest active setup
              stopLoss: effStop,
              targetPrice: effTarget,
              confidence: typeof latest.confidence === 'number' && Number.isFinite(latest.confidence) ? Math.min(100, Math.max(0, Math.round(latest.confidence))) : 0,
              aiConvictionScore: latest.aiConvictionScore,
              rationale: latest.aiRationale,
              market: latest.market,
              date: lastDate,
              lastConfirmedDate: lastDate,
              isReconfirmed: isMultiDay,
              daysInZone: daysInZone,
              currency: latest.currency,
              currentPrice: matchedAsset ? matchedAsset.price : effEntry,
              changePercent: matchedAsset ? matchedAsset.changePercent : 0,
              volumeRatio: matchedAsset && matchedAsset.volumeRatio > 0 ? matchedAsset.volumeRatio : null,
              triggerHistory: triggerHistory,
              direction: latest.direction || 'LONG',
              entryMode: latest.entryMode || 'next_open',
              target1: latest.target1 || effTarget,
              target2: latest.target2,
              triggerReasons: latest.triggerReasons,
              failedChecks: latest.failedChecks,
              invalidation: latest.invalidation,
              marketContext: latest.marketContext,
              risk: latest.risk,
              status: latest.status,
              outcomePnlPct: latest.outcomePnlPct,
              closedAt: latest.closedAt,
              recoveryTracking: latest.recoveryTracking
            };
          });

          // Map recovered closed signals
          const recoveredSignals = combinedSignals
            .filter(s => s.status !== 'open' && s.recoveryTracking && (
              s.recoveryTracking.hasRecoveredEntry || 
              s.recoveryTracking.hasRecoveredPrePullback || 
              s.recoveryTracking.hasReachedTargetAfterExit
            ))
            .map(s => {
              const cleanSym = s.symbol.replace('.IS', '').toUpperCase();
              const matchedAsset = loadedAssets.find((a: AssetData) => a.symbol.replace('.IS', '').toUpperCase() === cleanSym);
              const effEntry = s.entryPrice > 0 ? s.entryPrice : (matchedAsset ? matchedAsset.price : 81.15);
              const effStop = s.stopLoss > 0 ? s.stopLoss : Number((effEntry * 0.95).toFixed(2));
              const effTarget = s.targetPrice > 0 ? s.targetPrice : Number((effEntry + 2 * Math.abs(effEntry - effStop)).toFixed(2));

              return {
                id: s.id,
                symbol: s.symbol,
                name: s.name,
                strategy: s.strategy.replace('_', ' ').toUpperCase(),
                entryPrice: effEntry,
                stopLoss: effStop,
                targetPrice: effTarget,
                confidence: typeof s.confidence === 'number' && Number.isFinite(s.confidence) ? Math.min(100, Math.max(0, Math.round(s.confidence))) : 0,
                aiConvictionScore: s.aiConvictionScore,
                rationale: s.aiRationale,
                market: s.market,
                date: s.signalDate,
                lastConfirmedDate: s.lastConfirmedDate || s.signalDate,
                isReconfirmed: s.isReconfirmed || false,
                daysInZone: 1,
                currency: s.currency,
                currentPrice: matchedAsset ? matchedAsset.price : effEntry,
                changePercent: matchedAsset ? matchedAsset.changePercent : 0,
                volumeRatio: matchedAsset && matchedAsset.volumeRatio > 0 ? matchedAsset.volumeRatio : null,
                direction: s.direction || 'LONG',
                entryMode: s.entryMode || 'next_open',
                target1: s.target1 || effTarget,
                target2: s.target2,
                triggerReasons: s.triggerReasons,
                failedChecks: s.failedChecks,
                invalidation: s.invalidation,
                marketContext: s.marketContext,
                risk: s.risk,
                status: s.status,
                outcomePnlPct: s.outcomePnlPct,
                closedAt: s.closedAt,
                recoveryTracking: s.recoveryTracking
              };
            });

          // Pin the most recent resolved signal for any currently held portfolio asset
          // that does not already have an open or recovered signal, so holdings stay visible with their true status.
          const heldCleanSymbols = new Set<string>(
            (openHeldPositionsData || [])
              .map((p: any) => (p.assets?.symbol || '').replace('.IS', '').toUpperCase())
              .filter(Boolean)
          );
          const alreadyIncludedSymbols = new Set<string>([
            ...openSignals.map(s => s.symbol.replace('.IS', '').toUpperCase()),
            ...recoveredSignals.map(s => s.symbol.replace('.IS', '').toUpperCase()),
          ]);
          const pinnedHeldMap = new Map<string, typeof combinedSignals[number]>();
          combinedSignals
            .filter(s => s.status !== 'open' && s.status !== 'invalidated')
            .sort((a, b) => new Date(b.signalDate).getTime() - new Date(a.signalDate).getTime())
            .forEach(s => {
              const cleanSym = s.symbol.replace('.IS', '').toUpperCase();
              if (heldCleanSymbols.has(cleanSym) && !alreadyIncludedSymbols.has(cleanSym) && !pinnedHeldMap.has(cleanSym)) {
                pinnedHeldMap.set(cleanSym, s);
              }
            });

          const heldResolvedSignals = Array.from(pinnedHeldMap.values()).map(s => {
            const cleanSym = s.symbol.replace('.IS', '').toUpperCase();
            const matchedAsset = loadedAssets.find((a: AssetData) => a.symbol.replace('.IS', '').toUpperCase() === cleanSym);
            const effEntry = s.entryPrice > 0 ? s.entryPrice : (matchedAsset ? matchedAsset.price : 81.15);
            const effStop = s.stopLoss > 0 ? s.stopLoss : Number((effEntry * 0.95).toFixed(2));
            const effTarget = s.targetPrice > 0 ? s.targetPrice : Number((effEntry + 2 * Math.abs(effEntry - effStop)).toFixed(2));

            return {
              id: s.id,
              symbol: s.symbol,
              name: s.name,
              strategy: s.strategy.replace('_', ' ').toUpperCase(),
              entryPrice: effEntry,
              stopLoss: effStop,
              targetPrice: effTarget,
              confidence: typeof s.confidence === 'number' && Number.isFinite(s.confidence) ? Math.min(100, Math.max(0, Math.round(s.confidence))) : 0,
              aiConvictionScore: s.aiConvictionScore,
              rationale: s.aiRationale,
              market: s.market,
              date: s.signalDate,
              lastConfirmedDate: s.lastConfirmedDate || s.signalDate,
              isReconfirmed: s.isReconfirmed || false,
              daysInZone: 1,
              currency: s.currency,
              currentPrice: matchedAsset ? matchedAsset.price : effEntry,
              changePercent: matchedAsset ? matchedAsset.changePercent : 0,
              volumeRatio: matchedAsset && matchedAsset.volumeRatio > 0 ? matchedAsset.volumeRatio : null,
              direction: s.direction || 'LONG',
              entryMode: s.entryMode || 'next_open',
              target1: s.target1 || effTarget,
              target2: s.target2,
              triggerReasons: s.triggerReasons,
              failedChecks: s.failedChecks,
              invalidation: s.invalidation,
              marketContext: s.marketContext,
              risk: s.risk,
              status: s.status,
              outcomePnlPct: s.outcomePnlPct,
              closedAt: s.closedAt,
              recoveryTracking: s.recoveryTracking
            };
          });

          const allMappedSignals = sortTradeSignals([
            ...openSignals,
            ...recoveredSignals,
            ...heldResolvedSignals,
          ]);
          if (allMappedSignals.length > 0) {
            setSignals(allMappedSignals);
            try {
              if (typeof window !== 'undefined') {
                localStorage.setItem(
                  'market_pulse_cached_signals',
                  JSON.stringify(buildCachedSignalsEnvelope(allMappedSignals))
                );
              }
            } catch (e) {}
          }
        }

        // 3.5 Fetch Market Catalysts & KAP Disclosures
        const { data: catData } = await supabase
          .from('market_catalysts')
          .select('*')
          .order('published_at', { ascending: false });

        const livePriceMap: Record<string, number> = {};
        loadedAssets.forEach((a: AssetData) => {
          if (a.price && a.price > 0) {
            livePriceMap[a.symbol.replace('.IS', '').toUpperCase()] = a.price;
          }
        });

        const marketDividendCats = generateMarketDividendCatalysts(livePriceMap);
        if (catData && catData.length > 0) {
          const mappedCat: MarketCatalyst[] = catData.map((c: any) => ({
            id: c.id,
            symbol: c.symbol,
            market: c.market || 'BIST',
            category: c.category,
            title: c.title,
            details: c.details,
            aiVerdict: c.ai_verdict || 'Bullish',
            aiTakeaway: c.ai_takeaway || 'Positive catalyst.',
            impactScore: Number(c.impact_score) || 8.0,
            sourceUrl: c.source_url,
            publishedAt: c.published_at
          }));
          setCatalysts(mappedCat);
        } else {
          setCatalysts(generateMarketDividendCatalysts(livePriceMap));
        }

        // 3.6 Fetch Opening Range Breakout (15m ORB) & Gaps from Supabase
        try {
          const { data: orbData } = await supabase
            .from('opening_direction')
            .select('*')
            .order('date', { ascending: false });

          if (orbData && orbData.length > 0) {
            // Deduplicate by symbol keeping the latest record (ordered by date desc)
            const seenSymbols = new Set<string>();
            const uniqueOrbData = orbData.filter((item: any) => {
              const cleanSym = (item.symbol || '').replace('.IS', '').toUpperCase();
              if (seenSymbols.has(cleanSym)) return false;
              seenSymbols.add(cleanSym);
              return true;
            });
            const sortedOrb = [...uniqueOrbData].sort((a: any, b: any) => Math.abs(Number(b.gap_percent)) - Math.abs(Number(a.gap_percent)));
            const mappedOrb: OpeningDirectionItem[] = sortedOrb.map((item: any) => ({
              symbol: (item.symbol || '').replace('.IS', ''),
              market: item.market || 'BIST',
              gapPercent: Number(item.gap_percent) || 0,
              gapType: item.gap_type || 'Flat Open',
              orbStatus: item.orb_status || 'Inside Range',
              bias: item.bias || 'Neutral',
              volumeSpike: Boolean(item.volume_spike)
            }));
            setOrbItems(mappedOrb);
          } else if (loadedAssets.length > 0) {
            const dynamicOrb: OpeningDirectionItem[] = loadedAssets.map(a => {
              const gapPct = a.changePercent || 0;
              let gapType: 'Gap Up & Go' | 'Gap & Fade' | 'Flat Open' | 'Gap Down' = 'Flat Open';
              let orbStatus: 'Broke High' | 'Broke Low' | 'Inside Range' = 'Inside Range';
              let bias: 'Strong Bullish' | 'Bullish' | 'Neutral' | 'Bearish' = 'Neutral';

              if (gapPct >= 0.75) {
                gapType = 'Gap Up & Go';
                orbStatus = 'Broke High';
                bias = 'Strong Bullish';
              } else if (gapPct <= -0.75) {
                gapType = 'Gap Down';
                orbStatus = 'Broke Low';
                bias = 'Bearish';
              } else if (gapPct > 0.2) {
                gapType = 'Gap Up & Go';
                orbStatus = 'Broke High';
                bias = 'Bullish';
              }

              return {
                symbol: a.symbol,
                market: a.market,
                gapPercent: Number(gapPct.toFixed(2)),
                gapType,
                orbStatus,
                bias,
                volumeSpike: Boolean((a.volumeRatio && a.volumeRatio >= 1.5) || Math.abs(gapPct) > 1.0)
              };
            }).sort((x, y) => Math.abs(y.gapPercent) - Math.abs(x.gapPercent));
            setOrbItems(dynamicOrb);
          }
        } catch (e) {
          console.warn('Error fetching opening direction:', e);
        }

        // 4. Scoped Data Loading: Guest Customized vs Database (User or Model Portfolio)
        const isGuest = !user || isDemoMode;
        const guestCustomized = isGuest && checkIsGuestCustomized();

        let loadedOrders: ExecutedOrder[] = [];
        let loadedTrans: CapitalTransfer[] = [];

        if (guestCustomized) {
          // =========================================================================
          // GUEST CUSTOMIZED MODE: Exclusively rehydrate user-curated local device data.
          // NEVER clobber or overwrite with Supabase Model Portfolio rows!
          // =========================================================================
          if (typeof window !== 'undefined') {
            try {
              // 1. Rehydrate Guest Orders
              const rawOrders = localStorage.getItem(GUEST_ORDERS_KEY) || localStorage.getItem('market_pulse_cached_orders');
              if (rawOrders) {
                const parsedOrd = JSON.parse(rawOrders);
                if (Array.isArray(parsedOrd) && parsedOrd.length > 0) {
                  loadedOrders = parsedOrd;
                  setExecutedOrders(parsedOrd);
                }
              }

              // 2. Rehydrate Guest Realized Trades
              const rawRealized = localStorage.getItem(GUEST_REALIZED_KEY) || localStorage.getItem('market_pulse_cached_realized');
              if (rawRealized) {
                const parsedReal = JSON.parse(rawRealized);
                if (Array.isArray(parsedReal) && parsedReal.length > 0) {
                  setRealizedTrades(parsedReal);
                }
              }

              // 3. Rehydrate Guest Transfers
              const rawTrans = localStorage.getItem(GUEST_TRANSFERS_KEY) || localStorage.getItem('marketpulse_cached_transfers');
              if (rawTrans) {
                const parsedTrans = JSON.parse(rawTrans);
                if (Array.isArray(parsedTrans) && parsedTrans.length > 0) {
                  const cleanTrans = sanitizeTransfers(parsedTrans);
                  loadedTrans = cleanTrans;
                  setTransfers(cleanTrans);
                }
              }

              // 4. Compute Dynamic Ledger Cash for Guest
              const dynamicLedger = calculateLedgerCash(loadedOrders, loadedTrans, usdTryRate);
              setCashBalance(dynamicLedger.availableCashTRY);
              setCashBalanceUSD(dynamicLedger.availableCashUSD);

              // 5. Rehydrate Guest Portfolio & Reprice with live quotes from loadedAssets
              const rawPortfolio = localStorage.getItem(GUEST_PORTFOLIO_KEY) || localStorage.getItem('market_pulse_cached_portfolio');
              if (rawPortfolio) {
                const parsedPort = JSON.parse(rawPortfolio);
                if (Array.isArray(parsedPort) && parsedPort.length > 0) {
                  const cleanedPort = sanitizePortfolioHoldings(parsedPort);
                  const rehydratedPortfolio: PortfolioItem[] = cleanedPort.map((p: PortfolioItem) => {
                    const cleanP = (p.symbol || '').replace('.IS', '').trim().toUpperCase();
                    const live = loadedAssets.find((a: AssetData) => (a.symbol || '').replace('.IS', '').trim().toUpperCase() === cleanP);
                    const curPrice = live && live.price > 0 ? live.price : p.currentPrice;
                    const curVal = p.shares * curPrice;
                    const pnl = curVal - p.totalCost;
                    const pnlPct = p.totalCost > 0 ? (pnl / p.totalCost) * 100 : 0;
                    const distToStop = p.stopLoss > 0 && curPrice > 0 ? ((curPrice - p.stopLoss) / curPrice) * 100 : 0;
                    return {
                      ...p,
                      currentPrice: curPrice,
                      currentValue: curVal,
                      pnlAmount: pnl,
                      pnlPercent: pnlPct,
                      distanceToStop: distToStop,
                    };
                  });

                  setPortfolio(rehydratedPortfolio);

                  const activeDivMap = new Map<string, any>();
                  (divSummaryData || []).forEach((d: any) => {
                    const sym = (d.symbol || '').replace('.IS', '').trim().toUpperCase();
                    if (sym) {
                      activeDivMap.set(sym, d);
                      activeDivMap.set(`${sym}.IS`, d);
                    }
                  });
                  setDividends(prev => deriveDividendsFromPortfolio(rehydratedPortfolio, prev, activeDivMap.size > 0 ? activeDivMap : dividendSummaryMap));

                  localStorage.setItem(GUEST_PORTFOLIO_KEY, JSON.stringify(rehydratedPortfolio));
                  localStorage.setItem('market_pulse_cached_portfolio', JSON.stringify(rehydratedPortfolio));
                }
              }
            } catch (e) {
              console.warn('Error rehydrating guest customized portfolio:', e);
            }
          }
        } else {
          // =========================================================================
          // DATABASE SCOPED MODE: Authenticated User OR Sample Model Portfolio Demo
          // =========================================================================
          const effectiveUserId = user ? user.id : ADMIN_USER_ID;

          // 4. Fetch Executed Orders from Supabase
          let ordersQuery = supabase
            .from('portfolio_orders')
            .select('*')
            .eq('user_id', effectiveUserId)
            .order('executed_at', { ascending: false });

          const { data: ordersData } = await ordersQuery;

          if (ordersData && ordersData.length > 0) {
            const mappedOrders: ExecutedOrder[] = ordersData.map((o: any) => {
              const clean = o.symbol?.replace('.IS', '').toUpperCase();
              const matched = loadedAssets.find((a: AssetData) => a.symbol.replace('.IS', '').toUpperCase() === clean);
              const friendlyName = matched?.name || (
                clean === 'ISMEN' ? 'İş Yatırım Menkul Değerler' :
                clean === 'TURSG' ? 'Türkiye Sigorta' :
                clean === 'AKBNK' ? 'Akbank T.A.Ş.' :
                clean === 'HALKB' ? 'Halkbank' :
                clean === 'SOKM' ? 'Şok Marketler' : clean
              );

              return {
                id: o.id,
                ref: o.order_ref,
                symbol: clean,
                name: friendlyName,
                market: (matched?.market || (o.symbol?.endsWith('.IS') ? 'BIST' : 'BIST')) as any,
                side: o.side,
                orderType: o.order_type || 'Limit',
                quantity: Number(o.quantity),
                price: Number(o.price),
                totalValue: Number(o.total_amount),
                currency: o.currency || 'TRY',
                dateTime: new Date(o.executed_at).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' -'),
                executedAt: o.executed_at,
                status: o.status || 'Filled',
                dcaNote: o.notes
              };
            });
            loadedOrders = mappedOrders;
            setExecutedOrders(mappedOrders);

            // Reconstruct all Realized Trades dynamically from database SELL orders
            const reconstructedRealized: RealizedTrade[] = [];
            const sellOrders = ordersData.filter((o: any) => o.side === 'SELL');
            sellOrders.forEach((so: any) => {
              const clean = so.symbol?.replace('.IS', '').toUpperCase();
              const matched = loadedAssets.find((a: AssetData) => a.symbol.replace('.IS', '').toUpperCase() === clean);
              const friendlyName = matched?.name || (clean === 'KRDMD' ? 'Kardemir D' : clean);

              const qty = Number(so.quantity);
              const exitPr = Number(so.price);
              const sellTime = so.executed_at ? new Date(so.executed_at).getTime() : Date.now();

              const priorBuyOrders = ordersData.filter((b: any) => 
                b.side === 'BUY' && 
                b.symbol?.replace('.IS', '').toUpperCase() === clean &&
                (b.executed_at ? new Date(b.executed_at).getTime() : 0) <= sellTime
              );

              priorBuyOrders.sort((a: any, b: any) => new Date(a.executed_at).getTime() - new Date(b.executed_at).getTime());

              const matchingBuy = priorBuyOrders.find((b: any) => Math.abs(Number(b.quantity) - qty) < 0.01) ||
                                  (priorBuyOrders.length > 0 ? priorBuyOrders[priorBuyOrders.length - 1] : null);

              let avgEntry = matchingBuy ? Number(matchingBuy.price) : exitPr;
              let calcPnl = (exitPr - avgEntry) * qty;

              const notePnlMatch = so.notes?.match(/Realized P&L:\s*₺?([+-]?[\d,.]+)/i) || 
                                   so.notes?.match(/\(\+?₺?([+-]?[\d,.]+)\s*\/\s*([+-]?[\d,.]+)%\)/i);

              if (notePnlMatch && notePnlMatch[1]) {
                const parsedNotePnl = parseFloat(notePnlMatch[1].replace(',', ''));
                if (!isNaN(parsedNotePnl) && parsedNotePnl !== 0) {
                  calcPnl = parsedNotePnl;
                  avgEntry = Number(((exitPr * qty - calcPnl) / qty).toFixed(2));
                }
              }

              const calcPnlPct = avgEntry > 0 ? ((exitPr - avgEntry) / avgEntry) * 100 : 0;
              const cDate = so.executed_at ? so.executed_at.slice(0, 10) : new Date().toISOString().slice(0, 10);
              const currSymbol = so.currency === 'USD' ? '$' : '₺';

              const matchedSig = allSignalsRegistry.find(s => 
                s.symbol.replace('.IS', '').toUpperCase() === clean
              );
              const livePrice = matched?.price || exitPr;

              // Only accept a matched signal's targetPrice if it is strictly above the trade's entryPrice;
              // stale/unrelated signals below cost basis produced negative targetPnl & bogus "left on table" alerts.
              let recommendedTarget =
                matchedSig?.targetPrice && matchedSig.targetPrice > avgEntry
                  ? matchedSig.targetPrice
                  : (avgEntry > 0 ? Number((avgEntry * 1.12).toFixed(2)) : exitPr);

              const targetPnl = (recommendedTarget - avgEntry) * qty;
              const targetPnlPercent = avgEntry > 0 ? ((recommendedTarget - avgEntry) / avgEntry) * 100 : 0;

              let verdict: 'TARGET_HIT' | 'PULLBACK_PROTECTED' | 'RUNNING' | 'STOPPED_OUT' | 'NO_SIGNAL' = 'RUNNING';
              let leftOnTable = 0;
              let aiNote = '';

              if (livePrice >= recommendedTarget && targetPnl > calcPnl) {
                verdict = 'TARGET_HIT';
                leftOnTable = targetPnl - calcPnl;
                aiNote = `Hedef (${currSymbol}${recommendedTarget.toFixed(2)}) vuruldu! Erken çıkış nedeniyle masada kâr bırakıldı.`;
              } else if (exitPr >= recommendedTarget) {
                verdict = 'PULLBACK_PROTECTED';
                leftOnTable = 0;
                aiNote = `Hedef (${currSymbol}${recommendedTarget.toFixed(2)}) veya üzeri fiyattan kârla çıkış yapıldı!`;
              } else if (livePrice > exitPr) {
                verdict = 'RUNNING';
                leftOnTable = (livePrice - exitPr) * qty;
                aiNote = `Fiyat satışın üzerinde (${currSymbol}${livePrice.toFixed(2)}). Hedefe doğru ralli sürüyor.`;
              } else if (livePrice < exitPr) {
                verdict = 'PULLBACK_PROTECTED';
                leftOnTable = -((exitPr - livePrice) * qty);
                aiNote = `Zamanlama başarılı! Satış sonrası fiyat ${currSymbol}${livePrice.toFixed(2)} seviyesine çekildi, kâr korundu.`;
              } else {
                verdict = 'RUNNING';
                leftOnTable = 0;
                aiNote = `Fiyat satış seviyesinde yatay seyrediyor (${currSymbol}${livePrice.toFixed(2)}).`;
              }

              let disciplineCapture = 100;
              if (targetPnl > 0) {
                disciplineCapture = Math.max(0, Number(((calcPnl / targetPnl) * 100).toFixed(1)));
              } else if (calcPnl < 0) {
                disciplineCapture = 0;
              }

              reconstructedRealized.push({
                id: `realized-${so.id || so.order_ref}`,
                symbol: clean,
                name: friendlyName,
                market: (matched?.market || (clean.endsWith('.IS') || so.currency === 'TRY' ? 'BIST' : 'US')) as any,
                currency: so.currency || 'TRY',
                sharesSold: qty,
                entryPrice: avgEntry,
                exitPrice: exitPr,
                realizedPnl: calcPnl,
                realizedPnlPercent: calcPnlPct,
                closeDate: cDate,
                recommendedTargetPrice: recommendedTarget,
                targetPnl: targetPnl,
                targetPnlPercent: targetPnlPercent,
                currentPrice: livePrice,
                leftOnTableAmount: leftOnTable,
                disciplineCapturePct: disciplineCapture,
                executionVerdict: verdict,
                aiTargetNote: aiNote
              });
            });

            setRealizedTrades(reconstructedRealized);
            if (typeof window !== 'undefined' && !user) {
              try {
                localStorage.setItem('market_pulse_cached_orders', JSON.stringify(loadedOrders));
                localStorage.setItem('market_pulse_cached_realized', JSON.stringify(reconstructedRealized));
              } catch (e) {}
            }
          } else {
            setExecutedOrders([]);
            setRealizedTrades([]);
          }

          // 5. Fetch Capital Transfers from Supabase
          let transQuery = supabase
            .from('portfolio_transfers')
            .select('*')
            .eq('user_id', effectiveUserId)
            .order('transfer_date', { ascending: false });

          const { data: transData } = await transQuery;

          if (transData && transData.length > 0) {
            loadedTrans = sanitizeTransfers(transData.map((t: any) => ({
              id: t.id,
              transferType: t.transfer_type,
              amount: Number(t.amount),
              currency: t.currency || 'TRY',
              transferDate: t.transfer_date,
              fxRate: t.fx_rate != null ? Number(t.fx_rate) : undefined,
              notes: t.notes
            })));
            setTransfers(loadedTrans);
            if (typeof window !== 'undefined') {
              try {
                localStorage.setItem('marketpulse_cached_transfers', JSON.stringify(loadedTrans));
              } catch (e) {}
            }
          } else {
            setTransfers([]);
            if (typeof window !== 'undefined') {
              try {
                localStorage.setItem('marketpulse_cached_transfers', JSON.stringify([]));
              } catch (e) {}
            }
          }

          // Compute cash strictly as: (All Deposits + All Sells - All Buys)
          const dynamicLedger = calculateLedgerCash(loadedOrders, loadedTrans, usdTryRate);
          setCashBalance(dynamicLedger.availableCashTRY);
          setCashBalanceUSD(dynamicLedger.availableCashUSD);

          // 6. Fetch Active Portfolio Positions from Supabase
          let positionsQuery = supabase
            .from('portfolio_positions')
            .select('*, assets(symbol, name, market)')
            .eq('is_open', true)
            .eq('user_id', effectiveUserId)
            .order('created_at', { ascending: true });

          let { data: positionsData } = await positionsQuery;

          if (positionsData && positionsData.length > 0) {
            const validPositions = positionsData.filter((pos: any) => {
              const raw = pos.assets?.symbol;
              if (!raw) return false;
              const clean = raw.replace('.IS', '').trim().toUpperCase();
              return clean && !INVALID_PORTFOLIO_SYMBOLS.has(clean) && Number(pos.quantity) > 0;
            });
            const mappedPortfolio: PortfolioItem[] = sanitizePortfolioHoldings(validPositions.map((pos: any) => {
              const rawSym = pos.assets?.symbol;
              const cleanSym = rawSym.replace('.IS', '').trim().toUpperCase();
              const matchedAsset = loadedAssets.find((a: AssetData) => a.id === pos.asset_id || a.symbol.replace('.IS', '').toUpperCase() === cleanSym.toUpperCase());
              const currPrice = matchedAsset ? matchedAsset.price : Number(pos.avg_entry_price);
              const shares = Number(pos.quantity);
              const entryPrice = Number(pos.avg_entry_price);
              const storedOverrides = typeof window !== 'undefined' ? JSON.parse(localStorage.getItem('portfolio_strategy_overrides') || '{}') : {};
              const cleanUpper = cleanSym.toUpperCase();
              const dbBucket = pos.bucket as 'swing' | 'recovery' | 'core' | 'dividend' | undefined;
              const overrideStrategy =
                dbBucket === 'recovery'
                  ? 'RECOVERY_DCA'
                  : dbBucket === 'core'
                    ? 'CORE'
                    : dbBucket === 'dividend'
                      ? 'CORE_DIVIDEND'
                      : storedOverrides[cleanUpper] ||
                        (pos.notes?.includes('Strategy: RECOVERY_DCA')
                          ? 'RECOVERY_DCA'
                          : pos.notes?.includes('Strategy: CORE_DIVIDEND')
                            ? 'CORE_DIVIDEND'
                            : pos.notes?.includes('Strategy: CORE')
                              ? 'CORE'
                              : pos.notes?.includes('Strategy: SWING')
                                ? 'SWING'
                                : null);
              const isRecovery = overrideStrategy === 'RECOVERY_DCA';
              const isCore = overrideStrategy === 'CORE';
              const isCoreDiv = !isRecovery && !isCore && (
                overrideStrategy
                  ? (overrideStrategy === 'CORE_DIVIDEND')
                  : Boolean(
                      MASTER_GROWTH_PROFILES[cleanUpper] ||
                      KNOWN_DIVIDEND_LIST.includes(cleanUpper) ||
                      pos.notes?.toLowerCase().includes('dividend') ||
                      pos.notes?.toLowerCase().includes('core') ||
                      pos.notes?.toLowerCase().includes('dca')
                    )
              );
              const matchedSig = signals?.find((s: TradeSignal) => s.symbol.replace('.IS', '').toUpperCase() === cleanUpper);
              const entryDate = pos.entry_date || (pos.created_at ? pos.created_at.slice(0, 10) : '2026-09-24');
              const strategyType = isRecovery ? 'RECOVERY_DCA' : isCore ? 'CORE' : isCoreDiv ? 'CORE_DIVIDEND' : 'SWING';

              const structuralStop = matchedSig && matchedSig.stopLoss > 0 ? matchedSig.stopLoss : Number((entryPrice * 0.95).toFixed(2));
              const structuralTarget = matchedSig && matchedSig.targetPrice > 0 ? matchedSig.targetPrice : Number((entryPrice * 1.10).toFixed(2));

              const stopLoss = pos.stop_loss !== null && pos.stop_loss !== undefined && Number(pos.stop_loss) > 0
                ? Number(pos.stop_loss)
                : (isCoreDiv ? 0 : structuralStop);

              const targetPrice = pos.target_price !== null && pos.target_price !== undefined && Number(pos.target_price) > 0
                ? Number(pos.target_price)
                : (isCoreDiv ? undefined : (
                    matchedSig && matchedSig.targetPrice > 0 && matchedSig.targetPrice > entryPrice
                      ? matchedSig.targetPrice
                      : (stopLoss > 0 && entryPrice > stopLoss
                          ? Number((entryPrice + 2 * (entryPrice - stopLoss)).toFixed(2))
                          : structuralTarget)
                  ));
              const totalCost = shares * entryPrice;
              const currentValue = shares * currPrice;
              const pnlAmount = currentValue - totalCost;
              const pnlPercent = totalCost > 0 ? (pnlAmount / totalCost) * 100 : 0;
              const distanceToStop = stopLoss > 0 && currPrice > 0 ? ((currPrice - stopLoss) / currPrice) * 100 : 0;

              const dcaZone: 'BUY' | 'PAUSE' | 'HOLD' = currPrice <= entryPrice * 0.97 ? 'BUY' : 'HOLD';
              const dcaRationale = pos.notes || (currPrice <= entryPrice * 0.97 
                ? 'Pullback to accumulation zone; DCA accumulation opportunity.'
                : 'Holding core position; maintain disciplined trailing stops.');

              const resolvedName = (pos.assets?.name && pos.assets.name !== cleanSym)
                ? pos.assets.name
                : (cleanUpper === 'TRGYO' ? 'Torunlar GYO' : (MASTER_GROWTH_PROFILES[cleanUpper]?.name || cleanSym));

              return {
                id: pos.id,
                symbol: cleanSym,
                name: resolvedName,
                market: (pos.assets?.market || (rawSym.endsWith('.IS') ? 'BIST' : 'US')) as any,
                shares: shares,
                entryPrice: entryPrice,
                currentPrice: currPrice,
                totalCost: totalCost,
                currentValue: currentValue,
                pnlAmount: pnlAmount,
                pnlPercent: pnlPercent,
                currency: (pos.assets?.market === 'US' ? 'USD' : 'TRY'),
                stopLoss: stopLoss,
                targetPrice: targetPrice,
                distanceToStop: distanceToStop,
                isDividend: isCoreDiv,
                dcaZone: dcaZone,
                dcaRationale: dcaRationale,
                entryDate: entryDate,
                strategyType: strategyType,
                adjustedBreakEven: pos.adjusted_break_even !== null && pos.adjusted_break_even !== undefined ? Number(pos.adjusted_break_even) : undefined
              };
            }));

            // If unauthenticated guest has customized their portfolio locally, preserve their local positions and re-price them
            const isGuestCust = (!user || isDemoMode) && checkIsGuestCustomized();
            const storedGuestPortfolio = isGuestCust && typeof window !== 'undefined'
              ? localStorage.getItem(GUEST_PORTFOLIO_KEY)
              : null;
            let activePortfolioToSet = mappedPortfolio;

            if (isGuestCust && storedGuestPortfolio) {
              try {
                const parsed = JSON.parse(storedGuestPortfolio);
                if (Array.isArray(parsed)) {
                  activePortfolioToSet = parsed.map((item: PortfolioItem) => {
                    const clean = item.symbol.replace('.IS', '').trim().toUpperCase();
                    const matched = loadedAssets.find((a: AssetData) => a.symbol.replace('.IS', '').toUpperCase() === clean);
                    const currPrice = matched ? matched.price : (item.currentPrice || item.entryPrice);
                    const totalCost = item.shares * item.entryPrice;
                    const currentValue = item.shares * currPrice;
                    const pnlAmount = currentValue - totalCost;
                    const pnlPercent = totalCost > 0 ? (pnlAmount / totalCost) * 100 : 0;
                    return {
                      ...item,
                      currentPrice: currPrice,
                      currentValue: Number(currentValue.toFixed(2)),
                      pnlAmount: Number(pnlAmount.toFixed(2)),
                      pnlPercent: Number(pnlPercent.toFixed(2)),
                    };
                  });
                }
              } catch (e) {
                activePortfolioToSet = mappedPortfolio;
              }
            }

            setPortfolio(activePortfolioToSet);
            const activeDivMap = new Map<string, any>();
            (divSummaryData || []).forEach((d: any) => {
              const sym = (d.symbol || '').replace('.IS', '').trim().toUpperCase();
              if (sym) {
                activeDivMap.set(sym, d);
                activeDivMap.set(`${sym}.IS`, d);
              }
            });
            setDividends(prev => deriveDividendsFromPortfolio(activePortfolioToSet, prev, activeDivMap.size > 0 ? activeDivMap : dividendSummaryMap));

            // Cache in market_pulse_cached_portfolio
            if (typeof window !== 'undefined' && !user) {
              try {
                localStorage.setItem('market_pulse_cached_portfolio', JSON.stringify(activePortfolioToSet));
                if (isGuestCust) {
                  localStorage.setItem(GUEST_PORTFOLIO_KEY, JSON.stringify(activePortfolioToSet));
                }
              } catch (e) {}
            }
          } else {
            // No positions found in database
            const isGuestCust = (!user || isDemoMode) && checkIsGuestCustomized();
            const storedGuestPortfolio = isGuestCust && typeof window !== 'undefined'
              ? localStorage.getItem(GUEST_PORTFOLIO_KEY)
              : null;
            if (isGuestCust && storedGuestPortfolio) {
              try {
                const parsed = JSON.parse(storedGuestPortfolio);
                setPortfolio(Array.isArray(parsed) ? parsed : []);
              } catch (e) {
                setPortfolio([]);
              }
            } else {
              setPortfolio([]);
              setDividends([]);
            }
          }
        }

        // 7. Check autonomous trade pipeline health
        try {
          const healthRes = await fetch('/api/signals/health');
          if (healthRes.ok) {
            const healthJson = await healthRes.json();
            setPipelineHealth(healthJson);
          }
        } catch (hErr) {
          console.warn('Pipeline health fetch skipped:', hErr);
        }

        const nowStr = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
        setLastRefreshedAt(nowStr);

      } catch (err) {
        console.warn('Network or Supabase query exception, using enriched fallback offline data:', err);
        if (assets.length === 0) {
          generateFallbackAssets();
        }
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    };

    const fetchPipelineHealth = async () => {
      try {
        const res = await fetch('/api/signals/health');
        if (res.ok) {
          const data = await res.json();
          setPipelineHealth(data);
        }
      } catch (e) {
        console.warn('Pipeline health polling failed:', e);
      }
    };

    const handleRunPipelineSelfHeal = async () => {
      try {
        setIsHealingPipeline(true);
        setSyncFeedback({
          type: 'info',
          message: language === 'tr'
            ? '🤖 Otonom sistem teşhisi ve kendi kendini onarma başlatıldı... Algoritmik tarayıcı çalıştırılıyor.'
            : '🤖 Autonomous diagnosis & self-healing triggered... Algorithmic screener is running.'
        });

        const res = await fetch('/api/signals/health', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'diagnose_and_heal' })
        });

        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
          setSyncFeedback({
            type: 'success',
            message: language === 'tr'
              ? (data.message || 'Sistem başarıyla teşhis edildi ve tarama süreci başlatıldı.')
              : 'System diagnosed and scan process initiated successfully.'
          });
          await loadData(true);
          await fetchPipelineHealth();
        } else {
          setSyncFeedback({
            type: 'error',
            message: (data.error || 'Self-healing trigger encountered an issue.')
          });
        }
      } catch (e: any) {
        setSyncFeedback({
          type: 'error',
          message: `Heal failed: ${e.message || e}`
        });
      } finally {
        setIsHealingPipeline(false);
      }
    };

    function generateFallbackAssets() {
      const topSymbols = [
        { s: 'SPY', n: 'SPDR S&P 500 ETF', m: 'US', p: 735.29, c: 0.82, r: 62.4, e: 'Above 200 EMA', v: 1.15 },
        { s: 'QQQ', n: 'Invesco QQQ Trust', m: 'US', p: 612.40, c: 1.25, r: 68.5, e: 'Above 200 EMA', v: 1.30 },
        { s: 'VOO', n: 'Vanguard S&P 500 ETF', m: 'US', p: 678.38, c: 0.28, r: 50.5, e: 'Above 200 EMA', v: 1.05 },
        { s: 'SCHD', n: 'Schwab US Dividend ETF', m: 'US', p: 83.10, c: 0.35, r: 55.0, e: 'Above 200 EMA', v: 1.05 },
        { s: 'JEPI', n: 'JPMorgan Equity Premium ETF', m: 'US', p: 57.16, c: 0.51, r: 67.1, e: 'Above 200 EMA', v: 1.20 },
        { s: 'O', n: 'Realty Income Corp (REIT)', m: 'US', p: 55.55, c: 0.69, r: 52.3, e: 'Above 200 EMA', v: 1.10 },
        { s: 'VICI', n: 'VICI Properties Inc (REIT)', m: 'US', p: 32.46, c: 2.27, r: 48.9, e: 'Above 200 EMA', v: 1.35 },
        { s: 'PLD', n: 'Prologis Inc (REIT)', m: 'US', p: 126.94, c: -2.70, r: 35.9, e: 'Near 50 EMA', v: 0.95 },
        { s: 'KO', n: 'The Coca-Cola Co', m: 'US', p: 68.50, c: 0.24, r: 61.1, e: 'Above 200 EMA', v: 1.00 },
        { s: 'NVDA', n: 'NVIDIA Corp', m: 'US', p: 186.64, c: 2.10, r: 64.2, e: 'Above 200 EMA', v: 1.85 },
        { s: 'AAPL', n: 'Apple Inc.', m: 'US', p: 342.37, c: 0.45, r: 56.1, e: 'Above 200 EMA', v: 0.95 },
        { s: 'THYAO', n: 'Türk Hava Yolları', m: 'BIST', p: 299.25, c: 2.45, r: 58.2, e: 'Above 200 EMA', v: 2.10 },
        { s: 'TUPRS', n: 'Tüpraş', m: 'BIST', p: 337.50, c: -1.15, r: 42.1, e: 'Near 50 EMA', v: 0.82 },
        { s: 'ASELS', n: 'Aselsan', m: 'BIST', p: 64.80, c: 3.10, r: 66.4, e: 'Above 200 EMA', v: 2.40 },
        { s: 'BIMAS', n: 'BİM Mağazalar', m: 'BIST', p: 371.75, c: 0.90, r: 53.0, e: 'Above 200 EMA', v: 1.10 },
        { s: 'ISMEN', n: 'İş Yatırım Menkul', m: 'BIST', p: 27.36, c: 1.65, r: 55.4, e: 'Above 200 EMA', v: 1.25 },
        { s: 'TURSG', n: 'Türkiye Sigorta', m: 'BIST', p: 3.35, c: 2.20, r: 61.0, e: 'Above 200 EMA', v: 1.50 },
        { s: 'KCHOL', n: 'Koç Holding', m: 'BIST', p: 206.10, c: 0.50, r: 49.5, e: 'Near 50 EMA', v: 0.90 },
        { s: 'EREGL', n: 'Erdemir', m: 'BIST', p: 31.06, c: -0.80, r: 38.2, e: 'Below 200 EMA', v: 0.75 },
        { s: 'FROTO', n: 'Ford Otosan', m: 'BIST', p: 1045.00, c: 1.80, r: 59.8, e: 'Above 200 EMA', v: 1.40 },
        { s: 'SISE', n: 'Şişecam', m: 'BIST', p: 44.30, c: 0.10, r: 41.2, e: 'Below 200 EMA', v: 0.70 },
        { s: 'AKBNK', n: 'Akbank', m: 'BIST', p: 68.65, c: 1.15, r: 57.1, e: 'Above 200 EMA', v: 1.30 },
        { s: 'GARAN', n: 'Garanti BBVA', m: 'BIST', p: 144.30, c: 1.40, r: 60.5, e: 'Above 200 EMA', v: 1.45 },
        { s: 'ZBJ', n: 'Ziraat Portföy Başak Para Piyasası', m: 'TEFAS', p: 5.6070, c: 0.30, r: 60.0, e: 'Above 200 EMA', v: 1.00 },
        { s: 'PPZ', n: 'Azimut Portföy Para Piyasası', m: 'TEFAS', p: 7.0998, c: 0.15, r: 60.0, e: 'Above 200 EMA', v: 1.00 },
        { s: 'MAC', n: 'Marmara Capital Hisse Fonu', m: 'TEFAS', p: 0.6418, c: 0.65, r: 56.0, e: 'Above 200 EMA', v: 1.00 },
        { s: 'TTE', n: 'İş Portföy BIST Teknoloji Fonu', m: 'TEFAS', p: 1.0077, c: 0.85, r: 58.0, e: 'Above 200 EMA', v: 1.00 },
        { s: 'AFT', n: 'Ak Portföy Yeni Teknolojiler', m: 'TEFAS', p: 0.8799, c: 1.10, r: 62.0, e: 'Above 200 EMA', v: 1.00 }
      ];

      setAssets(topSymbols.map((item, idx) => ({
        id: String(idx + 1),
        symbol: item.s,
        name: item.n,
        market: item.m as any,
        price: item.p,
        changePercent: item.c,
        rsi: item.r,
        emaStatus: item.e as any,
        volumeRatio: item.v
      })));
    }

  useEffect(() => {
    // 0. Immediate offline cache hydration for instant loading on mobile networks
    if (typeof window !== 'undefined') {
      setIsOffline(!navigator.onLine);

      try {
        const cachedAssets = localStorage.getItem('market_pulse_cached_assets');
        if (cachedAssets) {
          const parsed = JSON.parse(cachedAssets);
          // Invalidate legacy cached dummy values (e.g. EREGL at 52.40 or TURSG at 6.72)
          const isStale = Array.isArray(parsed) && parsed.some(
            p => (p.symbol === 'EREGL' && p.price > 45) || (p.symbol === 'TURSG' && p.price > 5) || (p.symbol === 'AAPL' && p.price < 300)
          );
          if (isStale) {
            localStorage.removeItem('market_pulse_cached_assets');
          } else if (Array.isArray(parsed) && parsed.length > 0) {
            setAssets(parsed);
            setIsLoading(false);
          }
        }

        const cachedSignals = localStorage.getItem('market_pulse_cached_signals');
        if (cachedSignals) {
          const freshSignals = parseFreshCachedSignals<TradeSignal>(cachedSignals);
          if (freshSignals && freshSignals.length > 0) {
            setSignals(freshSignals);
          } else {
            localStorage.removeItem('market_pulse_cached_signals');
          }
        }

        const cachedPortfolio = localStorage.getItem('market_pulse_cached_portfolio');
        if (cachedPortfolio) {
          const parsed = JSON.parse(cachedPortfolio);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setPortfolio(parsed);
          }
        }

        const cachedOrders = localStorage.getItem('market_pulse_cached_orders');
        if (cachedOrders) {
          const parsed = JSON.parse(cachedOrders);
          if (Array.isArray(parsed) && parsed.length > 0) setExecutedOrders(parsed);
        }

        const cachedRealized = localStorage.getItem('market_pulse_cached_realized');
        if (cachedRealized) {
          const parsed = JSON.parse(cachedRealized);
          if (Array.isArray(parsed) && parsed.length > 0) setRealizedTrades(parsed);
        }

        const cachedTransfers = localStorage.getItem('marketpulse_cached_transfers');
        if (cachedTransfers) {
          const parsed = JSON.parse(cachedTransfers);
          if (Array.isArray(parsed) && parsed.length > 0) setTransfers(sanitizeTransfers(parsed));
        }

        const cachedRegimes = localStorage.getItem('market_pulse_cached_regimes');
        if (cachedRegimes) {
          const parsed = JSON.parse(cachedRegimes);
          if (parsed.us) setUsRegime(parsed.us);
          if (parsed.bist) setBistRegime(parsed.bist);
        }
      } catch (e) {
        console.warn('Failed to hydrate offline cache:', e);
      }
    }

      // Restore saved date filter
      try {
        const savedPreset = localStorage.getItem('market_pulse_date_preset') as any;
        if (savedPreset) {
          const sDate = localStorage.getItem('market_pulse_date_start');
          const eDate = localStorage.getItem('market_pulse_date_end');
          setDateFilter(getDateRangeFromPreset(savedPreset, sDate, eDate));
        }
      } catch (e) {
        // Ignore
      }

    loadData();

    // Auto-refresh when user switches back to tab or unlocks phone
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        loadData(true);
      }
    };

    // Auto-reconnect when switching from Wi-Fi to cellular or recovering signal
    const handleOnline = () => {
      setIsOffline(false);
      setSyncFeedback({
        message: language === 'tr' ? '🌐 İnternet bağlantısı sağlandı. Canlı veriler güncelleniyor...' : '🌐 Network reconnected. Updating live market data...',
        type: 'info'
      });
      loadData(true);
      // Queue draining is handled by the single reconnect effect (isOffline -> false)
    };

    const handleOffline = () => {
      setIsOffline(true);
      setSyncFeedback({
        message: language === 'tr' ? '⚠️ Mobil internet kesildi. Çevrimdışı veriler gösteriliyor.' : '⚠️ Mobile network disconnected. Displaying cached data.',
        type: 'error'
      });
    };

    // Auto-sync polling every 45s while user is viewing the app
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadData(true);
      }
    }, 45000);

    window.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(interval);
    };
  }, [user?.id, isDemoMode]);

  const {
    status: portfolioMutationStatus,
    activeAction: portfolioActiveAction,
    failedActions: portfolioFailedActions,
    offlineQueueCount: portfolioOfflineQueueCount,
    executeMutation: executePortfolioMutation,
    retryAction: retryPortfolioMutation,
    discardAction: discardPortfolioMutation,
    discardAllFailedActions: discardAllPortfolioFailedActions,
    drainQueue: drainPortfolioMutationQueue,
  } = usePortfolioMutation({
    onReconciliationSuccess: async (_result, mutation) => {
      // Server confirmed: drop the local provisional entry, then pull server truth
      // immediately from portfolio_transfers so spendable cash updates without waiting
      // for the full market-data reload in loadData(false).
      if (mutation?.type === 'DEPOSIT') {
        removePendingDeposit(mutation.clientOrderId);
      } else if (mutation?.type === 'WITHDRAW') {
        removePendingWithdrawal(mutation.clientOrderId);
      } else if (mutation?.type === 'BUY') {
        removePendingBuy(mutation.clientOrderId);
      } else if (mutation?.type === 'SELL') {
        removePendingSell(mutation.clientOrderId);
      } else if (mutation?.type === 'DELETE_POSITION') {
        removePendingDelete(mutation.clientOrderId);
      }
      const effectiveUserId = user?.id || ADMIN_USER_ID;
      try {
        const { data: transData } = await supabase
          .from('portfolio_transfers')
          .select('*')
          .eq('user_id', effectiveUserId)
          .order('transfer_date', { ascending: false });
        if (transData) {
          const freshTrans = sanitizeTransfers(
            transData.map((t: any) => ({
              id: t.id,
              transferType: t.transfer_type,
              amount: Number(t.amount),
              currency: t.currency || 'TRY',
              transferDate: t.transfer_date,
              fxRate: t.fx_rate != null ? Number(t.fx_rate) : undefined,
              notes: t.notes,
            }))
          );
          setTransfers(freshTrans);
          try {
            localStorage.setItem('marketpulse_cached_transfers', JSON.stringify(freshTrans));
          } catch {}
          const dynamicLedger = calculateLedgerCash(executedOrders, freshTrans, usdTryRate);
          setCashBalance(dynamicLedger.availableCashTRY);
          setCashBalanceUSD(dynamicLedger.availableCashUSD);
        }
      } catch (err) {
        console.warn('Fast ledger refresh after reconciliation failed:', err);
      }
      await loadData(false);
    },
    getAuthToken: async () => {
      if (session?.access_token) return session.access_token;
      try {
        const { data } = await supabase.auth.getSession();
        return data.session?.access_token || null;
      } catch {
        return null;
      }
    },
    isOffline,
  });

  const { pendingDeposits } = usePendingDeposits(
    !isDemoMode ? user?.id : null,
    portfolioFailedActions.map((a) => a.clientOrderId)
  );
  const { pendingWithdrawals } = usePendingWithdrawals(!isDemoMode ? user?.id : null);
  const { pendingBuys } = usePendingBuys(
    !isDemoMode ? user?.id : null,
    portfolioActiveAction?.clientOrderId
  );
  const { pendingSells } = usePendingSells(!isDemoMode ? user?.id : null);
  const { pendingDeletes } = usePendingDeletes(!isDemoMode ? user?.id : null);

  // Automatic retry scheduler for due offline mutations while online
  useEffect(() => {
    if (portfolioOfflineQueueCount === 0 || isOffline) return;
    const timer = setInterval(() => {
      drainOfflineQueue();
    }, 60_000);
    return () => clearInterval(timer);
  }, [portfolioOfflineQueueCount, isOffline, session?.access_token]);

  // Single canonical drain trigger: connectivity restored (or queue changed) while online.
  // drainQueue is single-flight in the core, so overlapping triggers are safe.
  useEffect(() => {
    const browserOnline = typeof navigator === 'undefined' || navigator.onLine;
    if (!isOffline && browserOnline && portfolioOfflineQueueCount > 0) {
      drainPortfolioMutationQueue();
    }
  }, [isOffline, portfolioOfflineQueueCount, drainPortfolioMutationQueue]);

  // Auto-dismiss feedback: the timer is tied to the current message, so a stale
  // timer can never clear a newer one (cleanup runs whenever syncFeedback changes).
  useEffect(() => {
    if (!syncFeedback) return;
    const timer = setTimeout(() => setSyncFeedback(null), 5000);
    return () => clearTimeout(timer);
  }, [syncFeedback]);

  const handleTriggerSync = async (triggerCloudCrawl: boolean = false) => {
    try {
      setIsRefreshing(true);
      setSyncFeedback({
        message: triggerCloudCrawl
          ? (language === 'tr' ? '⚡ Canlı fiyatlar çekiliyor & piyasa taranıyor...' : '⚡ Fetching real-time quotes & crawling market...')
          : (language === 'tr' ? '🔄 BIST & US anlık fiyatları senkronize ediliyor...' : '🔄 Pulling live market quotes from exchange...'),
        type: 'info'
      });

      // 1. Trigger fast targeted quote sync on /api/sync (portfolio holdings & active signals)
      let syncFailedMsg: string | null = null;
      let syncSuccessMsg: string | null = null;
      try {
        const { data: { session: activeSession } } = await supabase.auth.getSession();
        const portfolioSymbols = portfolio.map(p => p.symbol.replace('.IS', '').trim().toUpperCase());
        const fetchSyncOnce = () =>
          fetch('/api/sync', {
            method: 'POST',
            cache: 'no-store',
            headers: {
              'Content-Type': 'application/json',
              ...(activeSession?.access_token ? { 'Authorization': `Bearer ${activeSession.access_token}` } : {})
            },
            body: JSON.stringify({
              action: triggerCloudCrawl ? 'cloud_crawl' : 'sync_live',
              symbols: portfolioSymbols
            })
          });

        let res: Response;
        try {
          res = await fetchSyncOnce();
        } catch {
          // Retry once after brief pause for transient mobile network drops
          await new Promise((r) => setTimeout(r, 1500));
          res = await fetchSyncOnce();
        }
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json.success === false) {
          syncFailedMsg = json.error || json.warning || `Sync HTTP ${res.status}`;
          console.warn('Sync API returned error:', syncFailedMsg);
        } else if (json.message) {
          syncSuccessMsg = language === 'tr' ? '✅ Canlı veriler başarıyla senkronize edildi' : json.message;
        }
      } catch (e) {
        console.warn('Sync API request warning:', e);
        const rawMsg = e instanceof Error ? e.message : String(e);
        const isNetErr = /failed to fetch|network|load failed/i.test(rawMsg);
        syncFailedMsg = isNetErr
          ? (language === 'tr' ? 'Bağlantı kesildi — tekrar yenileyin' : 'Connection dropped — tap refresh to retry')
          : rawMsg;
      }

      // 2. Reload fresh data & recalculate portfolio from Supabase
      await loadData(true);
      if (syncFailedMsg) {
        setSyncFeedback({
          message: language === 'tr' ? `⚠️ Senkronizasyon uyarısı: ${syncFailedMsg}` : `⚠️ Sync warning: ${syncFailedMsg}`,
          type: 'error'
        });
      } else {
        const nowStr = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
        setLastRefreshedAt(nowStr);
        setSyncFeedback({
          message: syncSuccessMsg || (language === 'tr' ? '✅ Canlı veriler başarıyla senkronize edildi' : '✅ Market data synchronized successfully'),
          type: 'success'
        });
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setSyncFeedback({
        message: language === 'tr' ? `⚠️ Yenileme başarısız: ${errMsg}` : `⚠️ Refresh failed: ${errMsg}`,
        type: 'error'
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleResetToModelPortfolio = async () => {
    if (typeof window !== 'undefined') {
      const confirmed = window.confirm(
        language === 'tr'
          ? 'Özel portföyünüz ve emirleriniz bu cihazdan temizlenip varsayılan Model Portföy yüklenecektir. Emin misiniz?'
          : 'Your custom positions and orders on this device will be cleared and the default Model Portfolio loaded. Are you sure?'
      );
      if (!confirmed) return;
      try {
        localStorage.removeItem(GUEST_CUSTOMIZED_KEY);
        localStorage.removeItem(GUEST_PORTFOLIO_KEY);
        localStorage.removeItem(GUEST_ORDERS_KEY);
        localStorage.removeItem(GUEST_TRANSFERS_KEY);
        localStorage.removeItem(GUEST_REALIZED_KEY);
        localStorage.removeItem('market_pulse_cached_portfolio');
        localStorage.removeItem('market_pulse_cached_orders');
        localStorage.removeItem('marketpulse_cached_transfers');
        localStorage.removeItem('market_pulse_cached_realized');
      } catch (e) {}
      await loadData(false);
    }
  };

  const handleRemoveHolding = async (positionId: string, symbol: string) => {
    const cleanSymUpper = symbol.replace('.IS', '').trim().toUpperCase();
    const isTr = language === 'tr';

    // Server-backed DELETE_POSITION: never remove confirmed holdings, orders, or transfers optimistically.
    // Persist a local PENDING_SERVER_CONFIRMATION entry keyed by clientOrderId; confirmed holdings update
    // only after the server confirms deletion (while preserving historical orders & transfers).
    if (!isDemoMode && user) {
      const trimmedPositionId = typeof positionId === 'string' ? positionId.trim() : '';
      if (!trimmedPositionId) {
        setSyncFeedback({
          message: isTr
            ? `${cleanSymUpper} silinemedi: pozisyon kimliği (positionId) bulunamadı.`
            : `Cannot delete ${cleanSymUpper}: explicit positionId is required.`,
          type: 'error',
        });
        return;
      }

      const targetPos = portfolio.find((item) => item.id === trimmedPositionId);

      if (isPositionPendingDelete(user.id, trimmedPositionId)) {
        setSyncFeedback({
          message: isTr
            ? `${cleanSymUpper} için zaten sunucu onayı bekleyen bir silme isteği var.`
            : `${cleanSymUpper} already has a deletion awaiting server confirmation.`,
          type: 'info',
        });
        return;
      }

      const activeReservedSellShares = getPendingSellSharesForPosition(user.id, trimmedPositionId, {
        symbol: cleanSymUpper,
      });
      if (activeReservedSellShares > 0) {
        setSyncFeedback({
          message: isTr
            ? `${cleanSymUpper} silinemez: ${activeReservedSellShares} adet bekleyen satış emri önce eşitlenmeli veya iptal edilmelidir.`
            : `Cannot delete ${cleanSymUpper}: ${activeReservedSellShares} share(s) reserved by pending sell order(s). Wait for settlement or discard pending sells first.`,
          type: 'error',
        });
        return;
      }

      const clientOrderId = generateClientOrderId();
      addPendingDelete({
        clientOrderId,
        userId: user.id,
        target: {
          positionId: trimmedPositionId,
          symbol: cleanSymUpper,
          name: targetPos?.name || cleanSymUpper,
          market: targetPos?.market || 'BIST',
          shares: targetPos?.shares || 0,
        },
      });

      const result = await executePortfolioMutation({
        type: 'DELETE_POSITION',
        clientOrderId,
        body: {
          positionId: trimmedPositionId,
          symbol: cleanSymUpper,
        },
        optimisticRollback: () => removePendingDelete(clientOrderId),
      });

      if (result.status === 'FAILED') {
        const reason = result.error || (isTr ? 'bilinmeyen neden' : 'unknown reason');
        setSyncFeedback({
          message: isTr
            ? `${cleanSymUpper} silme işlemi reddedildi: ${reason}`
            : `Delete ${cleanSymUpper} failed: ${reason}`,
          type: 'error',
        });
      } else if (result.status === 'OFFLINE' || result.status === 'RETRYABLE') {
        setSyncFeedback({
          message: isTr
            ? `${cleanSymUpper} silme isteği çevrimdışı kuyruğa alındı. Sunucu onaylayınca kaldırılacak.`
            : `Delete ${cleanSymUpper} queued offline. Position stays visible until server confirms.`,
          type: 'info',
        });
      } else if (result.success) {
        setSyncFeedback({
          message: isTr
            ? `${cleanSymUpper} portföyden kaldırıldı (emir ve transfer geçmişi korundu).`
            : `${cleanSymUpper} removed from portfolio (order and transfer history preserved).`,
          type: 'success',
        });
      }
      return;
    }

    // Guest / Demo mode: local-only removal (preserve historical orders/transfers)
    setPortfolio(prev => {
      const updated = prev.filter(item =>
        positionId
          ? item.id !== positionId
          : item.symbol.replace('.IS', '').trim().toUpperCase() !== cleanSymUpper
      );
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(GUEST_PORTFOLIO_KEY, JSON.stringify(updated));
          localStorage.setItem('market_pulse_cached_portfolio', JSON.stringify(updated));
          markGuestCustomized();
        } catch (e) {
          console.warn('Could not update guest portfolio on remove:', e);
        }
      }
      return updated;
    });
    setDividends(prev => prev.filter(item => item.symbol.replace('.IS', '').trim().toUpperCase() !== cleanSymUpper));
  };

  const handleAddTransfer = async (newTransfer: CapitalTransfer) => {
    // Server-backed DEPOSIT: never touch the confirmed ledger / spendable cash optimistically.
    // Persist a local PENDING_SERVER_CONFIRMATION entry keyed by clientOrderId; it becomes
    // spendable only after the server confirms (then loadData brings the real transfer in).
    if (!isDemoMode && user && newTransfer.transferType === 'DEPOSIT') {
      const isTr = language === 'tr';
      const clientOrderId = generateClientOrderId();
      const body = {
        transferType: newTransfer.transferType,
        amount: newTransfer.amount,
        currency: newTransfer.currency || 'TRY',
        transferDate: newTransfer.transferDate,
        fxRate: newTransfer.fxRate,
        notes: newTransfer.notes,
      };
      addPendingDeposit({
        clientOrderId,
        userId: user.id,
        transfer: { ...body, transferType: 'DEPOSIT' },
      });

      const result = await executePortfolioMutation({
        type: 'DEPOSIT',
        clientOrderId,
        body,
      });

      if (result.status === 'FAILED') {
        const reason = result.error || (isTr ? 'bilinmeyen neden' : 'unknown reason');
        setSyncFeedback({
          message: isTr
            ? `Sunucu bu yatırımı reddetti (${reason}). İşlem kullanılabilir nakde dahil edilmedi; inceleyin veya silin.`
            : `Rejected by server (${reason}). Not counted as available cash — review or discard.`,
          type: 'error',
        });
      } else if (result.status === 'OFFLINE' || result.status === 'RETRYABLE') {
        setSyncFeedback({
          message: isTr
            ? 'Yatırım yerel olarak kaydedildi; sunucu onaylayana kadar işlem için kullanılamaz.'
            : 'Deposit saved locally — not available for trading until the server confirms it.',
          type: 'info',
        });
      } else if (result.success) {
        setSyncFeedback({
          message: isTr ? 'Yatırım sunucu tarafından onaylandı.' : 'Deposit confirmed by server.',
          type: 'success',
        });
      }
      return;
    }

    // Server-backed WITHDRAWAL: reserve cash locally while waiting for confirmation;
    // never deduct confirmed spendable cash or ledger optimistically.
    if (!isDemoMode && user && newTransfer.transferType === 'WITHDRAWAL') {
      const isTr = language === 'tr';
      const targetCurr = (newTransfer.currency || 'TRY').toUpperCase() === 'USD' ? 'USD' : 'TRY';
      const confirmedCashForCurrency = targetCurr === 'USD' ? cashBalanceUSD : cashBalance;
      const reservation = canReserveWithdrawal(
        user.id,
        targetCurr,
        newTransfer.amount,
        confirmedCashForCurrency
      );
      if (!reservation.allowed) {
        const sym = targetCurr === 'USD' ? '$' : '₺';
        setSyncFeedback({
          message: isTr
            ? `Çekim reddedildi: bekleyen çekim rezervi (${sym}${reservation.pendingWithdrawalAmount.toFixed(2)}) sonrası kullanılabilir bakiye ${sym}${reservation.availableCash.toFixed(2)}.`
            : `Withdrawal blocked: only ${sym}${reservation.availableCash.toFixed(2)} ${targetCurr} available (${sym}${reservation.pendingWithdrawalAmount.toFixed(2)} reserved pending confirmation).`,
          type: 'error',
        });
        return;
      }

      const clientOrderId = generateClientOrderId();
      const body = {
        transferType: 'WITHDRAWAL' as const,
        amount: newTransfer.amount,
        currency: targetCurr,
        transferDate: newTransfer.transferDate,
        fxRate: newTransfer.fxRate,
        notes: newTransfer.notes,
      };
      addPendingWithdrawal({
        clientOrderId,
        userId: user.id,
        transfer: body,
      });

      const result = await executePortfolioMutation({
        type: 'WITHDRAW',
        clientOrderId,
        body,
        optimisticRollback: () => removePendingWithdrawal(clientOrderId),
      });

      if (result.status === 'FAILED') {
        const reason = result.error || (isTr ? 'bilinmeyen neden' : 'unknown reason');
        setSyncFeedback({
          message: isTr
            ? `Sunucu çekimi reddetti (${reason}). Çekim rezervasyonu geri alındı.`
            : `Withdrawal rejected by server (${reason}). Reservation rolled back.`,
          type: 'error',
        });
      } else if (result.status === 'OFFLINE' || result.status === 'RETRYABLE') {
        setSyncFeedback({
          message: isTr
            ? 'Çekim yerel olarak kuyruğa alındı; sunucu onaylayana kadar onaylı bakiye değişmez.'
            : 'Withdrawal queued locally — confirmed balance updates after server confirmation.',
          type: 'info',
        });
      } else if (result.success) {
        setSyncFeedback({
          message: isTr ? 'Çekim sunucu tarafından onaylandı.' : 'Withdrawal confirmed by server.',
          type: 'success',
        });
      }
      return;
    }

    const prevTransfers = [...transfers];
    const updatedTrans = [newTransfer, ...transfers];
    setTransfers(updatedTrans);
    const updatedCash = calculateLedgerCash(executedOrders, updatedTrans, usdTryRate);
    setCashBalance(updatedCash.availableCashTRY);
    setCashBalanceUSD(updatedCash.availableCashUSD);

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(GUEST_TRANSFERS_KEY, JSON.stringify(updatedTrans));
        localStorage.setItem('marketpulse_cached_transfers', JSON.stringify(updatedTrans));
        if (!user || isDemoMode) {
          markGuestCustomized();
        }
      } catch (e) {}
    }

    if (!isDemoMode && user) {
      const result = await executePortfolioMutation({
        type: newTransfer.transferType === 'WITHDRAWAL' ? 'WITHDRAW' : 'DEPOSIT',
        body: {
          transferType: newTransfer.transferType,
          amount: newTransfer.amount,
          currency: newTransfer.currency || 'TRY',
          transferDate: newTransfer.transferDate,
          notes: newTransfer.notes,
        },
        optimisticRollback: () => {
          setTransfers(prevTransfers);
          const revertedCash = calculateLedgerCash(executedOrders, prevTransfers, usdTryRate);
          setCashBalance(revertedCash.availableCashTRY);
          setCashBalanceUSD(revertedCash.availableCashUSD);
          if (typeof window !== 'undefined') {
            try {
              localStorage.setItem(GUEST_TRANSFERS_KEY, JSON.stringify(prevTransfers));
              localStorage.setItem('marketpulse_cached_transfers', JSON.stringify(prevTransfers));
            } catch (e) {}
          }
        },
      });

      const isTr = language === 'tr';
      if (result.status === 'FAILED') {
        const reason = result.error || (isTr ? 'bilinmeyen neden' : 'unknown reason');
        const isWithdraw = newTransfer.transferType === 'WITHDRAWAL';
        setSyncFeedback({
          message: isWithdraw
            ? (isTr ? `Çekim reddedildi ve geri alındı (${reason}).` : `Withdrawal rejected and reverted (${reason}).`)
            : (isTr
                ? `Geçici — sunucu bu yatırımı reddetti (${reason}). İnceleyin veya silin.`
                : `Provisional — server rejected this deposit (${reason}). Review or discard.`),
          type: 'error',
        });
      } else if (result.status === 'OFFLINE') {
        setSyncFeedback({
          message: isTr ? 'Çevrimdışı kaydedildi; bağlantı gelince eşitlenecek.' : 'Saved offline; will sync on reconnect.',
          type: 'info',
        });
      } else if (result.status === 'RETRYABLE') {
        setSyncFeedback({
          message: isTr ? 'Sunucuya ulaşılamadı; otomatik yeniden denenecek.' : 'Server unreachable; will retry automatically.',
          type: 'info',
        });
      } else if (result.success) {
        setSyncFeedback({
          message: isTr ? 'Nakit işlemi kaydedildi.' : 'Cash transfer recorded.',
          type: 'success',
        });
      }
    }
  };

  const COMMON_BIST_ALIASES: Record<string, { symbol: string; name: string }> = {
    ASELSAN: { symbol: 'ASELS', name: 'ASELSAN ELEKTRONİK SANAYİ VE TİCARET A.Ş.' },
    TEKFEN: { symbol: 'TKFEN', name: 'TEKFEN HOLDİNG A.Ş.' },
    'TEKFEN HOLDING': { symbol: 'TKFEN', name: 'TEKFEN HOLDİNG A.Ş.' },
    'TEKFEN HOLDİNG': { symbol: 'TKFEN', name: 'TEKFEN HOLDİNG A.Ş.' },
    GARANTI: { symbol: 'GARAN', name: 'TÜRKİYE GARANTİ BANKASI A.Ş.' },
    'GARANTI BANKASI': { symbol: 'GARAN', name: 'TÜRKİYE GARANTİ BANKASI A.Ş.' },
    ISBANK: { symbol: 'ISCTR', name: 'TÜRKİYE İŞ BANKASI A.Ş. (C)' },
    'IS BANKASI': { symbol: 'ISCTR', name: 'TÜRKİYE İŞ BANKASI A.Ş. (C)' },
    AKBANK: { symbol: 'AKBNK', name: 'AKBANK T.A.Ş.' },
    YAPİKREDİ: { symbol: 'YKBNK', name: 'YAPI VE KREDİ BANKASI A.Ş.' },
    'YAPI KREDI': { symbol: 'YKBNK', name: 'YAPI VE KREDİ BANKASI A.Ş.' },
    KOC: { symbol: 'KCHOL', name: 'KOÇ HOLDİNG A.Ş.' },
    'KOC HOLDING': { symbol: 'KCHOL', name: 'KOÇ HOLDİNG A.Ş.' },
    SABANCI: { symbol: 'SAHOL', name: 'HACI ÖMER SABANCI HOLDİNG A.Ş.' },
    'SABANCI HOLDING': { symbol: 'SAHOL', name: 'HACI ÖMER SABANCI HOLDİNG A.Ş.' },
    THY: { symbol: 'THYAO', name: 'TÜRK HAVA YOLLARI A.O.' },
    'TURK HAVA YOLLARI': { symbol: 'THYAO', name: 'TÜRK HAVA YOLLARI A.O.' },
    TUPRAS: { symbol: 'TUPRS', name: 'TÜPRAŞ TÜRKİYE PETROL RAFİNERİLERİ A.Ş.' },
    BIM: { symbol: 'BIMAS', name: 'BİM BİRLEŞİK MAĞAZALAR A.Ş.' },
    BIMAS: { symbol: 'BIMAS', name: 'BİM BİRLEŞİK MAĞAZALAR A.Ş.' },
    ENKA: { symbol: 'ENKAI', name: 'ENKA İNŞAAT VE SANAYİ A.Ş.' },
    SISICAM: { symbol: 'SISE', name: 'TÜRKİYE ŞİŞE VE CAM FABRİKALARI A.Ş.' },
    EREGLI: { symbol: 'EREGL', name: 'EREĞLİ DEMİR VE ÇELİK FABRİKALARI T.A.Ş.' },
    PETKIM: { symbol: 'PETKM', name: 'PETKİM PETROKİMYA HOLDİNG A.Ş.' },
    TURKCELL: { symbol: 'TCELL', name: 'TURKCELL İLETİŞİM HİZMETLERİ A.Ş.' },
    TURKTELEKOM: { symbol: 'TTKOM', name: 'TÜRK TELEKOMÜNİKASYON A.Ş.' },
    'TURK TELEKOM': { symbol: 'TTKOM', name: 'TÜRK TELEKOMÜNİKASYON A.Ş.' },
  };

  const drainOfflineQueue = async () => {
    await drainPortfolioMutationQueue();
  };

  const handleRetryFailedMutation = (mutation: { clientOrderId: string }) => {
    const failedTarget = portfolioFailedActions.find(
      (a) => a.clientOrderId === mutation.clientOrderId
    );
    if (failedTarget?.type === 'SELL' && !isDemoMode && user) {
      const body = (failedTarget.body || {}) as Record<string, unknown>;
      const sellSym = String(body.symbol || '').replace('.IS', '').trim().toUpperCase();
      const bodyPosId = typeof body.positionId === 'string' ? body.positionId : undefined;
      const requestedShares = Number(body.shares);
      const holdingPos = portfolio.find(
        (item) =>
          (bodyPosId && item.id === bodyPosId) ||
          item.symbol.replace('.IS', '').trim().toUpperCase() === sellSym
      );
      const reservation = canReserveSellShares(
        user.id,
        bodyPosId || holdingPos?.id,
        requestedShares,
        holdingPos?.shares ?? 0,
        {
          symbol: sellSym,
          excludeClientOrderId: failedTarget.clientOrderId,
        }
      );
      if (!reservation.allowed) {
        const isTr = language === 'tr';
        setSyncFeedback({
          message: isTr
            ? `${sellSym} satış tekrarı reddedildi: kullanılabilir ${reservation.availableShares} adet (bekleyen satış rezervi: ${reservation.pendingSellShares}).`
            : `Cannot retry ${sellSym} sell of ${requestedShares} share(s): only ${reservation.availableShares} available (${reservation.pendingSellShares} reserved).`,
          type: 'error',
        });
        return;
      }
      addPendingSell({
        clientOrderId: failedTarget.clientOrderId,
        userId: user.id,
        order: {
          positionId: bodyPosId || holdingPos?.id,
          symbol: sellSym,
          name: String(body.name || holdingPos?.name || sellSym),
          market: String(body.market || holdingPos?.market || 'BIST'),
          shares: requestedShares,
          sellPrice: Number(body.price) || 0,
          currency: String(body.currency || holdingPos?.currency || 'TRY'),
          orderDate: String(body.orderDate || new Date().toISOString().slice(0, 10)),
          notes: String(body.notes || ''),
        },
      });
    } else if (failedTarget?.type === 'WITHDRAW' && !isDemoMode && user) {
      const body = (failedTarget.body || {}) as Record<string, unknown>;
      const targetCurr = String(body.currency || 'TRY').toUpperCase() === 'USD' ? 'USD' : 'TRY';
      const requestedAmount = Number(body.amount);
      const confirmedCashForCurrency = targetCurr === 'USD' ? cashBalanceUSD : cashBalance;
      const reservation = canReserveWithdrawal(
        user.id,
        targetCurr,
        requestedAmount,
        confirmedCashForCurrency,
        { excludeClientOrderId: failedTarget.clientOrderId }
      );
      if (!reservation.allowed) {
        const isTr = language === 'tr';
        const sym = targetCurr === 'USD' ? '$' : '₺';
        setSyncFeedback({
          message: isTr
            ? `Çekim tekrarı reddedildi: kullanılabilir bakiye ${sym}${reservation.availableCash.toFixed(2)}.`
            : `Cannot retry withdrawal of ${sym}${requestedAmount}: only ${sym}${reservation.availableCash.toFixed(2)} available.`,
          type: 'error',
        });
        return;
      }
      addPendingWithdrawal({
        clientOrderId: failedTarget.clientOrderId,
        userId: user.id,
        transfer: {
          transferType: 'WITHDRAWAL',
          amount: requestedAmount,
          currency: targetCurr,
          transferDate: String(body.transferDate || new Date().toISOString().slice(0, 10)),
          notes: String(body.notes || ''),
        },
      });
    }
    retryPortfolioMutation(mutation.clientOrderId);
  };

  const handleDiscardFailedMutation = (clientOrderId: string) => {
    discardPortfolioMutation(clientOrderId);
    removePendingDeposit(clientOrderId);
    removePendingWithdrawal(clientOrderId);
    removePendingBuy(clientOrderId);
    removePendingSell(clientOrderId);
    removePendingDelete(clientOrderId);
    setSyncFeedback({
      message: language === 'tr' ? 'İşlem kuyruktan silindi.' : 'Action discarded.',
      type: 'info',
    });
  };

  const handleDiscardAllFailedMutations = () => {
    const failedIds = portfolioFailedActions.map((a) => a.clientOrderId);
    removePendingDeposits(failedIds);
    failedIds.forEach((id) => {
      removePendingWithdrawal(id);
      removePendingBuy(id);
      removePendingSell(id);
      removePendingDelete(id);
    });
    discardAllPortfolioFailedActions();
    setSyncFeedback({
      message: language === 'tr' ? 'Tüm başarısız işlemler temizlendi.' : 'All failed actions cleared.',
      type: 'info',
    });
  };

  const handleAddHolding = async (newHolding: PortfolioItem, isDiv?: boolean, divYield?: number) => {
    // Strict Input Guard: Reject missing, zero, negative, or nonfinite prices and shares
    if (
      newHolding.entryPrice === null ||
      newHolding.entryPrice === undefined ||
      typeof newHolding.entryPrice !== 'number' ||
      !Number.isFinite(newHolding.entryPrice) ||
      newHolding.entryPrice <= 0
    ) {
      const msg = 'Geçersiz fiyat: Alış fiyatı sıfırdan büyük ve geçerli bir sayı olmalıdır.';
      console.warn('Blocked adding holding with missing, zero, negative, or nonfinite entry price:', newHolding.symbol, newHolding.entryPrice);
      if (typeof window !== 'undefined') alert(msg);
      return;
    }
    if (
      newHolding.shares === null ||
      newHolding.shares === undefined ||
      typeof newHolding.shares !== 'number' ||
      !Number.isFinite(newHolding.shares) ||
      newHolding.shares <= 0
    ) {
      const msg = 'Geçersiz adet: Hisse adedi sıfırdan büyük ve geçerli bir sayı olmalıdır.';
      console.warn('Blocked adding holding with missing, zero, negative, or nonfinite shares:', newHolding.symbol, newHolding.shares);
      if (typeof window !== 'undefined') alert(msg);
      return;
    }

    let cleanSymUpper = newHolding.symbol.replace('.IS', '').trim().toUpperCase();
    let resolvedName = newHolding.name || cleanSymUpper;
    let resolvedMarket = (newHolding.market || 'BIST').toUpperCase();

    if (COMMON_BIST_ALIASES[cleanSymUpper]) {
      const alias = COMMON_BIST_ALIASES[cleanSymUpper];
      cleanSymUpper = alias.symbol;
      resolvedName = (resolvedName === newHolding.symbol || !resolvedName) ? alias.name : resolvedName;
      resolvedMarket = 'BIST';
    }

    const isCoreDiv = Boolean(
      isDiv || 
      newHolding.isDividend || 
      newHolding.strategyType === 'CORE_DIVIDEND' || 
      MASTER_GROWTH_PROFILES[cleanSymUpper] || 
      KNOWN_DIVIDEND_LIST.includes(cleanSymUpper)
    );
    const orderDateStr = newHolding.entryDate || new Date().toISOString().slice(0, 10);
    const totalVal = newHolding.shares * newHolding.entryPrice;
    const chosenIso = orderDateStr
      ? new Date(orderDateStr + 'T10:00:00Z').toISOString()
      : new Date().toISOString();
    const displayDateTime = orderDateStr
      ? `${orderDateStr.split('-').reverse().join('.')} - 10:00`
      : new Date().toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' -');

    const isUSD = (newHolding.currency || (resolvedMarket === 'US' ? 'USD' : 'TRY')) === 'USD';
    const targetCash = isUSD ? cashBalanceUSD : cashBalance;
    const shortfall = Math.max(0, totalVal - targetCash);

    const clientOrderId = `ORD-${orderDateStr.replace(/-/g, '')}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
    const matchedSig = signals.find(s => s.symbol.replace('.IS', '').trim().toUpperCase() === cleanSymUpper);
    const resolvedStop = newHolding.stopLoss > 0 
      ? newHolding.stopLoss 
      : (matchedSig && matchedSig.stopLoss > 0 ? matchedSig.stopLoss : null);
    const resolvedTarget = (newHolding.targetPrice && newHolding.targetPrice > 0)
      ? newHolding.targetPrice
      : (matchedSig && matchedSig.targetPrice > 0 ? matchedSig.targetPrice : null);

    const payloadBody = {
      symbol: cleanSymUpper,
      shares: newHolding.shares,
      price: newHolding.entryPrice,
      stopLoss: resolvedStop,
      targetPrice: resolvedTarget,
      market: resolvedMarket,
      name: resolvedName,
      currency: newHolding.currency || (resolvedMarket === 'US' ? 'USD' : 'TRY'),
      notes: isCoreDiv ? `Strategy: CORE_DIVIDEND | ${newHolding.dcaRationale || 'Dividend Compounder'}` : (newHolding.dcaRationale || 'Active holding'),
      isDividend: isCoreDiv,
      entryDate: orderDateStr,
      orderDate: orderDateStr,
      orderType: 'Limit',
      status: 'Filled',
      side: 'BUY' as const,
      client_order_id: clientOrderId,
    };

    // 1. Authenticated BUY: route through shared usePortfolioMutation boundary.
    // Never mutate confirmed portfolio holdings or spendable cash optimistically.
    // Persist a local PENDING_SERVER_CONFIRMATION entry keyed by clientOrderId;
    // deterministic 4xx failures roll it back immediately, while offline/retryable
    // failures keep it visible as non-tradable until the server confirms it.
    if (!isDemoMode && user) {
      const isTr = language === 'tr';
      addPendingBuy({
        clientOrderId,
        userId: user.id,
        holding: {
          symbol: cleanSymUpper,
          name: resolvedName,
          market: resolvedMarket,
          shares: newHolding.shares,
          entryPrice: newHolding.entryPrice,
          currency: payloadBody.currency,
          entryDate: orderDateStr,
          stopLoss: resolvedStop,
          targetPrice: resolvedTarget,
          notes: payloadBody.notes,
        },
      });

      const result = await executePortfolioMutation({
        type: 'BUY',
        clientOrderId,
        body: payloadBody,
        optimisticRollback: () => removePendingBuy(clientOrderId),
      });

      if (result.status === 'FAILED') {
        const reason = result.error || (isTr ? 'bilinmeyen neden' : 'unknown reason');
        setSyncFeedback({
          message: isTr
            ? `Sunucu ${cleanSymUpper} alışını reddetti (${reason}). Geçici pozisyon geri alındı.`
            : `Server rejected ${cleanSymUpper} buy (${reason}). Provisional position rolled back.`,
          type: 'error',
        });
      } else if (result.status === 'OFFLINE' || result.status === 'RETRYABLE') {
        setSyncFeedback({
          message: isTr
            ? `${cleanSymUpper} alışı yerel olarak kuyruğa alındı; sunucu onaylayana kadar işlem yapılamaz.`
            : `${cleanSymUpper} buy queued locally — not tradable until the server confirms it.`,
          type: 'info',
        });
      } else if (result.success) {
        setSyncFeedback({
          message: isTr
            ? `${cleanSymUpper} başarıyla portföye eklendi!`
            : `${cleanSymUpper} buy confirmed by server.`,
          type: 'success',
        });
      }
      return;
    }

    // 2. Guest / Demo Mode: Local optimistic updates & local storage only
    const enrichedHolding: PortfolioItem = {
      ...newHolding,
      symbol: cleanSymUpper,
      name: resolvedName,
      market: resolvedMarket,
      entryDate: orderDateStr,
      strategyType: isCoreDiv ? 'CORE_DIVIDEND' : (newHolding.strategyType || 'SWING'),
      isDividend: isCoreDiv
    };

    setPortfolio(prev => {
      const existing = prev.find(p => p.symbol.replace('.IS', '').trim().toUpperCase() === cleanSymUpper);
      let updated: PortfolioItem[];
      if (existing) {
        const mergedShares = existing.shares + enrichedHolding.shares;
        const mergedEntryPrice = ((existing.shares * existing.entryPrice) + (enrichedHolding.shares * enrichedHolding.entryPrice)) / mergedShares;
        const mergedTotalCost = mergedShares * mergedEntryPrice;
        const currPrice = existing.currentPrice || enrichedHolding.currentPrice || enrichedHolding.entryPrice;
        const mergedValue = mergedShares * currPrice;
        const mergedHolding: PortfolioItem = {
          ...existing,
          shares: mergedShares,
          entryPrice: Number(mergedEntryPrice.toFixed(4)),
          totalCost: Number(mergedTotalCost.toFixed(2)),
          currentValue: Number(mergedValue.toFixed(2)),
          pnlAmount: Number((mergedValue - mergedTotalCost).toFixed(2)),
          pnlPercent: mergedTotalCost > 0 ? Number((((mergedValue - mergedTotalCost) / mergedTotalCost) * 100).toFixed(2)) : 0,
        };
        updated = [mergedHolding, ...prev.filter(p => p.symbol.replace('.IS', '').trim().toUpperCase() !== cleanSymUpper)];
      } else {
        updated = [enrichedHolding, ...prev];
      }

      setDividends(prevDivs => deriveDividendsFromPortfolio(updated, prevDivs, dividendSummaryMap));
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(GUEST_PORTFOLIO_KEY, JSON.stringify(updated));
          localStorage.setItem('market_pulse_cached_portfolio', JSON.stringify(updated));
        } catch (e) {
          console.warn('Failed to save cached portfolio:', e);
        }
      }
      return updated;
    });

    // Save override locally
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('portfolio_strategy_overrides');
        const overrides = stored ? JSON.parse(stored) : {};
        overrides[cleanSymUpper] = isCoreDiv ? 'CORE_DIVIDEND' : 'SWING';
        localStorage.setItem('portfolio_strategy_overrides', JSON.stringify(overrides));
      } catch (e) {}
    }

    // Record guest order
    const guestOrderRef = `ORD-${orderDateStr.replace(/-/g, '')}-${Date.now().toString(36).toUpperCase()}`;
    const newOrder: ExecutedOrder = {
      id: `ord-${Date.now()}`,
      ref: guestOrderRef,
      symbol: cleanSymUpper,
      name: resolvedName,
      market: (resolvedMarket || 'BIST') as any,
      side: 'BUY',
      orderType: 'Limit',
      quantity: newHolding.shares,
      price: newHolding.entryPrice,
      totalValue: totalVal,
      currency: newHolding.currency || (resolvedMarket === 'US' ? 'USD' : 'TRY'),
      dateTime: displayDateTime,
      executedAt: chosenIso,
      status: 'Filled',
      dcaNote: newHolding.dcaRationale || 'Position initiation'
    };
    const updatedOrders = [newOrder, ...executedOrders];
    setExecutedOrders(updatedOrders);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(GUEST_ORDERS_KEY, JSON.stringify(updatedOrders));
        localStorage.setItem('market_pulse_cached_orders', JSON.stringify(updatedOrders));
      } catch (e) {}
    }

    // Cash Ledger auto-transfer for guest
    let updatedTransfersList = transfers;
    if (shortfall > 0) {
      const autoTransfer: CapitalTransfer = {
        id: `trans-${Date.now()}`,
        transferType: 'DEPOSIT',
        amount: Number(shortfall.toFixed(2)),
        currency: isUSD ? 'USD' : 'TRY',
        transferDate: orderDateStr,
        notes: `Auto-deposit (${isUSD ? 'USD' : 'TRY'}): Funded position ${cleanSymUpper} (${newHolding.shares} shares @ ${isUSD ? '$' : '₺'}${newHolding.entryPrice.toFixed(2)})`
      };
      updatedTransfersList = [autoTransfer, ...transfers];
      setTransfers(updatedTransfersList);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(GUEST_TRANSFERS_KEY, JSON.stringify(updatedTransfersList));
          localStorage.setItem('marketpulse_cached_transfers', JSON.stringify(updatedTransfersList));
        } catch (e) {}
      }
    }
    const updatedCash = calculateLedgerCash(updatedOrders, updatedTransfersList, usdTryRate);
    setCashBalance(updatedCash.availableCashTRY);
    setCashBalanceUSD(updatedCash.availableCashUSD);

    // Explicitly flag that guest has customized their portfolio so it is never overwritten on reload
    markGuestCustomized();
    setSyncFeedback({
      message: `${cleanSymUpper} başarıyla portföye eklendi!`,
      type: 'success'
    });
  };

  const handleBuyMoreHolding = async (symbol: string, additionalShares: number, buyPrice: number, tradeDate?: string) => {
    const cleanSymUpper = symbol.replace('.IS', '').trim().toUpperCase();
    const target = portfolio.find(p => p.symbol.replace('.IS', '').trim().toUpperCase() === cleanSymUpper);

    if (
      !additionalShares ||
      !Number.isFinite(additionalShares) ||
      additionalShares <= 0 ||
      !buyPrice ||
      !Number.isFinite(buyPrice) ||
      buyPrice <= 0
    ) {
      if (typeof window !== 'undefined') alert('Geçersiz adet veya fiyat');
      return;
    }

    const orderDateStr = tradeDate || new Date().toISOString().slice(0, 10);
    const totalVal = additionalShares * buyPrice;
    const isUSD = (target?.currency || (target?.market === 'US' ? 'USD' : 'TRY')) === 'USD';
    const targetCash = isUSD ? cashBalanceUSD : cashBalance;
    const shortfall = Math.max(0, totalVal - targetCash);

    const clientOrderId = `ORD-${orderDateStr.replace(/-/g, '')}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
    const dcaPayload = {
      symbol: cleanSymUpper,
      shares: additionalShares,
      price: buyPrice,
      side: 'BUY' as const,
      market: target?.market || 'BIST',
      name: target?.name || cleanSymUpper,
      currency: target?.currency || 'TRY',
      notes: `DCA tranche: added ${additionalShares} shares @ ₺${buyPrice.toFixed(2)}`,
      entryDate: orderDateStr,
      orderDate: orderDateStr,
      orderType: 'Limit',
      status: 'Filled',
      client_order_id: clientOrderId,
    };

    // 1. Authenticated DCA BUY: route through shared usePortfolioMutation boundary.
    // Persist a local PENDING_SERVER_CONFIRMATION entry keyed by clientOrderId;
    // deterministic 4xx failures roll it back immediately, while offline/retryable
    // failures keep it visible as non-tradable until the server confirms it.
    if (!isDemoMode && user) {
      const isTr = language === 'tr';
      addPendingBuy({
        clientOrderId,
        userId: user.id,
        holding: {
          symbol: cleanSymUpper,
          name: target?.name || cleanSymUpper,
          market: target?.market || 'BIST',
          shares: additionalShares,
          entryPrice: buyPrice,
          currency: dcaPayload.currency,
          entryDate: orderDateStr,
          stopLoss: target?.stopLoss ?? null,
          targetPrice: target?.targetPrice ?? null,
          notes: dcaPayload.notes,
        },
      });

      const result = await executePortfolioMutation({
        type: 'BUY',
        clientOrderId,
        body: dcaPayload,
        optimisticRollback: () => removePendingBuy(clientOrderId),
      });

      if (result.status === 'FAILED') {
        const reason = result.error || (isTr ? 'bilinmeyen neden' : 'unknown reason');
        setSyncFeedback({
          message: isTr
            ? `Sunucu ${cleanSymUpper} DCA alışını reddetti (${reason}). Geçici işlem geri alındı.`
            : `Server rejected ${cleanSymUpper} DCA buy (${reason}). Provisional action rolled back.`,
          type: 'error',
        });
      } else if (result.status === 'OFFLINE' || result.status === 'RETRYABLE') {
        setSyncFeedback({
          message: isTr
            ? `${cleanSymUpper} DCA alışı yerel olarak kuyruğa alındı; sunucu onaylayana kadar işlem yapılamaz.`
            : `${cleanSymUpper} DCA buy queued locally — not tradable until the server confirms it.`,
          type: 'info',
        });
      } else if (result.success) {
        setSyncFeedback({
          message: isTr
            ? `${cleanSymUpper} için ${additionalShares} lot DCA alışı onaylandı!`
            : `Successfully added ${additionalShares} shares of ${cleanSymUpper} (DCA Lot)!`,
          type: 'success',
        });
      }
      return;
    }

    // 2. Guest / Demo Mode: Local calculation & caching only
    setPortfolio(prev => {
      const updated = prev.map(item => {
        if (item.symbol.replace('.IS', '').trim().toUpperCase() !== cleanSymUpper) return item;
        const totalShares = item.shares + additionalShares;
        const currentCost = item.shares * item.entryPrice;
        const addedCost = additionalShares * buyPrice;
        const blendedEntry = totalShares > 0 ? (currentCost + addedCost) / totalShares : item.entryPrice;
        const newTotalCost = totalShares * blendedEntry;
        const newCurrentValue = totalShares * item.currentPrice;
        const newPnlAmount = newCurrentValue - newTotalCost;
        const newPnlPercent = newTotalCost > 0 ? (newPnlAmount / newTotalCost) * 100 : 0;
        const distToStop = item.stopLoss > 0 && item.currentPrice > 0 ? ((item.currentPrice - item.stopLoss) / item.currentPrice) * 100 : 0;

        return {
          ...item,
          shares: totalShares,
          entryPrice: Number(blendedEntry.toFixed(4)),
          totalCost: Number(newTotalCost.toFixed(2)),
          currentValue: Number(newCurrentValue.toFixed(2)),
          pnlAmount: Number(newPnlAmount.toFixed(2)),
          pnlPercent: Number(newPnlPercent.toFixed(2)),
          distanceToStop: distToStop
        };
      });

      setDividends(prevDivs => deriveDividendsFromPortfolio(updated, prevDivs, dividendSummaryMap));

      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(GUEST_PORTFOLIO_KEY, JSON.stringify(updated));
          localStorage.setItem('market_pulse_cached_portfolio', JSON.stringify(updated));
        } catch (e) {}
      }

      return updated;
    });

    setSyncFeedback({
      message: `Successfully added ${additionalShares} shares of ${cleanSymUpper} (DCA Lot)!`,
      type: 'success'
    });

    const refCode = `ORD-${orderDateStr.replace(/-/g, '')}-${Date.now().toString(36).toUpperCase()}`;
    const displayDateTime = `${orderDateStr.split('-').reverse().join('.')} - 10:00`;
    const executionIso = new Date(orderDateStr + 'T10:00:00Z').toISOString();

    const newOrder: ExecutedOrder = {
      id: `ord-${Date.now()}`,
      ref: refCode,
      symbol: cleanSymUpper,
      name: target?.name || cleanSymUpper,
      market: (target?.market || 'BIST') as any,
      side: 'BUY',
      orderType: 'Limit',
      quantity: additionalShares,
      price: buyPrice,
      totalValue: totalVal,
      currency: target?.currency || 'TRY',
      dateTime: displayDateTime,
      executedAt: executionIso,
      status: 'Filled',
      dcaNote: `DCA tranche: added ${additionalShares} shares @ ₺${buyPrice.toFixed(2)}`
    };
    const updatedOrders = [newOrder, ...executedOrders];
    setExecutedOrders(updatedOrders);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(GUEST_ORDERS_KEY, JSON.stringify(updatedOrders));
        localStorage.setItem('market_pulse_cached_orders', JSON.stringify(updatedOrders));
      } catch (e) {}
    }

    let updatedTransfersList = transfers;
    if (shortfall > 0) {
      const autoTransfer: CapitalTransfer = {
        id: `trans-${Date.now()}`,
        transferType: 'DEPOSIT',
        amount: Number(shortfall.toFixed(2)),
        currency: isUSD ? 'USD' : 'TRY',
        transferDate: orderDateStr,
        notes: `Auto-deposit (${isUSD ? 'USD' : 'TRY'}): DCA tranche for ${cleanSymUpper} (+${additionalShares} shares @ ${isUSD ? '$' : '₺'}${buyPrice.toFixed(2)})`
      };
      updatedTransfersList = [autoTransfer, ...transfers];
      setTransfers(updatedTransfersList);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(GUEST_TRANSFERS_KEY, JSON.stringify(updatedTransfersList));
          localStorage.setItem('marketpulse_cached_transfers', JSON.stringify(updatedTransfersList));
        } catch (e) {}
      }
    }
    const updatedCash = calculateLedgerCash(updatedOrders, updatedTransfersList, usdTryRate);
    setCashBalance(updatedCash.availableCashTRY);
    setCashBalanceUSD(updatedCash.availableCashUSD);

    // Flag guest customized
    markGuestCustomized();
  };

  const handleSellHolding = async (
    symbol: string, 
    sharesToSell: number, 
    sellPrice: number, 
    tradeDate?: string,
    specificEntryPrice?: number,
    reduceCostBasis: boolean = true
  ) => {
    const cleanSymUpper = symbol.replace('.IS', '').trim().toUpperCase();
    const target = portfolio.find(p => p.symbol.replace('.IS', '').trim().toUpperCase() === cleanSymUpper);
    if (!target) return;

    // Automatic or Explicit Lot / Tranche Matching
    let costBasis = target.entryPrice;
    let isTrancheMatched = false;
    if (specificEntryPrice && specificEntryPrice > 0) {
      costBasis = specificEntryPrice;
      isTrancheMatched = true;
    } else {
      // Auto-detect matching buy tranche if exact quantity matches
      const matchingBuy = executedOrders.find(o => 
        o.side === 'BUY' && 
        o.symbol.replace('.IS', '').toUpperCase() === cleanSymUpper &&
        Math.abs(o.quantity - sharesToSell) < 0.01
      );
      if (matchingBuy && matchingBuy.price > 0) {
        costBasis = matchingBuy.price;
        isTrancheMatched = true;
      }
    }

    const actualSold = Math.min(sharesToSell, target.shares);
    const realizedPnl = (sellPrice - costBasis) * actualSold;
    const realizedPnlPct = costBasis > 0 ? ((sellPrice - costBasis) / costBasis) * 100 : 0;
    const chosenCloseDate = tradeDate || new Date().toISOString().slice(0, 10);

    // Compute remaining shares and restored/netted cost basis (Maliyet Düşürme Modu)
    const remainingShares = Math.max(0, target.shares - actualSold);
    const originalAvgEntryPrice = target.entryPrice;
    let newAdjustedBreakEven = target.adjustedBreakEven;
    if (remainingShares > 0) {
      if (reduceCostBasis && realizedPnl > 0) {
        const baseCostPerShare = target.adjustedBreakEven ?? target.entryPrice;
        let remainingTotalCost = (target.shares * baseCostPerShare) - (actualSold * costBasis) - realizedPnl;
        if (remainingTotalCost < 0) remainingTotalCost = 0;
        newAdjustedBreakEven = Number((remainingTotalCost / remainingShares).toFixed(4));
      }
    }

    const costReductionNote = (reduceCostBasis && realizedPnl > 0 && remainingShares > 0 && newAdjustedBreakEven !== undefined)
      ? ` (Kalan ${remainingShares} hissenin net başabaş maliyeti ₺${newAdjustedBreakEven.toFixed(4)} seviyesine çekildi)`
      : '';
    const orderNote = isTrancheMatched
      ? `Sold ${actualSold} shares @ ₺${sellPrice.toFixed(2)} (Tranche Buy: ${actualSold} @ ₺${costBasis.toFixed(2)}). Realized P&L: ₺${realizedPnl >= 0 ? '+' : ''}${realizedPnl.toFixed(2)}${costReductionNote}`
      : `Sold ${actualSold} shares @ ₺${sellPrice.toFixed(2)}. Realized P&L: ₺${realizedPnl >= 0 ? '+' : ''}${realizedPnl.toFixed(2)}${costReductionNote}`;

    // Record realized trade with execution discipline analytics
    const cleanSym = target.symbol.replace('.IS', '').toUpperCase();
    const matchedAsset = assets.find(a => a.symbol.replace('.IS', '').toUpperCase() === cleanSym);
    const matchedSig = scannedSignals.find(s => s.symbol.replace('.IS', '').toUpperCase() === cleanSym);
    const currSymbol = target.currency === 'USD' ? '$' : '₺';
    const livePrice = matchedAsset?.price || sellPrice;
    // Only accept a targetPrice strictly above costBasis to avoid stale targets below entry.
    const candidateTarget = target.targetPrice || matchedSig?.targetPrice;
    const recommendedTarget =
      candidateTarget && candidateTarget > costBasis
        ? candidateTarget
        : (costBasis > 0 ? Number((costBasis * 1.12).toFixed(2)) : sellPrice);
    const targetPnl = (recommendedTarget - costBasis) * actualSold;
    const targetPnlPercent = costBasis > 0 ? ((recommendedTarget - costBasis) / costBasis) * 100 : 0;

    let verdict: 'TARGET_HIT' | 'PULLBACK_PROTECTED' | 'RUNNING' = 'RUNNING';
    let leftOnTable = 0;
    let aiNote = '';

    if (livePrice >= recommendedTarget && targetPnl > realizedPnl) {
      verdict = 'TARGET_HIT';
      leftOnTable = targetPnl - realizedPnl;
      aiNote = `Hedef (${currSymbol}${recommendedTarget.toFixed(2)}) vuruldu! Masada kâr bırakıldı.`;
    } else if (sellPrice >= recommendedTarget) {
      verdict = 'PULLBACK_PROTECTED';
      leftOnTable = 0;
      aiNote = `Hedef (${currSymbol}${recommendedTarget.toFixed(2)}) veya üzeri fiyattan kârla çıkış yapıldı!`;
    } else if (livePrice > sellPrice) {
      verdict = 'RUNNING';
      leftOnTable = (livePrice - sellPrice) * actualSold;
      aiNote = `Fiyat satışın üzerinde (${currSymbol}${livePrice.toFixed(2)}). Hedefe doğru ralli sürüyor.`;
    } else if (livePrice < sellPrice) {
      verdict = 'PULLBACK_PROTECTED';
      leftOnTable = -((sellPrice - livePrice) * actualSold);
      aiNote = `Zamanlama başarılı! Satış sonrası fiyat ${currSymbol}${livePrice.toFixed(2)} seviyesine çekildi, kâr korundu.`;
    } else {
      verdict = 'RUNNING';
      leftOnTable = 0;
      aiNote = `Fiyat satış seviyesinde (${currSymbol}${livePrice.toFixed(2)}).`;
    }

    let disciplineCapture = 100;
    if (targetPnl > 0) {
      disciplineCapture = Math.max(0, Number(((realizedPnl / targetPnl) * 100).toFixed(1)));
    } else if (realizedPnl < 0) {
      disciplineCapture = 0;
    }

    const newRealized: RealizedTrade = {
      id: `trade-${Date.now()}`,
      symbol: target.symbol,
      name: target.name,
      market: target.market,
      currency: target.currency,
      sharesSold: actualSold,
      entryPrice: costBasis,
      exitPrice: sellPrice,
      realizedPnl: realizedPnl,
      realizedPnlPercent: realizedPnlPct,
      closeDate: chosenCloseDate,
      recommendedTargetPrice: recommendedTarget,
      targetPnl: targetPnl,
      targetPnlPercent: targetPnlPercent,
      currentPrice: livePrice,
      leftOnTableAmount: leftOnTable,
      disciplineCapturePct: disciplineCapture,
      executionVerdict: verdict,
      aiTargetNote: aiNote
    };

    const recordRealizedTradeLocally = () => {
      setRealizedTrades(prev => {
        const updated = [newRealized, ...prev];
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(GUEST_REALIZED_KEY, JSON.stringify(updated));
            localStorage.setItem('market_pulse_cached_realized', JSON.stringify(updated));
          } catch (e) {}
        }
        return updated;
      });
    };

    const clientOrderId = `ORD-${chosenCloseDate.replace(/-/g, '')}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
    const sellPayload = {
      symbol: cleanSymUpper,
      shares: actualSold,
      price: sellPrice,
      side: 'SELL' as const,
      market: target.market || 'BIST',
      name: target.name || cleanSymUpper,
      currency: target.currency || 'TRY',
      notes: orderNote,
      entryDate: chosenCloseDate,
      orderDate: chosenCloseDate,
      orderType: 'Limit',
      status: 'Filled',
      reduceCostBasis: Boolean(reduceCostBasis),
      costBasis: costBasis,
      positionId: target.id,
      client_order_id: clientOrderId,
    };

    // 1. Authenticated SELL: route through shared usePortfolioMutation boundary.
    // Never mutate confirmed holdings, spendable cash, or realized P&L optimistically.
    // Persist a local PENDING_SERVER_CONFIRMATION entry keyed by clientOrderId;
    // deterministic 4xx failures roll it back immediately, while offline/retryable
    // failures keep it visible until the server confirms it.
    if (!isDemoMode && user) {
      const isTr = language === 'tr';
      const reservation = canReserveSellShares(
        user.id,
        target.id,
        sharesToSell,
        target.shares,
        { symbol: cleanSymUpper }
      );
      if (!reservation.allowed) {
        setSyncFeedback({
          message: isTr
            ? `${cleanSymUpper} için bekleyen satış emri (${reservation.pendingSellShares} adet) nedeniyle en fazla ${reservation.availableShares} adet satabilirsiniz.`
            : `Cannot sell ${sharesToSell} ${cleanSymUpper}: ${reservation.pendingSellShares} share(s) already pending server confirmation (${reservation.availableShares} remaining).`,
          type: 'error',
        });
        return;
      }
      addPendingSell({
        clientOrderId,
        userId: user.id,
        order: {
          positionId: target.id,
          symbol: cleanSymUpper,
          name: target.name || cleanSymUpper,
          market: target.market || 'BIST',
          shares: actualSold,
          sellPrice,
          currency: target.currency || 'TRY',
          orderDate: chosenCloseDate,
          notes: orderNote,
        },
      });

      const result = await executePortfolioMutation({
        type: 'SELL',
        clientOrderId,
        body: sellPayload,
        optimisticRollback: () => removePendingSell(clientOrderId),
      });

      if (result.status === 'FAILED') {
        const reason = result.error || (isTr ? 'bilinmeyen neden' : 'unknown reason');
        setSyncFeedback({
          message: isTr
            ? `Sunucu ${cleanSymUpper} satışını reddetti (${reason}). Geçici satış geri alındı.`
            : `Server rejected ${cleanSymUpper} sell (${reason}). Provisional sell rolled back.`,
          type: 'error',
        });
      } else if (result.status === 'OFFLINE' || result.status === 'RETRYABLE') {
        setSyncFeedback({
          message: isTr
            ? `${cleanSymUpper} satışı yerel olarak kuyruğa alındı; sunucu onaylayana kadar bakiye değişmez.`
            : `${cleanSymUpper} sell queued locally — holdings and cash update after server confirmation.`,
          type: 'info',
        });
      } else if (result.success) {
        setSyncFeedback({
          message: isTr
            ? `${cleanSymUpper} satışı başarıyla tamamlandı!`
            : `${cleanSymUpper} sell confirmed by server.`,
          type: 'success',
        });
      }
      return;
    }

    // 2. Guest / Offline Fallback Execution: Local calculation & cache
    recordRealizedTradeLocally();

    if (actualSold >= target.shares) {
      // Full exit
      setPortfolio(prev => {
        const updated = prev.filter(p => p.symbol.replace('.IS', '').trim().toUpperCase() !== cleanSymUpper);
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(GUEST_PORTFOLIO_KEY, JSON.stringify(updated));
            localStorage.setItem('market_pulse_cached_portfolio', JSON.stringify(updated));
          } catch (e) {}
        }
        return updated;
      });
      setDividends(prev => prev.filter(d => d.symbol.replace('.IS', '').trim().toUpperCase() !== cleanSymUpper));
    } else {
      // Partial sell
      setPortfolio(prev => {
        const updated = prev.map(item => {
          if (item.symbol.replace('.IS', '').trim().toUpperCase() !== cleanSymUpper) return item;

          // If a specific tranche was sold (and differs from avg entry), reflect remaining lots in avg_entry_price
          let updatedAvgEntryPrice = originalAvgEntryPrice;
          if (isTrancheMatched && costBasis !== originalAvgEntryPrice && remainingShares > 0) {
            const remainingOriginalCost = (item.shares * originalAvgEntryPrice) - (actualSold * costBasis);
            if (remainingOriginalCost > 0) {
              updatedAvgEntryPrice = Number((remainingOriginalCost / remainingShares).toFixed(4));
            }
          }

          const newTotalCost = remainingShares * updatedAvgEntryPrice;
          const newCurrentValue = remainingShares * item.currentPrice;
          const newPnlAmount = newCurrentValue - newTotalCost;
          const newPnlPercent = newTotalCost > 0 ? (newPnlAmount / newTotalCost) * 100 : 0;

          return {
            ...item,
            shares: remainingShares,
            entryPrice: updatedAvgEntryPrice,
            adjustedBreakEven: newAdjustedBreakEven,
            totalCost: newTotalCost,
            currentValue: newCurrentValue,
            pnlAmount: newPnlAmount,
            pnlPercent: newPnlPercent
          };
        });

        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(GUEST_PORTFOLIO_KEY, JSON.stringify(updated));
            localStorage.setItem('market_pulse_cached_portfolio', JSON.stringify(updated));
          } catch (e) {}
        }
        return updated;
      });

      setDividends(prev => {
        return prev.map(div => {
          if (div.symbol.replace('.IS', '').trim().toUpperCase() !== cleanSymUpper) return div;
          return {
            ...div,
            shares: remainingShares,
            annualPayout: div.dividendYield !== null && div.currentPrice !== null ? (remainingShares * div.currentPrice * div.dividendYield) / 100 : null,
            monthlyPayout: div.dividendYield !== null && div.currentPrice !== null ? (remainingShares * div.currentPrice * div.dividendYield) / 1200 : null
          };
        });
      });
    }

    const totalVal = actualSold * sellPrice;
    const refCode = `#000${Math.random().toString(36).substring(2, 5).toUpperCase()}`;
    const executionIso = tradeDate
      ? new Date(tradeDate + 'T10:00:00Z').toISOString()
      : new Date().toISOString();
    const displayDateTime = tradeDate
      ? `${tradeDate.split('-').reverse().join('.')} - 10:00`
      : new Date().toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' -');

    const newSellOrder: ExecutedOrder = {
      id: `ord-${Date.now()}`,
      ref: refCode,
      symbol: cleanSym,
      name: target.name || cleanSym,
      market: (target.market || 'BIST') as any,
      side: 'SELL',
      orderType: 'Limit',
      quantity: actualSold,
      price: sellPrice,
      totalValue: totalVal,
      currency: target.currency || 'TRY',
      dateTime: displayDateTime,
      executedAt: executionIso,
      status: 'Filled',
      dcaNote: `Sold ${actualSold} shares @ ₺${sellPrice.toFixed(2)} (P&L: ${realizedPnl >= 0 ? '+' : ''}₺${realizedPnl.toFixed(2)})${costReductionNote}`
    };
    const updatedOrders = [newSellOrder, ...executedOrders];
    setExecutedOrders(updatedOrders);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(GUEST_ORDERS_KEY, JSON.stringify(updatedOrders));
        localStorage.setItem('market_pulse_cached_orders', JSON.stringify(updatedOrders));
      } catch (e) {}
    }

    const updatedCash = calculateLedgerCash(updatedOrders, transfers, usdTryRate);
    setCashBalance(updatedCash.availableCashTRY);
    setCashBalanceUSD(updatedCash.availableCashUSD);

    // Flag guest customized
    markGuestCustomized();
    setSyncFeedback({
      message: `${cleanSymUpper} satışı başarıyla tamamlandı!`,
      type: 'success'
    });
  };

  const handleUpdateStopLoss = async (symbol: string, newStopPrice: number) => {
    const cleanSym = symbol.replace('.IS', '').toUpperCase();
    setPortfolio(prev => {
      const updated = prev.map(item => {
        if (item.symbol.replace('.IS', '').toUpperCase() !== cleanSym) return item;
        const distToStop = item.currentPrice > 0 ? ((item.currentPrice - newStopPrice) / item.currentPrice) * 100 : 0;
        return {
          ...item,
          stopLoss: newStopPrice,
          distanceToStop: distToStop
        };
      });

      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(GUEST_PORTFOLIO_KEY, JSON.stringify(updated));
          localStorage.setItem('market_pulse_cached_portfolio', JSON.stringify(updated));
          if (!user || isDemoMode) {
            markGuestCustomized();
          }
        } catch (e) {}
      }
      return updated;
    });

    try {
      const isSymbol = `${cleanSym}.IS`;
      const { data: assetData } = await supabase
        .from('assets')
        .select('id')
        .or(`symbol.eq.${cleanSym},symbol.eq.${isSymbol}`)
        .limit(1);

      if (assetData && assetData.length > 0 && !isDemoMode && user) {
        await supabase
          .from('portfolio_positions')
          .update({ stop_loss: newStopPrice })
          .eq('asset_id', assetData[0].id)
          .eq('is_open', true)
          .eq('user_id', user.id);
      }
    } catch (err) {
      console.warn('Could not update stop loss in Supabase:', err);
    }
  };

  const handleUpdateTargetPrice = async (symbol: string, newTargetPrice: number) => {
    const cleanSym = symbol.replace('.IS', '').toUpperCase();
    setPortfolio(prev => {
      const updated = prev.map(item => {
        if (item.symbol.replace('.IS', '').toUpperCase() !== cleanSym) return item;
        return {
          ...item,
          targetPrice: newTargetPrice
        };
      });

      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(GUEST_PORTFOLIO_KEY, JSON.stringify(updated));
          localStorage.setItem('market_pulse_cached_portfolio', JSON.stringify(updated));
          if (!user || isDemoMode) {
            markGuestCustomized();
          }
        } catch (e) {}
      }
      return updated;
    });

    try {
      const isSymbol = `${cleanSym}.IS`;
      const { data: assetData } = await supabase
        .from('assets')
        .select('id')
        .or(`symbol.eq.${cleanSym},symbol.eq.${isSymbol}`)
        .limit(1);

      if (assetData && assetData.length > 0 && !isDemoMode && user) {
        await supabase
          .from('portfolio_positions')
          .update({ target_price: newTargetPrice })
          .eq('asset_id', assetData[0].id)
          .eq('is_open', true)
          .eq('user_id', user.id);
      }
    } catch (err) {
      console.warn('Could not update target price in Supabase:', err);
    }
  };

  const handleToggleStrategyType = async (symbol: string) => {
    const cleanSym = symbol.replace('.IS', '').toUpperCase();
    const targetItem = portfolio.find(
      item => item.symbol.replace('.IS', '').toUpperCase() === cleanSym
    );
    if (!targetItem) return;

    // Cycle: SWING -> RECOVERY_DCA -> CORE -> CORE_DIVIDEND -> SWING
    let newStrategy: 'SWING' | 'RECOVERY_DCA' | 'CORE' | 'CORE_DIVIDEND' = 'RECOVERY_DCA';
    let newBucket: 'swing' | 'recovery' | 'core' | 'dividend' = 'recovery';
    if (targetItem.strategyType === 'RECOVERY_DCA') {
      newStrategy = 'CORE';
      newBucket = 'core';
    } else if (targetItem.strategyType === 'CORE') {
      newStrategy = 'CORE_DIVIDEND';
      newBucket = 'dividend';
    } else if (targetItem.strategyType === 'CORE_DIVIDEND' || targetItem.isDividend) {
      newStrategy = 'SWING';
      newBucket = 'swing';
    }

    // Preserve existing stop for SWING/RECOVERY; clear for Core/Dividend
    let newStopLoss = 0;
    if (newStrategy === 'SWING') {
      newStopLoss = targetItem.stopLoss > 0 ? targetItem.stopLoss : Number((targetItem.entryPrice * 0.95).toFixed(2));
    } else if (newStrategy === 'RECOVERY_DCA') {
      newStopLoss = targetItem.stopLoss > 0 ? targetItem.stopLoss : 0;
    }

    const previousPortfolioSnapshot = portfolio;
    const updatedPortfolio = portfolio.map(item => {
      if (item.symbol.replace('.IS', '').toUpperCase() !== cleanSym) return item;
      const distToStop = newStopLoss > 0 && item.currentPrice > 0
        ? ((item.currentPrice - newStopLoss) / item.currentPrice) * 100
        : 0;
      return {
        ...item,
        strategyType: newStrategy,
        isDividend: newStrategy === 'CORE_DIVIDEND',
        stopLoss: newStopLoss,
        distanceToStop: distToStop
      };
    });

    setPortfolio(updatedPortfolio);
    setDividends(prevDivs => deriveDividendsFromPortfolio(updatedPortfolio, prevDivs, dividendSummaryMap));

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(GUEST_PORTFOLIO_KEY, JSON.stringify(updatedPortfolio));
        localStorage.setItem('market_pulse_cached_portfolio', JSON.stringify(updatedPortfolio));
        if (!user || isDemoMode) {
          markGuestCustomized();
        }
      } catch (e) {}
    }

    // Cache locally so it immediately persists across sessions
    try {
      const stored = localStorage.getItem('portfolio_strategy_overrides');
      const overrides = stored ? JSON.parse(stored) : {};
      overrides[cleanSym] = newStrategy;
      localStorage.setItem('portfolio_strategy_overrides', JSON.stringify(overrides));
    } catch (e) {
      // ignore local storage errors
    }

    // Persist to Supabase
    try {
      const isSymbol = `${cleanSym}.IS`;
      const { data: assetData } = await supabase
        .from('assets')
        .select('id')
        .or(`symbol.eq.${cleanSym},symbol.eq.${isSymbol}`)
        .limit(1);

      if (assetData && assetData.length > 0 && !isDemoMode && user) {
        const { error: updateErr } = await supabase
          .from('portfolio_positions')
          .update({
            bucket: newBucket,
            notes: `Strategy: ${newStrategy}`,
            stop_loss: newStopLoss > 0 ? newStopLoss : null
          })
          .eq('asset_id', assetData[0].id)
          .eq('is_open', true)
          .eq('user_id', user.id);

        if (updateErr) {
          console.warn('Could not update strategy type in Supabase, rolling back:', updateErr.message);
          if (previousPortfolioSnapshot.length > 0) {
            setPortfolio(previousPortfolioSnapshot);
            setDividends(prevDivs => deriveDividendsFromPortfolio(previousPortfolioSnapshot, prevDivs, dividendSummaryMap));
            if (typeof window !== 'undefined') {
              try {
                localStorage.setItem(GUEST_PORTFOLIO_KEY, JSON.stringify(previousPortfolioSnapshot));
                localStorage.setItem('market_pulse_cached_portfolio', JSON.stringify(previousPortfolioSnapshot));
                const stored = localStorage.getItem('portfolio_strategy_overrides');
                const overrides = stored ? JSON.parse(stored) : {};
                if (targetItem.strategyType) {
                  overrides[cleanSym] = targetItem.strategyType;
                } else {
                  delete overrides[cleanSym];
                }
                localStorage.setItem('portfolio_strategy_overrides', JSON.stringify(overrides));
              } catch (e) {}
            }
          }
        }
      }
    } catch (err) {
      console.warn('Could not update strategy type in Supabase:', err);
    }
  };

  const handleOpenCoPilotForHolding = (h: PortfolioItem) => {
    const cleanSym = h.symbol.replace('.IS', '').trim().toUpperCase();
    const buys = executedOrders.filter(o => o.side === 'BUY' && o.symbol.replace('.IS', '').trim().toUpperCase() === cleanSym);
    const buyCount = buys.length;
    const lowestBuy = buys.length > 0 ? Math.min(...buys.map(b => b.price)) : h.entryPrice;
    const highestBuy = buys.length > 0 ? Math.max(...buys.map(b => b.price)) : h.entryPrice;
    const latestBuy = buys.length > 0 ? buys[0].price : h.entryPrice;

    setCoPilotAsset({
      symbol: h.symbol,
      name: h.name,
      market: h.market,
      currentPrice: h.currentPrice,
      entryPrice: h.entryPrice,
      stopLoss: h.stopLoss,
      targetPrice: h.targetPrice,
      currency: h.currency,
      strategy: h.strategyType || (h.isDividend ? 'Dividend Accumulation' : 'Swing Momentum'),
      pnlPercent: h.pnlPercent,
      pnlAmount: h.pnlAmount,
      shares: h.shares,
      totalCost: h.totalCost,
      currentValue: h.currentValue,
      entryDate: h.entryDate,
      dcaZone: h.dcaZone,
      isDividend: h.isDividend,
      notes: h.dcaRationale,
      buyCount,
      lowestBuy,
      highestBuy,
      latestBuy
    });
  };

  const handleOpenCoPilotForSignal = (s: TradeSignal) => {
    setCoPilotAsset({
      symbol: s.symbol,
      name: s.name,
      market: s.market,
      currentPrice: s.currentPrice || s.entryPrice,
      entryPrice: s.entryPrice,
      stopLoss: s.stopLoss,
      targetPrice: s.targetPrice,
      currency: s.currency,
      strategy: s.strategy,
      pnlPercent: s.changePercent,
      isDividend: false,
      notes: s.rationale,
      target1: s.target1,
      target2: s.target2,
      triggerReasons: s.triggerReasons,
      failedChecks: s.failedChecks,
      invalidation: s.invalidation,
      marketContext: s.marketContext,
      risk: s.risk || (s as any).riskMetrics,
      direction: s.direction,
      entryMode: s.entryMode,
      isReconfirmed: s.isReconfirmed,
      lastConfirmedDate: s.lastConfirmedDate,
      daysInZone: s.daysInZone,
      triggerHistory: s.triggerHistory,
      confidence: s.confidence
    });
  };

  // Desktop Keyboard Shortcuts Listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd+K / Ctrl+K: Toggle global Command Palette even inside inputs
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen(prev => !prev);
        return;
      }

      // Don't intercept when user is typing in form controls
      const activeEl = document.activeElement;
      const isInput =
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        activeEl instanceof HTMLSelectElement ||
        activeEl?.getAttribute('contenteditable') === 'true';

      if (isInput) return;

      // 1-8: Switch tabs instantly
      const tabMap: Record<string, TabId> = {
        '1': 'signals',
        '2': 'catalysts',
        '3': 'quant',
        '4': 'portfolio',
        '5': 'dividend',
        '6': 'forecast',
        '7': 'scorecard',
        '8': 'orb',
      };

      if (tabMap[e.key]) {
        e.preventDefault();
        handleTabChange(tabMap[e.key]);
        return;
      }

      // 'r' or 'R': Trigger sync
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleTriggerSync(false);
        return;
      }

      // '?': Toggle shortcuts cheat sheet modal
      if (e.key === '?') {
        e.preventDefault();
        setIsShortcutsModalOpen(prev => !prev);
        return;
      }

      // 'Escape': Close top active modal / drawer
      if (e.key === 'Escape') {
        if (isCommandPaletteOpen) {
          setIsCommandPaletteOpen(false);
        } else if (isCoPilotDrawerOpen) {
          setIsCoPilotDrawerOpen(false);
        } else if (isReportsModalOpen) {
          setIsReportsModalOpen(false);
        } else if (isShortcutsModalOpen) {
          setIsShortcutsModalOpen(false);
        } else if (isAuthModalOpen) {
          setIsAuthModalOpen(false);
        } else if (isModalOpen) {
          setIsModalOpen(false);
        } else if (isHoldingModalOpen) {
          setIsHoldingModalOpen(false);
        } else if (tradeModalOpen) {
          setTradeModalOpen(false);
        } else if (selectedAssetForHistory) {
          setSelectedAssetForHistory(null);
        } else if (coPilotAsset) {
          setCoPilotAsset(null);
        } else if (isSettingsSheetOpen) {
          setIsSettingsSheetOpen(false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isCommandPaletteOpen,
    isCoPilotDrawerOpen,
    isReportsModalOpen,
    isShortcutsModalOpen,
    isAuthModalOpen,
    isModalOpen,
    isHoldingModalOpen,
    tradeModalOpen,
    selectedAssetForHistory,
    coPilotAsset,
    isSettingsSheetOpen,
    isRefreshing,
  ]);

  useModalFocusTrap({
    isOpen: isCoPilotDrawerOpen,
    containerRef: coPilotDrawerRef,
    onClose: () => setIsCoPilotDrawerOpen(false),
  });

  const discountedDividendMetrics = useMemo(() => {
    // 1. Identify dividend compounders in portfolio
    const divHoldings = portfolio.filter(p => 
      p.isDividend || p.strategyType === 'CORE_DIVIDEND'
    );

    // Identify which ones are currently discounted / in buy zone:
    // Criteria: dcaZone === 'BUY' OR trading below entryPrice (pnlPercent < 0)
    const buyZoneHoldings = divHoldings.filter(p => 
      p.dcaZone === 'BUY' || (p.entryPrice > 0 && p.currentPrice <= p.entryPrice) || (p.pnlPercent !== undefined && p.pnlPercent < 0)
    );

    const candidates = buyZoneHoldings.length > 0 ? buyZoneHoldings : divHoldings;

    if (candidates.length > 0) {
      const itemsWithYield = candidates.map(p => {
        const cleanSym = p.symbol.replace('.IS', '').trim().toUpperCase();
        const divItem = dividends.find(d => d.symbol.replace('.IS', '').trim().toUpperCase() === cleanSym);
        const summaryItem = dividendSummaryMap.get(cleanSym);
        const rawYield = summaryItem && Number(summaryItem.trailing_yield_pct) > 0
          ? Number(summaryItem.trailing_yield_pct)
          : (divItem?.dividendYield || 0);
        return { symbol: cleanSym, yield: rawYield };
      }).filter(item => item.yield > 0);

      if (itemsWithYield.length > 0) {
        itemsWithYield.sort((a, b) => b.yield - a.yield);
        const yields = itemsWithYield.map(i => i.yield);
        const minY = Math.min(...yields);
        const maxY = Math.max(...yields);
        const topSymbols = itemsWithYield.slice(0, 2).map(i => i.symbol);
        const symbolsStr = topSymbols.join(' & ');
        const yieldStr = Math.abs(minY - maxY) < 0.05
          ? `%${minY.toFixed(2)}`
          : `%${minY.toFixed(2)} – %${maxY.toFixed(2)}`;
        
        return {
          yieldStr,
          symbolsStr,
          isInBuyZone: buyZoneHoldings.length > 0,
        };
      }
    }

    // Fallback: If no portfolio dividend holdings, query top dividend yields from dividendSummaries view
    if (dividendSummaries.length > 0) {
      const valid = dividendSummaries
        .filter(d => {
          const y = Number(d.trailing_yield_pct);
          return Number.isFinite(y) && y > 3.0 && y < 35.0;
        })
        .sort((a, b) => Number(b.trailing_yield_pct) - Number(a.trailing_yield_pct));

      if (valid.length > 0) {
        const top2 = valid.slice(0, 2);
        const y1 = Number(top2[0].trailing_yield_pct);
        const y2 = top2.length > 1 ? Number(top2[1].trailing_yield_pct) : y1;
        const minY = Math.min(y1, y2);
        const maxY = Math.max(y1, y2);
        const symbolsStr = top2.map(d => (d.symbol || '').replace('.IS', '')).join(' & ');
        return {
          yieldStr: Math.abs(minY - maxY) < 0.05 ? `%${minY.toFixed(2)}` : `%${minY.toFixed(2)} – %${maxY.toFixed(2)}`,
          symbolsStr,
          isInBuyZone: true,
        };
      }
    }

    return {
      yieldStr: '%7.09 – %8.55',
      symbolsStr: 'ISMEN & TURSG',
      isInBuyZone: true,
    };
  }, [portfolio, dividends, dividendSummaryMap, dividendSummaries]);

  const getLocalizedRegime = (status?: 'Bullish' | 'Neutral' | 'Bearish') => {
    switch (status) {
      case 'Bullish':
        return language === 'tr' ? 'Yükseliş' : 'Bullish';
      case 'Bearish':
        return language === 'tr' ? 'Düzeltme' : 'Correction';
      default:
        return language === 'tr' ? 'Tepki & Denge' : 'Rebound';
    }
  };

  const dynamicMarketContextSubtitle = useMemo(() => {
    const bistCloseStr = bistRegime?.close
      ? bistRegime.close.toLocaleString(language === 'tr' ? 'tr-TR' : 'en-US', { maximumFractionDigits: 0 })
      : '';

    if (language === 'tr') {
      if (usRegime?.status === 'Bearish' && bistRegime?.status === 'Bearish') {
        return bistCloseStr 
          ? `Küresel kâr satışları; BIST ${bistCloseStr} desteğinde taban arayışı`
          : 'Küresel düzeltme & destek seviyelerinde taban arayışı';
      }
      if (usRegime?.status === 'Bearish' && bistRegime?.status === 'Bullish') {
        return bistCloseStr 
          ? `ABD teknoloji kâr satışlarına karşın BIST pozitif ayrışıyor (${bistCloseStr})`
          : 'BIST küresel düzeltmeden pozitif ayrışıyor';
      }
      if (usRegime?.status === 'Bullish' && bistRegime?.status === 'Bullish') {
        return 'Küresel risk iştahı güçlü; BIST ve ABD piyasaları yükseliş trendinde';
      }
      if (bistRegime?.status === 'Neutral') {
        return bistCloseStr 
          ? `BIST ${bistCloseStr} bandında konsolidasyon & denge arayışı` 
          : 'Destek seviyesinde dengeleme & taban arayışı';
      }
      if (bistRegime?.descriptionTr) {
        return bistRegime.descriptionTr;
      }
      return 'Piyasalar destek seviyelerinde taban arayışında';
    } else {
      if (usRegime?.status === 'Bearish' && bistRegime?.status === 'Bearish') {
        return bistCloseStr
          ? `Global profit-taking; BIST consolidating above ${bistCloseStr}`
          : 'Global pullback; testing major index support floors';
      }
      if (usRegime?.status === 'Bearish' && bistRegime?.status === 'Bullish') {
        return bistCloseStr
          ? `BIST diverging positively amidst US pullback (${bistCloseStr})`
          : 'BIST holding strong above key dynamic moving averages';
      }
      if (usRegime?.status === 'Bullish' && bistRegime?.status === 'Bullish') {
        return 'Global risk appetite strong across BIST and US benchmarks';
      }
      if (bistRegime?.status === 'Neutral') {
        return bistCloseStr
          ? `BIST consolidating near ${bistCloseStr} support floor`
          : 'Consolidation & technical support defense';
      }
      if (bistRegime?.descriptionEn) {
        return bistRegime.descriptionEn;
      }
      return 'Benchmarks consolidating at technical support';
    }
  }, [language, bistRegime, usRegime]);

  if (!isAuthLoading && !user && !isDemoMode) {
    return (
      <>
        <LandingPage
          signals={signals.map((s) => ({
            symbol: s.symbol,
            name: s.name,
            market: s.market,
            strategy: s.strategy,
            confidence: s.aiConvictionScore ?? s.confidence ?? 0,
            entryPrice: s.entryPrice,
            currency: s.currency,
          }))}
          bistRegime={String(bistRegime?.status || 'bearish').toLowerCase()}
          usRegime={String(usRegime?.status || 'bearish').toLowerCase()}
          onOpenAuth={() => setIsAuthModalOpen(true)}
          onOneTapAdminSignIn={() => enterDemoMode()}
          onEnterDemo={() => enterDemoMode()}
          onQuickSearch={(sym) => {
            enterDemoMode();
            handleSelectTicker(sym);
          }}
        />
        <AuthModal
          isOpen={isAuthModalOpen}
          onClose={() => setIsAuthModalOpen(false)}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0A0F1A] text-slate-900 dark:text-slate-100 flex antialiased selection:bg-blue-500/20">
      {/* Left Navigation Sidebar */}
      <SidebarNav
        activeTab={activeTab}
        onTabChange={handleTabChange}
        catalystsCount={catalysts.length}
        usRegime={usRegime}
        bistRegime={bistRegime}
        usdTryRate={usdTryRate}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onTriggerSync={handleTriggerSync}
        isRefreshing={isRefreshing}
        onOpenSettings={() => setIsSettingsSheetOpen(true)}
        onOpenShortcuts={() => setIsShortcutsModalOpen(true)}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        onOpenReports={() => setIsReportsModalOpen(true)}
        isAdmin={Boolean(user && !isDemoMode && isAdminUser(user))}
      />

      {/* Right Main Content Canvas */}
      <div className="flex-1 flex flex-col min-w-0 max-w-full min-h-screen overflow-x-hidden">
        <SystemStatusBanner />
        {/* Single Compact 52px Institutional Top Utility Bar */}
        <header className="h-13 bg-white/95 dark:bg-[#0A0F1A]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#1A2234] px-3 sm:px-5 flex items-center justify-between gap-3 sticky top-0 z-30">
          {/* Left: Mobile Hamburger + Mobile Title (sr-only on desktop) + Desktop Omnibar & Macro Chips */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="md:hidden w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#0F1624] text-slate-700 dark:text-slate-300 flex items-center justify-center transition-colors duration-150 cursor-pointer border border-slate-200 dark:border-[#1E293B] shrink-0"
              title="Menüyü Aç"
              aria-label="Menüyü Aç"
            >
              <Menu className="w-4 h-4" strokeWidth={1.75} />
            </button>

            <div className="flex items-center gap-2 min-w-0 md:sr-only">
              <div className="w-7 h-7 rounded-lg bg-blue-500/10 dark:bg-blue-500/15 border border-blue-500/20 flex items-center justify-center shrink-0">
                <NavIcon
                  name={TAB_TITLES[activeTab]?.iconName || 'crosshair'}
                  className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400"
                />
              </div>
              <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight leading-tight truncate">
                {language === 'tr' ? TAB_TITLES[activeTab]?.tr : TAB_TITLES[activeTab]?.en}
              </h1>
            </div>

            {/* Desktop Omnibar (Cmd+K) */}
            <button
              type="button"
              onClick={() => setIsCommandPaletteOpen(true)}
              className="hidden md:flex items-center justify-between gap-3 w-64 lg:w-72 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0F1624] hover:bg-slate-100 dark:hover:bg-[#162238] text-slate-500 dark:text-slate-400 text-xs transition-colors duration-150 cursor-pointer shrink-0"
              title={language === 'tr' ? 'Hızlı Komut & Hisse Ara (Cmd+K)' : 'Command Bar & Quick Search (Cmd+K)'}
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="w-3.5 h-3.5 shrink-0 text-slate-400" strokeWidth={1.75} />
                <span className="truncate">
                  {language === 'tr' ? 'Hisse, sinyal, KAP ara...' : 'Search tickers, signals, KAP...'}
                </span>
              </span>
              <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] text-slate-500 dark:text-slate-400 shrink-0">
                ⌘K
              </kbd>
            </button>

            {/* BIST 100 Regime Chip */}
            {bistRegime && (
              <div className="hidden lg:flex items-center gap-1.5 bg-slate-100 dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-lg px-2.5 py-1 text-xs shrink-0">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">BIST 100</span>
                <span className={`text-[11px] font-semibold ${
                  bistRegime.status === 'Bullish' ? 'text-emerald-500' :
                  bistRegime.status === 'Bearish' ? 'text-rose-400' : 'text-amber-400'
                }`}>
                  {language === 'tr'
                    ? (bistRegime.status === 'Bullish' ? '▲ Boğa' : bistRegime.status === 'Bearish' ? '▼ Ayı' : '▶ Nötr')
                    : (bistRegime.status === 'Bullish' ? '▲ Bull' : bistRegime.status === 'Bearish' ? '▼ Bear' : '▶ Neutral')}
                </span>
              </div>
            )}

            {/* US Regime Chip (SPY) */}
            {usRegime && (
              <div className="hidden xl:flex items-center gap-1.5 bg-slate-100 dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-lg px-2.5 py-1 text-xs shrink-0">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">SPY</span>
                <span className={`text-[11px] font-semibold ${
                  usRegime.status === 'Bullish' ? 'text-emerald-500' :
                  usRegime.status === 'Bearish' ? 'text-rose-400' : 'text-amber-400'
                }`}>
                  {language === 'tr'
                    ? (usRegime.status === 'Bullish' ? '▲ Boğa' : usRegime.status === 'Bearish' ? '▼ Ayı' : '▶ Nötr')
                    : (usRegime.status === 'Bullish' ? '▲ Bull' : usRegime.status === 'Bearish' ? '▼ Bear' : '▶ Neutral')}
                </span>
              </div>
            )}
          </div>

          {/* Right: Simple/Pro + Date Filter + Live Sync + Copilot + Add Asset */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Segmented Simple | Pro Toggle */}
            <div
              role="group"
              aria-label={language === 'tr' ? 'Görünüm Modu' : 'Display Mode'}
              className="hidden sm:flex items-center bg-slate-100 dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-0.5 rounded-lg shrink-0"
            >
              <button
                type="button"
                onClick={() => { if (!isSimpleMode) handleToggleSimpleMode(); }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors duration-150 cursor-pointer ${
                  isSimpleMode
                    ? 'bg-white dark:bg-[#162238] text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {language === 'tr' ? 'Basit' : 'Simple'}
              </button>
              <button
                type="button"
                onClick={() => { if (isSimpleMode) handleToggleSimpleMode(); }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors duration-150 cursor-pointer ${
                  !isSimpleMode
                    ? 'bg-blue-600 text-white font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Pro
              </button>
            </div>

            {/* Date Filter Trigger */}
            <button
              type="button"
              onClick={() => setIsDateFilterExpanded(prev => !prev)}
              className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-xs font-medium transition-colors duration-150 cursor-pointer shrink-0 ${
                dateFilter.preset !== 'ALL'
                  ? 'bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/35'
                  : isDateFilterExpanded
                    ? 'bg-slate-200 dark:bg-[#162238] text-slate-900 dark:text-white border-slate-300 dark:border-[#334155]'
                    : 'bg-slate-100 dark:bg-[#0F1624] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#1E293B] hover:bg-slate-200 dark:hover:bg-[#162238]'
              }`}
              title={language === 'tr' ? 'Tarih Aralığını Filtrele' : 'Filter by Date Range'}
            >
              <Calendar className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              <span className="text-[11px] hidden lg:inline">{formatFilterDisplay(dateFilter, language)}</span>
              <ChevronDown
                className={`w-3 h-3 opacity-70 transition-transform duration-150 ${isDateFilterExpanded ? 'rotate-180' : ''}`}
                strokeWidth={2}
              />
            </button>

            {/* Calm Live Sync Status Button */}
            <button
              type="button"
              onClick={() => handleTriggerSync(false)}
              disabled={isRefreshing}
              data-testid="mobile-sync-btn"
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors duration-150 cursor-pointer disabled:opacity-50 select-none shrink-0 ${
                isRefreshing
                  ? 'bg-blue-500/15 text-blue-500 border-blue-500/35'
                  : 'bg-slate-100 dark:bg-[#0F1624] text-emerald-600 dark:text-emerald-400 border-slate-200 dark:border-[#1E293B] hover:bg-slate-200 dark:hover:bg-[#162238]'
              }`}
              title={language === 'tr' ? 'Piyasa Verilerini Canlı Senkronize Et' : 'Sync Live Market Data'}
              aria-label={language === 'tr' ? 'Piyasa Verilerini Senkronize Et' : 'Sync Market Data'}
            >
              {isRefreshing ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" strokeWidth={2} />
              ) : (
                <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
              )}
              <span className="text-[11px] font-semibold">
                {isRefreshing
                  ? (language === 'tr' ? 'Yenileniyor' : 'Syncing')
                  : (language === 'tr' ? 'Canlı' : 'Live')}
              </span>
            </button>

            {/* Ambient AI Copilot Quick Drawer Trigger */}
            <button
              type="button"
              onClick={() => setIsCoPilotDrawerOpen(prev => !prev)}
              className={`flex items-center justify-center w-8 h-8 rounded-lg border transition-colors duration-150 cursor-pointer shrink-0 ${
                isCoPilotDrawerOpen || activeTab === 'assistant'
                  ? 'bg-blue-600 text-white border-blue-500'
                  : 'bg-slate-100 dark:bg-[#0F1624] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#1E293B] hover:bg-slate-200 dark:hover:bg-[#162238]'
              }`}
              title="AI Copilot"
              aria-label="AI Copilot"
            >
              <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>

            {/* Subtle Add Asset Button */}
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#0F1624] hover:bg-slate-200 dark:hover:bg-[#162238] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#1E293B] transition-colors duration-150 cursor-pointer shrink-0"
              title={language === 'tr' ? 'Yeni Takip Edilen Varlık Ekle' : 'Add Asset'}
              aria-label={language === 'tr' ? 'Varlık Ekle' : 'Add Asset'}
            >
              <Plus className="w-4 h-4" strokeWidth={2} />
            </button>
          </div>
        </header>

        {/* Mobile-Only Hub & Sub-Navigation Strip (Hidden on Desktop where SidebarNav owns navigation) */}
        <NavigationTabs
          activeTab={activeTab}
          onTabChange={handleTabChange}
          catalystsCount={catalysts.length}
          usRegime={usRegime}
          bistRegime={bistRegime}
          usdTryRate={usdTryRate}
          onOpenShortcuts={() => setIsShortcutsModalOpen(true)}
          isSimpleMode={isSimpleMode}
          onToggleSimpleMode={handleToggleSimpleMode}
        />

        {/* Calm Bottom-Right Sync Notification Toast */}
        {syncFeedback && (
          <div className="fixed bottom-20 md:bottom-5 right-4 sm:right-6 z-50 pointer-events-none animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className={`px-3.5 py-2.5 rounded-xl text-xs font-medium shadow-xl border flex items-center gap-2 backdrop-blur-md ${
              syncFeedback.type === 'success' ? 'bg-emerald-950/95 text-emerald-200 border-emerald-700/80' :
              syncFeedback.type === 'info' ? 'bg-slate-900/95 text-slate-200 border-slate-700' :
              'bg-rose-950/95 text-rose-200 border-rose-700/80'
            }`}>
              <span data-testid="sync-feedback-toast">{syncFeedback.message}</span>
            </div>
          </div>
        )}

        {/* Offline / Cellular Network Transition Notice */}
        {isOffline && (
          <div className="mx-2 sm:mx-6 lg:mx-8 mt-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs font-medium flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <WifiOff className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              <span className="truncate">
                {language === 'tr'
                  ? 'Hücresel Veri / Çevrimdışı Mod: Cihaz önbelleğindeki son veriler gösteriliyor.'
                  : 'Cellular / Offline Mode: Displaying device-cached market data.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleTriggerSync(false)}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 font-semibold text-amber-700 dark:text-amber-300 transition-colors cursor-pointer text-[11px]"
            >
              {language === 'tr' ? 'Tekrar Dene' : 'Retry'}
            </button>
          </div>
        )}

        {/* Prominent Market Correction Warning Notice (Accessible to beginners and pro) */}
        <MarketCorrectionBanner
          bistRegime={bistRegime}
          usRegime={usRegime}
          onNavigateToTab={handleTabChange}
        />

        {/* Dedicated Full Page Content Canvas with Ample Bottom Clearance for Mobile Nav */}
        <main className={`flex-1 max-w-[1720px] w-full mx-auto px-2 sm:px-6 lg:px-8 pt-2 sm:pt-3 ${activeTab === 'assistant' ? 'pb-2 md:pb-8 space-y-2' : 'pb-28 md:pb-8 space-y-5'} min-w-0 overflow-x-hidden`}>

          {/* Universal Date Filter Bar (Expandable on click or auto-shown if active) */}
          {(isDateFilterExpanded || dateFilter.preset !== 'ALL') && (
            <DateFilterBar
              currentFilter={dateFilter}
              onChange={handleDateFilterChange}
            />
          )}



        {/* TAB 0: HOME / OVERVIEW */}
        {activeTab === 'home' && (
          <HomeDashboardView
            signals={signals}
            portfolio={portfolio}
            usdTryRate={usdTryRate}
            cashBalanceTRY={cashBalance}
            onSelectTicker={handleSelectTicker}
            onNavigateTab={handleTabChange}
            lastSyncedAt={lastRefreshedAt}
          />
        )}

        {/* TAB 1: SIGNALS & SCANNER */}
        {activeTab === 'signals' && (() => {
          const activeDisplaySignals = signals.filter(sig => {
            const cleanSym = sig.symbol.replace('.IS', '').trim().toUpperCase();
            const matchedHolding = portfolio.find(p => p.symbol.replace('.IS', '').trim().toUpperCase() === cleanSym) || null;
            const userHasShares = Boolean(matchedHolding && matchedHolding.shares > 0);

            if (sig.status && sig.status !== 'open') return false;

            if (userHasShares) {
              if (turmoilGuard && selectedStrategyFilter !== 'MEAN_REVERSION' && sig.strategy.toLowerCase().includes('reversion')) {
                return false;
              }
              if (dateFilter && dateFilter.preset !== 'ALL') {
                const matchesDate = isDateInRange(sig.date, dateFilter) || isDateInRange(sig.lastConfirmedDate, dateFilter);
                if (!matchesDate) return false;
              }
              return true;
            }

            const isTargetHit = Boolean(sig.currentPrice && sig.targetPrice && sig.currentPrice >= sig.targetPrice);
            const isStoppedOut = Boolean(sig.currentPrice && sig.stopLoss && sig.currentPrice <= sig.stopLoss);
            if (isTargetHit || isStoppedOut) return false;

            const timing = calculateExitDate(sig.date, sig.strategy, false);
            if (timing.isExpired) return false;

            if (turmoilGuard && selectedStrategyFilter !== 'MEAN_REVERSION' && sig.strategy.toLowerCase().includes('reversion')) {
              return false;
            }

            if (dateFilter && dateFilter.preset !== 'ALL') {
              const matchesDate = isDateInRange(sig.date, dateFilter) || isDateInRange(sig.lastConfirmedDate, dateFilter);
              if (!matchesDate) return false;
            }

            return true;
          });
          return (
          <div className="space-y-3.5">
            {/* Single Compact Signals Status & Control Strip (Leads directly into 35/65 Split-Workspace) */}
            <div className="py-2 px-3.5 rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center flex-wrap gap-3">
                <div className="flex items-center gap-2">
                  <Activity className="w-3.5 h-3.5 text-blue-500" strokeWidth={1.75} />
                  <span className="font-semibold text-slate-900 dark:text-white">{t.signals.title}</span>
                  <span className="font-mono num-tabular text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#162238] text-slate-700 dark:text-slate-300">
                    {activeDisplaySignals.length} ({activeDisplaySignals.filter(s => s.market === 'BIST').length} BIST · {activeDisplaySignals.filter(s => s.market === 'US').length} US)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleTabChange('dividend')}
                  className="hidden md:inline-flex items-center gap-1.5 text-[11px] text-emerald-500 hover:underline cursor-pointer font-mono num-tabular"
                  title={language === 'tr' ? 'Temettü Portföyü ve Kartopu Projeksiyonunu Aç' : 'Open Dividend Portfolio & Projections'}
                >
                  <Droplets className="w-3 h-3" strokeWidth={1.75} />
                  <span>{language === 'tr' ? 'Temettü Verimi:' : 'Div Yield:'} {discountedDividendMetrics.yieldStr}</span>
                </button>
              </div>

              <div className="flex items-center flex-wrap gap-2">
                {pipelineHealth && (
                  <button
                    type="button"
                    onClick={handleRunPipelineSelfHeal}
                    disabled={isHealingPipeline}
                    className={`text-[11px] font-medium px-2.5 py-1 rounded-lg border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                      pipelineHealth.status === 'OPTIMAL'
                        ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/25 hover:bg-emerald-500/15'
                        : pipelineHealth.status === 'NEEDS_ATTENTION'
                        ? 'bg-amber-500/10 text-amber-400 border-amber-500/25 hover:bg-amber-500/15'
                        : 'bg-rose-500/10 text-rose-400 border-rose-500/25 hover:bg-rose-500/15'
                    }`}
                    title={language === 'tr' ? 'Otonom Algoritmik Tarayıcı Sağlığı & Otomatik Teşhis' : 'Autonomous Screener Health & Self-Diagnosis'}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${
                      pipelineHealth.status === 'OPTIMAL' ? 'bg-emerald-500' :
                      pipelineHealth.status === 'NEEDS_ATTENTION' ? 'bg-amber-500' : 'bg-rose-500'
                    }`} />
                    <span className="num-tabular">
                      {isHealingPipeline
                        ? (language === 'tr' ? 'Tarayıcı Çalışıyor...' : 'Scanner Running...')
                        : pipelineHealth.status === 'OPTIMAL'
                        ? (language === 'tr' ? `Tarayıcı Aktif (${pipelineHealth.openSignalsCount})` : `Scanner Active (${pipelineHealth.openSignalsCount})`)
                        : (language === 'tr' ? 'Tarayıcıyı Teşhis Et' : 'Diagnose Scanner')}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsOnboardingModalOpen(true)}
                  className="text-[11px] font-medium px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0A0F1A] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#162238] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                  title={language === 'tr' ? 'Yatırımcı Kimliği & Strateji Sihirbazı' : 'Investor Archetype & Strategy Wizard'}
                >
                  <SlidersHorizontal className="w-3 h-3 text-blue-400" strokeWidth={1.75} />
                  <span>
                    {userProfile?.lifestyle_archetype === 'passive_cashflow' ? 'Pasif Nakit Akışı' :
                     userProfile?.lifestyle_archetype === 'momentum_growth' ? 'Momentum & Büyüme' :
                     userProfile?.lifestyle_archetype === 'capital_preserver' ? 'Sermaye Koruyucu' :
                     userProfile?.lifestyle_archetype === 'balanced_compounder' ? 'Dengeli Bileşikçi' :
                     (language === 'tr' ? 'Yatırımcı Kimliği' : 'Profile')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setTurmoilGuard(!turmoilGuard)}
                  className={`text-[11px] font-medium px-2.5 py-1 rounded-lg border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                    turmoilGuard
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                      : 'bg-amber-500/10 text-amber-400 border-amber-500/25'
                  }`}
                  title={language === 'tr'
                    ? 'Piyasa çalkantısında dip arama (Mean Reversion) tuzaklarını engeller.'
                    : 'Filters out knife-catching mean reversion setups during market turmoil.'}
                >
                  <ShieldCheck className="w-3 h-3" strokeWidth={1.75} />
                  <span>{turmoilGuard ? (language === 'tr' ? 'Güvenli Mod: Açık' : 'Turmoil Guard: On') : (language === 'tr' ? 'Güvenli Mod: Kapalı' : 'Turmoil Guard: Off')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleTabChange('scorecard')}
                  className="text-[11px] font-medium text-blue-500 bg-blue-500/10 hover:bg-blue-500/15 px-2.5 py-1 rounded-lg border border-blue-500/25 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                  title={language === 'tr' ? 'Tüm taranan geçmiş işlemleri ve başarı karnesini inceleyin' : 'View all historical scanned trades and outcomes'}
                >
                  <History className="w-3 h-3" strokeWidth={1.75} />
                  <span className="num-tabular">{t.signals.scanAuditBtn} ({scannedSignals.length})</span>
                </button>
              </div>
            </div>

            {(() => {
              if (activeDisplaySignals.length === 0) {
                return (
                  <div className="p-6 sm:p-8 bg-white dark:bg-[#111827] rounded-xl border border-slate-200 dark:border-[#1E293B] space-y-5">
                    <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 text-center sm:text-left">
                      <div className="w-12 h-12 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center shrink-0">
                        <Bot className="w-6 h-6" strokeWidth={1.75} />
                      </div>
                      <div className="flex-1 space-y-1">
                        <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                            {language === 'tr' ? 'Otonom Sistem Teşhis & Kendi Kendini Onarma' : 'Autonomous System Diagnostics & Self-Healing'}
                          </h3>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 border border-rose-500/25">
                            {pipelineHealth?.status || 'EMPTY'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {language === 'tr'
                            ? 'Açık işlem havuzunda aktif kurulum bulunamadı. Tarayıcıyı anında tetikleyerek piyasayı yeniden tarayabilirsiniz.'
                            : 'No active setups found in the open pool. Dispatch the autonomous scanner to rebuild the setup pool.'}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 bg-slate-50 dark:bg-[#0B0F17] p-4 rounded-xl border border-slate-200 dark:border-[#1E293B]">
                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                          {language === 'tr' ? 'Veritabanı' : 'Database'}
                        </span>
                        <div className="text-xs font-semibold text-emerald-500 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Supabase Online</span>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                          {language === 'tr' ? 'Varlık Evreni' : 'Asset Catalog'}
                        </span>
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 font-mono num-tabular">
                          <TrendingUp className="w-3.5 h-3.5 text-blue-500" />
                          <span>{pipelineHealth?.activeAssetsCount || assets.length || 118} {language === 'tr' ? 'Hisse' : 'Stocks'}</span>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                          {language === 'tr' ? 'Piyasa Rejimi' : 'Market Regime'}
                        </span>
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                          <Globe className="w-3.5 h-3.5 text-slate-400" />
                          <span>BIST: {getLocalizedRegime(bistRegime?.status)}</span>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                          {language === 'tr' ? 'Son Tarama' : 'Last Scan'}
                        </span>
                        <div className="text-xs font-semibold text-amber-500 flex items-center gap-1.5 font-mono num-tabular">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{pipelineHealth?.hoursSinceLastSignal !== null ? `${pipelineHealth?.hoursSinceLastSignal}s` : '—'}</span>
                        </div>
                      </div>
                    </div>

                    {pipelineHealth?.issues && pipelineHealth.issues.length > 0 && (
                      <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-700 dark:text-amber-300 space-y-1">
                        <div className="font-semibold flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>{language === 'tr' ? 'Sistem Tespitleri:' : 'System Observations:'}</span>
                        </div>
                        <ul className="list-disc list-inside space-y-0.5 text-[11px] opacity-90 pl-1">
                          {pipelineHealth.issues.map((issue, i) => (
                            <li key={i}>{issue}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleRunPipelineSelfHeal}
                        disabled={isHealingPipeline}
                        className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isHealingPipeline ? 'animate-spin' : ''}`} />
                        <span>{language === 'tr' ? 'Tarayıcıyı Çalıştır' : 'Run Scanner'}</span>
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <>
                  <DailyBriefingCard
                    signals={activeDisplaySignals}
                    portfolio={portfolio}
                    onSelectTicker={handleSelectTicker}
                    lastSyncedAt={lastRefreshedAt}
                  />
                  <TradeSignalsWorkspace
                  signals={activeDisplaySignals}
                  portfolio={portfolio}
                  orbItems={orbItems}
                  usdTryRate={usdTryRate}
                  cashBalanceTRY={cashBalance}
                  onSelectTicker={handleSelectTicker}
                  onCalcSize={(s) => {
                    setCalcTrade({
                      entryPrice: s.entryPrice,
                      stopLoss: s.stopLoss,
                      targetPrice: s.targetPrice,
                      currency: s.currency as 'USD' | 'TRY',
                      symbol: s.symbol,
                    });
                    setIsCalcModalOpen(true);
                  }}
                  onOpenCoPilot={handleOpenCoPilotForSignal}
                  onTradeHolding={(h) => {
                    setSelectedHolding(h);
                    setTradeModalOpen(true);
                  }}
                  onRescan={handleRunPipelineSelfHeal}
                  isRescanning={isHealingPipeline}
                  isSimpleMode={isSimpleMode}
                />
                </>
              );
            })()}

            {!isSimpleMode && (
              <div className="pt-2">
                <AssetTable 
                  assets={assets} 
                  onSelectAsset={(asset) => {
                    setSelectedAssetForHistory(asset);
                    userSignalBuffer.recordAssetView(asset.symbol);
                  }}
                />
              </div>
            )}
          </div>
          );
        })()}

        {/* TAB 1.5: CATALYSTS & KAP DISCLOSURES */}
        {activeTab === 'catalysts' && (
          <CatalystFeedView
            catalysts={catalysts}
            portfolio={portfolio}
            signals={signals}
            dateFilter={dateFilter}
            onSelectTicker={handleSelectTicker}
            onNavigateToTab={handleTabChange}
          />
        )}

        {/* TAB 1.8: INSTITUTIONAL QUANT & PAIRS STAT-ARB */}
        {activeTab === 'quant' && (
          <QuantHubView dateFilter={dateFilter} portfolioValueTRY={totalPortfolioValueTRY} />
        )}

        {/* TAB: SCREENER & COMPARE */}
        {activeTab === 'screener' && (
          <ScreenerView
            onSelectTicker={handleSelectTicker}
            onAddAsset={() => setIsModalOpen(true)}
          />
        )}

        {/* TAB: WATCHLIST & RADAR (FAVORİLER) */}
        {activeTab === 'watchlist' && (
          <WatchlistView
            onSelectTicker={handleSelectTicker}
            onOpenScreener={() => setActiveTab('screener')}
            onAddToPortfolio={(asset) => {
              const isUsd = asset.currency === 'USD' || asset.market === 'US';
              setHoldingPrefill({
                symbol: asset.symbol,
                name: asset.name,
                market: isUsd ? 'US' : 'BIST',
                price: asset.currentPrice && asset.currentPrice > 0 ? asset.currentPrice : undefined,
                isDividend: false,
              });
              setIsHoldingModalOpen(true);
            }}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
            dividendAssets={allMarketDividends}
          />
        )}

        {/* TAB 2: MY PORTFOLIO & DCA */}
        {activeTab === 'portfolio' && (
          <div className="space-y-4">
            <PortfolioRiskDesk
              portfolio={portfolio}
              cashTry={cashBalance}
              cashUsd={cashBalanceUSD}
              usdTryRate={usdTryRate}
            />
            <PortfolioView
            portfolio={portfolio}
            signals={signals}
            realizedTrades={realizedTrades}
            orders={executedOrders}
            transfers={transfers}
            usdTryRate={usdTryRate}
            cashBalanceTRY={cashBalance}
            cashBalanceUSD={cashBalanceUSD}
            dateFilter={dateFilter}
            isSimpleMode={isSimpleMode}
            onRemoveHolding={handleRemoveHolding}
            onAddHoldingClick={() => setIsHoldingModalOpen(true)}
            onTradeHolding={(item, initialTab) => {
              setSelectedHolding(item);
              setTradeModalTab(initialTab || 'BUY');
              setTradeModalOpen(true);
            }}
            onAddTransfer={handleAddTransfer}
            onUpdateStopLoss={handleUpdateStopLoss}
            onUpdateTargetPrice={handleUpdateTargetPrice}
            onOpenCoPilot={handleOpenCoPilotForHolding}
            onToggleStrategyType={handleToggleStrategyType}
            onSelectTicker={handleSelectTicker}
            portfolioDividends={dividends}
            orbItems={orbItems}
            isGuest={!user || isDemoMode}
            userEmail={user?.email}
            isGuestCustomized={checkIsGuestCustomized()}
            syncStatus={
              isRefreshing || portfolioMutationStatus === 'PENDING'
                ? 'syncing'
                : (isOffline || portfolioMutationStatus === 'OFFLINE'
                    ? 'offline'
                    : (portfolioOfflineQueueCount > 0
                        ? 'offline_queued'
                        : (user ? 'synced' : 'local_only')))
            }
            offlineQueueCount={portfolioOfflineQueueCount}
            mutationStatus={portfolioMutationStatus}
            pendingDeposits={pendingDeposits}
            pendingWithdrawals={pendingWithdrawals}
            pendingBuys={pendingBuys}
            pendingSells={pendingSells}
            pendingDeletes={pendingDeletes}
            failedMutations={portfolioFailedActions}
            onRetryFailedMutation={handleRetryFailedMutation}
            onDiscardFailedMutation={handleDiscardFailedMutation}
            onDiscardAllFailedMutations={handleDiscardAllFailedMutations}
            onDrainQueue={drainOfflineQueue}
            onTriggerSync={() => handleTriggerSync(false)}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
            onResetToModelPortfolio={handleResetToModelPortfolio}
          />
          </div>
        )}

        {/* TAB 3: DIVIDEND TRACKER */}
        {activeTab === 'dividend' && (
          <DividendView
            dividendAssets={dividends}
            allMarketDividends={allMarketDividends}
            portfolio={portfolio}
            capitalTransfers={transfers}
            usdTryRate={usdTryRate}
            dateFilter={dateFilter}
            isAdmin={Boolean(user && !isDemoMode && isAdminUser(user))}
            accessToken={session?.access_token || null}
            onSelectTicker={handleSelectTicker}
            onImportCandidate={(cand) => {
              if (!cand.price || cand.price <= 0) {
                console.warn('Blocked adding candidate with missing or zero market price:', cand.symbol);
                return;
              }
              setHoldingPrefill({
                symbol: cand.symbol,
                name: cand.name,
                market: cand.market === 'US' ? 'US' : 'BIST',
                price: cand.price,
                shares: cand.shares && cand.shares > 0 ? cand.shares : undefined,
                isDividend: true,
              });
              setIsHoldingModalOpen(true);
            }}
          />
        )}

        {/* TAB: DIVIDEND FORECAST & COMPARATOR */}
        {activeTab === 'forecast' && (
          <DividendForecastView
            usdTryRate={usdTryRate}
            userDividendAssets={dividends}
            onSelectTicker={handleSelectTicker}
          />
        )}

        {/* TAB 4: STRATEGY SCORECARD & SCAN AUDIT */}
        {activeTab === 'scorecard' && (
          <ScorecardView 
            strategies={strategies} 
            scannedSignals={scannedSignals}
            dateFilter={dateFilter}
            onSelectTicker={handleSelectTicker}
          />
        )}

        {/* TAB 5: OPENING DIRECTION (ORB) */}
        {activeTab === 'orb' && (
          <OpeningDirectionView 
            items={orbItems}
            portfolioSymbols={new Set(portfolio.map(p => p.symbol.replace('.IS', '').toUpperCase()))}
            dateFilter={dateFilter}
            onSelectTicker={handleSelectTicker}
            onRefreshSync={async () => { await handleTriggerSync(false); }}
          />
        )}

        {/* TAB: AI ASSISTANT & MARKET COPILOT (Kept mounted to preserve ongoing generation & instant tab switching) */}
        <div className={activeTab === 'assistant' ? 'block' : 'hidden'}>
          <AiAssistantView onSelectTicker={handleSelectTicker} />
        </div>

        {/* TAB 6: HELP CENTER & USER GUIDE */}
        {activeTab === 'help' && (
          <HelpCenterView
            onNavigateToTab={handleTabChange}
            onOpenSettings={() => setIsSettingsSheetOpen(true)}
          />
        )}

        <RegulatoryDisclaimer
          variant="compact"
          context={activeTab === 'signals' ? 'signals' : activeTab === 'assistant' ? 'ai' : 'general'}
          className="mt-6 mb-2"
        />
      </main>

      {/* Mobile Sticky Bottom Navigation (< 768px) */}
      <MobileBottomNav
        activeTab={activeTab}
        onTabChange={handleTabChange}
        catalystsCount={catalysts.length}
        isSimpleMode={isSimpleMode}
        onToggleSimpleMode={handleToggleSimpleMode}
        onTriggerSync={handleTriggerSync}
        isRefreshing={isRefreshing}
      />

      <AddAssetModal 
        isOpen={isModalOpen} 
        onClose={() => setIsModalOpen(false)} 
        onSuccess={() => {
          console.log('Asset added successfully.');
          handleTriggerSync();
        }}
      />

      <AddHoldingModal
        isOpen={isHoldingModalOpen}
        onClose={() => {
          setIsHoldingModalOpen(false);
          setHoldingPrefill(null);
        }}
        onAddHolding={handleAddHolding}
        availableAssets={assets}
        prefillAsset={holdingPrefill}
      />

      <TradeHoldingModal
        isOpen={tradeModalOpen}
        holding={selectedHolding}
        recentOrders={executedOrders}
        pendingSellShares={
          selectedHolding && !isDemoMode && user
            ? getPendingSellSharesForPosition(user.id, selectedHolding.id, {
                symbol: selectedHolding.symbol,
              })
            : 0
        }
        onClose={() => {
          setTradeModalOpen(false);
          setSelectedHolding(null);
        }}
        onBuyMore={handleBuyMoreHolding}
        onSell={handleSellHolding}
        initialTab={tradeModalTab}
      />

      {selectedAssetForHistory && (
        <AssetHistoryModal
          isOpen={!!selectedAssetForHistory}
          onClose={() => setSelectedAssetForHistory(null)}
          asset={selectedAssetForHistory}
        />
      )}

      <OnboardingWizardModal
        isOpen={isOnboardingModalOpen}
        onClose={() => setIsOnboardingModalOpen(false)}
        currentProfile={userProfile}
        onProfileSaved={(newProf) => {
          setUserProfile(newProf);
        }}
      />

      <PositionCalculatorModal
        isOpen={isCalcModalOpen}
        onClose={() => setIsCalcModalOpen(false)}
        selectedTrade={calcTrade}
        onSelectTicker={handleSelectTicker}
      />

      <AiTradeCoPilotModal
        isOpen={!!coPilotAsset}
        onClose={() => setCoPilotAsset(null)}
        asset={coPilotAsset}
        onUpdateStopLoss={handleUpdateStopLoss}
        onTradeHolding={(holding) => {
          setSelectedHolding(holding);
          setTradeModalOpen(true);
        }}
      />

      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
      />

      <KeyboardShortcutsModal
        isOpen={isShortcutsModalOpen}
        onClose={() => setIsShortcutsModalOpen(false)}
      />

      <ReportsArchiveModal
        isOpen={isReportsModalOpen}
        onClose={() => setIsReportsModalOpen(false)}
      />

      <CommandPaletteModal
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        assets={assets}
        onNavigateTab={(tab) => handleTabChange(tab as TabId)}
        onSelectTicker={handleSelectTicker}
        onOpenCoPilotDrawer={() => setIsCoPilotDrawerOpen(true)}
        onTriggerSync={() => handleTriggerSync(false)}
        onOpenReports={() => setIsReportsModalOpen(true)}
      />

      {/* Slide-Over AI Co-Pilot Drawer (Bottom Sheet on Mobile, Right Drawer on Desktop) */}
      {isCoPilotDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="copilot-drawer-title"
          className="fixed inset-0 z-[95] flex items-end sm:items-stretch sm:justify-end animate-in fade-in duration-150"
        >
          <div
            onClick={() => setIsCoPilotDrawerOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />
          <aside
            ref={coPilotDrawerRef}
            className="relative z-10 w-full sm:w-[480px] lg:w-[540px] h-[88dvh] sm:h-full overflow-hidden rounded-t-3xl sm:rounded-none bg-white dark:bg-[#0F1624] border-t sm:border-t-0 sm:border-l border-slate-200 dark:border-[#1E293B] shadow-2xl flex flex-col animate-in slide-in-from-bottom sm:slide-in-from-right duration-200"
          >
            <div className="sm:hidden w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600/80 mx-auto mt-2.5 shrink-0" />
            <div className="px-4 py-3 border-b border-slate-200 dark:border-[#1E293B] flex items-center justify-between bg-indigo-500/8 dark:bg-[#162238]/60 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-indigo-500 dark:text-indigo-400" strokeWidth={1.75} />
                </div>
                <div>
                  <h3 id="copilot-drawer-title" className="text-sm font-semibold text-slate-900 dark:text-white">
                    {language === 'tr' ? 'AI Piyasa & Portföy Copilot' : 'AI Market & Portfolio Copilot'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {language === 'tr' ? 'Mevcut ekranınızı kaybetmeden anlık analiz' : 'Contextual sidecar assistant'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsCoPilotDrawerOpen(false);
                    handleTabChange('assistant');
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25 hover:bg-indigo-500/20 transition-colors cursor-pointer"
                  title={language === 'tr' ? 'Tam Ekranda Aç' : 'Expand Fullscreen'}
                >
                  {language === 'tr' ? 'Tam Ekran' : 'Expand'}
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => setIsCoPilotDrawerOpen(false)}
                  aria-label={language === 'tr' ? 'Kapat' : 'Close'}
                  className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#162238] font-bold cursor-pointer transition-colors"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-2 sm:p-3">
              <AiAssistantView compact onSelectTicker={handleSelectTicker} />
            </div>
          </aside>
        </div>
      )}

      {/* Mobile Settings & Profile Slide-Up Action Sheet */}
      {isSettingsSheetOpen && (
        <div className="fixed inset-0 z-50 md:hidden animate-in fade-in duration-200">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
            onClick={() => setIsSettingsSheetOpen(false)}
          />
          <div className="fixed bottom-0 left-0 right-0 max-h-[85vh] bg-white dark:bg-[#0a0f1d] rounded-t-3xl border-t border-slate-200 dark:border-slate-800 p-5 shadow-2xl z-50 space-y-4 animate-in slide-in-from-bottom duration-250 safe-bottom">
            <div className="w-12 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />

            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <span className="text-lg">⚙️</span>
                <h3 className="text-base font-black text-gray-900 dark:text-white">
                  {language === 'tr' ? 'Uygulama Ayarları & Profil' : 'Settings & Profile'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsSheetOpen(false)}
                className="w-7 h-7 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500 hover:text-gray-900 dark:hover:text-white font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Section 1: User Account */}
            <div className="bg-gray-50 dark:bg-gray-800/60 rounded-2xl p-3.5 border border-gray-200 dark:border-gray-700/60 space-y-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-gray-400 block">
                {language === 'tr' ? 'Kullanıcı Hesabı' : 'Account'}
              </span>
              {user ? (
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0"></span>
                    <span className="text-xs font-bold text-gray-900 dark:text-white truncate">
                      {user.email}
                    </span>
                  </div>
                  <button
                    onClick={() => {
                      signOut();
                      setIsSettingsSheetOpen(false);
                    }}
                    className="px-2.5 py-1 text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 rounded-xl border border-rose-200 dark:border-rose-900/50 cursor-pointer"
                  >
                    {language === 'tr' ? 'Çıkış Yap' : 'Sign Out'}
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-purple-700 dark:text-purple-300">
                      👀 {language === 'tr' ? 'Model Portföy Modu' : 'Demo Mode'}
                    </span>
                    <p className="text-[10px] text-gray-400">
                      {language === 'tr' ? 'Kendi portföyünüz için giriş yapın' : 'Sign in to access your portfolio'}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setIsSettingsSheetOpen(false);
                      setIsAuthModalOpen(true);
                    }}
                    className="px-3 py-1.5 text-xs font-black text-white bg-blue-600 rounded-xl shadow-xs cursor-pointer"
                  >
                    {language === 'tr' ? 'Giriş Yap' : 'Sign In'}
                  </button>
                </div>
              )}
            </div>

            {/* Section 2: Language Selector */}
            <div className="bg-gray-50 dark:bg-gray-800/60 rounded-2xl p-3.5 border border-gray-200 dark:border-gray-700/60 space-y-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-gray-400 block">
                {language === 'tr' ? 'Dil Seçimi' : 'Language'}
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLanguage('tr')}
                  className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                    language === 'tr'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                  }`}
                >
                  <span>🇹🇷</span>
                  <span>Türkçe</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('en')}
                  className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                    language === 'en'
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                  }`}
                >
                  <span>🇬🇧</span>
                  <span>English</span>
                </button>
              </div>
            </div>

            {/* Section 3: Gemini AI API Key (Optional) */}
            <div className="bg-gray-50 dark:bg-gray-800/60 rounded-2xl p-3.5 border border-gray-200 dark:border-gray-700/60 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-purple-600 dark:text-purple-400">
                  {language === 'tr' ? '🤖 Gemini AI Danışman Motoru' : '🤖 Gemini AI Engine'}
                </span>
                <span className="text-[9px] px-2 py-0.5 rounded-full font-bold bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300">
                  {geminiApiKey ? (language === 'tr' ? '✓ Bağlı' : '✓ Active') : (language === 'tr' ? 'İsteğe Bağlı' : 'Optional')}
                </span>
              </div>
              <p className="text-[10px] text-gray-500">
                {language === 'tr'
                  ? 'Kendi Google Gemini API anahtarınızı girerek tüm sektörler ve hisseler için canlı LLM akıl yürütmesini etkinleştirebilirsiniz.'
                  : 'Enter your Google Gemini API key to enable live LLM reasoning for any sector or stock.'}
              </p>
              <div className="flex items-center gap-1.5">
                <input
                  type="password"
                  value={geminiApiKey}
                  onChange={(e) => {
                    const val = e.target.value.trim();
                    setGeminiApiKey(val);
                    if (val) {
                      localStorage.setItem('gemini_api_key', val);
                    } else {
                      localStorage.removeItem('gemini_api_key');
                    }
                  }}
                  placeholder="AIzaSy..."
                  className="flex-1 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-xs font-mono text-gray-900 dark:text-white"
                />
                {geminiApiKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setGeminiApiKey('');
                      localStorage.removeItem('gemini_api_key');
                    }}
                    className="p-1.5 text-xs text-rose-500 hover:text-rose-600 font-bold"
                    title={language === 'tr' ? 'Anahtarı Sil' : 'Clear Key'}
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {/* Section 4: Deep Web Crawler */}
            <div className="bg-gray-50 dark:bg-gray-800/60 rounded-2xl p-3.5 border border-gray-200 dark:border-gray-700/60 space-y-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-gray-400 block">
                {language === 'tr' ? 'Veri Motoru' : 'Data Engine'}
              </span>
              <button
                type="button"
                onClick={() => {
                  handleTriggerSync(true);
                  setIsSettingsSheetOpen(false);
                }}
                disabled={isRefreshing}
                className="w-full py-2.5 px-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30 text-xs font-bold flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
              >
                <span>⚡</span>
                <span>{language === 'tr' ? 'Derin Web Taraması Başlat (KAP & Yahoo)' : 'Run Deep Web Crawler'}</span>
              </button>
            </div>

            {/* Section 4: System Connection Status */}
            <div className="flex items-center justify-between text-[11px] text-gray-400 pt-1 px-1">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>{t.common.connected}</span>
              </span>
              {lastRefreshedAt && <span>Son yenilenme: {lastRefreshedAt}</span>}
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
