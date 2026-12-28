/**
 * Deterministic Intraday Large-Move Detector (BIST ±4.5% / US ±5.0%).
 *
 * Strictly separate from EOD `trade_signals` (never pollutes strategy win-rate/backtest stats).
 * Uses neutral labeling ("Large Intraday Move" / "Büyük Gün İçi Hareket") rather than
 * assuming a single BIST circuit-breaker threshold (since BIST single-stock triggers vary
 * by market segment: 10% Stars, 7.5% Main, 5% Sub-Market).
 */

export interface IntradayMoveInput {
  symbol: string;
  name?: string;
  market: 'BIST' | 'US';
  currency?: string;
  prevClose: number | null;
  livePrice: number | null;
  volume?: number | null;
  avgVolume20d?: number | null;
  isHolding?: boolean;
  asOfDate?: string;
  firstObservedAt?: string | null;
  peakChangePct?: number | null;
}

export interface IntradayMoveAlert {
  id: string; // dedupe key: `${symbol}|${asOfDate}|${direction}`
  symbol: string;
  name: string;
  market: 'BIST' | 'US';
  currency: string;
  direction: 'UP' | 'DOWN';
  prevClose: number;
  livePrice: number;
  changePct: number;
  peakChangePct: number | null;
  isFaded: boolean;
  volRatio: number | null;
  isHolding: boolean;
  asOfDate: string;
  firstObservedAt: string | null;
}

export interface IntradaySnapshotPoint {
  slot_ts: string;
  fetched_at?: string | null;
  change_pct: number | null;
}

export interface FirstCrossingResult {
  firstObservedAt: string;
  direction: 'UP' | 'DOWN';
  changePct: number;
  peakChangePct: number;
}

/**
 * Rounds a timestamp down to the nearest 30-minute UTC slot (e.g. :00 or :30)
 * so retried or doubled pg_cron runs upsert idempotently on (symbol, source, slot_ts).
 */
export function roundTo30MinSlotIso(now: Date = new Date()): string {
  const ms = now.getTime();
  const slotMs = Math.floor(ms / (30 * 60 * 1000)) * (30 * 60 * 1000);
  return new Date(slotMs).toISOString();
}

/**
 * Returns true during BIST trading session window (Mon–Fri, 09:55–18:45 Europe/Istanbul).
 */
export function isWithinBistSessionHours(now: Date = new Date()): boolean {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Istanbul',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  if (parts.weekday === 'Sat' || parts.weekday === 'Sun') return false;
  const mins = parseInt(parts.hour, 10) * 60 + parseInt(parts.minute, 10);
  return mins >= 9 * 60 + 55 && mins <= 18 * 60 + 45;
}

/**
 * Returns true only when a quote's own session date matches the current trading session date.
 * Prevents stale prior-day closes (e.g. Friday's close at 10:07 Monday due to 15m delay,
 * or exchange holidays) from being logged as fresh intraday snapshots.
 */
export function isQuoteFromCurrentSession(
  quoteSessionDate: string | null | undefined,
  currentSessionDate: string
): boolean {
  if (!quoteSessionDate || !currentSessionDate) return false;
  return String(quoteSessionDate).slice(0, 10) === String(currentSessionDate).slice(0, 10);
}

/**
 * Given a symbol's intraday 30-min snapshots for a session, returns the earliest slot
 * where |change_pct| >= thresholdPct (even if the stock later retreated).
 */
export function findFirstCrossingSlot(
  snapshots: readonly IntradaySnapshotPoint[],
  thresholdPct: number = BIST_INTRADAY_MOVE_THRESHOLD_PCT
): FirstCrossingResult | null {
  const ordered = [...snapshots]
    .filter((s) => s && s.slot_ts && s.change_pct !== null && Number.isFinite(Number(s.change_pct)))
    .sort((a, b) => a.slot_ts.localeCompare(b.slot_ts));

  let firstCross: { firstObservedAt: string; direction: 'UP' | 'DOWN'; changePct: number } | null = null;
  let peakVal = 0;

  for (const snap of ordered) {
    const chg = Number(snap.change_pct);
    if (Math.abs(chg) > Math.abs(peakVal)) {
      peakVal = chg;
    }
    if (!firstCross && Math.abs(chg) >= thresholdPct) {
      firstCross = {
        firstObservedAt: snap.fetched_at || snap.slot_ts,
        direction: chg >= 0 ? 'UP' : 'DOWN',
        changePct: Math.round(chg * 100) / 100,
      };
    }
  }
  if (!firstCross) return null;
  return {
    ...firstCross,
    peakChangePct: Math.round(peakVal * 100) / 100,
  };
}

export const BIST_INTRADAY_MOVE_THRESHOLD_PCT = 4.5;
export const US_INTRADAY_MOVE_THRESHOLD_PCT = 5.0;

/**
 * 50 liquid BIST 30 / BIST 100 tickers synced on every 30-min `sync_live` pass
 * so intraday large moves (e.g. TKFEN +7.1%) surface even on stocks not currently held.
 */
export const BIST_CORE_WATCHLIST: readonly string[] = [
  'AEFES.IS', 'AGHOL.IS', 'AKBNK.IS', 'AKSA.IS', 'ALARK.IS',
  'ARCLK.IS', 'ASELS.IS', 'ASTOR.IS', 'BIMAS.IS', 'BRSAN.IS',
  'CCOLA.IS', 'CIMSA.IS', 'DOAS.IS', 'DOHOL.IS', 'EKGYO.IS',
  'ENJSA.IS', 'ENKAI.IS', 'EREGL.IS', 'FROTO.IS', 'GARAN.IS',
  'GUBRF.IS', 'HALKB.IS', 'HEKTS.IS', 'ISCTR.IS', 'ISMEN.IS',
  'KCHOL.IS', 'KONTR.IS', 'KRDMD.IS', 'MGROS.IS', 'ODAS.IS',
  'OTKAR.IS', 'OYAKC.IS', 'PETKM.IS', 'PGSUS.IS', 'SAHOL.IS',
  'SASA.IS', 'SISE.IS', 'TAVHL.IS', 'TCELL.IS', 'THYAO.IS',
  'TKFEN.IS', 'TOASO.IS', 'TRGYO.IS', 'TTKOM.IS', 'TUPRS.IS',
  'TURSG.IS', 'ULKER.IS', 'VAKBN.IS', 'VESBE.IS', 'YKBNK.IS',
];

export function detectLargeIntradayMoves(
  items: IntradayMoveInput[],
  options?: {
    bistThresholdPct?: number;
    usThresholdPct?: number;
    maxAlerts?: number;
  }
): IntradayMoveAlert[] {
  const bistThresh = options?.bistThresholdPct ?? BIST_INTRADAY_MOVE_THRESHOLD_PCT;
  const usThresh = options?.usThresholdPct ?? US_INTRADAY_MOVE_THRESHOLD_PCT;
  const maxAlerts = options?.maxAlerts ?? 12;

  const seen = new Set<string>();
  const alerts: IntradayMoveAlert[] = [];

  for (const item of items) {
    if (
      item.prevClose === null ||
      item.livePrice === null ||
      !Number.isFinite(item.prevClose) ||
      !Number.isFinite(item.livePrice) ||
      item.prevClose <= 0 ||
      item.livePrice <= 0
    ) {
      continue;
    }

    const changePct = ((item.livePrice - item.prevClose) / item.prevClose) * 100;
    const threshold = item.market === 'BIST' ? bistThresh : usThresh;
    const peakPct =
      item.peakChangePct !== undefined &&
      item.peakChangePct !== null &&
      Number.isFinite(item.peakChangePct)
        ? item.peakChangePct
        : null;
    const isCurrentlyActive = Math.abs(changePct) >= threshold;
    const crossedEarlier = peakPct !== null && Math.abs(peakPct) >= threshold;
    if (!isCurrentlyActive && !crossedEarlier) continue;

    const effectiveForDir = isCurrentlyActive ? changePct : (peakPct as number);
    const direction: 'UP' | 'DOWN' = effectiveForDir >= 0 ? 'UP' : 'DOWN';
    const cleanSym = item.symbol.trim().toUpperCase();
    const asOfDate = (item.asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const id = `${cleanSym}|${asOfDate}|${direction}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const volRatio =
      typeof item.volume === 'number' &&
      typeof item.avgVolume20d === 'number' &&
      Number.isFinite(item.volume) &&
      Number.isFinite(item.avgVolume20d) &&
      item.avgVolume20d > 0
        ? Math.round((item.volume / item.avgVolume20d) * 100) / 100
        : null;

    alerts.push({
      id,
      symbol: cleanSym,
      name: item.name || cleanSym,
      market: item.market,
      currency: item.currency || (item.market === 'BIST' ? 'TRY' : 'USD'),
      direction,
      prevClose: Math.round(item.prevClose * 100) / 100,
      livePrice: Math.round(item.livePrice * 100) / 100,
      changePct: Math.round(changePct * 100) / 100,
      peakChangePct: peakPct !== null ? Math.round(peakPct * 100) / 100 : null,
      isFaded: !isCurrentlyActive && crossedEarlier,
      volRatio,
      isHolding: Boolean(item.isHolding),
      asOfDate,
      firstObservedAt: item.firstObservedAt ?? null,
    });
  }

  // Holdings first, then active (non-faded) before faded, then largest absolute peak/current move
  alerts.sort((a, b) => {
    if (a.isHolding !== b.isHolding) return a.isHolding ? -1 : 1;
    if (a.isFaded !== b.isFaded) return a.isFaded ? 1 : -1;
    const magA = Math.max(Math.abs(a.changePct), Math.abs(a.peakChangePct ?? 0));
    const magB = Math.max(Math.abs(b.changePct), Math.abs(b.peakChangePct ?? 0));
    return magB - magA;
  });

  return alerts.slice(0, maxAlerts);
}
