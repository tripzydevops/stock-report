export type DividendTier = 'CONFIRMED' | 'ESTIMATED' | 'GROSS_ONLY';

export interface DividendSourceChip {
  key: 'KAP' | 'FINTABLES' | 'IS_YATIRIM' | 'YAHOO_FINANCE' | 'OTHER';
  label: string;
}

export interface DividendFreshnessInfo {
  label: string;
  isStale: boolean;
}

export interface DividendCashFlowSummary {
  confirmedTRY: number;
  confirmedUSD: number;
  projectedTRY: number;
  projectedUSD: number;
  confirmedCount: number;
  projectedCount: number;
  grossOnlyCount: number;
}

export {
  DIVIDEND_TIERS,
  resolveNetDps,
  resolveGrossDps,
  classifyDividendTier,
  computeCreditablePayout,
  summarizeDividendCashFlow,
  normalizeDividendSource,
  getFreshnessThresholdHours,
  formatFreshnessLabel,
  // @ts-ignore
} from './dividendTaxonomy.mjs';
