/**
 * Pure deterministic Cash-Flow Dividend Strategy v1 engine.
 * Strictly reuses dividendTaxonomy.mjs rules:
 * - GROSS_ONLY items (gross declared, net unverified/zero) ALWAYS contribute 0 cash.
 * - Confirmed Cash Flow and Estimated Pipeline are strictly separated; never merged.
 */

import {
  DIVIDEND_TIERS,
  classifyDividendTier,
  computeCreditablePayout,
  resolveNetDps,
} from './dividendTaxonomy.mjs';

function normalizeSymbol(symbol) {
  return String(symbol || '').replace(/\.IS$/i, '').trim().toUpperCase();
}

function isUsdItem(item) {
  const explicit = typeof item?.currency === 'string' && item.currency.trim().length > 0;
  return explicit
    ? item.currency.trim().toUpperCase() === 'USD'
    : item?.market === 'US';
}

function resolveEventMonthKey(item) {
  const dateStr =
    item?.nextPaymentDate ||
    item?.paymentDate ||
    item?.payment_date ||
    item?.nextExDate ||
    item?.exDate ||
    item?.ex_date ||
    '';
  const trimmed = String(dateStr).trim();
  if (/^\d{4}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 7);
  }
  return null;
}

/**
 * Builds a 12-month rolling cash-flow calendar bucketed strictly into
 * Confirmed Net Cash Flow vs Estimated Pipeline, identifying gap months and excluded GROSS_ONLY items.
 */
export function buildMonthlyCashFlowPlan(
  dividendAssets = [],
  { usdTryRate = 35, startDate = new Date(), months = 12 } = {}
) {
  const rate = Number.isFinite(usdTryRate) && usdTryRate > 0 ? usdTryRate : 35;
  const start = startDate instanceof Date && !Number.isNaN(startDate.getTime())
    ? startDate
    : new Date(startDate);
  const startYear = start.getUTCFullYear();
  const startMonth = start.getUTCMonth();

  const buckets = [];
  const bucketMap = new Map();
  for (let i = 0; i < months; i++) {
    const dt = new Date(Date.UTC(startYear, startMonth + i, 1));
    const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    const entry = {
      ym,
      monthNumber: dt.getUTCMonth() + 1,
      confirmedTRY: 0,
      estimatedTRY: 0,
      confirmedUSD: 0,
      estimatedUSD: 0,
      itemCount: 0,
      symbols: [],
    };
    buckets.push(entry);
    bucketMap.set(ym, entry);
  }

  let totalConfirmedAnnualTRY = 0;
  let totalEstimatedAnnualTRY = 0;
  let excludedGrossOnlyCount = 0;

  for (const item of dividendAssets || []) {
    const tier = classifyDividendTier(item);
    if (tier === DIVIDEND_TIERS.GROSS_ONLY) {
      excludedGrossOnlyCount += 1;
      continue;
    }

    const nativePayout = computeCreditablePayout(item);
    const usd = isUsdItem(item);
    const payoutTRY = usd ? nativePayout * rate : nativePayout;
    const payoutUSD = payoutTRY / rate;

    if (tier === DIVIDEND_TIERS.CONFIRMED) {
      totalConfirmedAnnualTRY += payoutTRY;
    } else {
      totalEstimatedAnnualTRY += payoutTRY;
    }

    const ym = resolveEventMonthKey(item);
    const targetBucket = ym ? bucketMap.get(ym) : null;
    if (targetBucket && payoutTRY > 0) {
      if (tier === DIVIDEND_TIERS.CONFIRMED) {
        targetBucket.confirmedTRY += payoutTRY;
        targetBucket.confirmedUSD += payoutUSD;
      } else {
        targetBucket.estimatedTRY += payoutTRY;
        targetBucket.estimatedUSD += payoutUSD;
      }
      targetBucket.itemCount += 1;
      const sym = normalizeSymbol(item.symbol);
      if (sym && !targetBucket.symbols.includes(sym)) {
        targetBucket.symbols.push(sym);
      }
    }
  }

  for (const b of buckets) {
    b.confirmedTRY = Number(b.confirmedTRY.toFixed(2));
    b.estimatedTRY = Number(b.estimatedTRY.toFixed(2));
    b.confirmedUSD = Number(b.confirmedUSD.toFixed(2));
    b.estimatedUSD = Number(b.estimatedUSD.toFixed(2));
  }

  const gapMonths = buckets
    .filter((b) => b.confirmedTRY + b.estimatedTRY <= 0)
    .map((b) => ({ ym: b.ym, monthNumber: b.monthNumber }));
  const coverageMonths = buckets.length - gapMonths.length;

  return {
    buckets,
    totalConfirmedAnnualTRY: Number(totalConfirmedAnnualTRY.toFixed(2)),
    totalConfirmedAnnualUSD: Number((totalConfirmedAnnualTRY / rate).toFixed(2)),
    totalEstimatedAnnualTRY: Number(totalEstimatedAnnualTRY.toFixed(2)),
    totalEstimatedAnnualUSD: Number((totalEstimatedAnnualTRY / rate).toFixed(2)),
    coverageMonths,
    gapMonths,
    excludedGrossOnlyCount,
  };
}

/**
 * Deterministic multi-year DRIP & contribution simulator for monthly net income targets.
 */
export function simulateDripCashFlow({
  currentPortfolioValueTRY = 0,
  currentAnnualNetDividendTRY = 0,
  monthlyContributionTRY = 0,
  targetMonthlyIncomeTRY = 10000,
  avgNetYieldPct = 6,
  dividendGrowthPct = 5,
  reinvestDividends = true,
  maxYears = 25,
} = {}) {
  const safeValue = Math.max(0, Number(currentPortfolioValueTRY) || 0);
  const safeAnnualDiv = Math.max(0, Number(currentAnnualNetDividendTRY) || 0);
  const safeMonthlyContrib = Math.max(0, Number(monthlyContributionTRY) || 0);
  const safeTargetMonthly = Math.max(1, Number(targetMonthlyIncomeTRY) || 1);
  const yieldRate = Math.max(0, Math.min(50, Number(avgNetYieldPct) || 0)) / 100;
  const divGrowth = Math.max(-20, Math.min(40, Number(dividendGrowthPct) || 0)) / 100;
  const horizon = Math.max(1, Math.min(50, Math.round(Number(maxYears) || 25)));

  let portfolioValue = safeValue;
  let totalContributed = safeValue;
  // Seed baseline income either from observed net dividends or initial value * yield
  let annualNetDividend = safeAnnualDiv > 0 ? safeAnnualDiv : portfolioValue * yieldRate;

  const yearlySeries = [];
  let yearsToGoal = null;

  for (let year = 1; year <= horizon; year++) {
    const annualContribution = safeMonthlyContrib * 12;
    const reinvestedDiv = reinvestDividends ? annualNetDividend : 0;

    // Grow baseline dividends + add income from newly deployed capital & DRIP
    const organicGrowthIncome = annualNetDividend * (1 + divGrowth);
    const newlyDeployedYieldIncome = (annualContribution + reinvestedDiv) * yieldRate;
    annualNetDividend = organicGrowthIncome + newlyDeployedYieldIncome;

    portfolioValue += annualContribution + reinvestedDiv;
    totalContributed += annualContribution;

    const monthlyNetDividend = annualNetDividend / 12;
    const yieldOnCostPct = totalContributed > 0 ? (annualNetDividend / totalContributed) * 100 : 0;

    if (yearsToGoal === null && monthlyNetDividend >= safeTargetMonthly) {
      yearsToGoal = year;
    }

    yearlySeries.push({
      year,
      portfolioValueTRY: Number(portfolioValue.toFixed(2)),
      annualNetDividendTRY: Number(annualNetDividend.toFixed(2)),
      monthlyNetDividendTRY: Number(monthlyNetDividend.toFixed(2)),
      yieldOnCostPct: Number(yieldOnCostPct.toFixed(2)),
    });
  }

  const y5 = yearlySeries[Math.min(4, yearlySeries.length - 1)];
  const y10 = yearlySeries[Math.min(9, yearlySeries.length - 1)];

  return {
    yearlySeries,
    yearsToGoal,
    goalReached: yearsToGoal !== null,
    projectedMonthlyIncomeYear5: y5 ? y5.monthlyNetDividendTRY : 0,
    projectedMonthlyIncomeYear10: y10 ? y10.monthlyNetDividendTRY : 0,
  };
}

/**
 * Ranks non-held dividend candidates that pass net-DPS verification and optionally fill
 * portfolio income gap months. Strictly excludes GROSS_ONLY and zero-net candidates.
 */
export function rankIncomeGapCandidates({
  portfolioAssets = [],
  marketCandidates = [],
  gapMonths = [],
  limit = 6,
} = {}) {
  const heldSet = new Set(
    (portfolioAssets || []).map((a) => normalizeSymbol(a?.symbol)).filter(Boolean)
  );
  const gapYmSet = new Set();
  const gapMonthNumSet = new Set();
  for (const g of gapMonths || []) {
    if (typeof g === 'string') {
      gapYmSet.add(g);
    } else if (g && typeof g === 'object') {
      if (g.ym) gapYmSet.add(g.ym);
      if (Number.isFinite(g.monthNumber)) gapMonthNumSet.add(g.monthNumber);
    } else if (Number.isFinite(g)) {
      gapMonthNumSet.add(g);
    }
  }

  const seenSymbols = new Set();
  const ranked = [];

  for (const cand of marketCandidates || []) {
    const cleanSym = normalizeSymbol(cand?.symbol);
    if (!cleanSym || heldSet.has(cleanSym) || seenSymbols.has(cleanSym)) continue;

    const tier = classifyDividendTier(cand);
    if (tier === DIVIDEND_TIERS.GROSS_ONLY) continue;

    const netDps = resolveNetDps(cand);
    const yieldPct = Number(cand?.dividendYield) || 0;
    const price = Number(cand?.currentPrice) || 0;
    if (netDps <= 0 || yieldPct <= 0 || price <= 0) continue;

    const ym = resolveEventMonthKey(cand);
    const monthNum = ym ? parseInt(ym.slice(5, 7), 10) : null;
    const fillsGapMonth = Boolean(
      (ym && gapYmSet.has(ym)) || (monthNum !== null && gapMonthNumSet.has(monthNum))
    );

    const tierBonus = tier === DIVIDEND_TIERS.CONFIRMED ? 25 : 10;
    const gapBonus = fillsGapMonth ? 50 : 0;
    const yieldScore = Math.min(20, Math.max(0, yieldPct)) * 2;
    const score = Number((gapBonus + tierBonus + yieldScore).toFixed(2));

    seenSymbols.add(cleanSym);
    ranked.push({
      symbol: cand.symbol,
      name: cand.name || cleanSym,
      market: cand.market || (isUsdItem(cand) ? 'US' : 'BIST'),
      currency: isUsdItem(cand) ? 'USD' : 'TRY',
      tier,
      netDps,
      yieldPct: Number(yieldPct.toFixed(2)),
      paymentMonth: ym,
      fillsGapMonth,
      score,
      currentPrice: price,
      isConfirmed: tier === DIVIDEND_TIERS.CONFIRMED,
      source: cand.source || null,
    });
  }

  ranked.sort((a, b) => b.score - a.score || b.yieldPct - a.yieldPct);
  return ranked.slice(0, Math.max(1, Number(limit) || 6));
}
