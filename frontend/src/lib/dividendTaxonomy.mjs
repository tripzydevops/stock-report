/**
 * Dividend UI Taxonomy & Provenance Helpers
 *
 * Strict financial-honesty rules:
 * - Never infer confirmation from `source` alone; require explicit `isConfirmed` / `is_confirmed`
 *   (or `paymentStatus === 'Confirmed'`) AND a positive net DPS AND an official payment date.
 * - GROSS_ONLY items (gross announced, net not declared) always have 0 creditable cash amount.
 * - Confirmed Cash Flow and Projected / Inferred Pipeline are strictly separated; never combined.
 */

export const DIVIDEND_TIERS = {
  CONFIRMED: 'CONFIRMED',
  ESTIMATED: 'ESTIMATED',
  GROSS_ONLY: 'GROSS_ONLY',
};

export function resolveNetDps(item) {
  if (!item) return 0;
  if (typeof item.netAmount === 'number' && Number.isFinite(item.netAmount)) {
    return item.netAmount > 0 ? item.netAmount : 0;
  }
  if (typeof item.net_amount === 'number' && Number.isFinite(item.net_amount)) {
    return item.net_amount > 0 ? item.net_amount : 0;
  }
  if (typeof item.estimatedNextDPS === 'number' && Number.isFinite(item.estimatedNextDPS)) {
    return item.estimatedNextDPS > 0 ? item.estimatedNextDPS : 0;
  }
  if (typeof item.dps === 'number' && Number.isFinite(item.dps)) {
    return item.dps > 0 ? item.dps : 0;
  }
  return 0;
}

export function resolveGrossDps(item) {
  if (!item) return 0;
  if (typeof item.grossAmount === 'number' && Number.isFinite(item.grossAmount)) {
    return item.grossAmount > 0 ? item.grossAmount : 0;
  }
  if (typeof item.gross_amount === 'number' && Number.isFinite(item.gross_amount)) {
    return item.gross_amount > 0 ? item.gross_amount : 0;
  }
  if (typeof item.grossDps === 'number' && Number.isFinite(item.grossDps)) {
    return item.grossDps > 0 ? item.grossDps : 0;
  }
  return 0;
}

/**
 * Classifies a dividend item into CONFIRMED, ESTIMATED, or GROSS_ONLY.
 * Does NOT infer confirmation from `source` alone.
 */
export function classifyDividendTier(item) {
  if (!item) return DIVIDEND_TIERS.ESTIMATED;
  const netDps = resolveNetDps(item);
  const grossDps = resolveGrossDps(item);

  // Gross announced, net not declared -> GROSS_ONLY (zero creditable amount)
  if (grossDps > 0 && netDps <= 0) {
    return DIVIDEND_TIERS.GROSS_ONLY;
  }

  const explicitConfirmed =
    item.isConfirmed === true ||
    item.is_confirmed === true ||
    item.paymentStatus === 'Confirmed' ||
    item.paymentStatus === 'Paid';

  const hasPaymentDate = Boolean(item.nextPaymentDate || item.paymentDate || item.payment_date);

  if (explicitConfirmed && netDps > 0 && hasPaymentDate) {
    return DIVIDEND_TIERS.CONFIRMED;
  }

  return DIVIDEND_TIERS.ESTIMATED;
}

/**
 * Computes creditable payout for a single dividend item in its native currency.
 * GROSS_ONLY items always return 0.
 */
export function computeCreditablePayout(item) {
  const tier = classifyDividendTier(item);
  if (tier === DIVIDEND_TIERS.GROSS_ONLY) return 0;
  const shares = Number(item?.shares) || 0;
  if (shares <= 0) return 0;
  const netDps = resolveNetDps(item);
  if (netDps > 0) return shares * netDps;
  if (typeof item?.estimatedNextPayout === 'number' && item.estimatedNextPayout > 0) {
    return item.estimatedNextPayout;
  }
  if (typeof item?.payoutAmount === 'number' && item.payoutAmount > 0) {
    return item.payoutAmount;
  }
  return 0;
}

/**
 * Computes strictly separated Confirmed Cash Flow vs Projected / Inferred Pipeline totals.
 */
export function summarizeDividendCashFlow(items, usdTryRate = 35) {
  const rate = Number.isFinite(usdTryRate) && usdTryRate > 0 ? usdTryRate : 35;
  let confirmedTRY = 0;
  let projectedTRY = 0;
  let confirmedCount = 0;
  let projectedCount = 0;
  let grossOnlyCount = 0;

  for (const item of items || []) {
    const tier = classifyDividendTier(item);
    if (tier === DIVIDEND_TIERS.GROSS_ONLY) {
      grossOnlyCount += 1;
      continue;
    }
    const nativePayout = computeCreditablePayout(item);
    const hasExplicitCurrency = typeof item?.currency === 'string' && item.currency.trim().length > 0;
    const isUsd = hasExplicitCurrency
      ? item.currency.trim().toUpperCase() === 'USD'
      : item?.market === 'US';
    const payoutTRY = isUsd ? nativePayout * rate : nativePayout;

    if (tier === DIVIDEND_TIERS.CONFIRMED) {
      confirmedTRY += payoutTRY;
      confirmedCount += 1;
    } else {
      projectedTRY += payoutTRY;
      projectedCount += 1;
    }
  }

  return {
    confirmedTRY,
    confirmedUSD: confirmedTRY / rate,
    projectedTRY,
    projectedUSD: projectedTRY / rate,
    confirmedCount,
    projectedCount,
    grossOnlyCount,
  };
}

export function normalizeDividendSource(source) {
  const raw = String(source || '').trim();
  const lower = raw.toLowerCase();
  if (!lower) return null;
  if (lower.includes('kap')) {
    return { key: 'KAP', label: 'KAP' };
  }
  if (lower.includes('fintables')) {
    return { key: 'FINTABLES', label: 'Fintables' };
  }
  if (lower.includes('isyatirim') || lower.includes('is_yatirim') || lower.includes('iş yatırım')) {
    return { key: 'IS_YATIRIM', label: 'İş Yatırım' };
  }
  if (lower.includes('yahoo') || lower.includes('yfinance')) {
    return { key: 'YAHOO_FINANCE', label: 'Yahoo Finance' };
  }
  return { key: 'OTHER', label: raw };
}

export function getFreshnessThresholdHours(sourceKey) {
  switch (sourceKey) {
    case 'KAP':
      return 168; // 7 days for official KAP disclosures
    case 'FINTABLES':
    case 'IS_YATIRIM':
      return 48; // 48 hours for BIST data aggregators
    case 'YAHOO_FINANCE':
    default:
      return 24; // 24 hours for market/estimate feeds
  }
}

/**
 * @param {string | null | undefined} timestamp
 * @param {number} [nowMs]
 * @param {string} [lang]
 * @param {string | null | undefined} [sourceKey]
 */
export function formatFreshnessLabel(timestamp, nowMs = Date.now(), lang = 'en', sourceKey = null) {
  if (!timestamp) return null;
  const ts = Date.parse(timestamp);
  if (!Number.isFinite(ts)) return null;
  const diffMs = Math.max(0, nowMs - ts);
  const diffMins = Math.floor(diffMs / 60_000);
  const diffHours = Math.floor(diffMs / 3_600_000);
  const diffDays = Math.floor(diffMs / 86_400_000);
  const thresholdHours = getFreshnessThresholdHours(sourceKey);
  const isStale = diffHours >= thresholdHours;

  if (diffMins < 1) {
    return { label: lang === 'tr' ? 'Az önce güncellendi' : 'Updated just now', isStale: false };
  }
  if (diffMins < 60) {
    return {
      label: lang === 'tr' ? `${diffMins}dk önce` : `${diffMins}m ago`,
      isStale: false,
    };
  }
  if (diffHours < 24) {
    return {
      label: lang === 'tr' ? `${diffHours}sa önce` : `${diffHours}h ago`,
      isStale: false,
    };
  }
  return {
    label: lang === 'tr' ? `${diffDays}g önce` : `${diffDays}d ago`,
    isStale,
  };
}
