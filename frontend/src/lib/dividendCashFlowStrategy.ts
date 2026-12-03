import {
  buildMonthlyCashFlowPlan as _buildPlan,
  simulateDripCashFlow as _simulateDrip,
  rankIncomeGapCandidates as _rankGap,
} from './dividendCashFlowStrategy.mjs';

export interface MonthlyCashFlowBucket {
  ym: string;
  monthNumber: number;
  confirmedTRY: number;
  estimatedTRY: number;
  confirmedUSD: number;
  estimatedUSD: number;
  itemCount: number;
  symbols: string[];
}

export interface MonthlyCashFlowPlan {
  buckets: MonthlyCashFlowBucket[];
  totalConfirmedAnnualTRY: number;
  totalConfirmedAnnualUSD: number;
  totalEstimatedAnnualTRY: number;
  totalEstimatedAnnualUSD: number;
  coverageMonths: number;
  gapMonths: Array<{ ym: string; monthNumber: number }>;
  excludedGrossOnlyCount: number;
}

export interface DripSimulationPoint {
  year: number;
  portfolioValueTRY: number;
  annualNetDividendTRY: number;
  monthlyNetDividendTRY: number;
  yieldOnCostPct: number;
}

export interface DripSimulationResult {
  yearlySeries: DripSimulationPoint[];
  yearsToGoal: number | null;
  goalReached: boolean;
  projectedMonthlyIncomeYear5: number;
  projectedMonthlyIncomeYear10: number;
}

export interface IncomeGapCandidate {
  symbol: string;
  name: string;
  market: string;
  currency: 'TRY' | 'USD';
  tier: 'CONFIRMED' | 'ESTIMATED' | 'GROSS_ONLY';
  netDps: number;
  yieldPct: number;
  paymentMonth: string | null;
  fillsGapMonth: boolean;
  score: number;
  currentPrice: number;
  isConfirmed: boolean;
  source: string | null;
}

export function buildMonthlyCashFlowPlan(
  dividendAssets: unknown[],
  options?: { usdTryRate?: number; startDate?: Date | string; months?: number }
): MonthlyCashFlowPlan {
  return _buildPlan(dividendAssets as any, options as any) as MonthlyCashFlowPlan;
}

export function simulateDripCashFlow(params: {
  currentPortfolioValueTRY?: number;
  currentAnnualNetDividendTRY?: number;
  monthlyContributionTRY?: number;
  targetMonthlyIncomeTRY?: number;
  avgNetYieldPct?: number;
  dividendGrowthPct?: number;
  reinvestDividends?: boolean;
  maxYears?: number;
}): DripSimulationResult {
  return _simulateDrip(params as any) as DripSimulationResult;
}

export function rankIncomeGapCandidates(params: {
  portfolioAssets?: unknown[];
  marketCandidates?: unknown[];
  gapMonths?: Array<{ ym?: string; monthNumber?: number } | string | number>;
  limit?: number;
}): IncomeGapCandidate[] {
  return _rankGap(params as any) as IncomeGapCandidate[];
}
