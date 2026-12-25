/**
 * Objective Liquidity & Fundamental Data-Fact Badges for Trade Signals.
 *
 * Design invariants:
 * - Purely informational data facts (never alters signal ranking or filtering).
 * - Liquidity uses 20-session median currency turnover (price * volume), never share count.
 * - Missing or zero volume returns `no_data` (never falsely labeled `thin`).
 * - BIST (`XI_29`/`UFRS`) and US (`US_GAAP`) are strictly separated; missing financials
 *   return neutral `no_data`, distinct from a failed check.
 */

export interface LiquidityBadge {
  status: 'thin' | 'normal' | 'no_data';
  medianTurnover: number | null;
  currency: 'TRY' | 'USD';
  sessionsUsed: number;
  labelTr: string | null;
  labelEn: string | null;
  tooltipTr: string;
  tooltipEn: string;
}

export interface FundamentalBadge {
  status: 'positive' | 'caution' | 'no_data';
  labelTr: string;
  labelEn: string;
  tooltipTr: string;
  tooltipEn: string;
}

export interface BarTurnoverInput {
  close: number | null;
  volume: number | null;
}

export interface UsFundamentalInput {
  fcf_positive_years_5y: number | null;
  fcf_reported_years_5y: number | null;
  pe_median_5y: number | null;
  current_pe?: number | null;
  latest_period_end: string | null;
}

export interface BistFundamentalInput {
  accounting_basis: string | null;
  fiscal_period: string | null;
  period_end: string | null;
  net_income: number | null;
  roe_pct: number | null;
}

export function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function percentileOf(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

export function formatCompactTurnover(val: number, currency: 'TRY' | 'USD'): string {
  const sym = currency === 'TRY' ? '₺' : '$';
  if (val >= 1e9) return `${sym}${(val / 1e9).toFixed(1)}B`;
  if (val >= 1e6) return `${sym}${(val / 1e6).toFixed(1)}M`;
  if (val >= 1e3) return `${sym}${(val / 1e3).toFixed(0)}K`;
  return `${sym}${val.toFixed(0)}`;
}

/**
 * Compute 20-session median currency turnover for one symbol.
 * Skips null/zero volume bars; requires >= 5 valid sessions.
 */
export function computeMedianTurnover20d(bars: BarTurnoverInput[]): {
  medianTurnover: number | null;
  sessionsUsed: number;
} {
  const valid: number[] = [];
  for (const b of bars.slice(0, 20)) {
    if (
      b.close !== null &&
      b.volume !== null &&
      Number.isFinite(b.close) &&
      Number.isFinite(b.volume) &&
      b.close > 0 &&
      b.volume > 0
    ) {
      valid.push(b.close * b.volume);
    }
  }
  if (valid.length < 5) {
    return { medianTurnover: null, sessionsUsed: valid.length };
  }
  return { medianTurnover: medianOf(valid), sessionsUsed: valid.length };
}

/**
 * Evaluate liquidity badge against a market-specific 20th-percentile cutoff
 * (with conservative floor: ₺25M BIST / $20M US when universe is small).
 */
export function computeLiquidityBadge(
  bars: BarTurnoverInput[],
  market: 'BIST' | 'US',
  universeCutoff?: number | null
): LiquidityBadge {
  const currency: 'TRY' | 'USD' = market === 'BIST' ? 'TRY' : 'USD';
  const { medianTurnover, sessionsUsed } = computeMedianTurnover20d(bars);

  if (medianTurnover === null) {
    return {
      status: 'no_data',
      medianTurnover: null,
      currency,
      sessionsUsed,
      labelTr: null,
      labelEn: null,
      tooltipTr: '20 günlük hacim verisi yetersiz',
      tooltipEn: 'Insufficient 20-day turnover data',
    };
  }

  const defaultFloor = market === 'BIST' ? 25_000_000 : 20_000_000;
  const cutoff =
    universeCutoff !== null && universeCutoff !== undefined && Number.isFinite(universeCutoff) && universeCutoff > 0
      ? Math.max(universeCutoff, defaultFloor)
      : defaultFloor;

  const formatted = formatCompactTurnover(medianTurnover, currency);
  const cutoffFormatted = formatCompactTurnover(cutoff, currency);

  if (medianTurnover < cutoff) {
    return {
      status: 'thin',
      medianTurnover,
      currency,
      sessionsUsed,
      labelTr: 'İnce Hacim',
      labelEn: 'Thin volume',
      tooltipTr: `20g medyan işlem hacmi: ${formatted} (eşik: ${cutoffFormatted})`,
      tooltipEn: `20d median turnover: ${formatted} (cutoff: ${cutoffFormatted})`,
    };
  }

  return {
    status: 'normal',
    medianTurnover,
    currency,
    sessionsUsed,
    labelTr: null,
    labelEn: null,
    tooltipTr: `20g medyan işlem hacmi: ${formatted}`,
    tooltipEn: `20d median turnover: ${formatted}`,
  };
}

export function computeUsFundamentalBadge(input: UsFundamentalInput | null): FundamentalBadge {
  if (!input || input.fcf_reported_years_5y === null || input.fcf_reported_years_5y < 4) {
    return {
      status: 'no_data',
      labelTr: 'Temel Veri Yok',
      labelEn: 'No Financials',
      tooltipTr: 'Yeterli çok yıllık US GAAP verisi yok',
      tooltipEn: 'Insufficient multi-year US GAAP statements',
    };
  }

  const posYrs = input.fcf_positive_years_5y ?? 0;
  const repYrs = input.fcf_reported_years_5y;
  const periodStr = input.latest_period_end ? ` (${input.latest_period_end})` : '';
  const peBelow =
    input.current_pe !== null &&
    input.current_pe !== undefined &&
    input.current_pe > 0 &&
    input.pe_median_5y !== null &&
    input.pe_median_5y > 0 &&
    input.current_pe < input.pe_median_5y;

  if (posYrs === repYrs && repYrs >= 4) {
    const labelEn = peBelow
      ? `Positive FCF ${posYrs}/${repYrs} · P/E below 5Y median`
      : `Positive FCF ${posYrs}/${repYrs}`;
    const labelTr = peBelow
      ? `Pozitif FCF ${posYrs}/${repYrs} · F/K < 5Y Medyan`
      : `Pozitif FCF ${posYrs}/${repYrs}`;
    return {
      status: 'positive',
      labelTr,
      labelEn,
      tooltipTr: `US GAAP${periodStr}: Son ${repYrs} yılın tamamında pozitif FCF${peBelow ? '; güncel F/K kendi 5Y medyanının altında' : ''}`,
      tooltipEn: `US GAAP${periodStr}: Positive FCF in ${posYrs} of ${repYrs} years${peBelow ? '; P/E below its own 5-year median' : ''}`,
    };
  }

  return {
    status: 'caution',
    labelTr: `Pozitif FCF ${posYrs}/${repYrs}`,
    labelEn: `Positive FCF ${posYrs}/${repYrs}`,
    tooltipTr: `US GAAP${periodStr}: Son ${repYrs} yılın ${posYrs} tanesinde pozitif FCF`,
    tooltipEn: `US GAAP${periodStr}: Positive FCF in ${posYrs} of ${repYrs} years`,
  };
}

export function computeBistFundamentalBadge(input: BistFundamentalInput | null): FundamentalBadge {
  if (!input || !input.accounting_basis || input.net_income === null) {
    return {
      status: 'no_data',
      labelTr: 'Temel Veri Yok',
      labelEn: 'No Financials',
      tooltipTr: 'BIST yıllık mali tablo henüz senkronize edilmedi',
      tooltipEn: 'BIST annual financial statements not yet synced',
    };
  }

  const periodStr = input.fiscal_period || input.period_end || '';
  const basis = input.accounting_basis;
  const roeStr =
    input.roe_pct !== null && Number.isFinite(input.roe_pct)
      ? ` · ROE ${input.roe_pct.toFixed(0)}%`
      : '';

  if (input.net_income > 0) {
    return {
      status: 'positive',
      labelTr: `Net Kâr +${roeStr}`,
      labelEn: `Net Income +${roeStr}`,
      tooltipTr: `${basis} (${periodStr}): Son yıllık dönemde pozitif net kâr${roeStr}`,
      tooltipEn: `${basis} (${periodStr}): Positive net income in latest annual filing${roeStr}`,
    };
  }

  return {
    status: 'caution',
    labelTr: 'Net Zarar',
    labelEn: 'Net Loss',
    tooltipTr: `${basis} (${periodStr}): Son yıllık dönemde net zarar`,
    tooltipEn: `${basis} (${periodStr}): Net loss in latest annual filing`,
  };
}
