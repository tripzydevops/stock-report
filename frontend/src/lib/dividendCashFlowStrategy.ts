import {
  buildMonthlyCashFlowPlan as _buildPlan,
  simulateDripCashFlow as _simulateDrip,
  rankIncomeGapCandidates as _rankGap,
  buildPortfolioIncomeProfile as _buildIncomeProfile,
  evaluatePortfolioGuardrails as _evalGuardrails,
  assessCandidateRisk as _assessCandidateRisk,
  buildReinvestmentRecommendations as _buildRecs,
  buildDecisionExport as _buildDecisionExport,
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

export interface IssuerConcentrationItem {
  symbol: string;
  name: string;
  annualNetTRY: number;
  sharePct: number;
  costBasisTRY: number;
  marketValueTRY: number;
  tier: 'CONFIRMED' | 'ESTIMATED' | 'GROSS_ONLY';
  sector: string;
  currency: 'TRY' | 'USD';
  market: string;
}

export interface DimensionConcentrationItem {
  sector?: string;
  currency?: string;
  market?: string;
  annualNetTRY: number;
  sharePct: number;
  count: number;
}

export interface PortfolioIncomeProfile {
  totalHoldingCount: number;
  eligibleHoldingCount: number;
  excludedGrossOnlyCount: number;
  totalCostBasisTRY: number;
  totalMarketValueTRY: number;
  confirmedAnnualNetTRY: number;
  confirmedMonthlyNetTRY: number;
  estimatedAnnualNetTRY: number;
  estimatedMonthlyNetTRY: number;
  totalAnnualNetTRY: number;
  totalMonthlyNetTRY: number;
  confirmedYieldOnCostPct: number;
  totalYieldOnCostPct: number;
  currentNetYieldPct: number;
  concentration: {
    byIssuer: IssuerConcentrationItem[];
    bySector: DimensionConcentrationItem[];
    byCurrency: DimensionConcentrationItem[];
    byMarket: DimensionConcentrationItem[];
    topIssuerSharePct: number;
    top3IssuerSharePct: number;
    herfindahlIndex: number;
  };
}

export interface PortfolioGuardrailFlag {
  code: string;
  severity: 'warning' | 'critical';
  dimension: 'issuer' | 'sector' | 'currency' | 'market';
  key: string;
  sharePct: number;
  thresholdPct: number;
  message: string;
}

export interface PortfolioGuardrailReport {
  status: 'OK' | 'WARNING' | 'CRITICAL';
  flags: PortfolioGuardrailFlag[];
}

export interface CandidateRiskAssessment {
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  riskPenalty: number;
  riskFlags: Array<{
    code: string;
    severity: 'info' | 'warning' | 'critical';
    message: string;
  }>;
}

export interface ReinvestmentRecommendation {
  symbol: string;
  name: string;
  market: string;
  currency: 'TRY' | 'USD';
  sector: string;
  actionType: 'ADD_NEW_POSITION' | 'ADD_TO_EXISTING';
  evidenceBasis: 'CONFIRMED' | 'MODEL_ESTIMATE';
  isConfirmed: boolean;
  netDps: number;
  effectiveNetYieldPct: number;
  currentPrice: number;
  minViablePositionTRY: number;
  suggestedShares: number;
  estimatedCostNative: number;
  estimatedCostTRY: number;
  expectedAnnualNetIncomeNative: number;
  expectedAnnualNetIncomeTRY: number;
  expectedMonthlyNetIncomeTRY: number;
  paymentMonths: string[];
  fillsGapMonth: boolean;
  smoothingGainPct: number;
  diversificationBenefit: number;
  risk: CandidateRiskAssessment;
  score: number;
  rationale: string;
  source: string | null;
}

export interface ReinvestmentPlan {
  recommendations: ReinvestmentRecommendation[];
  lowestRiskNextAddition: ReinvestmentRecommendation | null;
  totalDeployableCapitalTRY: number;
  minPositionTRY: number;
}

export interface DecisionExportRow {
  symbol: string;
  action: 'ADD_NEW_POSITION' | 'ADD_TO_EXISTING';
  evidenceBasis: 'CONFIRMED' | 'MODEL_ESTIMATE';
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  suggestedShares: number;
  estimatedCostTRY: number;
  expectedAnnualNetIncomeTRY: number;
  paymentMonths: string[];
  rationale: string;
}

export interface DecisionExportResult {
  confirmedActions: DecisionExportRow[];
  modelSuggestions: DecisionExportRow[];
  csvText: string;
  jsonText: string;
  generatedAt: string;
}

export function buildPortfolioIncomeProfile(
  portfolioAssets: unknown[],
  options?: { usdTryRate?: number }
): PortfolioIncomeProfile {
  return _buildIncomeProfile(portfolioAssets as any, options as any) as PortfolioIncomeProfile;
}

export function evaluatePortfolioGuardrails(
  incomeProfile: PortfolioIncomeProfile,
  options?: {
    maxIssuerSharePct?: number;
    maxSectorSharePct?: number;
    maxCurrencySharePct?: number;
    maxMarketSharePct?: number;
  }
): PortfolioGuardrailReport {
  return _evalGuardrails(incomeProfile as any, options as any) as PortfolioGuardrailReport;
}

export function assessCandidateRisk(
  candidate: unknown,
  options?: { yieldTrapThresholdPct?: number; highPayoutRatioPct?: number }
): CandidateRiskAssessment {
  return _assessCandidateRisk(candidate as any, options as any) as CandidateRiskAssessment;
}

export function buildReinvestmentRecommendations(params: {
  portfolioAssets?: unknown[];
  marketCandidates?: unknown[];
  gapMonths?: Array<{ ym?: string; monthNumber?: number } | string | number>;
  usdTryRate?: number;
  deployableCapitalTRY?: number;
  minPositionTRY?: number;
  limit?: number;
}): ReinvestmentPlan {
  return _buildRecs(params as any) as ReinvestmentPlan;
}

export function buildDecisionExport(params: {
  recommendations?: ReinvestmentRecommendation[];
  incomeProfile?: PortfolioIncomeProfile | null;
  currencyMode?: 'TRY' | 'USD';
  usdTryRate?: number;
}): DecisionExportResult {
  return _buildDecisionExport(params as any) as DecisionExportResult;
}
