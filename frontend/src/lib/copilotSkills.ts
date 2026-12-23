/**
 * Modular Co-Pilot v3 Analyst Skills & Deterministic Multi-Year Financial Formatting.
 *
 * Design invariants:
 * - Data-only skills: the model narrates pre-computed numbers from tools and never invents math.
 * - Explicit eligibility & data_quality flags for BIST TMS-29, UFRS banks/no-FCF, and thin history.
 * - Never returns raw unadjusted `eps` (uses split-adjusted `pe_median_5y` from `v_multi_year_fundamentals`).
 * - Never coerces `null` to `0`.
 */

export type CopilotSkillId = 'peer_comparison' | 'accounting_quality';

export interface RawAnnualStatementRow {
  symbol: string;
  period_end: string;
  fiscal_period?: string | null;
  accounting_basis?: string | null;
  currency?: string | null;
  revenue?: number | null;
  operating_margin_pct?: number | null;
  net_income?: number | null;
  free_cash_flow?: number | null;
  roe_pct?: number | null;
  debt_to_equity?: number | null;
}

export interface RawMultiYearSummaryRow {
  symbol: string;
  accounting_basis?: string | null;
  annual_years?: number | null;
  latest_period_end?: string | null;
  rev_cagr_5y_pct?: number | null;
  fcf_reported_years_5y?: number | null;
  fcf_positive_years_5y?: number | null;
  roe_reported_years_5y?: number | null;
  avg_roe_5y_pct?: number | null;
  min_roe_5y_pct?: number | null;
  pe_valid_years_5y?: number | null;
  pe_median_5y?: number | null;
}

export interface FormattedAnnualYear {
  period_end: string;
  fiscal_period: string;
  revenue: number | null;
  operating_margin_pct: number | null;
  net_income: number | null;
  free_cash_flow: number | null;
  fcf_to_net_income_pct: number | null;
  roe_pct: number | null;
  debt_to_equity: number | null;
}

export interface MultiYearFinancialsPayload {
  symbol: string;
  accounting_basis: string | null;
  currency: string | null;
  annual_years_available: number;
  summary: {
    rev_cagr_5y_pct: number | null;
    fcf_positive_years_5y: number | null;
    fcf_reported_years_5y: number | null;
    avg_roe_5y_pct: number | null;
    min_roe_5y_pct: number | null;
    pe_median_5y: number | null;
    pe_valid_years_5y: number | null;
  };
  annual_series: FormattedAnnualYear[];
  eligibility: {
    multi_year_valuation_eligible: boolean;
    fcf_quality_eligible: boolean;
    reasons: string[];
  };
  data_quality: string;
}

function finiteOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function round2(n: number | null): number | null {
  return n === null ? null : Math.round(n * 100) / 100;
}

export function computeFcfToNetIncomePct(
  fcf: number | null,
  netIncome: number | null
): number | null {
  if (fcf === null || netIncome === null || netIncome <= 0) return null;
  return round2((fcf / netIncome) * 100);
}

export function buildMultiYearFinancialsSummary(
  symbol: string,
  annualRows: RawAnnualStatementRow[],
  summaryRow: RawMultiYearSummaryRow | null
): MultiYearFinancialsPayload {
  const sorted = [...annualRows]
    .sort((a, b) => String(b.period_end).localeCompare(String(a.period_end)))
    .slice(0, 5);

  const basis = sorted[0]?.accounting_basis ?? summaryRow?.accounting_basis ?? null;
  const currency = sorted[0]?.currency ?? null;
  const isBistBasis = basis === 'XI_29' || basis === 'UFRS' || symbol.toUpperCase().endsWith('.IS');
  const isUfrsBank = basis === 'UFRS';

  const annual_series: FormattedAnnualYear[] = sorted.map((r) => {
    const rev = finiteOrNull(r.revenue);
    const opm = round2(finiteOrNull(r.operating_margin_pct));
    const ni = finiteOrNull(r.net_income);
    const fcf = finiteOrNull(r.free_cash_flow);
    const roe = round2(finiteOrNull(r.roe_pct));
    const dte = round2(finiteOrNull(r.debt_to_equity));
    return {
      period_end: String(r.period_end).slice(0, 10),
      fiscal_period: String(r.fiscal_period || r.period_end).slice(0, 10),
      revenue: rev,
      operating_margin_pct: opm,
      net_income: ni,
      free_cash_flow: fcf,
      fcf_to_net_income_pct: computeFcfToNetIncomePct(fcf, ni),
      roe_pct: roe,
      debt_to_equity: dte,
    };
  });

  const fcfReported = annual_series.filter((y) => y.free_cash_flow !== null).length;
  const yearsCount = annual_series.length;
  const reasons: string[] = [];

  if (yearsCount === 0) {
    reasons.push('No multi-year financial statements stored for this symbol (N/A)');
  } else if (yearsCount < 4) {
    reasons.push(`Thin history: only ${yearsCount} of 5 annual years available`);
  }

  if (isUfrsBank) {
    reasons.push('UFRS bank/financial: standard Free Cash Flow (FCF) is N/A');
  } else if (yearsCount > 0 && fcfReported === 0) {
    reasons.push('Standard Free Cash Flow (FCF) not reported (N/A)');
  }

  if (isBistBasis) {
    reasons.push('BIST TMS-29 inflation accounting: US multi-year P/E median & valuation filters are N/A');
  }

  const multi_year_valuation_eligible =
    !isBistBasis && basis === 'US_GAAP' && yearsCount >= 4 && finiteOrNull(summaryRow?.pe_median_5y) !== null;
  const fcf_quality_eligible = !isUfrsBank && fcfReported >= 3;

  const data_quality =
    yearsCount === 0
      ? 'missing'
      : reasons.length === 0
        ? `complete (${yearsCount} annual years, ${basis})`
        : `partial (${yearsCount} annual years, ${basis || 'unknown'}): ${reasons.join('; ')}`;

  return {
    symbol,
    accounting_basis: basis,
    currency,
    annual_years_available: yearsCount,
    summary: {
      rev_cagr_5y_pct: isBistBasis ? null : round2(finiteOrNull(summaryRow?.rev_cagr_5y_pct)),
      fcf_positive_years_5y: isUfrsBank ? null : finiteOrNull(summaryRow?.fcf_positive_years_5y),
      fcf_reported_years_5y: isUfrsBank ? null : (finiteOrNull(summaryRow?.fcf_reported_years_5y) ?? fcfReported),
      avg_roe_5y_pct: isBistBasis ? null : round2(finiteOrNull(summaryRow?.avg_roe_5y_pct)),
      min_roe_5y_pct: isBistBasis ? null : round2(finiteOrNull(summaryRow?.min_roe_5y_pct)),
      pe_median_5y: isBistBasis ? null : round2(finiteOrNull(summaryRow?.pe_median_5y)),
      pe_valid_years_5y: isBistBasis ? null : finiteOrNull(summaryRow?.pe_valid_years_5y),
    },
    annual_series,
    eligibility: {
      multi_year_valuation_eligible,
      fcf_quality_eligible,
      reasons,
    },
    data_quality,
  };
}

export function detectCopilotSkill(userMessage: string): CopilotSkillId | null {
  const q = (userMessage || '').toLowerCase();
  if (!q.trim()) return null;

  const peerPattern =
    /\b(compare|comparison|vs\.?|versus|peers?|competitors?|side[- ]by[- ]side|karşılaştır|kıyasla|rakipler?)\b/i;
  if (peerPattern.test(q)) {
    return 'peer_comparison';
  }

  const qualityPattern =
    /\b(accounting quality|earnings quality|fcf conversion|cash flow conversion|margin stability|debt trend|balance sheet quality|kazanç kalitesi|nakit akış kalitesi|bilanço kalitesi|marj istikrarı)\b/i;
  if (qualityPattern.test(q)) {
    return 'accounting_quality';
  }

  return null;
}

export function getCopilotSkillInstruction(skill: CopilotSkillId, isEn: boolean): string {
  if (skill === 'peer_comparison') {
    return isEn
      ? `
Active Analyst Skill — Peer Comparison (Data-Only):
- Call \`get_multi_year_financials\` (and \`get_ticker_deep_dive\` if current price/P/E is needed) for the 2–5 tickers being compared.
- Present a clean side-by-side Markdown table with: Accounting Basis, 5Y Rev CAGR, Latest Operating Margin, 5Y Avg ROE, Positive FCF Years, and 5Y Median P/E.
- STRICT RULE: Copy tool numbers verbatim. Whenever a field is \`null\`, display \`N/A\` and cite the exact \`eligibility.reasons\` from the tool (e.g. BIST TMS-29, UFRS bank/no FCF, thin history). Never compare US_GAAP and BIST TMS-29 multiples directly without flagging the accounting-basis difference.`
      : `
Aktif Analist Becerisi — Rakip Karşılaştırma (Yalnızca Veri):
- Karşılaştırılan 2–5 hisse için \`get_multi_year_financials\` (güncel fiyat/F/K gerekiyorsa \`get_ticker_deep_dive\`) aracını çağır.
- Yan yana temiz bir Markdown tablosu sun: Muhasebe Standardı, 5Y Gelir CAGR, Son Faaliyet Marjı, 5Y Ort. ROE, Pozitif FCF Yılları ve 5Y Medyan F/K.
- KESİN KURAL: Araçtaki sayıları aynen kullan. Bir alan \`null\` ise \`N/A\` yaz ve araçtaki \`eligibility.reasons\` nedenini açıkça belirt (örn. BIST TMS-29, UFRS banka/FCF yok, yetersiz geçmiş).`;
  }

  return isEn
    ? `
Active Analyst Skill — Accounting & Earnings Quality (Data-Only):
- Call \`get_multi_year_financials\` for the requested ticker(s).
- Present a concise 5-year table of Revenue, Operating Margin %, Net Income, Free Cash Flow, FCF/Net Income %, and Debt-to-Equity.
- Highlight 3 objective checks strictly from the tool data: (1) FCF-to-Net-Income conversion (flag if persistently < 70% or negative FCF), (2) Operating Margin stability/direction, and (3) Debt-to-Equity trajectory (if negative equity, state N/A rather than treating negative D/E as low debt).
- STRICT RULE: Whenever \`eligibility.fcf_quality_eligible\` is false or a field is \`null\`, explicitly state \`N/A\` with the tool's \`eligibility.reasons\` and never invent estimates.`
    : `
Aktif Analist Becerisi — Kazanç & Muhasebe Kalitesi (Yalnızca Veri):
- İstenen hisse(ler) için \`get_multi_year_financials\` aracını çağır.
- Son 5 yıl için Gelir, Faaliyet Marjı %, Net Kâr, Serbest Nakit Akışı (FCF), FCF/Net Kâr % ve Borç/Özkaynak tablosu sun.
- Araç verilerine dayanarak 3 objektif kontrol yap: (1) FCF/Net Kâr dönüşümü (sürekli <%70 veya negatif FCF ise belirt), (2) Faaliyet Marjı istikrarı/yönü, (3) Borç/Özkaynak trendi (negatif özkaynak varsa düşük borç gibi yorumlama, N/A olarak belirt).
- KESİN KURAL: \`eligibility.fcf_quality_eligible\` false ise veya bir alan \`null\` ise araçtaki \`eligibility.reasons\` nedenini vererek açıkça \`N/A\` yaz; asla tahmin yürütme.`;
}
