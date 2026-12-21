/**
 * Pure helpers for normalizing and selecting multi-year financial statement rows
 * from `public.financial_statements` for single-stock trend charts.
 *
 * Guardrails:
 * - Never coerce null/missing values to 0 (e.g., UFRS bank revenue or missing quarterly FCF).
 * - Never compute nominal TRY CAGR across TMS 29 (`XI_29`) inflation-restated years.
 * - Prefer authoritative primary sources (`sec_edgar`, `isyatirim`) over `yfinance` if duplicated.
 */

export interface FinancialStatementRow {
  period_type: 'annual' | 'quarterly';
  period_end: string;
  fiscal_period: string;
  source: string;
  accounting_basis: 'US_GAAP' | 'IFRS' | 'XI_29' | 'UFRS' | string;
  currency: string;
  is_cumulative: boolean;
  derived: boolean;
  first_filed_at: string | null;
  filed_at: string | null;
  revenue: number | null;
  operating_income: number | null;
  ebitda: number | null;
  net_income: number | null;
  eps: number | null;
  operating_cash_flow: number | null;
  capex: number | null;
  free_cash_flow: number | null;
  total_cash: number | null;
  total_debt: number | null;
  stockholders_equity: number | null;
  shares_outstanding: number | null;
  operating_margin_pct: number | null;
  roe_pct: number | null;
  debt_to_equity: number | null;
}

export type NumericStatementKey =
  | 'revenue'
  | 'operating_income'
  | 'ebitda'
  | 'net_income'
  | 'eps'
  | 'operating_cash_flow'
  | 'capex'
  | 'free_cash_flow'
  | 'total_cash'
  | 'total_debt'
  | 'stockholders_equity'
  | 'shares_outstanding'
  | 'operating_margin_pct'
  | 'roe_pct'
  | 'debt_to_equity';

const SOURCE_PRIORITY: Record<string, number> = {
  sec_edgar: 1,
  isyatirim: 1,
  yfinance: 2,
};

export function toFiniteOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) ? num : null;
}

export function normalizeStatementRows(rawRows: unknown[]): FinancialStatementRow[] {
  if (!Array.isArray(rawRows)) return [];
  const normalized: FinancialStatementRow[] = [];

  for (const item of rawRows) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const periodType = r.period_type === 'annual' ? 'annual' : r.period_type === 'quarterly' ? 'quarterly' : null;
    const periodEnd = typeof r.period_end === 'string' ? r.period_end.slice(0, 10) : '';
    if (!periodType || !periodEnd) continue;

    normalized.push({
      period_type: periodType,
      period_end: periodEnd,
      fiscal_period: typeof r.fiscal_period === 'string' && r.fiscal_period ? r.fiscal_period : periodEnd,
      source: typeof r.source === 'string' ? r.source : 'unknown',
      accounting_basis: typeof r.accounting_basis === 'string' ? r.accounting_basis : 'US_GAAP',
      currency: typeof r.currency === 'string' && r.currency ? r.currency.toUpperCase() : 'USD',
      is_cumulative: Boolean(r.is_cumulative),
      derived: Boolean(r.derived),
      first_filed_at: typeof r.first_filed_at === 'string' && r.first_filed_at ? r.first_filed_at.slice(0, 10) : null,
      filed_at: typeof r.filed_at === 'string' && r.filed_at ? r.filed_at.slice(0, 10) : null,
      revenue: toFiniteOrNull(r.revenue),
      operating_income: toFiniteOrNull(r.operating_income),
      ebitda: toFiniteOrNull(r.ebitda),
      net_income: toFiniteOrNull(r.net_income),
      eps: toFiniteOrNull(r.eps),
      operating_cash_flow: toFiniteOrNull(r.operating_cash_flow),
      capex: toFiniteOrNull(r.capex),
      free_cash_flow: toFiniteOrNull(r.free_cash_flow),
      total_cash: toFiniteOrNull(r.total_cash),
      total_debt: toFiniteOrNull(r.total_debt),
      stockholders_equity: toFiniteOrNull(r.stockholders_equity),
      shares_outstanding: toFiniteOrNull(r.shares_outstanding),
      operating_margin_pct: toFiniteOrNull(r.operating_margin_pct),
      roe_pct: toFiniteOrNull(r.roe_pct),
      debt_to_equity: toFiniteOrNull(r.debt_to_equity),
    });
  }

  return normalized.sort((a, b) => a.period_end.localeCompare(b.period_end));
}

export interface SelectedTrendSeries {
  rows: FinancialStatementRow[];
  accountingBasis: string | null;
  currency: string | null;
  hasCumulative: boolean;
  hasDerived: boolean;
}

export function selectTrendRows(
  rows: FinancialStatementRow[],
  periodType: 'annual' | 'quarterly'
): SelectedTrendSeries {
  const byEnd = new Map<string, FinancialStatementRow>();
  for (const r of rows) {
    if (r.period_type !== periodType) continue;
    const prev = byEnd.get(r.period_end);
    if (!prev) {
      byEnd.set(r.period_end, r);
      continue;
    }
    const prevRank = SOURCE_PRIORITY[prev.source] ?? 99;
    const currRank = SOURCE_PRIORITY[r.source] ?? 99;
    if (currRank < prevRank) {
      byEnd.set(r.period_end, r);
    }
  }

  const selected = Array.from(byEnd.values()).sort((a, b) => a.period_end.localeCompare(b.period_end));
  const latest = selected.length > 0 ? selected[selected.length - 1] : null;

  return {
    rows: selected,
    accountingBasis: latest?.accounting_basis ?? null,
    currency: latest?.currency ?? null,
    hasCumulative: selected.some((r) => r.is_cumulative),
    hasDerived: selected.some((r) => r.derived),
  };
}

export function hasAnyFiniteMetric(
  rows: FinancialStatementRow[],
  key: NumericStatementKey
): boolean {
  return rows.some((r) => typeof r[key] === 'number' && Number.isFinite(r[key] as number));
}

export function computeAnnualCagr(
  rows: FinancialStatementRow[],
  key: 'revenue' | 'net_income' | 'free_cash_flow'
): { cagrPct: number; years: number } | null {
  const annual = rows
    .filter((r) => r.period_type === 'annual')
    .sort((a, b) => a.period_end.localeCompare(b.period_end));

  if (annual.length < 2) return null;
  // Never compute nominal TRY CAGR across TMS 29 inflation-restated years
  if (annual.some((r) => r.accounting_basis === 'XI_29')) return null;

  const valid = annual.filter((r) => typeof r[key] === 'number' && Number.isFinite(r[key] as number));
  if (valid.length < 2) return null;

  const first = valid[0];
  const last = valid[valid.length - 1];
  const startVal = first[key] as number;
  const endVal = last[key] as number;
  if (startVal <= 0 || endVal <= 0) return null;

  const startMs = Date.parse(first.period_end);
  const endMs = Date.parse(last.period_end);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;

  const years = Math.max(1, Math.round((endMs - startMs) / (365.25 * 24 * 3600 * 1000)));
  const cagrPct = (Math.pow(endVal / startVal, 1 / years) - 1) * 100;
  return Number.isFinite(cagrPct) ? { cagrPct, years } : null;
}

export function findYearBoundaryIndices(rows: FinancialStatementRow[]): number[] {
  const indices: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].period_end.slice(0, 4) !== rows[i - 1].period_end.slice(0, 4)) {
      indices.push(i);
    }
  }
  return indices;
}
