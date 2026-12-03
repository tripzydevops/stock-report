import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildMonthlyCashFlowPlan,
  simulateDripCashFlow,
  rankIncomeGapCandidates,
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
