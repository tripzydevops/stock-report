/**
 * Single Source of Truth for Dividend Source Precedence & Confirmation Rules.
 * Shared across Next.js TypeScript routes/libs and Node (.mjs) Playwright scrapers.
 */

export const KAP_SOURCES = new Set([
  'KAP_OFFICIAL',
  'KAP_OFFICIAL_DISCLOSURE',
]);

export const AUTHORITATIVE_CONFIRMED_SOURCES = new Set([
  'KAP_OFFICIAL',
  'KAP_OFFICIAL_DISCLOSURE',
  'FINTABLES_DIVIDEND_CALENDAR',
  'ISYATIRIM_CORPORATE_ACTIONS',
  'TEMETTUHISSELERI_DIVIDEND_CALENDAR',
]);

export const AUTHORITATIVE_UNCONFIRMED_SOURCES = new Set([
  'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED',
  'FINTABLES_DIVIDEND_CALENDAR_GROSS_ONLY_UNCONFIRMED',
  'FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW',
  'ISYATIRIM_CORPORATE_ACTIONS_GROSS_ONLY_UNCONFIRMED',
  'ISYATIRIM_CORPORATE_ACTIONS_GROSS_EQUALS_NET_REVIEW',
  'TEMETTUHISSELERI_DIVIDEND_CALENDAR_PAY_DATE_INFERRED',
  'TEMETTUHISSELERI_DIVIDEND_CALENDAR_GROSS_ONLY_UNCONFIRMED',
  'TEMETTUHISSELERI_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW',
]);

export const YAHOO_ESTIMATE_SOURCES = new Set([
  'YAHOO_ESTIMATED',
  'YAHOO_LAST_DIVIDEND_VALUE',
  'YAHOO_ANNUALIZED_ESTIMATE',
  'YAHOO_LIVE',
]);

export const YAHOO_SOURCE_RANK = {
  YAHOO_LIVE: 3,
  YAHOO_LAST_DIVIDEND_VALUE: 2,
  YAHOO_ANNUALIZED_ESTIMATE: 1,
  YAHOO_ESTIMATED: 0,
};

export function isExactAuthoritativeSource(source) {
  const norm = String(source || '').trim().toUpperCase();
  return AUTHORITATIVE_CONFIRMED_SOURCES.has(norm) || AUTHORITATIVE_UNCONFIRMED_SOURCES.has(norm);
}

export function isYahooEstimateSource(source) {
  const norm = String(source || '').trim().toUpperCase();
  return YAHOO_ESTIMATE_SOURCES.has(norm);
}

/**
 * 5-Tier BIST Source Hierarchy (higher number = higher precedence):
 * - Tier 5 (Rank 1): KAP official confirmed
 * - Tier 4 (Rank 2): Exact BIST authoritative net confirmed (Fintables/TemettuHisseleri/IsYatirim)
 * - Tier 3 (Rank 3): Exact BIST inferred net or review-flagged (*_PAY_DATE_INFERRED, *_GROSS_EQUALS_NET_REVIEW)
 * - Tier 2 (Rank 4): Gross-only BIST (*_GROSS_ONLY_UNCONFIRMED)
 * - Tier 1 (Rank 5): Yahoo estimate / unverified proxy
 */
export function getDividendSourceTier(source, isConfirmed = false) {
  const norm = String(source || '').trim().toUpperCase();
  if (isYahooEstimateSource(norm)) return 1;
  if (KAP_SOURCES.has(norm) && Boolean(isConfirmed)) return 5;
  if (AUTHORITATIVE_CONFIRMED_SOURCES.has(norm) && !KAP_SOURCES.has(norm) && Boolean(isConfirmed)) return 4;
  if (norm.endsWith('_GROSS_ONLY_UNCONFIRMED')) return 2;
  if (isExactAuthoritativeSource(norm)) return 3;
  return 1;
}

export function normalizeBistSymbol(symbol) {
  return String(symbol || '').trim().toUpperCase().replace(/\.IS$/i, '') + '.IS';
}

/**
 * Pure decision function for whether an incoming dividend upsert should insert,
 * update, or be skipped to protect confirmed/authoritative dividend records.
 *
 * @param {object|null} existing - Existing asset_dividends row (id, is_confirmed, source, amount)
 * @param {object} incoming - Incoming row (symbol, ex_date, payment_date, amount, currency, frequency, is_confirmed, source, net_amount?, gross_amount?)
 * @returns {{ action: 'INSERT'|'UPDATE'|'SKIP', reason: string, payload?: object }}
 */
export function evaluateDividendUpsert(existing, incoming) {
  const incomingSource = String(incoming.source || '').trim().toUpperCase();
  const isIncomingYahoo = isYahooEstimateSource(incomingSource);

  // Yahoo proxies can NEVER self-promote to confirmed
  const safeIsConfirmed = isIncomingYahoo ? false : Boolean(incoming.is_confirmed);

  // Gross-only / unconfirmed BIST records must carry amount = 0 for cash-ledger safety
  const safeAmount =
    !safeIsConfirmed && isExactAuthoritativeSource(incomingSource)
      ? 0
      : Number(incoming.amount) > 0
      ? Number(incoming.amount)
      : 0;

  const optionalAmountFields = {};
  if (incoming.net_amount !== undefined) {
    optionalAmountFields.net_amount = incoming.net_amount;
  }
  if (incoming.gross_amount !== undefined) {
    optionalAmountFields.gross_amount = incoming.gross_amount;
  }

  const optionalReviewFields = {};
  const existingReviewStatus = String(existing?.review_status || '').trim().toUpperCase();
  const isHumanFinalizedReview = existingReviewStatus === 'RESOLVED' || existingReviewStatus === 'IGNORED';
  if (incoming.review_status !== undefined) {
    const incomingReviewStatus = String(incoming.review_status || '').trim().toUpperCase();
    if (!(isHumanFinalizedReview && incomingReviewStatus === 'PENDING')) {
      optionalReviewFields.review_status = incomingReviewStatus;
      if (incoming.review_reason !== undefined) {
        optionalReviewFields.review_reason = incoming.review_reason;
      }
    }
  } else if (incoming.review_reason !== undefined && !isHumanFinalizedReview) {
    optionalReviewFields.review_reason = incoming.review_reason;
  }

  if (safeIsConfirmed && existingReviewStatus === 'PENDING') {
    optionalReviewFields.review_status = 'RESOLVED';
    optionalReviewFields.resolution_notes =
      existing?.resolution_notes || 'Auto-resolved by confirmed authoritative dividend source';
  }

  if (!existing) {
    return {
      action: 'INSERT',
      reason: 'new_record',
      payload: {
        ...incoming,
        amount: safeAmount,
        is_confirmed: safeIsConfirmed,
        source: incomingSource,
        ...optionalAmountFields,
        ...optionalReviewFields,
      },
    };
  }

  // Rule 0: Protect human-finalized review decisions (RESOLVED / IGNORED) from automated scraper overwrites
  if (isHumanFinalizedReview) {
    return {
      action: 'SKIP',
      reason:
        existingReviewStatus === 'IGNORED'
          ? 'protected_finalized_ignored_review'
          : 'protected_finalized_resolved_review',
    };
  }

  const prevConfirmed = existing.is_confirmed === true;
  const prevSource = String(existing.source || '').trim().toUpperCase();
  const prevIsAuthoritative = isExactAuthoritativeSource(prevSource);
  const prevIsYahoo = isYahooEstimateSource(prevSource);

  // Rule 1: Yahoo estimates can NEVER overwrite a confirmed record or any authoritative BIST/KAP record
  if (isIncomingYahoo && (prevConfirmed || prevIsAuthoritative)) {
    return {
      action: 'SKIP',
      reason: prevConfirmed ? 'protected_confirmed_from_yahoo' : 'protected_authoritative_from_yahoo',
    };
  }

  // Rule 1c: Authoritative BIST source ALWAYS supersedes legacy/estimated Yahoo rows (even if legacy Yahoo was stamped is_confirmed=true)
  if (isExactAuthoritativeSource(incomingSource) && prevIsYahoo) {
    return {
      action: 'UPDATE',
      reason: 'authoritative_bist_supersedes_yahoo',
      payload: {
        payment_date: incoming.payment_date,
        amount: safeAmount,
        is_confirmed: safeIsConfirmed,
        source: incomingSource,
        updated_at: new Date().toISOString(),
        ...optionalAmountFields,
        ...optionalReviewFields,
      },
    };
  }

  // Rule 2: An unconfirmed scrape can NEVER downgrade an already confirmed record
  if (!safeIsConfirmed && prevConfirmed) {
    return {
      action: 'SKIP',
      reason: 'protected_confirmed_from_unconfirmed_downgrade',
    };
  }

  // Rule 2a: Confirmed KAP disclosure cannot be overwritten by non-KAP sources (even confirmed Fintables)
  if (KAP_SOURCES.has(prevSource) && prevConfirmed && !KAP_SOURCES.has(incomingSource)) {
    return {
      action: 'SKIP',
      reason: 'protected_kap_from_non_kap_overwrite',
    };
  }

  // Rule 2b: Inferred payment date cannot downgrade or overwrite an already declared payment date from the same source family
  if (
    prevSource === 'FINTABLES_DIVIDEND_CALENDAR' &&
    incomingSource === 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED'
  ) {
    return {
      action: 'SKIP',
      reason: 'protected_declared_payment_date_from_inferred',
    };
  }

  // Rule 2c: Gross-only BIST record (tier 2) cannot downgrade an inferred-net BIST record (tier 3)
  const prevTier = getDividendSourceTier(prevSource, prevConfirmed);
  const incomingTier = getDividendSourceTier(incomingSource, safeIsConfirmed);
  if (!isIncomingYahoo && prevTier > incomingTier) {
    return {
      action: 'SKIP',
      reason:
        prevTier === 3 && incomingTier === 2
          ? 'protected_inferred_net_from_gross_only_downgrade'
          : 'protected_higher_tier_authoritative_source',
    };
  }

  // Rule 3: Lower-precedence Yahoo estimate must NOT overwrite a higher-precedence Yahoo estimate
  if (isIncomingYahoo && prevIsYahoo) {
    const incomingRank = YAHOO_SOURCE_RANK[incomingSource] ?? 0;
    const prevRank = YAHOO_SOURCE_RANK[prevSource] ?? 0;
    if (incomingRank < prevRank) {
      return {
        action: 'SKIP',
        reason: 'protected_higher_precedence_yahoo_estimate',
      };
    }
  }

  // Rule 4: Confirmed authoritative record explicitly upgrades an earlier unconfirmed placeholder
  const isDeclaredPayDateUpgrade =
    prevSource === 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED' &&
    incomingSource === 'FINTABLES_DIVIDEND_CALENDAR';
  const isConfirmedUpgrade =
    safeIsConfirmed && !prevConfirmed && isExactAuthoritativeSource(incomingSource);

  const nextAmount =
    !safeIsConfirmed && isExactAuthoritativeSource(incomingSource)
      ? 0
      : Number(incoming.amount) > 0
      ? Number(incoming.amount)
      : Number(existing.amount) || 0;

  return {
    action: 'UPDATE',
    reason: isDeclaredPayDateUpgrade
      ? 'declared_pay_date_upgrades_inferred_placeholder'
      : isConfirmedUpgrade
      ? 'confirmed_upgrades_unconfirmed_placeholder'
      : 'safe_update',
    payload: {
      payment_date: incoming.payment_date,
      amount: nextAmount,
      is_confirmed: safeIsConfirmed,
      source: incomingSource,
      updated_at: new Date().toISOString(),
      ...optionalAmountFields,
      ...optionalReviewFields,
    },
  };
}
