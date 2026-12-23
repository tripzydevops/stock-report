import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMultiYearFinancialsSummary,
  computeFcfToNetIncomePct,
  detectCopilotSkill,
  getCopilotSkillInstruction,
} from '../copilotSkills.ts';

test('detectCopilotSkill routes peer_comparison and accounting_quality in EN and TR', () => {
  assert.equal(detectCopilotSkill('Compare AAPL vs MSFT'), 'peer_comparison');
  assert.equal(detectCopilotSkill('THYAO ve PGSUS karşılaştır'), 'peer_comparison');
  assert.equal(detectCopilotSkill('Check earnings quality for KO'), 'accounting_quality');
  assert.equal(detectCopilotSkill('ASELS nakit akış kalitesi nasıl?'), 'accounting_quality');
  assert.equal(detectCopilotSkill('What is the weather today?'), null);
});

test('buildMultiYearFinancialsSummary handles clean US_GAAP operating company', () => {
  const rows = [
    { symbol: 'KO', period_end: '2025-12-31', fiscal_period: 'FY2025', accounting_basis: 'US_GAAP', currency: 'USD', revenue: 47000, operating_margin_pct: 29.5, net_income: 11000, free_cash_flow: 9900, roe_pct: 41.2, debt_to_equity: 1.6 },
    { symbol: 'KO', period_end: '2024-12-31', fiscal_period: 'FY2024', accounting_basis: 'US_GAAP', currency: 'USD', revenue: 45000, operating_margin_pct: 28.9, net_income: 10500, free_cash_flow: 9500, roe_pct: 40.1, debt_to_equity: 1.65 },
    { symbol: 'KO', period_end: '2023-12-31', fiscal_period: 'FY2023', accounting_basis: 'US_GAAP', currency: 'USD', revenue: 43000, operating_margin_pct: 28.1, net_income: 10000, free_cash_flow: 9000, roe_pct: 39.0, debt_to_equity: 1.7 },
    { symbol: 'KO', period_end: '2022-12-31', fiscal_period: 'FY2022', accounting_basis: 'US_GAAP', currency: 'USD', revenue: 41000, operating_margin_pct: 27.5, net_income: 9500, free_cash_flow: 8600, roe_pct: 38.2, debt_to_equity: 1.75 },
  ];
  const summary = { symbol: 'KO', accounting_basis: 'US_GAAP', annual_years: 4, rev_cagr_5y_pct: 6.2, fcf_positive_years_5y: 4, fcf_reported_years_5y: 4, avg_roe_5y_pct: 39.6, min_roe_5y_pct: 38.2, pe_median_5y: 27.31, pe_valid_years_5y: 4 };
  const out = buildMultiYearFinancialsSummary('KO', rows, summary);

  assert.equal(out.eligibility.multi_year_valuation_eligible, true);
  assert.equal(out.eligibility.fcf_quality_eligible, true);
  assert.equal(out.summary.pe_median_5y, 27.31);
  assert.equal(out.annual_series[0].fcf_to_net_income_pct, 90);
});

test('buildMultiYearFinancialsSummary flags BIST TMS-29, UFRS bank, and thin/missing history with nulls', () => {
  // 1. UFRS Bank (GARAN.IS) — no FCF, BIST TMS-29
  const bankRows = [
    { symbol: 'GARAN.IS', period_end: '2025-12-31', fiscal_period: 'FY2025', accounting_basis: 'UFRS', currency: 'TRY', revenue: 100, operating_margin_pct: null, net_income: 50, free_cash_flow: null, roe_pct: 30, debt_to_equity: null },
    { symbol: 'GARAN.IS', period_end: '2024-12-31', fiscal_period: 'FY2024', accounting_basis: 'UFRS', currency: 'TRY', revenue: 90, operating_margin_pct: null, net_income: 45, free_cash_flow: null, roe_pct: 28, debt_to_equity: null },
  ];
  const bankOut = buildMultiYearFinancialsSummary('GARAN.IS', bankRows, null);
  assert.equal(bankOut.eligibility.multi_year_valuation_eligible, false);
  assert.equal(bankOut.eligibility.fcf_quality_eligible, false);
  assert.equal(bankOut.summary.pe_median_5y, null);
  assert.equal(bankOut.summary.fcf_positive_years_5y, null);
  assert.ok(bankOut.eligibility.reasons.some((r) => r.includes('UFRS')));
  assert.ok(bankOut.eligibility.reasons.some((r) => r.includes('TMS-29')));
  assert.ok(bankOut.eligibility.reasons.some((r) => r.includes('Thin history')));

  // 2. Missing statements completely
  const emptyOut = buildMultiYearFinancialsSummary('UNKNOWN', [], null);
  assert.equal(emptyOut.data_quality, 'missing');
  assert.equal(emptyOut.annual_years_available, 0);
  assert.equal(emptyOut.summary.pe_median_5y, null);

  // 3. Negative net income -> fcf_to_net_income_pct must be null (never 0 or misleading negative ratio)
  assert.equal(computeFcfToNetIncomePct(500, -100), null);
  assert.equal(computeFcfToNetIncomePct(null, 100), null);

  // 4. Skill instructions enforce N/A on null
  assert.match(getCopilotSkillInstruction('peer_comparison', true), /N\/A/);
  assert.match(getCopilotSkillInstruction('accounting_quality', false), /N\/A/);
});
