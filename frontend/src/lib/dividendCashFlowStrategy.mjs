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

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

function resolveHoldingAnnualNetTRY(item, tier, rate) {
  if (tier === DIVIDEND_TIERS.GROSS_ONLY) return 0;
  const usd = isUsdItem(item);
  const directPayout = computeCreditablePayout(item);
  const annualPayoutField = Number(item?.annualPayout) || 0;
  const nativeAnnual = directPayout > 0 ? directPayout : annualPayoutField;
  return usd ? nativeAnnual * rate : nativeAnnual;
}

function resolveCandidatePaymentMonths(item) {
  const months = [];
  if (Array.isArray(item?.paymentMonths)) {
    for (const m of item.paymentMonths) {
      const s = String(m || '').trim();
      if (s && !months.includes(s)) months.push(s);
    }
  }
  const ym = resolveEventMonthKey(item);
  if (ym && !months.includes(ym)) {
    months.push(ym);
  }
  const pm = String(item?.payoutMonth || '').trim();
  if (pm && !months.includes(pm)) {
    months.push(pm);
  }
  return months;
}

function buildConcentrationList(map, totalIncomeTRY, labelKey) {
  return Array.from(map.entries())
    .map(([key, bucket]) => ({
      [labelKey]: key,
      annualNetTRY: round2(bucket.annualNetTRY),
      sharePct: totalIncomeTRY > 0 ? round2((bucket.annualNetTRY / totalIncomeTRY) * 100) : 0,
      count: bucket.count,
    }))
    .sort((a, b) => b.annualNetTRY - a.annualNetTRY);
}

/**
 * Builds a portfolio-aware income profile using actual holdings, cost basis,
 * currency, market, sector, and strict dividend eligibility (GROSS_ONLY = 0).
 */
export function buildPortfolioIncomeProfile(
  portfolioAssets = [],
  { usdTryRate = 35 } = {}
) {
  const rate = Number.isFinite(usdTryRate) && usdTryRate > 0 ? usdTryRate : 35;

  let totalHoldingCount = 0;
  let eligibleHoldingCount = 0;
  let excludedGrossOnlyCount = 0;
  let totalCostBasisTRY = 0;
  let totalMarketValueTRY = 0;
  let confirmedAnnualNetTRY = 0;
  let estimatedAnnualNetTRY = 0;

  const issuerMap = new Map();
  const sectorMap = new Map();
  const currencyMap = new Map();
  const marketMap = new Map();

  for (const item of portfolioAssets || []) {
    const shares = Math.max(0, Number(item?.shares) || 0);
    if (shares <= 0) continue;

    totalHoldingCount += 1;
    const usd = isUsdItem(item);
    const currency = usd ? 'USD' : 'TRY';
    const market = item?.market || (usd ? 'US' : 'BIST');
    const sector = String(item?.sector || '').trim() || 'Unclassified';
    const currentPrice = Math.max(0, Number(item?.currentPrice) || 0);
    const entryPrice = Math.max(0, Number(item?.entryPrice) || currentPrice);

    const costBasisTRY = shares * entryPrice * (usd ? rate : 1);
    const marketValueTRY = shares * currentPrice * (usd ? rate : 1);
    totalCostBasisTRY += costBasisTRY;
    totalMarketValueTRY += marketValueTRY;

    const tier = classifyDividendTier(item);
    if (tier === DIVIDEND_TIERS.GROSS_ONLY) {
      excludedGrossOnlyCount += 1;
      continue;
    }

    const annualNetTRY = resolveHoldingAnnualNetTRY(item, tier, rate);
    if (annualNetTRY <= 0) continue;

    eligibleHoldingCount += 1;
    if (tier === DIVIDEND_TIERS.CONFIRMED) {
      confirmedAnnualNetTRY += annualNetTRY;
    } else {
      estimatedAnnualNetTRY += annualNetTRY;
    }

    const cleanSym = normalizeSymbol(item?.symbol);
    const prevIssuer = issuerMap.get(cleanSym) || {
      symbol: item?.symbol || cleanSym,
      name: item?.name || cleanSym,
      annualNetTRY: 0,
      costBasisTRY: 0,
      marketValueTRY: 0,
      tier,
      sector,
      currency,
      market,
    };
    prevIssuer.annualNetTRY += annualNetTRY;
    prevIssuer.costBasisTRY += costBasisTRY;
    prevIssuer.marketValueTRY += marketValueTRY;
    issuerMap.set(cleanSym, prevIssuer);

    for (const [mapRef, key] of [
      [sectorMap, sector],
      [currencyMap, currency],
      [marketMap, market],
    ]) {
      const prev = mapRef.get(key) || { annualNetTRY: 0, count: 0 };
      prev.annualNetTRY += annualNetTRY;
      prev.count += 1;
      mapRef.set(key, prev);
    }
  }

  const totalAnnualNetTRY = confirmedAnnualNetTRY + estimatedAnnualNetTRY;

  const byIssuer = Array.from(issuerMap.values())
    .map((entry) => ({
      symbol: entry.symbol,
      name: entry.name,
      annualNetTRY: round2(entry.annualNetTRY),
      sharePct: totalAnnualNetTRY > 0 ? round2((entry.annualNetTRY / totalAnnualNetTRY) * 100) : 0,
      costBasisTRY: round2(entry.costBasisTRY),
      marketValueTRY: round2(entry.marketValueTRY),
      tier: entry.tier,
      sector: entry.sector,
      currency: entry.currency,
      market: entry.market,
    }))
    .sort((a, b) => b.annualNetTRY - a.annualNetTRY);

  const bySector = buildConcentrationList(sectorMap, totalAnnualNetTRY, 'sector');
  const byCurrency = buildConcentrationList(currencyMap, totalAnnualNetTRY, 'currency');
  const byMarket = buildConcentrationList(marketMap, totalAnnualNetTRY, 'market');

  const topIssuerSharePct = byIssuer.length > 0 ? byIssuer[0].sharePct : 0;
  const top3IssuerSharePct = round2(
    byIssuer.slice(0, 3).reduce((acc, item) => acc + item.sharePct, 0)
  );
  const herfindahlIndex = round2(
    byIssuer.reduce((acc, item) => acc + Math.pow(item.sharePct / 100, 2), 0)
  );

  const confirmedYieldOnCostPct =
    totalCostBasisTRY > 0 ? round2((confirmedAnnualNetTRY / totalCostBasisTRY) * 100) : 0;
  const totalYieldOnCostPct =
    totalCostBasisTRY > 0 ? round2((totalAnnualNetTRY / totalCostBasisTRY) * 100) : 0;
  const currentNetYieldPct =
    totalMarketValueTRY > 0 ? round2((totalAnnualNetTRY / totalMarketValueTRY) * 100) : 0;

  return {
    totalHoldingCount,
    eligibleHoldingCount,
    excludedGrossOnlyCount,
    totalCostBasisTRY: round2(totalCostBasisTRY),
    totalMarketValueTRY: round2(totalMarketValueTRY),
    confirmedAnnualNetTRY: round2(confirmedAnnualNetTRY),
    confirmedMonthlyNetTRY: round2(confirmedAnnualNetTRY / 12),
    estimatedAnnualNetTRY: round2(estimatedAnnualNetTRY),
    estimatedMonthlyNetTRY: round2(estimatedAnnualNetTRY / 12),
    totalAnnualNetTRY: round2(totalAnnualNetTRY),
    totalMonthlyNetTRY: round2(totalAnnualNetTRY / 12),
    confirmedYieldOnCostPct,
    totalYieldOnCostPct,
    currentNetYieldPct,
    concentration: {
      byIssuer,
      bySector,
      byCurrency,
      byMarket,
      topIssuerSharePct,
      top3IssuerSharePct,
      herfindahlIndex,
    },
  };
}

/**
 * Evaluates issuer, sector, currency, and market overconcentration guardrails.
 */
export function evaluatePortfolioGuardrails(
  incomeProfile,
  {
    maxIssuerSharePct = 25,
    maxSectorSharePct = 40,
    maxCurrencySharePct = 80,
    maxMarketSharePct = 80,
  } = {}
) {
  const flags = [];
  const conc = incomeProfile?.concentration;
  if (!conc) {
    return { status: 'OK', flags };
  }

  for (const issuer of conc.byIssuer || []) {
    if (issuer.sharePct > maxIssuerSharePct) {
      flags.push({
        code: 'ISSUER_OVERCONCENTRATION',
        severity: issuer.sharePct > 40 ? 'critical' : 'warning',
        dimension: 'issuer',
        key: issuer.symbol,
        sharePct: issuer.sharePct,
        thresholdPct: maxIssuerSharePct,
        message: `${issuer.symbol} accounts for ${issuer.sharePct}% of portfolio net dividend income (limit ${maxIssuerSharePct}%).`,
      });
    }
  }

  for (const sec of conc.bySector || []) {
    if (sec.sector !== 'Unclassified' && sec.sharePct > maxSectorSharePct) {
      flags.push({
        code: 'SECTOR_OVERCONCENTRATION',
        severity: sec.sharePct > 60 ? 'critical' : 'warning',
        dimension: 'sector',
        key: sec.sector,
        sharePct: sec.sharePct,
        thresholdPct: maxSectorSharePct,
        message: `Sector "${sec.sector}" supplies ${sec.sharePct}% of net dividend income (limit ${maxSectorSharePct}%).`,
      });
    }
  }

  for (const cur of conc.byCurrency || []) {
    if (cur.sharePct > maxCurrencySharePct) {
      flags.push({
        code: 'CURRENCY_OVERCONCENTRATION',
        severity: 'warning',
        dimension: 'currency',
        key: cur.currency,
        sharePct: cur.sharePct,
        thresholdPct: maxCurrencySharePct,
        message: `${cur.currency} dividends represent ${cur.sharePct}% of net cash flow (limit ${maxCurrencySharePct}%).`,
      });
    }
  }

  for (const mkt of conc.byMarket || []) {
    if (mkt.sharePct > maxMarketSharePct) {
      flags.push({
        code: 'MARKET_OVERCONCENTRATION',
        severity: 'warning',
        dimension: 'market',
        key: mkt.market,
        sharePct: mkt.sharePct,
        thresholdPct: maxMarketSharePct,
        message: `${mkt.market} market accounts for ${mkt.sharePct}% of dividend cash flow (limit ${maxMarketSharePct}%).`,
      });
    }
  }

  const hasCritical = flags.some((f) => f.severity === 'critical');
  const status = hasCritical ? 'CRITICAL' : flags.length > 0 ? 'WARNING' : 'OK';
  return { status, flags };
}

/**
 * Evaluates candidate payout sustainability, yield-trap signals, and confirmation status.
 */
export function assessCandidateRisk(
  candidate,
  { yieldTrapThresholdPct = 12, highPayoutRatioPct = 85 } = {}
) {
  const tier = classifyDividendTier(candidate);
  const yieldPct = Number(candidate?.dividendYield) || 0;
  const payoutRatio = Number(candidate?.payoutRatio) || 0;
  const safetyRating = String(candidate?.safetyRating || '').trim().toUpperCase();
  const isConfirmed = tier === DIVIDEND_TIERS.CONFIRMED;

  const riskFlags = [];
  let riskPenalty = 0;

  const isWeakCoverage = payoutRatio >= highPayoutRatioPct;
  const isUnstableSafety = safetyRating === 'C';
  const isHighYield = yieldPct >= yieldTrapThresholdPct;

  if (isHighYield && (isWeakCoverage || isUnstableSafety || !isConfirmed)) {
    riskFlags.push({
      code: 'HIGH_YIELD_TRAP_RISK',
      severity: 'critical',
      message: `Headline yield ${yieldPct.toFixed(1)}% paired with weak coverage/unconfirmed status.`,
    });
    riskPenalty += 45;
  }

  if (isWeakCoverage) {
    riskFlags.push({
      code: 'WEAK_COVERAGE_PAYOUT_RATIO',
      severity: payoutRatio >= 100 ? 'critical' : 'warning',
      message: `High payout ratio (${payoutRatio.toFixed(0)}%) reduces dividend coverage margin.`,
    });
    riskPenalty += payoutRatio >= 100 ? 35 : 22;
  }

  if (isUnstableSafety) {
    riskFlags.push({
      code: 'UNSTABLE_SAFETY_RATING',
      severity: 'warning',
      message: 'Safety rating C indicates elevated payout cut risk.',
    });
    riskPenalty += 25;
  }

  if (!isConfirmed) {
    riskFlags.push({
      code: 'UNCONFIRMED_ESTIMATE',
      severity: 'info',
      message: 'Based on estimated/inferred net DPS rather than confirmed declaration.',
    });
    riskPenalty += 12;
  }

  const hasCritical = riskFlags.some((f) => f.severity === 'critical');
  const hasWarning = riskFlags.some((f) => f.severity === 'warning');
  const riskLevel =
    hasCritical || riskPenalty >= 45
      ? 'HIGH'
      : hasWarning || riskPenalty >= 20
      ? 'MEDIUM'
      : 'LOW';

  return {
    riskLevel,
    riskPenalty,
    riskFlags,
  };
}

/**
 * Generates portfolio-aware reinvestment recommendations distinguishing ADD_NEW_POSITION
 * from ADD_TO_EXISTING, sizing shares & cash required, smoothing monthly gaps, and applying risk guardrails.
 */
export function buildReinvestmentRecommendations({
  portfolioAssets = [],
  marketCandidates = [],
  gapMonths = [],
  usdTryRate = 35,
  deployableCapitalTRY = 25000,
  minPositionTRY = 5000,
  limit = 8,
} = {}) {
  const rate = Number.isFinite(usdTryRate) && usdTryRate > 0 ? usdTryRate : 35;
  const safeCapitalTRY = Math.max(100, Number(deployableCapitalTRY) || 25000);
  const safeMinPositionTRY = Math.max(100, Math.min(safeCapitalTRY, Number(minPositionTRY) || 5000));

  const incomeProfile = buildPortfolioIncomeProfile(portfolioAssets, { usdTryRate: rate });
  const issuerShareMap = new Map(
    (incomeProfile.concentration?.byIssuer || []).map((i) => [normalizeSymbol(i.symbol), i.sharePct])
  );
  const sectorShareMap = new Map(
    (incomeProfile.concentration?.bySector || []).map((s) => [s.sector, s.sharePct])
  );
  const currencyShareMap = new Map(
    (incomeProfile.concentration?.byCurrency || []).map((c) => [c.currency, c.sharePct])
  );

  const heldMap = new Map();
  for (const h of portfolioAssets || []) {
    const clean = normalizeSymbol(h?.symbol);
    if (clean && (Number(h?.shares) || 0) > 0) {
      heldMap.set(clean, h);
    }
  }

  const gapYmSet = new Set();
  const gapMonthNumSet = new Set();
  for (const g of gapMonths || []) {
    if (typeof g === 'string') {
      gapYmSet.add(g);
      if (/^\d{4}-\d{2}/.test(g)) gapMonthNumSet.add(parseInt(g.slice(5, 7), 10));
    } else if (g && typeof g === 'object') {
      if (g.ym) gapYmSet.add(g.ym);
      if (Number.isFinite(g.monthNumber)) gapMonthNumSet.add(g.monthNumber);
    } else if (Number.isFinite(g)) {
      gapMonthNumSet.add(g);
    }
  }

  const candidatePool = new Map();
  for (const cand of [...(marketCandidates || []), ...(portfolioAssets || [])]) {
    const clean = normalizeSymbol(cand?.symbol);
    if (!clean) continue;
    const prev = candidatePool.get(clean);
    if (!prev) {
      candidatePool.set(clean, cand);
    } else {
      const prevTier = classifyDividendTier(prev);
      const nextTier = classifyDividendTier(cand);
      if (nextTier === DIVIDEND_TIERS.CONFIRMED && prevTier !== DIVIDEND_TIERS.CONFIRMED) {
        candidatePool.set(clean, { ...prev, ...cand });
      }
    }
  }

  const recommendations = [];

  for (const [cleanSym, cand] of candidatePool.entries()) {
    const tier = classifyDividendTier(cand);
    if (tier === DIVIDEND_TIERS.GROSS_ONLY) continue;

    const netDps = resolveNetDps(cand);
    const price = Number(cand?.currentPrice) || 0;
    if (netDps <= 0 || price <= 0) continue;

    const usd = isUsdItem(cand);
    const currency = usd ? 'USD' : 'TRY';
    const market = cand?.market || (usd ? 'US' : 'BIST');
    const sector = String(cand?.sector || '').trim() || 'Unclassified';
    const priceTRY = price * (usd ? rate : 1);
    const netDpsTRY = netDps * (usd ? rate : 1);

    const isHeld = heldMap.has(cleanSym);
    const actionType = isHeld ? 'ADD_TO_EXISTING' : 'ADD_NEW_POSITION';
    const evidenceBasis = tier === DIVIDEND_TIERS.CONFIRMED ? 'CONFIRMED' : 'MODEL_ESTIMATE';

    const paymentMonths = resolveCandidatePaymentMonths(cand);
    const matchingGapCount = paymentMonths.filter((m) => {
      if (gapYmSet.has(m)) return true;
      if (/^\d{4}-\d{2}/.test(m)) {
        return gapMonthNumSet.has(parseInt(m.slice(5, 7), 10));
      }
      return false;
    }).length;
    const fillsGapMonth = matchingGapCount > 0;
    const totalGapMonths = Math.max(1, gapYmSet.size || gapMonthNumSet.size || 12);
    const smoothingGainPct = fillsGapMonth
      ? round2(Math.min(100, (matchingGapCount / totalGapMonths) * 100))
      : 0;

    // Position sizing: meet minimum viable position without exceeding deployable capital
    const targetAllocationTRY = Math.min(safeCapitalTRY, Math.max(safeMinPositionTRY, priceTRY));
    let suggestedShares = Math.floor(targetAllocationTRY / priceTRY);
    if (suggestedShares <= 0 && priceTRY <= safeCapitalTRY) {
      suggestedShares = 1;
    }
    if (suggestedShares <= 0) continue;

    const estimatedCostNative = round2(suggestedShares * price);
    const estimatedCostTRY = round2(suggestedShares * priceTRY);

    const frequencyMult =
      String(cand?.frequency || '').toLowerCase() === 'quarterly'
        ? 4
        : String(cand?.frequency || '').toLowerCase() === 'semi-annual'
        ? 2
        : 1;
    const perShareAnnualNetNative =
      Number(cand?.annualPayout) > 0 && Number(cand?.shares) > 0
        ? Number(cand.annualPayout) / Number(cand.shares)
        : netDps * frequencyMult;
    const expectedAnnualNetIncomeNative = round2(suggestedShares * perShareAnnualNetNative);
    const expectedAnnualNetIncomeTRY = round2(expectedAnnualNetIncomeNative * (usd ? rate : 1));
    const expectedMonthlyNetIncomeTRY = round2(expectedAnnualNetIncomeTRY / 12);

    const rawYieldPct = Number(cand?.dividendYield) || 0;
    const computedYieldPct = priceTRY > 0 ? (netDpsTRY * frequencyMult / priceTRY) * 100 : 0;
    const effectiveNetYieldPct = round2(rawYieldPct > 0 ? rawYieldPct : computedYieldPct);

    const currentIssuerShare = issuerShareMap.get(cleanSym) || 0;
    const currentSectorShare = sectorShareMap.get(sector) || 0;
    const currentCurrencyShare = currencyShareMap.get(currency) || 0;

    let diversificationBenefit = isHeld ? 4 : 18;
    if (currentCurrencyShare < 40) diversificationBenefit += 8;
    if (sector !== 'Unclassified' && currentSectorShare < 25) diversificationBenefit += 6;
    if (currentIssuerShare > 25) diversificationBenefit -= 24;
    if (sector !== 'Unclassified' && currentSectorShare > 40) diversificationBenefit -= 15;

    const risk = assessCandidateRisk(cand);
    const tierScore = evidenceBasis === 'CONFIRMED' ? 28 : 8;
    const gapScore = fillsGapMonth ? 38 + Math.min(12, matchingGapCount * 4) : 0;
    const cappedYieldScore = Math.min(10, Math.max(0, effectiveNetYieldPct)) * 2;
    const score = round2(tierScore + gapScore + cappedYieldScore + diversificationBenefit - risk.riskPenalty);

    const rationaleParts = [];
    rationaleParts.push(evidenceBasis === 'CONFIRMED' ? 'Confirmed net DPS' : 'Model estimate (unconfirmed)');
    if (fillsGapMonth) rationaleParts.push(`fills gap month (${paymentMonths[0]})`);
    if (!isHeld) rationaleParts.push('diversifies issuer base');
    else if (currentIssuerShare > 25) rationaleParts.push('issuer already >25% concentrated');
    if (risk.riskLevel === 'HIGH') rationaleParts.push('flagged high-yield/coverage risk');

    recommendations.push({
      symbol: cand.symbol,
      name: cand.name || cleanSym,
      market,
      currency,
      sector,
      actionType,
      evidenceBasis,
      isConfirmed: evidenceBasis === 'CONFIRMED',
      netDps,
      effectiveNetYieldPct,
      currentPrice: price,
      minViablePositionTRY: round2(safeMinPositionTRY),
      suggestedShares,
      estimatedCostNative,
      estimatedCostTRY,
      expectedAnnualNetIncomeNative,
      expectedAnnualNetIncomeTRY,
      expectedMonthlyNetIncomeTRY,
      paymentMonths,
      fillsGapMonth,
      smoothingGainPct,
      diversificationBenefit: round2(diversificationBenefit),
      risk,
      score,
      rationale: rationaleParts.join(' · '),
      source: cand.source || null,
    });
  }

  recommendations.sort(
    (a, b) =>
      b.score - a.score ||
      a.risk.riskPenalty - b.risk.riskPenalty ||
      b.expectedAnnualNetIncomeTRY - a.expectedAnnualNetIncomeTRY
  );

  const sliced = recommendations.slice(0, Math.max(1, Number(limit) || 8));

  const lowestRiskCandidates = [...recommendations].sort(
    (a, b) =>
      a.risk.riskPenalty - b.risk.riskPenalty ||
      (b.isConfirmed ? 1 : 0) - (a.isConfirmed ? 1 : 0) ||
      b.score - a.score
  );

  return {
    recommendations: sliced,
    lowestRiskNextAddition: lowestRiskCandidates[0] || null,
    totalDeployableCapitalTRY: round2(safeCapitalTRY),
    minPositionTRY: round2(safeMinPositionTRY),
  };
}

function escapeCsvCell(value) {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Builds an operator-ready decision export separating CONFIRMED actions from MODEL_ESTIMATE suggestions.
 */
export function buildDecisionExport({
  recommendations = [],
  incomeProfile = null,
  currencyMode = 'TRY',
  usdTryRate = 35,
} = {}) {
  const toActionRow = (rec) => ({
    symbol: rec.symbol,
    action: rec.actionType,
    evidenceBasis: rec.evidenceBasis,
    riskLevel: rec.risk?.riskLevel || 'LOW',
    suggestedShares: rec.suggestedShares,
    estimatedCostTRY: rec.estimatedCostTRY,
    expectedAnnualNetIncomeTRY: rec.expectedAnnualNetIncomeTRY,
    paymentMonths: rec.paymentMonths || [],
    rationale: rec.rationale || '',
  });

  const confirmedActions = (recommendations || [])
    .filter((r) => r?.evidenceBasis === 'CONFIRMED')
    .map(toActionRow);
  const modelSuggestions = (recommendations || [])
    .filter((r) => r?.evidenceBasis !== 'CONFIRMED')
    .map(toActionRow);

  const headers = [
    'Section',
    'Symbol',
    'Action',
    'EvidenceBasis',
    'RiskLevel',
    'Shares',
    'EstimatedCostTRY',
    'ExpectedAnnualNetIncomeTRY',
    'PaymentMonths',
    'Rationale',
  ];

  const csvRows = [headers.join(',')];
  for (const [section, list] of [
    ['CONFIRMED_ACTION', confirmedActions],
    ['MODEL_SUGGESTION', modelSuggestions],
  ]) {
    for (const row of list) {
      csvRows.push(
        [
          section,
          row.symbol,
          row.action,
          row.evidenceBasis,
          row.riskLevel,
          row.suggestedShares,
          row.estimatedCostTRY,
          row.expectedAnnualNetIncomeTRY,
          row.paymentMonths.join('|'),
          row.rationale,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }

  const generatedAt = new Date().toISOString();
  const payload = {
    generatedAt,
    currencyMode,
    usdTryRate,
    incomeProfile,
    confirmedActions,
    modelSuggestions,
  };

  return {
    confirmedActions,
    modelSuggestions,
    csvText: csvRows.join('\n'),
    jsonText: JSON.stringify(payload, null, 2),
    generatedAt,
  };
}
