/**
 * Pure helper for AI Copilot active trade-signal injection, estimated cash ledger,
 * pre-computed share affordability math, and Pro/Admin gating.
 */

export interface TransferRow {
  transfer_type?: string | null;
  amount?: number | string | null;
  currency?: string | null;
}

export interface OrderRow {
  side?: string | null;
  status?: string | null;
  quantity?: number | string | null;
  price?: number | string | null;
  total_amount?: number | string | null;
  currency?: string | null;
}

export interface OpenSignalRow {
  asset_id: string;
  strategy?: string | null;
  signal_date?: string | null;
  entry_price?: number | string | null;
  stop_loss?: number | string | null;
  target_1?: number | string | null;
  confidence_score?: number | string | null;
  assets?: { symbol?: string; market?: string; currency?: string } | { symbol?: string; market?: string; currency?: string }[] | null;
}

export interface ScreenerMetricRow {
  asset_id: string;
  latest_price?: number | string | null;
  rsi_14?: number | string | null;
  ema_200?: number | string | null;
  volume_ratio?: number | string | null;
  composite_score?: number | string | null;
}

export function shouldFetchActiveSignals(
  query: string,
  priorMessages?: Array<{ role?: string; content?: string }>
): {
  shouldFetch: boolean;
  marketFilter: 'US' | 'BIST' | 'ALL';
} {
  const q = String(query || '').toLowerCase();
  const asksOpportunities =
    /\b(signal|signals|sinyal|sinyaller|setup|setups|buy|al|invest|yatır|yatirim|deploy|capital|sermaye|cash|nakit|opportunity|opportunities|fırsat|firsat|idea|ideas|pick|picks|what should i do|ne yapmalıyım|ne alayım|ne alayim|öneri|oneri|best stock|en iyi hisse|us capital|usd|dolar|bist)\b/i.test(
      q
    );

  // Follow-up question referencing previously shown signals (e.g. "what about their volume?", "are they above EMA200?")
  const asksFollowUpMetric =
    /\b(volume|vol|hacim|ema|ema200|rsi|stop|target|hedef|entry|giriş|giris|confidence|güven|guven|score|skor|those|them|these|bunlar|onlar|their)\b/i.test(
      q
    );

  const priorText = (priorMessages || [])
    .slice(-3)
    .map((m) => String(m?.content || ''))
    .join(' ');
  const priorHadSignals =
    priorText.length > 0 &&
    /\b(active trade signals|budget fit|whole shares|connors|momentum breakout|trend pullback|volatility squeeze|us capital|sinyal)\b/i.test(
      priorText
    );

  if (!asksOpportunities && !(asksFollowUpMetric && priorHadSignals)) {
    return { shouldFetch: false, marketFilter: 'ALL' };
  }

  const contextText = asksOpportunities ? q : `${q} ${priorText.toLowerCase()}`;
  const mentionsUs = /\b(us|u\.s\.|usa|america|american|usd|dollar|dolar|nasdaq|nyse|abd|amerikan)\b/i.test(contextText);
  const mentionsBist = /\b(bist|xu100|borsa istanbul|try|tl|türk|turk)\b/i.test(contextText);

  if (mentionsUs && !mentionsBist) return { shouldFetch: true, marketFilter: 'US' };
  if (mentionsBist && !mentionsUs) return { shouldFetch: true, marketFilter: 'BIST' };
  return { shouldFetch: true, marketFilter: 'ALL' };
}

/**
 * Computes estimated cash balances per currency from `portfolio_transfers` (using `transfer_type`)
 * and filled `portfolio_orders`.
 */
export function computeEstimatedCashByCurrency(
  transfers: TransferRow[] | null | undefined,
  orders: OrderRow[] | null | undefined
): Record<string, number> {
  const cashByCcy: Record<string, number> = {};

  for (const t of transfers || []) {
    const ccy = String(t.currency || 'TRY').trim().toUpperCase();
    const amt = Number(t.amount) || 0;
    if (!Number.isFinite(amt) || amt === 0) continue;
    const kind = String(t.transfer_type || '').trim().toUpperCase();
    if (['DEPOSIT', 'DIVIDEND'].includes(kind)) {
      cashByCcy[ccy] = (cashByCcy[ccy] || 0) + Math.abs(amt);
    } else if (['WITHDRAWAL', 'TAX', 'FEE'].includes(kind)) {
      cashByCcy[ccy] = (cashByCcy[ccy] || 0) - Math.abs(amt);
    }
  }

  for (const o of orders || []) {
    const st = String(o.status || 'filled').toLowerCase();
    if (st.includes('cancel') || st.includes('pend') || st.includes('reject')) continue;
    const ccy = String(o.currency || 'TRY').trim().toUpperCase();
    const total = Number(o.total_amount) || (Number(o.quantity) || 0) * (Number(o.price) || 0);
    if (!Number.isFinite(total) || total <= 0) continue;
    const side = String(o.side || '').trim().toUpperCase();
    if (side === 'BUY') cashByCcy[ccy] = (cashByCcy[ccy] || 0) - total;
    else if (side === 'SELL') cashByCcy[ccy] = (cashByCcy[ccy] || 0) + total;
  }

  return cashByCcy;
}

export function formatActiveSignalsContext(params: {
  signals: OpenSignalRow[];
  screenerByAssetId: Map<string, ScreenerMetricRow>;
  estimatedCashByCcy: Record<string, number>;
  marketFilter: 'US' | 'BIST' | 'ALL';
  isProUnlocked: boolean;
  maxSignals?: number;
  now?: Date;
}): string | null {
  const {
    signals,
    screenerByAssetId,
    estimatedCashByCcy,
    marketFilter,
    isProUnlocked,
    maxSignals = 15,
    now = new Date(),
  } = params;

  const filtered = signals
    .map((s) => {
      const a = Array.isArray(s.assets) ? s.assets[0] : s.assets;
      const market = String(a?.market || '').toUpperCase();
      const symbol = String(a?.symbol || '').replace(/\.IS$/i, '');
      const currency = String(a?.currency || (market === 'BIST' ? 'TRY' : 'USD')).toUpperCase();
      return { raw: s, symbol, market, currency };
    })
    .filter((item) => {
      if (!item.symbol) return false;
      if (marketFilter === 'US') return item.market === 'US';
      if (marketFilter === 'BIST') return item.market === 'BIST';
      return item.market === 'US' || item.market === 'BIST';
    });

  if (filtered.length === 0) {
    return `[ACTIVE_TRADE_SIGNALS (${marketFilter})]\n(No open ${marketFilter} trade signals currently active.)`;
  }

  // Prevent premium signal leakage to FREE tier via Copilot
  if (!isProUnlocked) {
    return `[ACTIVE_TRADE_SIGNALS (${marketFilter})]\n(${filtered.length} open ${marketFilter} trade signals exist, but live trade signals are a Pro feature. Inform the user concisely that upgrading to Pro unlocks live entry/stop/target signals.)`;
  }

  const nowMs = now.getTime();

  // Compute ageDays + freshness-weighted confidence rank (`confidence_score - ageDays * 2`)
  // and deduplicate by symbol so one ticker doesn't consume multiple slots.
  const bestBySymbol = new Map<
    string,
    { raw: OpenSignalRow; symbol: string; market: string; currency: string; sigDateStr: string; ageDays: number | null; rankScore: number }
  >();

  for (const item of filtered) {
    const sigDateStr = String(item.raw.signal_date || '').slice(0, 10);
    let ageDays: number | null = null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(sigDateStr)) {
      const sigMs = new Date(`${sigDateStr}T00:00:00Z`).getTime();
      if (Number.isFinite(sigMs)) {
        ageDays = Math.max(0, Math.floor((nowMs - sigMs) / 86400000));
      }
    }
    const confNum = item.raw.confidence_score != null && Number.isFinite(Number(item.raw.confidence_score))
      ? Number(item.raw.confidence_score)
      : 0;
    const rankScore = confNum - (ageDays ?? 14) * 2;
    const dedupeKey = `${item.market}:${item.symbol}`;
    const existing = bestBySymbol.get(dedupeKey);
    if (!existing || rankScore > existing.rankScore) {
      bestBySymbol.set(dedupeKey, { ...item, sigDateStr, ageDays, rankScore });
    }
  }

  const ranked = Array.from(bestBySymbol.values()).sort((a, b) => {
    if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
    return b.sigDateStr.localeCompare(a.sigDateStr);
  });

  const top = ranked.slice(0, maxSignals);
  const lines = top.map(({ raw, symbol, market, currency, sigDateStr, ageDays }) => {
    const m = screenerByAssetId.get(String(raw.asset_id));
    // Strict live-price check: NEVER substitute stale entry_price as live price
    const livePrice =
      m?.latest_price != null && Number.isFinite(Number(m.latest_price)) && Number(m.latest_price) > 0
        ? Number(m.latest_price)
        : null;

    const ageDaysStr = ageDays !== null ? `${ageDays}d` : 'N/A';

    const entry = raw.entry_price != null ? Number(raw.entry_price).toFixed(2) : 'N/A';
    const stop = raw.stop_loss != null ? Number(raw.stop_loss).toFixed(2) : 'N/A';
    const target = raw.target_1 != null ? Number(raw.target_1).toFixed(2) : 'N/A';
    const conf = raw.confidence_score != null ? `${Math.round(Number(raw.confidence_score))}%` : 'N/A';
    const rsi = m?.rsi_14 != null ? Number(m.rsi_14).toFixed(1) : 'N/A';
    const ema200 = m?.ema_200 != null && Number.isFinite(Number(m.ema_200)) ? Number(m.ema_200) : null;
    const trendTag =
      livePrice !== null && ema200 !== null
        ? livePrice >= ema200
          ? 'ABOVE_EMA200'
          : 'BELOW_EMA200'
        : 'EMA200_NA';
    const vol = m?.volume_ratio != null ? `${Number(m.volume_ratio).toFixed(2)}x` : 'N/A';
    const score = m?.composite_score != null ? `${Number(m.composite_score).toFixed(1)}/10` : 'N/A';

    let budgetFit = livePrice === null ? 'Budget fit: N/A (live price unavailable)' : 'Budget fit: N/A';
    const estCash = estimatedCashByCcy[currency];
    if (livePrice !== null && estCash !== undefined && estCash > 0) {
      const wholeShares = Math.floor(estCash / livePrice);
      const fracShares = (estCash / livePrice).toFixed(2);
      budgetFit =
        wholeShares >= 1
          ? `Budget fit: livePrice=${livePrice.toFixed(2)} ${currency}, estCash=${estCash.toFixed(2)} ${currency}, wholeShares=${wholeShares}, fractional=${fracShares}`
          : `Budget fit: livePrice=${livePrice.toFixed(2)} ${currency}, estCash=${estCash.toFixed(2)} ${currency}, wholeShares=0 (fractional only: ${fracShares} shares)`;
    }

    return `- ${symbol} (${market}, ${raw.strategy || 'Signal'}, date=${sigDateStr}, age=${ageDaysStr}): live=${livePrice != null ? livePrice.toFixed(2) : 'N/A'} ${currency}, entry=${entry}, stop=${stop}, target1=${target}, conf=${conf}, trend=${trendTag}, EMA200=${ema200 != null ? ema200.toFixed(2) : 'N/A'}, RSI=${rsi}, VolRatio=${vol}, Score=${score} | ${budgetFit}`;
  });

  return `[ACTIVE_TRADE_SIGNALS (${marketFilter}, top ${lines.length} of ${ranked.length} unique tickers, ranked by confidence + freshness)]\n${lines.join('\n')}`;
}
