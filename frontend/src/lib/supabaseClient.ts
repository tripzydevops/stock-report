import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://erzxltcalghadzfevfjx.supabase.co';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVyenhsdGNhbGdoYWR6ZmV2Zmp4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAwODQxMzEsImV4cCI6MjEwNTY2MDEzMX0.dEQ91ShlS9PBWUwF9U6hDuTqZBwlF3_nZNsjqfIifrI';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
  global: {
    fetch: (url, options = {}) => {
      // 9-second timeout for mobile networks to prevent hanging on network switch
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 9000);
      let signal: AbortSignal = controller.signal;
      if (options.signal) {
        if (typeof AbortSignal.any === 'function') {
          signal = AbortSignal.any([options.signal, controller.signal]);
        } else {
          // Fallback: listen to caller signal and abort controller
          if (options.signal.aborted) {
            controller.abort();
          } else {
            options.signal.addEventListener('abort', () => controller.abort(), { once: true });
          }
        }
      }

      return fetch(url, {
        ...options,
        signal,
      }).finally(() => {
        clearTimeout(timeoutId);
      });
    },
  },
});

export interface LiveAsset {
  id: string;
  symbol: string;
  name: string;
  market: 'US' | 'BIST' | 'TEFAS';
  price: number;
  changePercent: number;
  rsi: number;
  emaStatus: string;
  volumeRatio: number;
  high52w?: number;
  low52w?: number;
}

export interface AssetData {
  id: string;
  symbol: string;
  name: string;
  market: string;
  price: number;
  changePercent: number;
  rsi: number;
  emaStatus: 'Above 200 EMA' | 'Below 200 EMA' | 'Near 50 EMA' | string;
  volumeRatio: number;
  high52w?: number;
  low52w?: number;
  currency?: string;
}

export interface LiveSignal {
  symbol: string;
  name: string;
  strategy: string;
  entryPrice: number;
  stopLoss: number;
  targetPrice: number;
  confidence: number;
  rationale: string;
  market: string;
  date: string;
  currency: string;
  riskReward?: number;
}

export interface RecoveryEvent {
  eventType: string;
  eventDate: string;
  referenceLevel: number;
  observedPrice: number;
  sessionsSinceSignal: number;
  sessionsSinceExit: number;
}

export interface RecoveryTracking {
  originalExitDate: string;
  originalExitStatus: 'expired' | 'stopped_out' | string;
  entryReference: number;
  prePullbackLevel?: number | null;
  originalTarget1?: number | null;
  originalTarget2?: number | null;
  trackingStatus: 'ACTIVE' | 'COMPLETED' | string;
  hasRecoveredEntry?: boolean;
  hasRecoveredPrePullback?: boolean;
  hasReachedTargetAfterExit?: boolean;
  events?: RecoveryEvent[];
}

export interface ScannedTradeSignal {
  id: string;
  symbol: string;
  name: string;
  market: 'BIST' | 'US' | string;
  strategy: string;
  signalDate: string;
  entryPrice: number;
  stopLoss: number;
  targetPrice: number;
  riskReward: number;
  confidence: number;
  aiConvictionScore?: number;
  status: 'open' | 'target_hit' | 'stopped_out' | 'expired' | 'invalidated';
  outcomePnlPct?: number | null;
  closedAt?: string | null;
  recoveryTracking?: RecoveryTracking;
  isReconfirmed?: boolean;
  lastConfirmedDate?: string;
  aiRationale: string;
  currency: 'TRY' | 'USD';
  direction?: 'LONG' | 'SHORT' | string;
  entryMode?: string;
  target1?: number;
  target2?: number;
  triggerReasons?: string[];
  failedChecks?: string[];
  invalidation?: string;
  marketContext?: {
    benchmark?: string;
    regime?: string;
    relative_strength_20d?: number | null;
    [key: string]: any;
  };
  risk?: {
    atr_14?: number;
    stop_distance_pct?: number;
    max_position_pct?: number;
    invalidation_level?: number;
    [key: string]: any;
  };
}

export interface PortfolioItem {
  id?: string;
  symbol: string;
  name: string;
  market: string;
  shares: number;
  entryPrice: number;
  adjustedBreakEven?: number;
  currentPrice: number;
  currency: string;
  totalCost: number;
  currentValue: number;
  pnlAmount: number;
  pnlPercent: number;
  stopLoss: number;
  targetPrice?: number;
  distanceToStop: number;
  isDividend: boolean;
  dcaZone: 'BUY' | 'PAUSE' | 'HOLD';
  dcaRationale: string;
  entryDate?: string;
  strategyType?: string;
}

export interface DividendAsset {
  symbol: string;
  name: string;
  shares: number;
  currentPrice: number | null;
  entryPrice: number;
  currency: string;
  dividendYield: number | null;
  yieldOnCost: number | null;
  annualPayout: number | null;
  monthlyPayout: number | null;
  payoutRatio: number;
  safetyRating: 'A' | 'B' | 'C';
  frequency: string;
  nextExDate?: string;
  nextPaymentDate?: string;
  estimatedNextDPS?: number | null;
  estimatedNextPayout?: number | null;
  payoutMonth?: string;
  paymentStatus?: 'Estimated' | 'Confirmed';
  isConfirmed?: boolean;
  grossAmount?: number | null;
  netAmount?: number | null;
  isHeld?: boolean;
  market?: 'BIST' | 'US';
  source?: string;
  updatedAt?: string;
  announcementId?: string;
  announcementUrl?: string;
  declaredAt?: string;
  sector?: string | null;
}

export interface StrategyStat {
  strategy: string;
  totalTrades: number;
  winRate: number;
  profitFactor: number;
  avgGain: number;
  avgLoss: number;
  expectancy: number;
}

export interface OpeningDirectionItem {
  symbol: string;
  market: string;
  gapPercent: number;
  gapType: 'Gap Up & Go' | 'Gap & Fade' | 'Flat Open' | 'Gap Down';
  orbStatus: 'Broke High' | 'Broke Low' | 'Inside Range';
  bias: 'Strong Bullish' | 'Bullish' | 'Neutral' | 'Bearish';
  volumeSpike: boolean;
}

export interface RealizedTrade {
  id: string;
  symbol: string;
  name: string;
  market: string;
  currency: string;
  sharesSold: number;
  entryPrice: number;
  exitPrice: number;
  realizedPnl: number;
  realizedPnlPercent: number;
  closeDate: string;
  // Execution Discipline & Counterfactual Tracking
  recommendedTargetPrice?: number;
  targetPnl?: number;
  targetPnlPercent?: number;
  currentPrice?: number;
  leftOnTableAmount?: number;
  disciplineCapturePct?: number;
  executionVerdict?: 'TARGET_HIT' | 'PULLBACK_PROTECTED' | 'RUNNING' | 'STOPPED_OUT' | 'NO_SIGNAL';
  aiTargetNote?: string;
}

export interface ExecutedOrder {
  id: string;
  ref: string;
  symbol: string;
  name: string;
  market: string;
  side: 'BUY' | 'SELL';
  orderType: string;
  quantity: number;
  price: number;
  totalValue: number;
  currency: string;
  dateTime: string;
  executedAt?: string;
  status: 'Filled' | 'Pending' | 'Cancelled' | 'Rejected' | string;
  dcaNote?: string;
}

export interface CapitalTransfer {
  id: string;
  transferType: 'DEPOSIT' | 'WITHDRAWAL' | 'DIVIDEND';
  amount: number;
  currency: string;
  transferDate: string;
  fxRate?: number | null;
  notes?: string;
}

export interface MarketCatalyst {
  id: string;
  symbol: string;
  market: 'BIST' | 'US';
  category: string;
  title: string;
  details?: string;
  aiVerdict: 'Bullish' | 'Bearish' | 'Neutral';
  aiTakeaway: string;
  impactScore?: number | null;
  source?: string;
  sourceUrl?: string;
  publishedAt: string;
  similarity?: number | null;
}

