import type { ScreenerRow } from '../hooks/useScreenerData';

export type ValuationZoneKey = 'Undervalued' | 'Fair' | 'Pricey';

export interface ValuationZoneMeta {
  key: ValuationZoneKey;
  label: string;
  shortDesc: string;
  badgeClass: string;
  minScore: number;
  maxScore: number;
}

/**
 * Single source of truth for MarketPulse 3-zone valuation bands.
 * Matches SQL v_asset_screener thresholds: Undervalued >= 7.0, Fair 4.0-6.9, Pricey < 4.0.
 */
export const VALUATION_ZONES: ValuationZoneMeta[] = [
  {
    key: 'Undervalued',
    label: 'Discounted',
    shortDesc: 'Value score ≥ 7.0',
    badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    minScore: 7.0,
    maxScore: 10.0,
  },
  {
    key: 'Fair',
    label: 'Fair Value',
    shortDesc: 'Value score 4.0 – 6.9',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    minScore: 4.0,
    maxScore: 6.99,
  },
  {
    key: 'Pricey',
    label: 'Stretched',
    shortDesc: 'Value score < 4.0',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    minScore: 0.0,
    maxScore: 3.99,
  },
];

export function getValuationZoneMeta(band: ScreenerRow['value_band']): ValuationZoneMeta | null {
  if (!band) return null;
  return VALUATION_ZONES.find((z) => z.key === band) || null;
}

export interface RiskFlag {
  id: string;
  title: string;
  detail: string;
  severity: 'warn' | 'high';
}

export interface RiskEvaluation {
  insufficientData: boolean;
  flags: RiskFlag[];
}

/**
 * Deterministic risk flags with explicit documented thresholds.
 * Marks insufficientData = true when key equity inputs are missing so
 * unscored rows never appear as a "clean bill of health".
 */
export function evaluateRiskFlags(row: ScreenerRow): RiskEvaluation {
  const flags: RiskFlag[] = [];

  if (row.asset_class === 'stock') {
    const hasCoreFundamentals =
      row.pe_ratio !== null || row.rev_growth_pct !== null || row.debt_to_equity_ratio !== null;
    if (!hasCoreFundamentals && row.composite_score === null) {
      return { insufficientData: true, flags: [] };
    }

    if (row.pe_ratio !== null && row.pe_ratio < 0) {
      flags.push({
        id: 'neg_pe',
        title: 'Negative Earnings (P/E < 0)',
        detail: `Trailing P/E is ${row.pe_ratio.toFixed(1)}x — company is currently unprofitable.`,
        severity: 'high',
      });
    }
    if (row.debt_to_equity_ratio !== null && row.debt_to_equity_ratio > 1.5) {
      flags.push({
        id: 'high_de',
        title: 'Elevated Leverage (D/E > 1.5)',
        detail: `Debt-to-Equity ratio is ${row.debt_to_equity_ratio.toFixed(2)}x.`,
        severity: 'warn',
      });
    }
    if (row.rev_growth_pct !== null && row.rev_growth_pct < 0) {
      flags.push({
        id: 'neg_rev',
        title: 'Contracting Revenue (< 0% YoY)',
        detail: `1Y revenue growth is ${row.rev_growth_pct.toFixed(1)}%.`,
        severity: 'warn',
      });
    }
  }

  if (row.latest_price !== null && row.ema_200 !== null && row.latest_price < row.ema_200) {
    flags.push({
      id: 'below_200ema',
      title: 'Below 200-Day EMA',
      detail: 'Price is trading below its long-term 200-day trend.',
      severity: 'warn',
    });
  }

  const atrThreshold = row.market === 'BIST' ? 5.5 : 3.5;
  if (row.atr_pct !== null && row.atr_pct > atrThreshold) {
    flags.push({
      id: 'high_atr',
      title: `High Daily Volatility (ATR% > ${atrThreshold}%)`,
      detail: `Average daily range is ${row.atr_pct.toFixed(2)}%.`,
      severity: 'warn',
    });
  }

  return { insufficientData: false, flags };
}

export interface StrategyMatchItem {
  id: string;
  name: string;
  description: string;
  passed: number;
  total: number;
  pct: number;
  insufficientData: boolean;
}

export function evaluateStrategyMatches(row: ScreenerRow): StrategyMatchItem[] {
  const isBist = row.market === 'BIST';
  const growthBar = isBist ? 50 : 15;
  const peBar = isBist ? 15 : 30;
  const atrBar = isBist ? 4.0 : 2.5;

  const evalChecks = (checks: (boolean | null)[]) => {
    const known = checks.filter((c): c is boolean => c !== null);
    if (known.length === 0) return { passed: 0, total: checks.length, pct: 0, insufficientData: true };
    const passed = known.filter(Boolean).length;
    return {
      passed,
      total: checks.length,
      pct: Math.round((passed / checks.length) * 100),
      insufficientData: false,
    };
  };

  const lowerRisk = evalChecks([
    row.strength_score !== null ? row.strength_score >= 7.0 : null,
    row.value_band !== null ? row.value_band === 'Undervalued' || row.value_band === 'Fair' : null,
    row.atr_pct !== null ? row.atr_pct < atrBar : null,
    row.debt_to_equity_ratio !== null ? row.debt_to_equity_ratio < 1.0 : null,
  ]);

  const highGrowth = evalChecks([
    row.rev_growth_pct !== null ? row.rev_growth_pct > growthBar : null,
    row.eps_growth_pct !== null ? row.eps_growth_pct > growthBar : null,
    row.operating_margin_pct !== null ? row.operating_margin_pct > 10 : null,
  ]);

  const garp = evalChecks([
    row.rev_growth_pct !== null ? row.rev_growth_pct > (isBist ? 30 : 10) : null,
    row.pe_ratio !== null && row.pe_ratio > 0 ? row.pe_ratio < peBar : null,
    row.roe_pct !== null ? row.roe_pct > 15 : null,
    row.value_band !== null ? row.value_band !== 'Pricey' : null,
  ]);

  const income = evalChecks([
    row.dividend_yield_pct !== null ? row.dividend_yield_pct >= 3.0 : null,
    row.strength_score !== null ? row.strength_score >= 5.5 : null,
    row.pe_ratio !== null ? row.pe_ratio > 0 : null,
  ]);

  return [
    { id: 'lower_risk', name: 'Lower-Risk Core', description: 'Balance sheet strength + fair value + lower volatility', ...lowerRisk },
    { id: 'high_growth', name: 'High Growth', description: `Revenue & EPS expansion (> ${growthBar}%) with healthy margins`, ...highGrowth },
    { id: 'garp', name: 'Growth at Fair Price', description: 'Solid growth paired with valuation discipline', ...garp },
    { id: 'income', name: 'Income & Yield', description: 'Dividend yield ≥ 3% with profitable fundamentals', ...income },
  ];
}
