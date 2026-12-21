import { requireAdminSupabase, hasServiceRoleKey } from './supabaseServer';
import { calculateBistTPlus2Settlement } from './bistCalendar';
import YahooFinance from 'yahoo-finance2';
import { upsertDividendEvent } from './dividendPersistence';
import { pickHistoricalRateOnOrBeforeDate } from './totalReturnMath';

const yf = new YahooFinance({ suppressNotices: ['yahooSurvey'] });

/**
 * Infers dividend payout frequency from historical ex-dates using median spacing
 * (handles newly launched monthly ETFs as well as full-year histories).
 */
export function inferDividendFrequency(
  exDates: string[],
  isBist: boolean
): { frequency: 'Monthly' | 'Quarterly' | 'Semi-Annual' | 'Annual'; freqDiv: number } {
  const uniqueMs = Array.from(
    new Set(
      (exDates || [])
        .map((d) => Date.parse(`${String(d).slice(0, 10)}T00:00:00Z`))
        .filter((ms) => Number.isFinite(ms))
    )
  ).sort((a, b) => a - b);

  if (uniqueMs.length >= 2) {
    const recent = uniqueMs.slice(-13);
    const gaps: number[] = [];
    for (let i = 1; i < recent.length; i++) {
      const days = (recent[i] - recent[i - 1]) / 86_400_000;
      if (days >= 10) gaps.push(days);
    }
    if (gaps.length > 0) {
      gaps.sort((a, b) => a - b);
      const medianGap = gaps[Math.floor(gaps.length / 2)];
      if (medianGap <= 45) return { frequency: 'Monthly', freqDiv: 12 };
      if (medianGap <= 120) return { frequency: 'Quarterly', freqDiv: 4 };
      if (medianGap <= 230) return { frequency: 'Semi-Annual', freqDiv: 2 };
      return { frequency: 'Annual', freqDiv: 1 };
    }
  }
  return isBist ? { frequency: 'Semi-Annual', freqDiv: 2 } : { frequency: 'Quarterly', freqDiv: 4 };
}

export function toIstanbulCalendarDate(val: string | Date): string {
  try {
    const d = new Date(val);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(d);
  } catch {
    return String(val).slice(0, 10);
  }
}

export const DEFAULT_DIVIDEND_CHAMPIONS = [
  // BIST Dividend Champions & REITs
  'FROTO.IS', 'BIMAS.IS', 'TCELL.IS', 'ISMEN.IS', 'TURSG.IS', 'TTRAK.IS',
  'DOAS.IS', 'CCOLA.IS', 'KCHOL.IS', 'BRSAN.IS', 'AKBNK.IS', 'EREGL.IS',
  'SISE.IS', 'TRGYO.IS', 'EKGYO.IS', 'AEFES.IS', 'AGHOL.IS', 'KRDMD.IS',
  'HALKB.IS', 'VAKBN.IS', 'YKBNK.IS', 'PETKM.IS', 'TOASO.IS', 'ASELS.IS',
  'ALGYO.IS', 'ISGYO.IS', 'MGROS.IS', 'SOKM.IS',
  // US High-Yield, Monthly & Dividend Growth Champions
  'KO', 'O', 'SCHD', 'JEPI', 'JEPQ', 'VICI', 'VOO', 'VNQ', 'VYM', 'PEP', 'JNJ', 'PG', 'MCD', 'MAIN', 'AAPL', 'MSFT'
];

export interface DividendSyncResult {
  success: boolean;
  auditedCount: number;
  upcomingCount: number;
  upsertedCount: number;
  upcomingEvents: Array<{
    symbol: string;
    exDate: string;
    paymentDate: string | null;
    rate: number | null;
    currency: string;
  }>;
  dueDividendsSettled?: DividendCreditSummary;
  errors: string[];
  durationMs: number;
}

export async function syncServerlessDividends(customSymbols?: string[]): Promise<DividendSyncResult> {
  const startTime = Date.now();
  // Fail closed immediately if SUPABASE_SERVICE_ROLE_KEY/SUPABASE_SERVICE_KEY is missing
  const supabase = requireAdminSupabase('syncServerlessDividends');
  const errors: string[] = [];

  // 1. Collect all active portfolio symbols from database
  const activeSymbols = new Set<string>();
  try {
    const { data: posData } = await supabase
      .from('portfolio_positions')
      .select('assets(symbol)')
      .eq('is_open', true);

    if (posData) {
      for (const row of posData) {
        const sym = (row as any)?.assets?.symbol;
        if (sym) {
          activeSymbols.add(sym.toUpperCase());
        }
      }
    }
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.warn('[DividendSync] Could not fetch portfolio positions:', errorMsg);
  }

  // 2. Fetch assets table map for ID resolution
  const assetIdMap = new Map<string, string>();
  try {
    const { data: assets } = await supabase
      .from('assets')
      .select('id, symbol');
    if (assets) {
      for (const a of assets) {
        const clean = a.symbol.replace('.IS', '').toUpperCase();
        assetIdMap.set(clean, a.id);
        assetIdMap.set(a.symbol.toUpperCase(), a.id);
      }
    }
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.warn('[DividendSync] Could not fetch assets map:', errorMsg);
  }

  // Combine targets
  const targetSymbols = customSymbols && customSymbols.length > 0
    ? customSymbols
    : Array.from(new Set([...Array.from(activeSymbols), ...DEFAULT_DIVIDEND_CHAMPIONS]));

  const todayStr = new Date().toISOString().slice(0, 10);
  const rowsToUpsert: any[] = [];
  const upcomingEvents: any[] = [];

  // 3. Query Yahoo Finance quoteSummary for calendarEvents and summaryDetail
  for (const sym of targetSymbols) {
    const cleanSym = sym.replace('.IS', '').toUpperCase();
    const isBist = sym.endsWith('.IS') || sym.length === 5;
    const tickerSym = isBist && !sym.endsWith('.IS') ? `${sym}.IS` : sym;
    const currency = isBist ? 'TRY' : 'USD';

    try {
      const summary = await yf.quoteSummary(tickerSym, {
        modules: ['calendarEvents', 'summaryDetail', 'defaultKeyStatistics']
      });

      const cal = summary?.calendarEvents;
      const detail = summary?.summaryDetail;
      const stats = summary?.defaultKeyStatistics;

      const exDateObj = cal?.exDividendDate || detail?.exDividendDate;
      const exDateStr = exDateObj ? new Date(exDateObj).toISOString().slice(0, 10) : null;

      const payDateObj = cal?.dividendDate;
      let payDateStr = payDateObj ? new Date(payDateObj).toISOString().slice(0, 10) : null;

      // If exDate is upcoming (>= today)
      if (exDateStr && exDateStr >= todayStr) {
        const assetId = assetIdMap.get(cleanSym) || assetIdMap.get(tickerSym) || null;
        // Infer frequency dynamically from recent asset_dividends ex-date spacing
        const histDates: string[] = [exDateStr];
        if (assetId) {
          const { data: histDivs } = await supabase
            .from('asset_dividends')
            .select('ex_date')
            .eq('asset_id', assetId)
            .order('ex_date', { ascending: false })
            .limit(13);
          for (const r of histDivs || []) {
            if (r?.ex_date) histDates.push(String(r.ex_date).slice(0, 10));
          }
        }
        const { frequency, freqDiv } = inferDividendFrequency(histDates, isBist);

        // If payDate is missing:
        if (!payDateStr) {
          if (isBist) {
            // T+2 business days for BIST Takasbank settlement skipping weekends and BIST holidays
            payDateStr = calculateBistTPlus2Settlement(exDateStr);
          } else {
            // US dividends typically pay ~14-21 days after ex-date
            const d = new Date(exDateStr);
            d.setDate(d.getDate() + 14);
            payDateStr = d.toISOString().slice(0, 10);
          }
        }

        // Provider declared cash distribution handling:
        // Yahoo Finance calendarEvents exposes exDividendDate and dividendDate, but does not provide
        // a forward declared cash distribution amount.
        // Therefore, defaultKeyStatistics.lastDividendValue represents the most recent realized single cash distribution,
        // used as an unconfirmed forward proxy (is_confirmed: false).
        let dps: number | null = null;
        let isConfirmed = false;
        let sourceProvenance = 'YAHOO_ESTIMATED';

        if (stats?.lastDividendValue && stats.lastDividendValue > 0) {
          // Treat lastDividendValue as an unconfirmed estimate for upcoming distributions.
          dps = Number(Number(stats.lastDividendValue).toFixed(4));
          isConfirmed = false;
          sourceProvenance = 'YAHOO_LAST_DIVIDEND_VALUE';
        } else if (detail?.dividendRate && detail.dividendRate > 0) {
          // Fallback: estimate single payment from annualized forward rate divided by frequency
          dps = Number((detail.dividendRate / freqDiv).toFixed(4));
          isConfirmed = false;
          sourceProvenance = 'YAHOO_ANNUALIZED_ESTIMATE';
        }

        rowsToUpsert.push({
          asset_id: assetId,
          symbol: tickerSym,
          ex_date: exDateStr,
          payment_date: payDateStr,
          amount: dps || 0,
          currency: currency,
          frequency: frequency,
          is_confirmed: isConfirmed,
          source: sourceProvenance
        });

        upcomingEvents.push({
          symbol: cleanSym,
          exDate: exDateStr,
          paymentDate: payDateStr,
          rate: dps,
          currency: currency
        });
      }
    } catch (err: unknown) {
      // Non-critical: some symbols may lack dividend calendar entries
      const errorMsg = err instanceof Error ? err.message : String(err);
      errors.push(`${tickerSym}: ${errorMsg || 'fetch_failed'}`);
    }
  }

  // 4. Batch upsert into asset_dividends in Supabase
  let upsertedCount = 0;
  if (rowsToUpsert.length > 0) {
    try {
      for (const row of rowsToUpsert) {
        const res = await upsertDividendEvent(supabase, row);
        if (res.action === 'INSERT' || res.action === 'UPDATE') {
          upsertedCount++;
        } else if (res.action === 'ERROR' && res.error) {
          errors.push(`Upsert ${row.symbol} (${row.ex_date}): ${res.error}`);
        }
      }
    } catch (dbErr: unknown) {
      const dbMsg = dbErr instanceof Error ? dbErr.message : String(dbErr);
      errors.push(`Database upsert error: ${dbMsg}`);
    }
  }

  // 5. Automatically credit any due dividends directly to cash ledger
  let dueDividendsSettled: DividendCreditSummary | undefined;
  try {
    dueDividendsSettled = await processDueDividendsToCashLedger();
  } catch (settleErr: unknown) {
    const settleMsg = settleErr instanceof Error ? settleErr.message : String(settleErr);
    errors.push(`Auto-credit dividends warning: ${settleMsg}`);
  }

  return {
    success: true,
    auditedCount: targetSymbols.length,
    upcomingCount: upcomingEvents.length,
    upsertedCount,
    upcomingEvents,
    dueDividendsSettled,
    errors,
    durationMs: Date.now() - startTime
  };
}

export interface DividendCreditSummary {
  processedCount: number;
  creditedCount: number;
  creditedTransfers: Array<{
    userId: string;
    symbol: string;
    shares: number;
    amountPerShare: number;
    totalAmount: number;
    currency: string;
    paymentDate: string;
  }>;
  skippedCount: number;
  errors: string[];
}

export interface OrderLedgerEntry {
  side: string;
  quantity: number | string;
  executed_at: string;
}

export interface CorporateActionEntry {
  symbol: string;
  action_type: string;
  split_ratio: number | string;
  effective_date: string;
}

// Whitelist canonical action types that genuinely multiply share counts for free (exclude RIGHTS_OFFERING / BEDELLI which require cash capital subscription)
export const MULTIPLIER_ACTIONS = new Set([
  'FORWARD_SPLIT',
  'REVERSE_SPLIT',
  'STOCK_SPLIT',
  'BONUS_ISSUE'
]);

/**
 * Calculates dividend-entitled shares for a symbol as of exDate based strictly on order history,
 * dynamically applying corporate action split multipliers that took effect between execution and exDate.
 * Rejects invalid reverse splits (ratio >= 1.0) and invalid forward splits (ratio <= 1.0) without guessing intent.
 */
export function calculateAdjustedEntitlement(
  orders: OrderLedgerEntry[],
  corporateActions: CorporateActionEntry[],
  symbol: string,
  exDate: string
): number {
  const cleanSym = symbol.replace('.IS', '').trim().toUpperCase();
  let entitledShares = 0;

  for (const ord of orders) {
    const ordDateIstanbul = toIstanbulCalendarDate(ord.executed_at);
    // In BIST and NYSE, shares must be purchased and settled before ex-date
    if (ordDateIstanbul < exDate) {
      let adjustedQty = Number(ord.quantity) || 0;

      // Apply Corporate Actions Engine adjustment formula: q_i* = q_i * product(R_k)
      // Only multiply for stock splits and bonus issues; rights offerings (Bedelli) require paid subscription
      if (corporateActions && corporateActions.length > 0) {
        for (const ca of corporateActions) {
          const caSym = (ca.symbol || '').replace('.IS', '').trim().toUpperCase();
          const rawActionType = (ca.action_type || '').toUpperCase();
          // Normalize Turkish display/ingestion alias BEDELSIZ to canonical BONUS_ISSUE
          const actionType = rawActionType === 'BEDELSIZ' ? 'BONUS_ISSUE' : rawActionType;

          if (
            caSym === cleanSym &&
            MULTIPLIER_ACTIONS.has(actionType) &&
            ca.effective_date >= ordDateIstanbul &&
            ca.effective_date < exDate
          ) {
            let ratio = Number(ca.split_ratio) || 1.0;

            // Priority 3: Reject—not silently fix—invalid reverse splits with ratio >= 1.0.
            // Reverse split must be strictly fractional (< 1.0). Ratios >= 1.0 are bad source data;
            // reject and log an error so it does not affect dividend entitlement without human review.
            if (actionType === 'REVERSE_SPLIT') {
              if (ratio >= 1.0 || ratio <= 0) {
                console.error(`[CorporateActions] REJECTED invalid reverse split ratio ${ratio} for ${caSym}. Expected fractional ratio < 1.0. Adjustment skipped pending human review.`);
                continue;
              }
            } else if ((actionType === 'FORWARD_SPLIT' || actionType === 'BONUS_ISSUE' || actionType === 'STOCK_SPLIT') && ratio <= 1.0) {
              console.error(`[CorporateActions] REJECTED invalid split/bonus ratio ${ratio} <= 1.0 for ${caSym}. Expected multiplier > 1.0. Adjustment skipped.`);
              continue;
            }

            if (ratio > 0) {
              adjustedQty *= ratio;
            }
          }
        }
      }

      if (ord.side === 'BUY') entitledShares += adjustedQty;
      else if (ord.side === 'SELL') entitledShares -= adjustedQty;
    }
  }

  return Math.max(0, Number(entitledShares.toFixed(4)));
}

/**
 * Idempotently evaluates all open portfolio positions against confirmed asset_dividends.
 * If payment_date <= today and the user held the stock on ex_date, credits cash directly
 * as a 'DIVIDEND' transfer into portfolio_transfers without altering invested capital.
 */
async function resolveUsdTryRateForDate(
  payDate: string,
  cache: Map<string, { rate: number; approximate: boolean }>
): Promise<{ rate: number; approximate: boolean } | null> {
  const dateKey = payDate.slice(0, 10);
  if (cache.has(dateKey)) return cache.get(dateKey)!;

  // 1. Try historical USD/TRY close on or immediately before payDate (handles weekends/holidays)
  try {
    const targetMs = Date.parse(`${dateKey}T23:59:59Z`);
    if (Number.isFinite(targetMs)) {
      const period2 = Math.floor(targetMs / 1000) + 86400;
      const period1 = period2 - 7 * 86400;
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/USDTRY=X?period1=${period1}&period2=${period2}&interval=1d`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const json = await res.json();
        const result = json?.chart?.result?.[0];
        const timestamps: number[] = result?.timestamp || [];
        const closes: Array<number | null> = result?.indicators?.quote?.[0]?.close || [];
        const bestRate = pickHistoricalRateOnOrBeforeDate(timestamps, closes, dateKey);
        if (bestRate && bestRate > 0) {
          const entry = { rate: bestRate, approximate: false };
          cache.set(dateKey, entry);
          return entry;
        }
      }
    }
  } catch {
    // Fall through to live spot rate fallback
  }

  // 2. Fallback: live USD/TRY spot rate at sync time (flagged approximate)
  try {
    const url = 'https://query1.finance.yahoo.com/v8/finance/chart/USDTRY=X?range=1d&interval=1d';
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const json = await res.json();
      const price = Number(json?.chart?.result?.[0]?.meta?.regularMarketPrice);
      if (Number.isFinite(price) && price > 0) {
        const entry = { rate: Number(price.toFixed(4)), approximate: true };
        cache.set(dateKey, entry);
        return entry;
      }
    }
  } catch {
    // Unable to resolve FX rate
  }

  return null;
}

export async function processDueDividendsToCashLedger(): Promise<DividendCreditSummary> {
  const todayStr = new Date().toISOString().slice(0, 10);
  const summary: DividendCreditSummary = {
    processedCount: 0,
    creditedCount: 0,
    creditedTransfers: [],
    skippedCount: 0,
    errors: []
  };

  if (!hasServiceRoleKey()) {
    summary.errors.push('Missing SUPABASE_SERVICE_ROLE_KEY — cannot read portfolio_positions or credit cash ledgers across RLS.');
    return summary;
  }

  const supabase = requireAdminSupabase('processDueDividendsToCashLedger');

  try {
    // 1. Fetch all open positions with positive quantity
    const { data: positions, error: posErr } = await supabase
      .from('portfolio_positions')
      .select('id, user_id, portfolio_id, asset_id, quantity, entry_date, is_open, assets(id, symbol)')
      .eq('is_open', true)
      .gt('quantity', 0);

    if (posErr || !positions || positions.length === 0) {
      if (posErr) summary.errors.push(`Positions fetch error: ${posErr.message}`);
      return summary;
    }

    // 2. Fetch due dividends (supports both payment_date <= today and Midas T+0 ex_date <= today,
    // and reads net_amount when amount is 0)
    const { data: dividends, error: divErr } = await supabase
      .from('asset_dividends')
      .select('id, asset_id, symbol, ex_date, payment_date, amount, net_amount, currency, is_confirmed, source')
      .lte('ex_date', todayStr);

    if (divErr || !dividends || dividends.length === 0) {
      if (divErr) summary.errors.push(`Dividends fetch error: ${divErr.message}`);
      return summary;
    }

    // 2.1 Fetch user broker dividend credit timing preference ('ex_date' for Midas T+0 vs 'payment_date' T+2)
    const { data: profileRows } = await supabase
      .from('user_profiles')
      .select('user_id, dividend_credit_timing');
    const timingByUser = new Map<string, string>(
      (profileRows || []).map((p: any) => [p.user_id, p.dividend_credit_timing || 'payment_date'])
    );

    // 3. Fetch existing DIVIDEND transfers to guarantee idempotency
    const { data: existingTransfers, error: transErr } = await supabase
      .from('portfolio_transfers')
      .select('id, user_id, notes, transfer_date')
      .eq('transfer_type', 'DIVIDEND');

    if (transErr) {
      summary.errors.push(`Transfers fetch error: ${transErr.message}`);
      return summary;
    }

    const existingTags = new Set<string>();
    const fxRateCache = new Map<string, { rate: number; approximate: boolean }>();
    if (existingTransfers) {
      for (const t of existingTransfers) {
        if (t.notes) {
          // Parse 3-part tag: [DIVIDEND:<portfolio_id>:<symbol>:<ex_date>]
          const match3 = t.notes.match(/\[DIVIDEND:([A-Za-z0-9._-]+):([A-Za-z0-9._]+):([0-9-]+)\]/);
          if (match3) {
            existingTags.add(`${t.user_id}:${match3[1]}:${match3[2].toUpperCase()}:${match3[3]}`);
          } else {
            // Parse legacy 2-part tag: [DIVIDEND:<symbol>:<ex_date>]
            const match2 = t.notes.match(/\[DIVIDEND:([A-Za-z0-9._]+):([0-9-]+)\]/);
            if (match2) {
              existingTags.add(`${t.user_id}:${match2[1].toUpperCase()}:${match2[2]}`);
              existingTags.add(`${t.user_id}:default:${match2[1].toUpperCase()}:${match2[2]}`);
            }
          }
        }
      }
    }

    // 3.1 Fetch corporate actions for positions to dynamically adjust historical order quantities
    const distinctSymbols = Array.from(new Set(
      positions.map(p => ((p as any)?.assets?.symbol || '').replace('.IS', '').toUpperCase()).filter(Boolean)
    ));
    // Query both naked and .IS symbol representations to prevent catalog mismatch
    const searchSymbols = Array.from(new Set(
      distinctSymbols.flatMap(s => [s, `${s}.IS`])
    ));
    const { data: corporateActions } = await supabase
      .from('corporate_actions')
      .select('symbol, action_type, split_ratio, effective_date')
      .in('symbol', searchSymbols);

    // 4. Match positions against due dividends
    for (const pos of positions) {
      summary.processedCount++;
      const posSymbol = ((pos as any)?.assets?.symbol || '').toUpperCase();
      const cleanSym = posSymbol.replace('.IS', '');
      const userId = pos.user_id;
      const portfolioKey = pos.portfolio_id || 'default';

      const matchingDivs = dividends.filter(d => {
        const dSym = (d.symbol || '').replace('.IS', '').toUpperCase();
        return (d.asset_id && d.asset_id === pos.asset_id) || (cleanSym && dSym === cleanSym);
      });

      for (const div of matchingDivs) {
        const effectiveRate =
          div.net_amount != null && Number(div.net_amount) > 0
            ? Number(div.net_amount)
            : Number(div.amount) || 0;
        const src = String((div as any).source || '');
        const isDeclaredNetInferredPayDate =
          !div.is_confirmed &&
          div.net_amount != null &&
          Number(div.net_amount) > 0 &&
          src.includes('PAY_DATE_INFERRED');

        // Strict Cash-Ledger Protection:
        // Never credit unconfirmed placeholders, zero-amount dividends, or gross-only records
        if (
          (!div.is_confirmed && !isDeclaredNetInferredPayDate) ||
          effectiveRate <= 0 ||
          src.includes('GROSS_ONLY')
        ) {
          summary.skippedCount++;
          continue;
        }

        const userTiming = timingByUser.get(userId) || 'payment_date';
        const dueDate = userTiming === 'ex_date' ? div.ex_date : (div.payment_date || div.ex_date);
        if (!dueDate || dueDate > todayStr) {
          summary.skippedCount++;
          continue;
        }

        const divCleanSym = (div.symbol || cleanSym).replace('.IS', '').toUpperCase();
        const exDate = div.ex_date;
        const payDate = div.payment_date || todayStr;
        const tagKey = `${userId}:${portfolioKey}:${divCleanSym}:${exDate}`;
        const legacyTagKey = `${userId}:${divCleanSym}:${exDate}`;

        // Rule A: Check if already credited
        // If a legacy unscoped credit exists for this user and event, treat as already credited to block double payout
        if (existingTags.has(tagKey) || existingTags.has(legacyTagKey)) {
          summary.skippedCount++;
          continue;
        }

        // Rule B: Calculate exact entitled shares on ex-date with Istanbul timezone normalization:
        // Sum of all Filled BUYs executed before ex-date minus sum of all Filled SELLs executed before ex-date,
        // dynamically adjusted for any forward/reverse splits or bonus share issuances occurring between order and ex-date.
        let orderQuery = supabase
          .from('portfolio_orders')
          .select('side, quantity, executed_at, portfolio_id')
          .eq('user_id', userId)
          .eq('symbol', divCleanSym)
          .eq('status', 'Filled');

        if (pos.portfolio_id) {
          orderQuery = orderQuery.eq('portfolio_id', pos.portfolio_id);
        }

        const { data: userOrders } = await orderQuery.order('executed_at', { ascending: true });

        let entitledShares = 0;
        const hasAnyOrderHistory = Boolean(userOrders && userOrders.length > 0);

        if (hasAnyOrderHistory) {
          // Strict ledger calculation: when order history exists, it is the sole source of truth.
          entitledShares = calculateAdjustedEntitlement(userOrders!, corporateActions || [], divCleanSym, exDate);
        } else {
          // Legacy position fallback: ONLY used when zero order history exists for this symbol/user
          const entryDateStr = pos.entry_date ? toIstanbulCalendarDate(pos.entry_date) : '';
          if (!entryDateStr || entryDateStr < exDate) {
            entitledShares = Number(pos.quantity) || 0;
          }
        }

        entitledShares = Math.max(0, Number(entitledShares.toFixed(4)));
        if (entitledShares <= 0) {
          summary.skippedCount++;
          continue;
        }

        const rate = effectiveRate;
        const totalAmount = Number((entitledShares * rate).toFixed(2));

        if (totalAmount <= 0) {
          summary.skippedCount++;
          continue;
        }

        const currency = div.currency || (divCleanSym.endsWith('.IS') || div.symbol?.endsWith('.IS') ? 'TRY' : 'USD');
        const isUsd = currency.toUpperCase() === 'USD';
        let fxRate: number | null = null;
        let fxApproxTag = '';

        if (isUsd) {
          const fxResolved = await resolveUsdTryRateForDate(payDate, fxRateCache);
          if (!fxResolved || !(fxResolved.rate > 0)) {
            summary.errors.push(`Skipped USD dividend for ${divCleanSym} (${payDate}): unable to resolve payment-date USD/TRY fx_rate`);
            continue;
          }
          fxRate = fxResolved.rate;
          if (fxResolved.approximate) fxApproxTag = ' [FX_APPROX]';
        }

        const currSym = isUsd ? '$' : '₺';
        const noteTag = `[DIVIDEND:${portfolioKey}:${divCleanSym}:${exDate}]`;

        const { error: insErr } = await supabase
          .from('portfolio_transfers')
          .insert({
            user_id: userId,
            portfolio_id: pos.portfolio_id || null,
            transfer_type: 'DIVIDEND',
            amount: totalAmount,
            currency: currency,
            fx_rate: fxRate,
            transfer_date: payDate,
            notes: `Nakit Temettü: ${divCleanSym} (${entitledShares} adet @ ${currSym}${rate}) ${noteTag}${fxApproxTag}`
          });

        if (insErr) {
          // If already credited in database (unique index on user_id + dividend tag), count as skipped
          if (insErr.message.includes('portfolio_transfers_user_dividend_tag_idx') || insErr.message.includes('duplicate key')) {
            summary.skippedCount++;
            existingTags.add(tagKey);
            continue;
          }
          summary.errors.push(`Failed to insert dividend transfer for ${divCleanSym}: ${insErr.message}`);
        } else {
          existingTags.add(tagKey);
          summary.creditedCount++;
          summary.creditedTransfers.push({
            userId,
            symbol: divCleanSym,
            shares: entitledShares,
            amountPerShare: rate,
            totalAmount,
            currency,
            paymentDate: payDate
          });
        }
      }
    }
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    summary.errors.push(`Unexpected error: ${errorMsg}`);
  }

  return summary;
}
