import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractFundamentalMetrics,
  evaluateSuperinvestorStrategies,
  resolveSuperinvestorAccess,
  applyStrategyTierGate,
} from '../src/lib/superinvestorStrategies.ts';

function sampleNvda() {
  return {
    assetId: 'id-nvda',
    symbol: 'NVDA',
    name: 'NVIDIA Corp',
    market: 'US',
    currency: 'USD',
    sector: 'Technology',
    compositeScore: 9.2,
    latestPrice: 185.0,
    fundamentalsData: {
      keyData: {
        roePct: 117.36,
        debtToEquityRatio: 0.143,
        revenueGrowthPct: 103.2,
        earningsGrowthPct: 107.7,
        forwardPE: 18.0,
        operatingMarginPct: 66.08,
        dividendYield: 0.4,
      },
      annualFinancials: [
        { date: '2023-01-31', sales: 26974000000, netIncome: 4368000000 },
        { date: '2024-01-31', sales: 60922000000, netIncome: 29760000000, salesGrowth: 125.9, netIncomeGrowth: 581.3 },
        { date: '2025-01-31', sales: 130497000000, netIncome: 72880000000, salesGrowth: 114.2, netIncomeGrowth: 144.9 },
        { date: '2026-01-31', sales: 215938000000, netIncome: 120067000000, salesGrowth: 65.47, netIncomeGrowth: 64.75 },
      ],
      financialsGrowth: [
        { metric: 'Cash From Operations', ltm: 158862999552 },
      ],
    },
  };
}

function sampleBistDividend() {
  return {
    assetId: 'id-tuprs',
    symbol: 'TUPRS.IS',
    name: 'Tüpraş',
    market: 'BIST',
    currency: 'TRY',
    sector: 'BIST Pay Piyasası',
    compositeScore: 8.1,
    latestPrice: 165.0,
    fundamentalsData: {
      profile: { sector: 'Energy' },
      keyData: {
        roePct: 24.5,
        debtToEquityRatio: 0.35,
        revenueGrowthPct: 12.0,
        earningsGrowthPct: 18.0,
        forwardPE: 7.5,
        operatingMarginPct: 14.2,
        dividendYield: 8.5,
        freeCashflow: 45000000000,
        pegRatio: 0.85,
      },
      annualFinancials: [
        { date: '2023-12-31', sales: 500e9, netIncome: 35e9 },
        { date: '2024-12-31', sales: 600e9, netIncome: 42e9, salesGrowth: 20, netIncomeGrowth: 20 },
        { date: '2025-12-31', sales: 720e9, netIncome: 52e9, salesGrowth: 20, netIncomeGrowth: 23.8 },
      ],
    },
  };
}

describe('superinvestorStrategies', () => {
  it('extracts annual growth, 3Y cumulative growth, OCF fallback, and estimated PEG', () => {
    const m = extractFundamentalMetrics(sampleNvda().fundamentalsData);
    assert.equal(m.revGrowth1y, 65.5);
    assert.equal(m.earnGrowth1y, 64.8);
    assert.ok(m.revGrowth3y && m.revGrowth3y > 600);
    assert.equal(m.cashFlowIsOcfFallback, true);
    assert.equal(m.pegIsEstimated, true);
    assert.ok(m.pegRatio !== null && m.pegRatio <= 1.0);
  });

  it('scores NVDA as 7/7 GARP, 7/7 Balanced Risk, and 4/4 Full Throttle', () => {
    const groups = evaluateSuperinvestorStrategies([sampleNvda()], 'US');
    const byId = Object.fromEntries(groups.map((g) => [g.id, g]));
    assert.equal(byId.garp_conviction.rows[0].passedCount, 7);
    assert.equal(byId.balanced_risk.rows[0].passedCount, 7);
    assert.equal(byId.full_throttle.rows[0].passedCount, 4);
  });

  it('supports BIST market filtering, cleans generic BIST sector, and scores Quality Dividend 5/5', () => {
    const groups = evaluateSuperinvestorStrategies([sampleNvda(), sampleBistDividend()], 'BIST');
    const byId = Object.fromEntries(groups.map((g) => [g.id, g]));
    assert.equal(byId.quality_dividend.rows.length, 1);
    assert.equal(byId.quality_dividend.rows[0].symbol, 'TUPRS');
    assert.equal(byId.quality_dividend.rows[0].sector, 'Energy');
    assert.equal(byId.quality_dividend.rows[0].passedCount, 5);
  });

  it('requires 4 annual statements for 3-year growth (3 annuals produce null, 4 produce value)', () => {
    const threeAnnuals = sampleBistDividend().fundamentalsData;
    const m3 = extractFundamentalMetrics(threeAnnuals);
    assert.equal(m3.revGrowth3y, null);
    assert.equal(m3.earnGrowth3y, null);

    const fourAnnuals = sampleNvda().fundamentalsData;
    const m4 = extractFundamentalMetrics(fourAnnuals);
    assert.ok(m4.revGrowth3y !== null && m4.revGrowth3y > 600);
    assert.ok(m4.earnGrowth3y !== null && m4.earnGrowth3y > 2000);

    // 5 annuals: must compare newest (2025) against 3-year base (2022), NOT oldest (2021)
    const fiveAnnuals = {
      keyData: {},
      annualFinancials: [
        { date: '2021-12-31', sales: 10, netIncome: 1 },
        { date: '2022-12-31', sales: 100, netIncome: 20 },
        { date: '2023-12-31', sales: 120, netIncome: 25 },
        { date: '2024-12-31', sales: 140, netIncome: 30 },
        { date: '2025-12-31', sales: 150, netIncome: 40 },
      ],
    };
    const m5 = extractFundamentalMetrics(fiveAnnuals);
    assert.equal(m5.revGrowth3y, 50); // (150 - 100) / 100 * 100
    assert.equal(m5.earnGrowth3y, 100); // (40 - 20) / 20 * 100
  });

  it('resolves Pro/Admin access from body.plan.tier & body.plan.isAdmin and gates FREE vs PRO cleanly', () => {
    // 7 passing assets so FREE slices to 5 and PRO keeps all 7
    const assets = Array.from({ length: 7 }, (_, i) => ({
      ...sampleNvda(),
      assetId: `id-${i}`,
      symbol: `NV${i}`,
    }));
    const groups = evaluateSuperinvestorStrategies(assets, 'US');

    // FREE -> locked, 5 rows, null scores
    const freeAccess = resolveSuperinvestorAccess({ plan: { tier: 'FREE', isAdmin: false } });
    assert.equal(freeAccess.isProUnlocked, false);
    const freeGated = applyStrategyTierGate(groups, freeAccess.isProUnlocked, 5);
    assert.equal(freeGated[0].scoreLocked, true);
    assert.equal(freeGated[0].rows.length, 5);
    assert.equal(freeGated[0].lockedRowCount, 2);
    assert.equal(freeGated[0].rows[0].compositeScore, null);

    // PRO -> unlocked, all 7 rows, scores preserved
    const proAccess = resolveSuperinvestorAccess({ plan: { tier: 'PRO', isAdmin: false } });
    assert.equal(proAccess.isProUnlocked, true);
    const proGated = applyStrategyTierGate(groups, proAccess.isProUnlocked, 5);
    assert.equal(proGated[0].scoreLocked, false);
    assert.equal(proGated[0].rows.length, 7);
    assert.equal(proGated[0].lockedRowCount, 0);
    assert.equal(proGated[0].rows[0].compositeScore, 9.2);

    // PRO_PLUS -> unlocked
    assert.equal(resolveSuperinvestorAccess({ plan: { tier: 'PRO_PLUS', isAdmin: false } }).isProUnlocked, true);

    // Admin with FREE tier -> unlocked
    assert.equal(resolveSuperinvestorAccess({ plan: { tier: 'FREE', isAdmin: true } }).isProUnlocked, true);
  });

  it('rejects bogus pegRatio <= 0 (e.g. Yahoo 0.0) so it never falsely passes PEG <= 1.0', () => {
    const base = sampleNvda();
    const asset = {
      ...base,
      symbol: 'ALNY',
      fundamentalsData: {
        ...base.fundamentalsData,
        keyData: {
          ...base.fundamentalsData.keyData,
          pegRatio: 0.0,
          forwardPE: null,
          trailingPE: null,
        },
      },
    };
    const groups = evaluateSuperinvestorStrategies([asset], 'US');
    const garp = groups.find((g) => g.id === 'garp_conviction');
    const row = garp.rows.find((r) => r.symbol === 'ALNY');
    assert.ok(row);
    const pegEval = row.criteria.find((e) => e.key === 'pegRatio');
    assert.equal(pegEval.passed, false);
    assert.equal(pegEval.value, null);
    assert.equal(row.passedCount, 6);
  });

  it('evaluates all 7 Legendary Investor strategies (Buffett, Graham, Lynch between P/E, Fisher, Dreman, Ken Fisher P/S fallback, Klarman)', () => {
    const deepValueStock = {
      assetId: 'id-exe',
      symbol: 'EXE',
      name: 'Expand Energy',
      market: 'US',
      currency: 'USD',
      sector: 'Energy',
      compositeScore: 8.1,
      latestPrice: 80.0,
      fundamentalsData: {
        keyData: {
          marketCap: 10000000000,
          roePct: 24.0,
          debtToEquityRatio: 0.24,
          revenueGrowthPct: 18.0,
          earningsGrowthPct: 22.0,
          trailingPE: 8.5,
          priceToBook: 0.92,
          pegRatio: 0.75,
          freeCashflow: 2500000000,
          dividendYield: 3.4,
          operatingMarginPct: 28.0,
        },
        annualFinancials: [
          { period: '2022', sales: 8000000000, netIncome: 900000000 },
          { period: '2023', sales: 9500000000, netIncome: 1100000000 },
          { period: '2024', sales: 11000000000, netIncome: 1300000000 },
          { period: '2025', sales: 12500000000, netIncome: 1600000000, salesGrowth: 13.6, netIncomeGrowth: 23.1 },
        ],
      },
    };

    const groups = evaluateSuperinvestorStrategies([deepValueStock], 'US');
    const byId = Object.fromEntries(groups.map((g) => [g.id, g]));
    assert.equal(groups.length, 11);
    assert.equal(byId.buffett_value.category, 'legendary');
    assert.equal(byId.buffett_value.rows[0].passedCount, 7); // 7/7 Buffett
    assert.equal(byId.graham_defensive.rows[0].passedCount, 4); // 4/4 Graham
    assert.equal(byId.lynch_garp.rows[0].passedCount, 3); // 3/4 Lynch (P/E 8.5 is below 10..30 range!)
    assert.equal(byId.fisher_growth.rows[0].passedCount, 4); // 4/4 Philip Fisher
    assert.equal(byId.dreman_contrarian.rows[0].passedCount, 3); // 3/3 Dreman
    assert.equal(byId.ken_fisher_ps.rows[0].passedCount, 3); // 3/3 Ken Fisher via marketCap/sales = 0.80 <= 1.0
    assert.equal(byId.klarman_deep_value.rows[0].passedCount, 3); // 3/3 Klarman
  });

  it('applies empirically calibrated BIST/IAS 29 thresholds (Lynch P/E 4-18, P/B <= 0.70, Financial vs Non-Financial ROE) & BIST dividend fallback', () => {
    // 1. BIST Non-Financial (IAS 29 real ROE 13.5%, cheap P/E 7.0, Yahoo divYield 0.0 -> DB fallback 4.2%)
    const bistNonFin = {
      assetId: 'id-froto',
      symbol: 'FROTO.IS',
      name: 'Ford Otosan',
      market: 'BIST',
      currency: 'TRY',
      sector: 'Consumer Cyclical',
      compositeScore: 7.5,
      latestPrice: 100,
      dividendYieldFallbackPct: 4.2,
      fundamentalsData: {
        keyData: {
          roePct: 13.5,
          debtToEquityRatio: 0.4,
          revenueGrowthPct: 12,
          earningsGrowthPct: 15,
          trailingPE: 7.0,
          priceToBook: 0.65,
          pegRatio: 0.8,
          freeCashflow: 500000000,
          dividendYield: 0.0,
          operatingMarginPct: 14.0,
        },
        annualFinancials: [
          { period: '2022', sales: 100, netIncome: 10 },
          { period: '2023', sales: 120, netIncome: 12 },
          { period: '2024', sales: 140, netIncome: 14 },
          { period: '2025', sales: 160, netIncome: 16, salesGrowth: 14.3, netIncomeGrowth: 14.3 },
        ],
      },
    };

    // 2. BIST Financial (IAS 29-exempt nominal ROE 20% -> fails BIST Financial >= 25% ROE bar!)
    const bistFin = {
      ...bistNonFin,
      assetId: 'id-bank',
      symbol: 'BANK.IS',
      name: 'Sample Bank',
      sector: 'Financial Services',
      fundamentalsData: {
        ...bistNonFin.fundamentalsData,
        keyData: { ...bistNonFin.fundamentalsData.keyData, roePct: 20.0, priceToBook: 0.85 },
      },
    };

    const groups = evaluateSuperinvestorStrategies([bistNonFin, bistFin], 'BIST');
    const byId = Object.fromEntries(groups.map((g) => [g.id, g]));

    assert.equal(byId.lynch_garp.calibrationMode, 'BIST_IAS29');
    // FROTO passes Lynch BIST P/E 4-18 (would have failed US 10-30!)
    const frotoLynch = byId.lynch_garp.rows.find((r) => r.symbol === 'FROTO');
    assert.equal(frotoLynch.passedCount, 4);
    // FROTO passes Quality Dividend 5/5 via DB dividend fallback (4.2%) AND IAS 29 ROE >= 12%
    const frotoDiv = byId.quality_dividend.rows.find((r) => r.symbol === 'FROTO');
    assert.equal(frotoDiv.passedCount, 5);
    // BANK (20% nominal ROE) fails Quality Dividend ROE criterion (requires >= 25% for BIST Financials)
    const bankDiv = byId.quality_dividend.rows.find((r) => r.symbol === 'BANK');
    const bankRoeEval = bankDiv.criteria.find((c) => c.key === 'roePct');
    assert.equal(bankRoeEval.passed, false);
    // BANK P/B 0.85 fails BIST Klarman P/B <= 0.70 while FROTO P/B 0.65 passes 3/3
    const frotoKlarman = byId.klarman_deep_value.rows.find((r) => r.symbol === 'FROTO');
    const bankKlarman = byId.klarman_deep_value.rows.find((r) => r.symbol === 'BANK');
    assert.equal(frotoKlarman.passedCount, 3);
    assert.equal(bankKlarman.passedCount, 2);

    // 3. Turkish financial sector label ('Sigortacılık' / 'Mali Kuruluşlar') also enforces >= 25% ROE bar
    const trFin = { ...bistFin, assetId: 'id-trfin', symbol: 'SIGR.IS', sector: 'Sigortacılık' };
    const trGroups = evaluateSuperinvestorStrategies([trFin], 'BIST');
    const trDiv = trGroups.find((g) => g.id === 'quality_dividend').rows.find((r) => r.symbol === 'SIGR');
    assert.equal(trDiv.criteria.find((c) => c.key === 'roePct').passed, false);
  });
});
