import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildMonthlyCashFlowPlan,
  simulateDripCashFlow,
  rankIncomeGapCandidates,
  buildPortfolioIncomeProfile,
  evaluatePortfolioGuardrails,
  assessCandidateRisk,
  buildReinvestmentRecommendations,
  buildDecisionExport,
} from '../dividendCashFlowStrategy.mjs';

test('buildMonthlyCashFlowPlan strictly separates CONFIRMED vs ESTIMATED and credits GROSS_ONLY as 0', () => {
  const start = new Date('2026-12-01T00:00:00Z');
  const assets = [
    {
      symbol: 'FROTO.IS',
      market: 'BIST',
      currency: 'TRY',
      shares: 100,
      netAmount: 10,
      isConfirmed: true,
      nextPaymentDate: '2026-12-20',
      dividendYield: 5,
      currentPrice: 200,
    },
    {
      symbol: 'TCELL.IS',
      market: 'BIST',
      currency: 'TRY',
      shares: 100,
      netAmount: 3.4,
      grossAmount: 4.0,
      isConfirmed: false,
      nextPaymentDate: '2027-03-15',
      dividendYield: 4,
      currentPrice: 90,
    },
    {
      // Gross declared, net missing (GROSS_ONLY) -> must contribute 0 and increment excludedGrossOnlyCount
      symbol: 'SRVGY.IS',
      market: 'BIST',
      currency: 'TRY',
      shares: 500,
      netAmount: 0,
      grossAmount: 0.5,
      isConfirmed: false,
      nextPaymentDate: '2026-12-25',
    },
  ];

  const plan = buildMonthlyCashFlowPlan(assets, { usdTryRate: 35, startDate: start, months: 12 });

  assert.equal(plan.totalConfirmedAnnualTRY, 1000);
  assert.equal(plan.totalEstimatedAnnualTRY, 340);
  assert.equal(plan.excludedGrossOnlyCount, 1);
  assert.equal(plan.coverageMonths, 2);
  assert.equal(plan.gapMonths.length, 10);

  const decBucket = plan.buckets.find((b) => b.ym === '2026-12');
  assert.equal(decBucket.confirmedTRY, 1000);
  assert.equal(decBucket.estimatedTRY, 0);
  assert.deepEqual(decBucket.symbols, ['FROTO']);

  const marBucket = plan.buckets.find((b) => b.ym === '2027-03');
  assert.equal(marBucket.confirmedTRY, 0);
  assert.equal(marBucket.estimatedTRY, 340);
});

test('simulateDripCashFlow compounds DRIP faster than non-DRIP and reaches monthly income target', () => {
  const withDrip = simulateDripCashFlow({
    currentPortfolioValueTRY: 500_000,
    currentAnnualNetDividendTRY: 40_000,
    monthlyContributionTRY: 10_000,
    targetMonthlyIncomeTRY: 10_000,
    avgNetYieldPct: 8,
    dividendGrowthPct: 6,
    reinvestDividends: true,
    maxYears: 20,
  });

  const withoutDrip = simulateDripCashFlow({
    currentPortfolioValueTRY: 500_000,
    currentAnnualNetDividendTRY: 40_000,
    monthlyContributionTRY: 10_000,
    targetMonthlyIncomeTRY: 10_000,
    avgNetYieldPct: 8,
    dividendGrowthPct: 6,
    reinvestDividends: false,
    maxYears: 20,
  });

  assert.equal(withDrip.goalReached, true);
  assert.ok(withDrip.yearsToGoal <= withoutDrip.yearsToGoal);
  assert.ok(withDrip.projectedMonthlyIncomeYear10 > withoutDrip.projectedMonthlyIncomeYear10);
});

test('rankIncomeGapCandidates excludes held symbols and GROSS_ONLY, and prioritizes gap-month fillers', () => {
  const portfolioAssets = [{ symbol: 'FROTO.IS', market: 'BIST', shares: 50 }];
  const marketCandidates = [
    // Already held
    { symbol: 'FROTO.IS', market: 'BIST', netAmount: 10, dividendYield: 8, currentPrice: 200, isConfirmed: true, nextPaymentDate: '2027-02-10' },
    // GROSS_ONLY -> must be excluded
    { symbol: 'SRVGY.IS', market: 'BIST', netAmount: 0, grossAmount: 1.5, dividendYield: 9, currentPrice: 20, isConfirmed: false, nextPaymentDate: '2027-02-10' },
    // Non-gap month confirmed high yield
    { symbol: 'BIMAS.IS', market: 'BIST', netAmount: 2.125, dividendYield: 6, currentPrice: 400, isConfirmed: true, nextPaymentDate: '2026-12-15' },
    // Gap month confirmed
    { symbol: 'ISMEN.IS', market: 'BIST', netAmount: 2.5, dividendYield: 7, currentPrice: 35, isConfirmed: true, nextPaymentDate: '2027-02-15' },
  ];

  const ranked = rankIncomeGapCandidates({
    portfolioAssets,
    marketCandidates,
    gapMonths: [{ ym: '2027-02', monthNumber: 2 }],
    limit: 5,
  });

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].symbol, 'ISMEN.IS');
  assert.equal(ranked[0].fillsGapMonth, true);
  assert.ok(ranked.every((c) => c.symbol !== 'FROTO.IS' && c.symbol !== 'SRVGY.IS'));
});

test('buildPortfolioIncomeProfile computes cost-basis YoC, separated tiers, GROSS_ONLY=0, and concentration', () => {
  const holdings = [
    {
      symbol: 'FROTO.IS',
      name: 'Ford Otosan',
      market: 'BIST',
      currency: 'TRY',
      sector: 'Automotive',
      shares: 100,
      entryPrice: 500,
      currentPrice: 1000,
      netAmount: 20,
      isConfirmed: true,
      nextPaymentDate: '2026-12-20',
    },
    {
      symbol: 'AAPL',
      name: 'Apple Inc',
      market: 'US',
      currency: 'USD',
      sector: 'Technology',
      shares: 10,
      entryPrice: 150,
      currentPrice: 200,
      netAmount: 1,
      isConfirmed: false,
      nextPaymentDate: '2027-02-15',
    },
    {
      symbol: 'SRVGY.IS',
      name: 'Servet GYO',
      market: 'BIST',
      currency: 'TRY',
      sector: 'REIT',
      shares: 1000,
      entryPrice: 20,
      currentPrice: 25,
      netAmount: 0,
      grossAmount: 0.5,
      isConfirmed: false,
      nextPaymentDate: '2026-12-25',
    },
  ];

  const profile = buildPortfolioIncomeProfile(holdings, { usdTryRate: 35 });

  // FROTO: 100 * 20 = 2,000 TRY confirmed (cost basis 50,000)
  // AAPL: 10 * 1 * 35 = 350 TRY estimated (cost basis 10 * 150 * 35 = 52,500)
  // SRVGY: GROSS_ONLY -> 0 income (cost basis 20,000)
  assert.equal(profile.totalHoldingCount, 3);
  assert.equal(profile.eligibleHoldingCount, 2);
  assert.equal(profile.excludedGrossOnlyCount, 1);
  assert.equal(profile.confirmedAnnualNetTRY, 2000);
  assert.equal(profile.estimatedAnnualNetTRY, 350);
  assert.equal(profile.totalAnnualNetTRY, 2350);
  assert.equal(profile.totalCostBasisTRY, 122500);
  assert.equal(profile.confirmedYieldOnCostPct, 1.63);
  assert.equal(profile.totalYieldOnCostPct, 1.92);
  assert.equal(profile.concentration.byIssuer[0].symbol, 'FROTO.IS');
  assert.equal(profile.concentration.topIssuerSharePct, 85.11);
  assert.equal(profile.concentration.byCurrency.length, 2);
  assert.equal(profile.concentration.bySector.length, 2);
});

test('evaluatePortfolioGuardrails flags issuer, sector, currency, and market overconcentration', () => {
  const concentratedHoldings = [
    {
      symbol: 'TUPRS.IS',
      market: 'BIST',
      currency: 'TRY',
      sector: 'Energy',
      shares: 1000,
      entryPrice: 120,
      currentPrice: 150,
      netAmount: 10,
      isConfirmed: true,
      nextPaymentDate: '2026-12-20',
    },
    {
      symbol: 'AKSA.IS',
      market: 'BIST',
      currency: 'TRY',
      sector: 'Energy',
      shares: 100,
      entryPrice: 80,
      currentPrice: 100,
      netAmount: 5,
      isConfirmed: true,
      nextPaymentDate: '2027-03-10',
    },
  ];

  const profile = buildPortfolioIncomeProfile(concentratedHoldings, { usdTryRate: 35 });
  const guardrails = evaluatePortfolioGuardrails(profile);

  assert.equal(guardrails.status, 'CRITICAL');
  const codes = new Set(guardrails.flags.map((f) => f.code));
  assert.ok(codes.has('ISSUER_OVERCONCENTRATION'));
  assert.ok(codes.has('SECTOR_OVERCONCENTRATION'));
  assert.ok(codes.has('CURRENCY_OVERCONCENTRATION'));
  assert.ok(codes.has('MARKET_OVERCONCENTRATION'));
});

test('assessCandidateRisk and buildReinvestmentRecommendations penalize high-yield weak-coverage traps below safe confirmed payers', () => {
  const trapRisk = assessCandidateRisk({
    symbol: 'TRAP.IS',
    dividendYield: 18,
    payoutRatio: 115,
    safetyRating: 'C',
    isConfirmed: false,
    netAmount: 4.5,
  });
  assert.equal(trapRisk.riskLevel, 'HIGH');
  assert.ok(trapRisk.riskFlags.some((f) => f.code === 'HIGH_YIELD_TRAP_RISK'));
  assert.ok(trapRisk.riskFlags.some((f) => f.code === 'WEAK_COVERAGE_PAYOUT_RATIO'));

  const plan = buildReinvestmentRecommendations({
    portfolioAssets: [],
    marketCandidates: [
      {
        symbol: 'TRAP.IS',
        market: 'BIST',
        currency: 'TRY',
        sector: 'Industrial',
        currentPrice: 25,
        netAmount: 4.5,
        dividendYield: 18,
        payoutRatio: 115,
        safetyRating: 'C',
        isConfirmed: false,
        nextPaymentDate: '2027-02-15',
      },
      {
        symbol: 'ISMEN.IS',
        market: 'BIST',
        currency: 'TRY',
        sector: 'Financials',
        currentPrice: 30,
        netAmount: 2.5,
        dividendYield: 8.3,
        payoutRatio: 48,
        safetyRating: 'A',
        isConfirmed: true,
        nextPaymentDate: '2027-02-20',
      },
    ],
    gapMonths: [{ ym: '2027-02', monthNumber: 2 }],
    deployableCapitalTRY: 15000,
    minPositionTRY: 5000,
  });

  assert.equal(plan.recommendations.length, 2);
  assert.equal(plan.recommendations[0].symbol, 'ISMEN.IS');
  assert.equal(plan.recommendations[0].risk.riskLevel, 'LOW');
  assert.equal(plan.lowestRiskNextAddition.symbol, 'ISMEN.IS');
});

test('buildReinvestmentRecommendations distinguishes ADD_NEW_POSITION vs ADD_TO_EXISTING and sizes shares & added net income', () => {
  const portfolioAssets = [
    {
      symbol: 'FROTO.IS',
      name: 'Ford Otosan',
      market: 'BIST',
      currency: 'TRY',
      sector: 'Automotive',
      shares: 100,
      entryPrice: 800,
      currentPrice: 1000,
      netAmount: 10,
      isConfirmed: true,
      payoutRatio: 50,
      safetyRating: 'A',
      nextPaymentDate: '2026-12-20',
    },
  ];
  const marketCandidates = [
    {
      symbol: 'TCELL.IS',
      name: 'Turkcell',
      market: 'BIST',
      currency: 'TRY',
      sector: 'Telecom',
      currentPrice: 100,
      netAmount: 4,
      dividendYield: 4,
      payoutRatio: 45,
      safetyRating: 'A',
      isConfirmed: false,
      nextPaymentDate: '2027-02-15',
    },
    {
      symbol: 'SRVGY.IS',
      name: 'Servet GYO',
      market: 'BIST',
      currency: 'TRY',
      currentPrice: 25,
      netAmount: 0,
      grossAmount: 0.5,
      isConfirmed: false,
      nextPaymentDate: '2027-02-20',
    },
  ];

  const res = buildReinvestmentRecommendations({
    portfolioAssets,
    marketCandidates,
    gapMonths: [{ ym: '2027-02', monthNumber: 2 }],
    deployableCapitalTRY: 20000,
    minPositionTRY: 5000,
  });

  const tcell = res.recommendations.find((r) => r.symbol === 'TCELL.IS');
  const froto = res.recommendations.find((r) => r.symbol === 'FROTO.IS');
  const srvgy = res.recommendations.find((r) => r.symbol === 'SRVGY.IS');

  assert.equal(srvgy, undefined, 'GROSS_ONLY candidate must be excluded');
  assert.equal(tcell.actionType, 'ADD_NEW_POSITION');
  assert.equal(tcell.suggestedShares, 50);
  assert.equal(tcell.estimatedCostTRY, 5000);
  assert.equal(tcell.expectedAnnualNetIncomeTRY, 200);
  assert.equal(tcell.fillsGapMonth, true);
  assert.equal(froto.actionType, 'ADD_TO_EXISTING');
});

test('buildDecisionExport strictly separates confirmedActions from modelSuggestions and generates valid CSV/JSON', () => {
  const { recommendations } = buildReinvestmentRecommendations({
    portfolioAssets: [],
    marketCandidates: [
      {
        symbol: 'ISMEN.IS',
        market: 'BIST',
        currency: 'TRY',
        currentPrice: 50,
        netAmount: 4,
        dividendYield: 8,
        payoutRatio: 50,
        safetyRating: 'A',
        isConfirmed: true,
        nextPaymentDate: '2027-02-15',
      },
      {
        symbol: 'BIMAS.IS',
        market: 'BIST',
        currency: 'TRY',
        currentPrice: 500,
        netAmount: 20,
        dividendYield: 4,
        payoutRatio: 55,
        safetyRating: 'B',
        isConfirmed: false,
        nextPaymentDate: '2027-03-15',
      },
    ],
    deployableCapitalTRY: 10000,
    minPositionTRY: 5000,
  });

  const exp = buildDecisionExport({ recommendations, currencyMode: 'TRY', usdTryRate: 35 });

  assert.equal(exp.confirmedActions.length, 1);
  assert.equal(exp.confirmedActions[0].symbol, 'ISMEN.IS');
  assert.equal(exp.modelSuggestions.length, 1);
  assert.equal(exp.modelSuggestions[0].symbol, 'BIMAS.IS');
  assert.match(exp.csvText, /^Section,Symbol,Action,EvidenceBasis,/);
  assert.match(exp.csvText, /CONFIRMED_ACTION,ISMEN\.IS,/);
  assert.match(exp.csvText, /MODEL_SUGGESTION,BIMAS\.IS,/);
  const parsedJson = JSON.parse(exp.jsonText);
  assert.equal(parsedJson.confirmedActions.length, 1);
  assert.equal(parsedJson.modelSuggestions.length, 1);
});
