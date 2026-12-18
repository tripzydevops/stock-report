/**
 * Pure Superinvestor Strategy Checklist Engine (US + BIST).
 * Evaluates each stock's normalized fundamentals against transparent pass/fail criteria,
 * returning per-criterion pass/fail status, passed/total ratio (e.g. 7/7, 6/7), and formatted values.
 */

export type StrategyCategory = 'core' | 'legendary';

export type StrategyId =
  | 'garp_conviction'
  | 'balanced_risk'
  | 'full_throttle'
  | 'quality_dividend'
  | 'buffett_value'
  | 'graham_defensive'
  | 'lynch_garp'
  | 'fisher_growth'
  | 'dreman_contrarian'
  | 'ken_fisher_ps'
  | 'klarman_deep_value';

export interface StrategyCriterionSpec {
  key:
    | 'revGrowth1y'
    | 'earnGrowth1y'
    | 'revGrowth3y'
    | 'earnGrowth3y'
    | 'roePct'
    | 'debtToEquity'
    | 'cashFlow'
    | 'pegRatio'
    | 'dividendYield'
    | 'operatingMarginPct'
    | 'peRatio'
    | 'pbRatio'
    | 'psRatio'
    | 'dividendStreakYears'
    | 'dividendGrowth3y'
    | 'payoutPct';
  label: string;
  labelTr: string;
  ruleLabel: string;
  bistRuleLabel?: string;
  op: 'gte' | 'lte' | 'gt' | 'between';
  threshold: number;
  maxThreshold?: number;
  bistThreshold?: number;
  bistMaxThreshold?: number;
  bistFinancialThreshold?: number;
  mandatory?: boolean;
  format: 'pct' | 'ratio' | 'currency_compact' | 'years';
}

export interface StrategyDefinition {
  id: StrategyId;
  category: StrategyCategory;
  name: string;
  nameTr: string;
  tagline: string;
  taglineTr: string;
  minPassedToInclude: number;
  criteria: StrategyCriterionSpec[];
}

export interface RawFundamentalAsset {
  assetId: string;
  symbol: string;
  name: string;
  market: string;
  currency: string;
  sector: string | null;
  compositeScore: number | null;
  latestPrice: number | null;
  dividendYieldFallbackPct?: number | null;
  /** Calendar year -> total dividend per share paid (ex-date based) */
  dividendHistory?: Record<number, number> | null;
  fundamentalsData: Record<string, any> | null;
}

export interface ExtractedMetrics {
  revGrowth1y: number | null;
  earnGrowth1y: number | null;
  revGrowth3y: number | null;
  earnGrowth3y: number | null;
  roePct: number | null;
  debtToEquity: number | null;
  cashFlow: number | null;
  cashFlowIsOcfFallback: boolean;
  pegRatio: number | null;
  pegIsEstimated: boolean;
  dividendYield: number | null;
  dividendStreakYears: number | null;
  dividendGrowth3y: number | null;
  payoutPct: number | null;
  operatingMarginPct: number | null;
  peRatio: number | null;
  pbRatio: number | null;
  psRatio: number | null;
}

export interface EvaluatedCriterion {
  key: StrategyCriterionSpec['key'];
  value: number | null;
  passed: boolean;
  missing: boolean;
}

export interface EvaluatedStrategyRow {
  assetId: string;
  symbol: string;
  name: string;
  market: string;
  currency: string;
  sector: string;
  latestPrice: number | null;
  compositeScore: number | null;
  passedCount: number;
  totalCriteria: number;
  criteria: EvaluatedCriterion[];
  cashFlowIsOcfFallback: boolean;
  pegIsEstimated: boolean;
}

export interface EvaluatedStrategyGroup {
  id: StrategyId;
  category: StrategyCategory;
  calibrationMode: 'US_STANDARD' | 'BIST_IAS29' | 'MARKET_AWARE';
  name: string;
  nameTr: string;
  tagline: string;
  taglineTr: string;
  totalCount: number;
  perfectCount: number;
  criteria: StrategyCriterionSpec[];
  rows: EvaluatedStrategyRow[];
}

export const SUPERINVESTOR_STRATEGIES: StrategyDefinition[] = [
  {
    id: 'garp_conviction',
    category: 'core',
    name: 'High-Conviction GARP',
    nameTr: 'Yüksek Kanaat GARP',
    tagline: 'Strong revenue & earnings expansion, high ROE, low debt, positive cash flow, and PEG ≤ 1.0.',
    taglineTr: 'Güçlü ciro ve kâr büyümesi, yüksek ROE, düşük borç, pozitif nakit akışı ve PEG ≤ 1.0.',
    minPassedToInclude: 6,
    criteria: [
      { key: 'revGrowth1y', label: 'Rev Growth (1Y)', labelTr: 'Ciro Büyümesi (1Y)', ruleLabel: '≥ 5%', op: 'gte', threshold: 5, format: 'pct' },
      { key: 'earnGrowth1y', label: 'Earnings (1Y)', labelTr: 'Kâr Büyümesi (1Y)', ruleLabel: '≥ 8%', op: 'gte', threshold: 8, format: 'pct' },
      { key: 'revGrowth3y', label: 'Rev Growth (3Y)', labelTr: 'Ciro Büyümesi (3Y)', ruleLabel: '≥ 30%', op: 'gte', threshold: 30, format: 'pct' },
      { key: 'roePct', label: 'ROE', labelTr: 'ROE', ruleLabel: '≥ 15%', bistRuleLabel: '≥ 12% (Fin ≥ 25%)', op: 'gte', threshold: 15, bistThreshold: 12, bistFinancialThreshold: 25, format: 'pct' },
      { key: 'debtToEquity', label: 'Debt / Equity', labelTr: 'Borç / Özsermaye', ruleLabel: '≤ 1.0', op: 'lte', threshold: 1.0, format: 'ratio' },
      { key: 'cashFlow', label: 'Cash Flow (TTM)', labelTr: 'Nakit Akışı (TTM)', ruleLabel: '> 0', op: 'gt', threshold: 0, format: 'currency_compact' },
      { key: 'pegRatio', label: 'PEG (Est.)', labelTr: 'PEG (Tahm.)', ruleLabel: '≤ 1.0', op: 'lte', threshold: 1.0, format: 'ratio' },
    ],
  },
  {
    id: 'balanced_risk',
    category: 'core',
    name: 'Balanced Risk',
    nameTr: 'Dengeli Risk',
    tagline: 'Strong financials, consistent multi-year compounding, and trading at a fair price (PEG ≤ 2.0).',
    taglineTr: 'Güçlü bilanço, istikrarlı çok yıllık bileşik büyüme ve makul değerleme (PEG ≤ 2.0).',
    minPassedToInclude: 6,
    criteria: [
      { key: 'revGrowth1y', label: 'Rev Growth (1Y)', labelTr: 'Ciro Büyümesi (1Y)', ruleLabel: '≥ 5%', op: 'gte', threshold: 5, format: 'pct' },
      { key: 'earnGrowth3y', label: 'Earnings (3Y)', labelTr: 'Kâr Büyümesi (3Y)', ruleLabel: '≥ 25%', op: 'gte', threshold: 25, format: 'pct' },
      { key: 'revGrowth3y', label: 'Rev Growth (3Y)', labelTr: 'Ciro Büyümesi (3Y)', ruleLabel: '≥ 30%', op: 'gte', threshold: 30, format: 'pct' },
      { key: 'roePct', label: 'ROE', labelTr: 'ROE', ruleLabel: '≥ 15%', bistRuleLabel: '≥ 12% (Fin ≥ 25%)', op: 'gte', threshold: 15, bistThreshold: 12, bistFinancialThreshold: 25, format: 'pct' },
      { key: 'debtToEquity', label: 'Debt / Equity', labelTr: 'Borç / Özsermaye', ruleLabel: '≤ 1.0', op: 'lte', threshold: 1.0, format: 'ratio' },
      { key: 'cashFlow', label: 'Cash Flow (TTM)', labelTr: 'Nakit Akışı (TTM)', ruleLabel: '> 0', op: 'gt', threshold: 0, format: 'currency_compact' },
      { key: 'pegRatio', label: 'PEG (Est.)', labelTr: 'PEG (Tahm.)', ruleLabel: '≤ 2.0', op: 'lte', threshold: 2.0, format: 'ratio' },
    ],
  },
  {
    id: 'full_throttle',
    category: 'core',
    name: 'Full Throttle Growth',
    nameTr: 'Tam Gaz Büyüme',
    tagline: 'Rapid top-line acceleration (≥ 20% 1Y, ≥ 60% 3Y) trading at a reasonable PEG (≤ 2.0).',
    taglineTr: 'Hızlı ciro ivmelenmesi (1Y ≥ %20, 3Y ≥ %60) ve makul PEG (≤ 2.0) ile büyüme liderleri.',
    minPassedToInclude: 3,
    criteria: [
      { key: 'revGrowth1y', label: 'Rev Growth (1Y)', labelTr: 'Ciro Büyümesi (1Y)', ruleLabel: '≥ 20%', op: 'gte', threshold: 20, format: 'pct' },
      { key: 'revGrowth3y', label: 'Rev Growth (3Y)', labelTr: 'Ciro Büyümesi (3Y)', ruleLabel: '≥ 60%', op: 'gte', threshold: 60, format: 'pct' },
      { key: 'debtToEquity', label: 'Debt / Equity', labelTr: 'Borç / Özsermaye', ruleLabel: '≤ 3.5', op: 'lte', threshold: 3.5, format: 'ratio' },
      { key: 'pegRatio', label: 'PEG (Est.)', labelTr: 'PEG (Tahm.)', ruleLabel: '≤ 2.0', op: 'lte', threshold: 2.0, format: 'ratio' },
    ],
  },
  {
    id: 'quality_dividend',
    category: 'core',
    name: 'Quality Dividend Compounders',
    nameTr: 'Kaliteli Temettü Bileşikçileri',
    tagline: 'Cash-generative dividend payers with high ROE, healthy margins, and conservative leverage.',
    taglineTr: 'Yüksek ROE, güçlü faaliyet marjı, düşük borç ve pozitif nakit akışına sahip temettü hisseleri.',
    minPassedToInclude: 8,
    criteria: [
      { key: 'dividendYield', label: 'Div Yield', labelTr: 'Temettü Verimi', ruleLabel: '≥ 2.0%', op: 'gte', threshold: 2.0, mandatory: true, format: 'pct' },
      { key: 'dividendStreakYears', label: 'Paid Streak', labelTr: 'Kesintisiz Temettü', ruleLabel: '≥ 5 yrs', bistRuleLabel: '≥ 4 yrs', op: 'gte', threshold: 5, bistThreshold: 4, mandatory: true, format: 'years' },
      { key: 'dividendGrowth3y', label: 'Div Growth (3Y CAGR)', labelTr: 'Temettü Büyümesi (3Y)', ruleLabel: '≥ 5%/yr', bistRuleLabel: '≥ 20%/yr', op: 'gte', threshold: 5, bistThreshold: 20, mandatory: true, format: 'pct' },
      { key: 'payoutPct', label: 'Payout Ratio', labelTr: 'Dağıtım Oranı', ruleLabel: '1–75%', op: 'between', threshold: 1, maxThreshold: 75, mandatory: true, format: 'pct' },
      { key: 'earnGrowth3y', label: 'Earnings (3Y)', labelTr: 'Kâr Büyümesi (3Y)', ruleLabel: '≥ 20%', bistRuleLabel: '≥ 100% (inflation-adj.)', op: 'gte', threshold: 20, bistThreshold: 100, mandatory: true, format: 'pct' },
      { key: 'roePct', label: 'ROE', labelTr: 'ROE', ruleLabel: '≥ 15%', bistRuleLabel: '≥ 12% (Fin ≥ 25%)', op: 'gte', threshold: 15, bistThreshold: 12, bistFinancialThreshold: 25, mandatory: true, format: 'pct' },
      { key: 'debtToEquity', label: 'Debt / Equity', labelTr: 'Borç / Özsermaye', ruleLabel: '≤ 1.0', op: 'lte', threshold: 1.0, format: 'ratio' },
      { key: 'operatingMarginPct', label: 'Op Margin', labelTr: 'Faaliyet Marjı', ruleLabel: '≥ 10%', op: 'gte', threshold: 10, format: 'pct' },
      { key: 'cashFlow', label: 'Cash Flow (TTM)', labelTr: 'Nakit Akışı (TTM)', ruleLabel: '> 0', op: 'gt', threshold: 0, mandatory: true, format: 'currency_compact' },
    ],
  },
  // 7 Legendary Investor Inspired Strategies
  {
    id: 'buffett_value',
    category: 'legendary',
    name: 'Value Investing (Warren Buffett)',
    nameTr: 'Değer Yatırımı (Warren Buffett)',
    tagline: 'Great businesses with strong ROE, low debt, positive free cash flow, and fair valuation.',
    taglineTr: 'Yüksek ROE, düşük borç, pozitif serbest nakit akışı ve makul değerlemeye sahip güçlü işletmeler.',
    minPassedToInclude: 6,
    criteria: [
      { key: 'revGrowth3y', label: 'Rev Growth (3Y)', labelTr: 'Ciro Büyümesi (3Y)', ruleLabel: '≥ 15%', op: 'gte', threshold: 15, format: 'pct' },
      { key: 'roePct', label: 'ROE', labelTr: 'ROE', ruleLabel: '≥ 20%', bistRuleLabel: '≥ 15% (Fin ≥ 28%)', op: 'gte', threshold: 20, bistThreshold: 15, bistFinancialThreshold: 28, format: 'pct' },
      { key: 'debtToEquity', label: 'Debt / Equity', labelTr: 'Borç / Özsermaye', ruleLabel: '≤ 0.5', op: 'lte', threshold: 0.5, format: 'ratio' },
      { key: 'cashFlow', label: 'Cash Flow (TTM)', labelTr: 'Nakit Akışı (TTM)', ruleLabel: '> 0', op: 'gt', threshold: 0, format: 'currency_compact' },
      { key: 'peRatio', label: 'P/E Ratio', labelTr: 'F/K Oranı', ruleLabel: '≤ 25', bistRuleLabel: '≤ 14', op: 'lte', threshold: 25, bistThreshold: 14, format: 'ratio' },
      { key: 'pbRatio', label: 'P/B Ratio', labelTr: 'PD/DD', ruleLabel: '≤ 5.0', bistRuleLabel: '≤ 2.5', op: 'lte', threshold: 5.0, bistThreshold: 2.5, format: 'ratio' },
      { key: 'dividendYield', label: 'Div Yield', labelTr: 'Temettü Verimi', ruleLabel: '> 0%', op: 'gt', threshold: 0, mandatory: true, format: 'pct' },
    ],
  },
  {
    id: 'graham_defensive',
    category: 'legendary',
    name: 'Defensive Investing (Benjamin Graham)',
    nameTr: 'Defansif Yatırım (Benjamin Graham)',
    tagline: 'Deeply defensive stocks trading at low P/E, low P/B, conservative debt, and steady yield.',
    taglineTr: 'Düşük F/K, düşük PD/DD, muhafazakâr borç ve düzenli temettü sunan defansif hisseler.',
    minPassedToInclude: 3,
    criteria: [
      { key: 'debtToEquity', label: 'Debt / Equity', labelTr: 'Borç / Özsermaye', ruleLabel: '≤ 0.5', op: 'lte', threshold: 0.5, format: 'ratio' },
      { key: 'peRatio', label: 'P/E Ratio', labelTr: 'F/K Oranı', ruleLabel: '≤ 10', bistRuleLabel: '≤ 8', op: 'lte', threshold: 10, bistThreshold: 8, format: 'ratio' },
      { key: 'pbRatio', label: 'P/B Ratio', labelTr: 'PD/DD', ruleLabel: '≤ 1.0', bistRuleLabel: '≤ 0.70', op: 'lte', threshold: 1.0, bistThreshold: 0.7, format: 'ratio' },
      { key: 'dividendYield', label: 'Div Yield', labelTr: 'Temettü Verimi', ruleLabel: '≥ 2.0%', op: 'gte', threshold: 2.0, mandatory: true, format: 'pct' },
    ],
  },
  {
    id: 'lynch_garp',
    category: 'legendary',
    name: 'GARP (Peter Lynch)',
    nameTr: 'Makul Fiyatlı Büyüme (Peter Lynch)',
    tagline: 'A classic blend of consistent earnings & revenue growth with PEG ≤ 1.0 and fair P/E (10–30).',
    taglineTr: 'İstikrarlı kâr ve ciro büyümesini PEG ≤ 1.0 ve dengeli F/K (10–30) ile birleştiren klasik strateji.',
    minPassedToInclude: 3,
    criteria: [
      { key: 'earnGrowth1y', label: 'Earnings (1Y)', labelTr: 'Kâr Büyümesi (1Y)', ruleLabel: '≥ 10%', op: 'gte', threshold: 10, format: 'pct' },
      { key: 'revGrowth3y', label: 'Rev Growth (3Y)', labelTr: 'Ciro Büyümesi (3Y)', ruleLabel: '≥ 20%', op: 'gte', threshold: 20, format: 'pct' },
      { key: 'pegRatio', label: 'PEG (Est.)', labelTr: 'PEG (Tahm.)', ruleLabel: '≤ 1.0', op: 'lte', threshold: 1.0, format: 'ratio' },
      { key: 'peRatio', label: 'P/E Ratio', labelTr: 'F/K Oranı', ruleLabel: '10–30', bistRuleLabel: '4–18', op: 'between', threshold: 10, maxThreshold: 30, bistThreshold: 4, bistMaxThreshold: 18, format: 'ratio' },
    ],
  },
  {
    id: 'fisher_growth',
    category: 'legendary',
    name: 'Growth Investing (Philip Fisher)',
    nameTr: 'Büyüme Yatırımı (Philip Fisher)',
    tagline: 'High-velocity compounders with rapid revenue & earnings growth and superior ROE (≥ 20%).',
    taglineTr: 'Hızlı ciro ve kâr büyümesiyle birlikte üstün özsermaye kârlılığı (ROE ≥ %20) sunan bileşikçiler.',
    minPassedToInclude: 3,
    criteria: [
      { key: 'revGrowth1y', label: 'Rev Growth (1Y)', labelTr: 'Ciro Büyümesi (1Y)', ruleLabel: '≥ 10%', op: 'gte', threshold: 10, format: 'pct' },
      { key: 'earnGrowth1y', label: 'Earnings (1Y)', labelTr: 'Kâr Büyümesi (1Y)', ruleLabel: '≥ 15%', op: 'gte', threshold: 15, format: 'pct' },
      { key: 'revGrowth3y', label: 'Rev Growth (3Y)', labelTr: 'Ciro Büyümesi (3Y)', ruleLabel: '≥ 40%', op: 'gte', threshold: 40, format: 'pct' },
      { key: 'roePct', label: 'ROE', labelTr: 'ROE', ruleLabel: '≥ 20%', bistRuleLabel: '≥ 15% (Fin ≥ 28%)', op: 'gte', threshold: 20, bistThreshold: 15, bistFinancialThreshold: 28, format: 'pct' },
    ],
  },
  {
    id: 'dreman_contrarian',
    category: 'legendary',
    name: 'Contrarian Investing (David Dreman)',
    nameTr: 'Aykırı Değer Yatırımı (David Dreman)',
    tagline: 'Out-of-favor profitable companies trading at low P/E (≤ 12) with high ROE and ≥ 3% yield.',
    taglineTr: 'Düşük F/K (≤ 12), yüksek ROE ve ≥ %3 temettü verimiyle gözden düşmüş kârlı şirketler.',
    minPassedToInclude: 2,
    criteria: [
      { key: 'roePct', label: 'ROE', labelTr: 'ROE', ruleLabel: '≥ 15%', bistRuleLabel: '≥ 12% (Fin ≥ 25%)', op: 'gte', threshold: 15, bistThreshold: 12, bistFinancialThreshold: 25, format: 'pct' },
      { key: 'peRatio', label: 'P/E Ratio', labelTr: 'F/K Oranı', ruleLabel: '≤ 12', bistRuleLabel: '≤ 8', op: 'lte', threshold: 12, bistThreshold: 8, format: 'ratio' },
      { key: 'dividendYield', label: 'Div Yield', labelTr: 'Temettü Verimi', ruleLabel: '≥ 3.0%', op: 'gte', threshold: 3.0, mandatory: true, format: 'pct' },
    ],
  },
  {
    id: 'ken_fisher_ps',
    category: 'legendary',
    name: 'Price/Sales Focus (Ken Fisher)',
    nameTr: 'Fiyat/Satış Odağı (Ken Fisher)',
    tagline: 'Growing businesses trading below 1.0x annual sales (P/S ≤ 1.0) with steady multi-year expansion.',
    taglineTr: 'Yıllık satışlarının 1.0 katının altında işlem gören (F/S ≤ 1.0) büyüyen işletmeler.',
    minPassedToInclude: 2,
    criteria: [
      { key: 'revGrowth1y', label: 'Rev Growth (1Y)', labelTr: 'Ciro Büyümesi (1Y)', ruleLabel: '> 5%', op: 'gt', threshold: 5, format: 'pct' },
      { key: 'revGrowth3y', label: 'Rev Growth (3Y)', labelTr: 'Ciro Büyümesi (3Y)', ruleLabel: '≥ 25%', op: 'gte', threshold: 25, format: 'pct' },
      { key: 'psRatio', label: 'P/S Ratio', labelTr: 'F/S Oranı', ruleLabel: '≤ 1.0', bistRuleLabel: '≤ 0.70', op: 'lte', threshold: 1.0, bistThreshold: 0.7, format: 'ratio' },
    ],
  },
  {
    id: 'klarman_deep_value',
    category: 'legendary',
    name: 'Deep Value Investing (Seth Klarman)',
    nameTr: 'Derin Değer Yatırımı (Seth Klarman)',
    tagline: 'Margin-of-safety stocks trading at or below book value (P/B ≤ 1.0) with low debt and positive cash flow.',
    taglineTr: 'Defter değerinde veya altında işlem gören (PD/DD ≤ 1.0), düşük borçlu ve pozitif nakit akışlı hisseler.',
    minPassedToInclude: 2,
    criteria: [
      { key: 'debtToEquity', label: 'Debt / Equity', labelTr: 'Borç / Özsermaye', ruleLabel: '≤ 0.5', op: 'lte', threshold: 0.5, format: 'ratio' },
      { key: 'cashFlow', label: 'Cash Flow (TTM)', labelTr: 'Nakit Akışı (TTM)', ruleLabel: '> 0', op: 'gt', threshold: 0, format: 'currency_compact' },
      { key: 'pbRatio', label: 'P/B Ratio', labelTr: 'PD/DD', ruleLabel: '≤ 1.0', bistRuleLabel: '≤ 0.70', op: 'lte', threshold: 1.0, bistThreshold: 0.7, format: 'ratio' },
    ],
  },
];

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function round(v: number, decimals = 2): number {
  const f = Math.pow(10, decimals);
  return Math.round(v * f) / f;
}

/**
 * Extracts normalized strategy metrics from `asset_fundamentals.data`.
 * Prefers full-year `annualFinancials` growth over noisy single-quarter YoY,
 * computes honest 3-year cumulative growth from annual statements, and falls back
 * transparently for FCF (to Operating Cash Flow) and PEG (to Forward P/E / growth).
 */
export function extractFundamentalMetrics(data: Record<string, any> | null): ExtractedMetrics {
  const keyData = data?.keyData || {};
  const annuals: any[] = Array.isArray(data?.annualFinancials) ? data.annualFinancials : [];
  const finGrowth: any[] = Array.isArray(data?.financialsGrowth) ? data.financialsGrowth : [];

  // Sort annuals chronologically ascending by date/period
  const sortedAnnuals = [...annuals].sort((a, b) =>
    String(a?.date || a?.period || '').localeCompare(String(b?.date || b?.period || ''))
  );
  const newestAnnual = sortedAnnuals.length > 0 ? sortedAnnuals[sortedAnnuals.length - 1] : null;
  const baseAnnual3y = sortedAnnuals.length >= 4 ? sortedAnnuals[sortedAnnuals.length - 4] : null;

  // 1Y Growth: prefer latest annual YoY, fallback to keyData
  const revGrowth1y = num(newestAnnual?.salesGrowth) ?? num(keyData.revenueGrowthPct);
  const earnGrowth1y = num(newestAnnual?.netIncomeGrowth) ?? num(keyData.earningsGrowthPct);

  // 3Y Cumulative Growth: always compare newest annual against the exact 3-years-prior annual (length - 4)
  let revGrowth3y: number | null = null;
  let earnGrowth3y: number | null = null;
  if (baseAnnual3y && newestAnnual) {
    const oldSales = num(baseAnnual3y.sales);
    const newSales = num(newestAnnual.sales);
    if (oldSales !== null && newSales !== null && oldSales > 0) {
      revGrowth3y = round(((newSales - oldSales) / oldSales) * 100, 1);
    }

    const oldNi = num(baseAnnual3y.netIncome);
    const newNi = num(newestAnnual.netIncome);
    if (oldNi !== null && newNi !== null && oldNi > 0) {
      earnGrowth3y = round(((newNi - oldNi) / oldNi) * 100, 1);
    }
  }

  const roePct = num(keyData.roePct);
  const debtToEquity = num(keyData.debtToEquityRatio);
  const dividendYield = num(keyData.dividendYield);
  const operatingMarginPct = num(keyData.operatingMarginPct);
  const rawPe = num(keyData.trailingPE) ?? num(keyData.forwardPE);
  const peRatio = rawPe !== null && rawPe > 0 ? round(rawPe, 2) : null;

  const marketCap = num(keyData.marketCap) ?? num(data?.capitalStructure?.marketCap);
  const rawPb = num(keyData.priceToBook) ?? num(data?.capitalStructure?.priceToBook);
  const pbRatio = rawPb !== null && rawPb > 0 ? round(rawPb, 2) : null;

  const rawPs = num(keyData.priceToSales);
  let psRatio = rawPs !== null && rawPs > 0 ? round(rawPs, 2) : null;
  if (psRatio === null && marketCap !== null && marketCap > 0) {
    const newestSales = num(newestAnnual?.sales);
    if (newestSales !== null && newestSales > 0) {
      psRatio = round(marketCap / newestSales, 2);
    }
  }

  // Cash Flow: prefer direct freeCashflow, fallback to Operating Cash Flow (LTM)
  let cashFlow = num(keyData.freeCashflow);
  let cashFlowIsOcfFallback = false;
  if (cashFlow === null) {
    const ocfRow = finGrowth.find((r) => String(r?.metric || '').toLowerCase().includes('cash from operations'));
    const ocfVal = num(ocfRow?.ltm);
    if (ocfVal !== null) {
      cashFlow = ocfVal;
      cashFlowIsOcfFallback = true;
    }
  }

  // PEG: prefer direct pegRatio, fallback to Forward P/E divided by annualized 3Y or 1Y earnings growth (clamped to sane positive growth)
  let pegRatio = num(keyData.pegRatio);
  let pegIsEstimated = false;
  if (pegRatio === null || pegRatio <= 0) {
    const pe = num(keyData.forwardPE) ?? num(keyData.trailingPE);
    // Estimate annualized growth rate (%) for PEG denominator
    let annualGrowthPct: number | null = null;
    if (earnGrowth3y !== null && earnGrowth3y > 0) {
      const ratio = 1 + earnGrowth3y / 100;
      if (ratio > 0) {
        annualGrowthPct = (Math.pow(ratio, 1 / 3) - 1) * 100;
      }
    }
    if (annualGrowthPct === null && earnGrowth1y !== null && earnGrowth1y > 0) {
      annualGrowthPct = earnGrowth1y;
    }
    if (annualGrowthPct === null && revGrowth1y !== null && revGrowth1y > 0) {
      annualGrowthPct = revGrowth1y;
    }
    if (pe !== null && pe > 0 && annualGrowthPct !== null && annualGrowthPct >= 5) {
      // Cap extreme one-off growth spikes at 60% CAGR to avoid unrealistically tiny synthetic PEGs
      const cappedGrowth = Math.min(annualGrowthPct, 60);
      pegRatio = round(pe / cappedGrowth, 2);
      pegIsEstimated = true;
    } else {
      pegRatio = null;
    }
  } else {
    pegRatio = round(pegRatio, 2);
  }

  return {
    revGrowth1y: revGrowth1y !== null ? round(revGrowth1y, 1) : null,
    earnGrowth1y: earnGrowth1y !== null ? round(earnGrowth1y, 1) : null,
    revGrowth3y,
    earnGrowth3y,
    roePct: roePct !== null ? round(roePct, 1) : null,
    debtToEquity: debtToEquity !== null ? round(debtToEquity, 2) : null,
    cashFlow,
    cashFlowIsOcfFallback,
    pegRatio,
    pegIsEstimated,
    dividendYield: dividendYield !== null ? round(dividendYield, 2) : null,
    dividendStreakYears: null,
    dividendGrowth3y: null,
    payoutPct: null,
    operatingMarginPct: operatingMarginPct !== null ? round(operatingMarginPct, 1) : null,
    peRatio,
    pbRatio,
    psRatio,
  };
}

function isFinancialSector(sector: string): boolean {
  const s = sector.toLocaleLowerCase('tr-TR');
  return (
    s.includes('financ') ||
    s.includes('finans') ||
    s.includes('bank') ||
    s.includes('insur') ||
    s.includes('sigorta') ||
    s.includes('mali') ||
    s.includes('faktoring') ||
    s.includes('leasing') ||
    s.includes('aracı') ||
    s.includes('araci')
  );
}

function checkCriterion(
  value: number | null,
  spec: StrategyCriterionSpec,
  market: string = 'US',
  sector: string = ''
): boolean {
  if (value === null || !Number.isFinite(value)) return false;
  if ((spec.key === 'pegRatio' || spec.key === 'peRatio' || spec.key === 'pbRatio' || spec.key === 'psRatio') && value <= 0) {
    return false;
  }
  if (spec.key === 'debtToEquity' && value < 0) return false;

  const isBist = market.toUpperCase() === 'BIST';
  let threshold = spec.threshold;
  let maxThreshold = spec.maxThreshold;
  if (isBist) {
    if (spec.bistFinancialThreshold !== undefined && isFinancialSector(sector)) {
      threshold = spec.bistFinancialThreshold;
    } else if (spec.bistThreshold !== undefined) {
      threshold = spec.bistThreshold;
    }
    if (spec.bistMaxThreshold !== undefined) {
      maxThreshold = spec.bistMaxThreshold;
    }
  }

  if (spec.op === 'between') {
    const hi = maxThreshold ?? Infinity;
    return value >= threshold && value <= hi;
  }
  if (spec.op === 'gte') return value >= threshold;
  if (spec.op === 'lte') return value <= threshold;
  return value > threshold;
}

const GENERIC_SECTORS = new Set(['bist pay piyasası', 'bist pay piyasasi', 'bist 100']);

function cleanSector(sector: string | null, data: Record<string, any> | null): string {
  const fromFund = typeof data?.profile?.sector === 'string' ? data.profile.sector.trim() : '';
  if (fromFund && !GENERIC_SECTORS.has(fromFund.toLowerCase())) return fromFund;
  const s = (sector || '').trim();
  if (s && !GENERIC_SECTORS.has(s.toLowerCase())) return s;
  return 'Other';
}

export interface GatedStrategyGroup extends EvaluatedStrategyGroup {
  scoreLocked: boolean;
  lockedRowCount: number;
}

/**
 * Resolves Superinvestor Pro access from the canonical `/api/me/entitlements` response shape
 * (`body.plan.tier` and `body.plan.isAdmin`).
 */
export function resolveSuperinvestorAccess(entitlementsBody: Record<string, any> | null | undefined): {
  planTier: string;
  isProUnlocked: boolean;
} {
  const plan = entitlementsBody?.plan as { tier?: string; isAdmin?: boolean } | undefined;
  const planTier = String(plan?.tier || 'FREE').trim().toUpperCase();
  const isProUnlocked =
    Boolean(plan?.isAdmin) || planTier === 'PRO' || planTier === 'PRO_PLUS';
  return { planTier, isProUnlocked };
}

/**
 * Applies server-side tier gating: FREE users receive top `freeVisibleLimit` rows with
 * `compositeScore: null` and `scoreLocked: true`; PRO / PRO_PLUS / Admin receive full rows & scores.
 */
export function applyStrategyTierGate(
  groups: EvaluatedStrategyGroup[],
  isProUnlocked: boolean,
  freeVisibleLimit: number = 5
): GatedStrategyGroup[] {
  return groups.map((group) => {
    if (isProUnlocked) {
      return {
        ...group,
        scoreLocked: false,
        lockedRowCount: 0,
      };
    }
    const visibleRows = group.rows.slice(0, freeVisibleLimit).map((r) => ({
      ...r,
      compositeScore: null,
    }));
    return {
      ...group,
      rows: visibleRows,
      scoreLocked: true,
      lockedRowCount: Math.max(0, group.totalCount - visibleRows.length),
    };
  });
}

export function evaluateSuperinvestorStrategies(
  assets: RawFundamentalAsset[],
  marketFilter: 'ALL' | 'US' | 'BIST' = 'ALL'
): EvaluatedStrategyGroup[] {
  const filteredAssets = assets.filter((a) => {
    if (!a.fundamentalsData) return false;
    if (marketFilter === 'US') return a.market === 'US';
    if (marketFilter === 'BIST') return a.market === 'BIST';
    return a.market === 'US' || a.market === 'BIST';
  });

  const extractedCache = filteredAssets.map((asset) => {
    const metrics = extractFundamentalMetrics(asset.fundamentalsData);
    // Use authoritative asset_dividends TTM yield fallback when Yahoo reports 0/null (e.g. BIMAS/FROTO/TCELL)
    if (
      (metrics.dividendYield === null || metrics.dividendYield <= 0) &&
      asset.dividendYieldFallbackPct != null &&
      asset.dividendYieldFallbackPct > 0
    ) {
      metrics.dividendYield = round(asset.dividendYieldFallbackPct, 2);
    }
    // Dividend consistency, growth and payout (history from asset_dividends)
    const hist = asset.dividendHistory;
    if (hist) {
      const lastFullYear = new Date().getFullYear() - 1;
      let streak = 0;
      for (let y = lastFullYear; (hist[y] ?? 0) > 0; y--) streak++;
      metrics.dividendStreakYears = streak;
      const oldDiv = hist[lastFullYear - 3];
      const newDiv = hist[lastFullYear];
      if (oldDiv > 0 && newDiv > 0) {
        metrics.dividendGrowth3y = round((Math.pow(newDiv / oldDiv, 1 / 3) - 1) * 100, 1);
      }
    }
    // Payout = DPS / EPS = yield% x P/E
    if (metrics.dividendYield !== null && metrics.dividendYield > 0 && metrics.peRatio !== null && metrics.peRatio > 0) {
      metrics.payoutPct = round(metrics.dividendYield * metrics.peRatio, 1);
    }
    const sector = cleanSector(asset.sector, asset.fundamentalsData);
    return { asset, metrics, sector };
  });

  const calibrationMode: EvaluatedStrategyGroup['calibrationMode'] =
    marketFilter === 'BIST' ? 'BIST_IAS29' : marketFilter === 'US' ? 'US_STANDARD' : 'MARKET_AWARE';

  return SUPERINVESTOR_STRATEGIES.map((strategy) => {
    const rows: EvaluatedStrategyRow[] = [];

    for (const { asset, metrics, sector } of extractedCache) {
      const evaluated: EvaluatedCriterion[] = strategy.criteria.map((spec) => {
        const val = metrics[spec.key];
        const missing = val === null || !Number.isFinite(val);
        return {
          key: spec.key,
          value: val,
          passed: !missing && checkCriterion(val, spec, asset.market, sector),
          missing,
        };
      });

      const passedCount = evaluated.filter((c) => c.passed).length;
      const mandatoryOk = strategy.criteria.every((spec, i) => !spec.mandatory || evaluated[i]?.passed);
      if (passedCount >= strategy.minPassedToInclude && mandatoryOk) {
        rows.push({
          assetId: asset.assetId,
          symbol: asset.symbol.replace(/\.IS$/i, ''),
          name: asset.name,
          market: asset.market,
          currency: asset.currency || (asset.market === 'BIST' ? 'TRY' : 'USD'),
          sector,
          latestPrice: asset.latestPrice,
          compositeScore: asset.compositeScore,
          passedCount,
          totalCriteria: strategy.criteria.length,
          criteria: evaluated,
          cashFlowIsOcfFallback: metrics.cashFlowIsOcfFallback,
          pegIsEstimated: metrics.pegIsEstimated,
        });
      }
    }

    // Sort: highest criteria passed first, then highest composite score, then alphabetically
    rows.sort((a, b) => {
      if (b.passedCount !== a.passedCount) return b.passedCount - a.passedCount;
      const sa = a.compositeScore ?? -1;
      const sb = b.compositeScore ?? -1;
      if (sb !== sa) return sb - sa;
      return a.symbol.localeCompare(b.symbol);
    });

    const perfectCount = rows.filter((r) => r.passedCount === strategy.criteria.length).length;
    const displayCriteria: StrategyCriterionSpec[] = strategy.criteria.map((spec) => ({
      ...spec,
      ruleLabel:
        marketFilter === 'BIST' && spec.bistRuleLabel
          ? spec.bistRuleLabel
          : marketFilter === 'ALL' && spec.bistRuleLabel
          ? `${spec.ruleLabel} (BIST: ${spec.bistRuleLabel})`
          : spec.ruleLabel,
    }));

    return {
      id: strategy.id,
      category: strategy.category,
      calibrationMode,
      name: strategy.name,
      nameTr: strategy.nameTr,
      tagline: strategy.tagline,
      taglineTr: strategy.taglineTr,
      totalCount: rows.length,
      perfectCount,
      criteria: displayCriteria,
      rows,
    };
  });
}
