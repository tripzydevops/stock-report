import type { CapitalTransfer } from './supabaseClient';

/**
 * Canonical ticker key for matching holdings and dividend ledger tags.
 * Strips the `.IS` exchange suffix for BIST tickers while preserving US share-class
 * dots/dashes such as `BRK.B` or `BF-B`.
 */
export function normalizeTickerKey(symbol: string): string {
  const trimmed = (symbol || '').trim().toUpperCase();
  if (!trimmed) return '';
  return trimmed.endsWith('.IS') ? trimmed.slice(0, -3) : trimmed;
}

/**
 * Extracts the ticker symbol from a dividend transfer note tag:
 * - `[DIVIDEND:portfolio:SYMBOL:exDate]` (3 parts)
 * - `[DIVIDEND:SYMBOL:exDate]` (legacy 2 parts)
 *
 * Handles symbols with dots or dashes (e.g., `BRK.B`, `BF-B`, `THYAO.IS`, `TCELL.IS`)
 * and returns `null` safely on malformed or missing fields.
 */
export function extractDividendSymbolFromNote(notes?: string | null): string | null {
  if (!notes || typeof notes !== 'string') return null;
  const match = notes.match(/\[DIVIDEND:([^\]]+)\]/i);
  if (!match || !match[1]) return null;
  const parts = match[1].split(':').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  // Legacy 2-part format: [DIVIDEND:SYMBOL:YYYY-MM-DD]
  // Standard 3-part format: [DIVIDEND:portfolio:SYMBOL:YYYY-MM-DD]
  const raw = parts.length === 2 ? parts[0] : parts[1];
  if (!raw) return null;
  return normalizeTickerKey(raw);
}

export interface TickerConfirmedDividends {
  symbolKey: string;
  /** Total confirmed net dividends in TRY, converted using each payout's payment-time fxRate. */
  amountTRY: number;
  /** Total confirmed net dividends in USD, converted using each payout's payment-time fxRate. */
  amountUSD: number;
  /** Sum in the ticker's primary payout currency (useful for displaying native USD/TRY). */
  nativeAmount: number;
  nativeCurrency: 'USD' | 'TRY';
  payoutCount: number;
  usedFallbackFx: boolean;
  /** True when any payout used a fallback FX rate or carries the `[FX_APPROX]` tag in notes. */
  hasApproxFx: boolean;
}

export interface ConfirmedDividendSummary {
  bySymbol: Record<string, TickerConfirmedDividends>;
  /** Confirmed dividends whose note did not contain a parseable `[DIVIDEND:...]` tag. */
  unattributedTRY: number;
  unattributedUSD: number;
  /** Exact sum across all confirmed DIVIDEND transfers (attributed + unattributed). */
  totalTRY: number;
  totalUSD: number;
}

/**
 * Aggregates confirmed `DIVIDEND` ledger entries per ticker.
 * Uses each transfer's stored payment-time `fxRate` for cross-currency conversion,
 * falling back to `fallbackUsdTryRate` only when `fxRate` is missing or invalid.
 *
 * Note: Ledger payouts are NET of withholding tax.
 */
export function aggregateConfirmedDividendsBySymbol(
  transfers: CapitalTransfer[],
  fallbackUsdTryRate: number
): ConfirmedDividendSummary {
  const safeFallbackFx = fallbackUsdTryRate > 0 ? fallbackUsdTryRate : 1;
  const bySymbol: Record<string, TickerConfirmedDividends> = {};
  let unattributedTRY = 0;
  let unattributedUSD = 0;
  let totalTRY = 0;
  let totalUSD = 0;

  for (const t of transfers) {
    if (t.transferType !== 'DIVIDEND') continue;
    const amount = Number(t.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    const currency = (t.currency || 'TRY').trim().toUpperCase() === 'USD' ? 'USD' : 'TRY';
    const hasStoredFx = t.fxRate != null && Number.isFinite(Number(t.fxRate)) && Number(t.fxRate) > 0;
    const fx = hasStoredFx ? Number(t.fxRate) : safeFallbackFx;

    const amountTRY = currency === 'USD' ? amount * fx : amount;
    const amountUSD = currency === 'USD' ? amount : amount / fx;

    totalTRY += amountTRY;
    totalUSD += amountUSD;

    const symKey = extractDividendSymbolFromNote(t.notes);
    if (!symKey) {
      unattributedTRY += amountTRY;
      unattributedUSD += amountUSD;
      continue;
    }

    if (!bySymbol[symKey]) {
      bySymbol[symKey] = {
        symbolKey: symKey,
        amountTRY: 0,
        amountUSD: 0,
        nativeAmount: 0,
        nativeCurrency: currency,
        payoutCount: 0,
        usedFallbackFx: false,
        hasApproxFx: false,
      };
    }

    const entry = bySymbol[symKey];
    entry.amountTRY += amountTRY;
    entry.amountUSD += amountUSD;
    entry.payoutCount += 1;
    const isTaggedApprox = typeof t.notes === 'string' && /\[FX_APPROX\]/i.test(t.notes);
    if (!hasStoredFx) {
      entry.usedFallbackFx = true;
      entry.hasApproxFx = true;
    } else if (isTaggedApprox) {
      entry.hasApproxFx = true;
    }

    if (entry.nativeCurrency === currency) {
      entry.nativeAmount += amount;
    } else if (entry.nativeCurrency === 'USD') {
      entry.nativeAmount += amountUSD;
    } else {
      entry.nativeAmount += amountTRY;
    }
  }

  return {
    bySymbol,
    unattributedTRY,
    unattributedUSD,
    totalTRY,
    totalUSD,
  };
}

export interface HoldingTotalReturn {
  /** Remaining shares' cost basis (`shares * entryPrice`) in the holding's native currency. */
  costBasis: number;
  /** Unrealized price P&L (`currentValue - costBasis`) in the holding's native currency. */
  pricePnl: number;
  /** Confirmed net dividends received for this ticker in the holding's native currency. */
  dividendsNative: number;
  /** Confirmed net dividends in TRY (using payment-time FX). */
  dividendsTRY: number;
  /** Confirmed net dividends in USD (using payment-time FX). */
  dividendsUSD: number;
  /** Price P&L + Confirmed Net Dividends in the holding's native currency. */
  totalReturn: number;
  /** `(pricePnl / costBasis) * 100` using remaining shares' cost basis. */
  priceReturnPct: number;
  /** `(dividendsNative / costBasis) * 100` using remaining shares' cost basis. */
  dividendReturnPct: number;
  /** `(totalReturn / costBasis) * 100` using remaining shares' cost basis. */
  totalReturnPct: number;
  payoutCount: number;
}

/**
 * Computes per-holding Total Return in the holding's native currency.
 *
 * Denominator convention (used consistently across PortfolioView and DividendView):
 * `costBasis = currentShares * avgEntryPrice` (remaining shares' cost basis).
 *
 * Double-counting guardrail: This is a per-holding attribution metric. Portfolio-level
 * True Lifetime ROI already includes dividends in cash/reinvested shares, so per-holding
 * Total Return must never be added on top of portfolio cash.
 */
export function computeHoldingTotalReturn(params: {
  shares: number;
  entryPrice: number;
  currentPrice: number;
  currency?: string;
  confirmedDividends?: TickerConfirmedDividends | null;
}): HoldingTotalReturn {
  const shares = Number.isFinite(params.shares) ? params.shares : 0;
  const entryPrice = Number.isFinite(params.entryPrice) ? params.entryPrice : 0;
  const currentPrice = Number.isFinite(params.currentPrice) ? params.currentPrice : 0;
  const isUsd = (params.currency || 'TRY').trim().toUpperCase() === 'USD';

  const costBasis = shares * entryPrice;
  const currentValue = shares * currentPrice;
  const pricePnl = currentValue - costBasis;

  const div = params.confirmedDividends;
  const dividendsTRY = div ? div.amountTRY : 0;
  const dividendsUSD = div ? div.amountUSD : 0;
  const dividendsNative = div ? (isUsd ? div.amountUSD : div.amountTRY) : 0;

  const totalReturn = pricePnl + dividendsNative;
  const priceReturnPct = costBasis > 0 ? (pricePnl / costBasis) * 100 : 0;
  const dividendReturnPct = costBasis > 0 ? (dividendsNative / costBasis) * 100 : 0;
  const totalReturnPct = costBasis > 0 ? (totalReturn / costBasis) * 100 : 0;

  return {
    costBasis,
    pricePnl,
    dividendsNative,
    dividendsTRY,
    dividendsUSD,
    totalReturn,
    priceReturnPct,
    dividendReturnPct,
    totalReturnPct,
    payoutCount: div ? div.payoutCount : 0,
  };
}

/**
 * Selects the latest valid close on or before `payDate` (strictly `barDate <= payDate`,
 * never look-ahead). Used for historical payment-date USD/TRY FX resolution.
 */
export function pickHistoricalRateOnOrBeforeDate(
  timestampsSec: number[],
  closes: Array<number | null | undefined>,
  payDate: string
): number | null {
  const dateKey = (payDate || '').slice(0, 10);
  if (!dateKey || !Array.isArray(timestampsSec) || !Array.isArray(closes)) return null;
  let bestDate = '';
  let bestRate: number | null = null;
  const len = Math.min(timestampsSec.length, closes.length);
  for (let i = 0; i < len; i++) {
    const ts = timestampsSec[i];
    const c = closes[i];
    if (!Number.isFinite(ts) || c == null || !Number.isFinite(c) || c <= 0) continue;
    const barDate = new Date(ts * 1000).toISOString().slice(0, 10);
    if (barDate <= dateKey && barDate >= bestDate) {
      bestDate = barDate;
      bestRate = Number(c.toFixed(4));
    }
  }
  return bestRate;
}

export interface PriceBar {
  date: string;
  close: number;
}

export interface AssetDividendRow {
  ex_date: string;
  amount?: number | string | null;
  gross_amount?: number | string | null;
  net_amount?: number | string | null;
  review_status?: string | null;
}

export interface ReturnSeriesPoint {
  date: string;
  pricePct: number;
  totalReturnPct: number;
}

/**
 * Resolves the effective per-share dividend from a live `asset_dividends` row.
 * Prefers `gross_amount` (standard for market total-return comparison), falling back
 * to `amount` and then `net_amount` when upstream rows store 0 in `amount`.
 */
export function resolveAssetDividendPerShare(row: AssetDividendRow): number {
  if (row.review_status && row.review_status.toLowerCase() === 'rejected') return 0;
  const candidates = [row.gross_amount, row.amount, row.net_amount];
  for (const c of candidates) {
    if (c == null) continue;
    const n = Number(c);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

/**
 * Builds normalized Price Return (%) and Dividend-Reinvested Total Return (%) series
 * anchored strictly to `bars[0].date` .. `bars[bars.length - 1].date`.
 *
 * Reinvestment rule:
 * - Only dividends with `ex_date > windowStart && ex_date <= windowEnd` are included
 *   (buying at `windowStart` close is already ex-dividend for `ex_date === windowStart`).
 * - Each eligible dividend is reinvested at the close of the first bar on or after its `ex_date`:
 *   `shares *= (1 + divPerShare / bar.close)`.
 * - Missing or empty dividend arrays yield `totalReturnPct === pricePct` identically.
 */
export function buildDividendAdjustedSeries(
  bars: PriceBar[],
  dividends?: AssetDividendRow[] | null
): ReturnSeriesPoint[] {
  if (!bars || bars.length === 0) return [];

  const validBars = bars
    .filter((b) => b && typeof b.date === 'string' && Number.isFinite(b.close) && b.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (validBars.length === 0) return [];

  const windowStart = validBars[0].date;
  const windowEnd = validBars[validBars.length - 1].date;
  const baseClose = validBars[0].close;

  const eligibleDivs = (dividends || [])
    .map((d) => ({
      exDate: typeof d.ex_date === 'string' ? d.ex_date.slice(0, 10) : '',
      perShare: resolveAssetDividendPerShare(d),
    }))
    .filter((d) => d.exDate && d.perShare > 0 && d.exDate > windowStart && d.exDate <= windowEnd)
    .sort((a, b) => a.exDate.localeCompare(b.exDate));

  let shares = 1;
  let divIdx = 0;
  const out: ReturnSeriesPoint[] = [];

  for (let i = 0; i < validBars.length; i++) {
    const bar = validBars[i];

    // Reinvest any dividends whose ex_date fell on or before this bar (and strictly after windowStart)
    while (divIdx < eligibleDivs.length && eligibleDivs[divIdx].exDate <= bar.date) {
      shares *= 1 + eligibleDivs[divIdx].perShare / bar.close;
      divIdx++;
    }

    const pricePct = Number((((bar.close - baseClose) / baseClose) * 100).toFixed(2));
    const totalReturnPct = Number((((shares * bar.close - baseClose) / baseClose) * 100).toFixed(2));

    out.push({
      date: bar.date,
      pricePct,
      totalReturnPct,
    });
  }

  return out;
}
