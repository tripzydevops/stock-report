import type { StockFundamentals } from '../AssetHistoryModal';
import type {
  aggregateConfirmedDividendsBySymbol,
  AssetDividendRow,
} from '../../lib/totalReturnMath';
import type { GradeTone } from '../../lib/stockWorkspaceHelpers';

export type SymbolDividendEntry = ReturnType<typeof aggregateConfirmedDividendsBySymbol>['bySymbol'][string];

export type WorkspaceTab = 'summary' | 'financials' | 'dividends' | 'technicals';
export type RangeKey = '1M' | '3M' | '6M' | '1Y' | 'YTD';
export type FinPeriod = 'quarterly' | 'annual' | 'ltm';

export interface OhlcBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface AssetDividendFull extends AssetDividendRow {
  payment_date?: string | null;
  currency?: string | null;
  yield_pct?: number | null;
  payout_ratio?: number | null;
  frequency?: string | null;
}

export interface TradeSignalRecord {
  id: string;
  strategy: string;
  status: string;
  signal_date: string;
  entry_price: number | null;
  stop_loss: number | null;
  target_1: number | null;
  target_2: number | null;
  risk_reward_ratio: number | null;
  confidence_score: number | null;
}

export interface UserHoldingRecord {
  id: string;
  shares: number;
  entryPrice: number;
  currency: string;
  bucket?: string | null;
  isDividend: boolean;
}

export interface ExtendedFundamentals extends StockFundamentals {
  financialsSource?: 'sec_edgar' | 'isyatirim' | 'yfinance' | string;
}

export interface TechSnapshot {
  ema200: number | null;
  aboveEma200: boolean | null;
  ema20Hi: number;
  ema20Lo: number;
  channelState: 'BREAKOUT' | 'BELOW' | 'HOLDING';
}

export function fmtCompact(val: number | null | undefined, prefix = '', suffix = '', digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const num = Number(val);
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}${prefix}${(abs / 1e12).toFixed(digits)}T${suffix}`;
  if (abs >= 1e9) return `${sign}${prefix}${(abs / 1e9).toFixed(digits)}B${suffix}`;
  if (abs >= 1e6) return `${sign}${prefix}${(abs / 1e6).toFixed(digits)}M${suffix}`;
  if (abs >= 1e3 && !suffix) return `${sign}${prefix}${(abs / 1e3).toFixed(digits)}k`;
  return `${sign}${prefix}${abs.toFixed(digits)}${suffix}`;
}

export function fmtMoney(val: number | null | undefined, curr = 'USD'): string {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const sym = curr.toUpperCase() === 'TRY' ? '₺' : curr.toUpperCase() === 'EUR' ? '€' : '$';
  const abs = Math.abs(Number(val));
  const sign = Number(val) < 0 ? '-' : '';
  return `${sign}${sym}${abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function gradeBadgeClass(tone: GradeTone): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
    case 'sky':
      return 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30';
    case 'amber':
      return 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30';
    case 'rose':
      return 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30';
    default:
      return 'bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-300 dark:border-slate-700';
  }
}
