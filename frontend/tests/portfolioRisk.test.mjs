import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePortfolioRisk,
  computeWindowReturnPct,
  resolveSector,
} from '../src/lib/portfolioRisk.ts';

test('normalizes mixed BIST (TRY) and US (USD) positions without adding raw currencies', () => {
  const res = calculatePortfolioRisk({
    usdTryRate: 50,
    fxDate: '2026-12-14',
    cashTry: 5000,
    cashUsd: 100, // 5,000 TRY
    positions: [
      {
        symbol: 'TUPRS.IS',
        market: 'BIST',
        currency: 'TRY',
        shares: 10,
        entryPrice: 300,
        currentPrice: 320, // 3,200 TRY
        stopLoss: 300, // risk = 200 TRY
        bucket: 'swing',
      },
      {
        symbol: 'NVDA',
        market: 'US',
        currency: 'USD',
        shares: 2,
        entryPrice: 120,
        currentPrice: 130, // $260 = 13,000 TRY
        stopLoss: 120, // risk = $20 = 1,000 TRY
        bucket: 'swing',
        fundamentalSector: 'Technology',
      },
    ],
  });

  // Total equity: 3,200 + 13,000 + 5,000 + 5,000 = 26,200 TRY ($524)
  assert.equal(Math.round(res.totalEquityTry), 26200);
  assert.equal(Math.round(res.totalEquityUsd), 524);
  // Stop risk: 200 + 1,000 = 1,200 TRY ($24)
  assert.equal(Math.round(res.totalStopRiskTry), 1200);
  assert.equal(Math.round(res.totalStopRiskUsd), 24);
  assert.equal(res.protectedCount, 2);
  assert.equal(res.breachedStops.length, 0);
  assert.equal(res.unprotectedSwingCount, 0);
});

test('separates breached stops, unprotected swings, recovery-no-stop, core/dividend, and ZBJ cash/defensive', () => {
  const res = calculatePortfolioRisk({
    usdTryRate: 50,
    cashTry: 0,
    cashUsd: 0,
    positions: [
      {
        symbol: 'KCHOL.IS',
        market: 'BIST',
        shares: 10,
        entryPrice: 200,
        currentPrice: 180,
        stopLoss: 190, // BREACHED (current <= stop)
        bucket: 'swing',
      },
      {
        symbol: 'TRGYO.IS',
        market: 'BIST',
        shares: 10,
        entryPrice: 80,
        currentPrice: 78,
        stopLoss: null, // UNPROTECTED SWING
        bucket: 'swing',
      },
      {
        symbol: 'TURSG.IS',
        market: 'BIST',
        shares: 1000,
        entryPrice: 4,
        currentPrice: 3,
        stopLoss: null, // RECOVERY NO STOP (separate state)
        bucket: 'recovery',
      },
      {
        symbol: 'TUPRS.IS',
        market: 'BIST',
        shares: 5,
        entryPrice: 300,
        currentPrice: 320,
        stopLoss: null, // CORE / DIVIDEND (by design)
        bucket: 'dividend',
      },
      {
        symbol: 'ZBJ',
        market: 'TEFAS',
        shares: 1000,
        entryPrice: 5.5,
        currentPrice: 5.8, // 5,800 TRY money market -> Cash/Defensive
        stopLoss: null,
        bucket: 'core',
      },
      {
        symbol: 'ZERO.IS',
        market: 'BIST',
        shares: 0,
        entryPrice: 10,
        currentPrice: 10,
        stopLoss: 9,
        bucket: 'swing',
      },
    ],
  });

  // Breached stop must NOT count as 0-risk protected (signed negative P&L = -200 TRY)
  assert.equal(res.protectedCount, 0);
  assert.equal(res.totalStopRiskTry, 0);
  assert.equal(res.breachedStops.length, 1);
  assert.equal(res.breachedStops[0].symbol, 'KCHOL');
  assert.equal(Math.round(res.breachedPnlFromEntryTry), -200);

  // Distinct no-stop states
  assert.equal(res.unprotectedSwingCount, 1);
  assert.deepEqual(res.unprotectedSwingSymbols, ['TRGYO']);
  assert.equal(res.recoveryNoStopCount, 1);
  assert.deepEqual(res.recoveryNoStopSymbols, ['TURSG']);
  assert.equal(res.coreDividendNoStopCount, 1);

  // ZBJ counted in Cash / Defensive, not equity risk
  assert.equal(Math.round(res.cashAndDefensiveTry), 5800);
});

test('ignores generic BIST Pay Piyasasi sector and avoids false sector warnings on Unknown', () => {
  assert.equal(resolveSector('AKBNK.IS', 'BIST Pay Piyasası', null), 'Financials');
  assert.equal(resolveSector('TUPRS.IS', 'BIST Pay Piyasası', 'Energy'), 'Energy');
  assert.equal(resolveSector('RANDOMTICKER.IS', 'BIST Pay Piyasası', null), 'Unknown');

  const res = calculatePortfolioRisk({
    usdTryRate: 50,
    cashTry: 0,
    cashUsd: 0,
    positions: [
      {
        symbol: 'UNMAPPED1.IS',
        market: 'BIST',
        shares: 100,
        entryPrice: 100,
        currentPrice: 100,
        stopLoss: 90,
        assetSector: 'BIST Pay Piyasası',
      },
    ],
  });

  // Should trigger ticker (>20%) and currency (>80%), but NOT a false 'Unknown' sector warning
  assert.equal(res.warnings.some((w) => w.kind === 'sector'), false);
  assert.equal(res.warnings.some((w) => w.kind === 'ticker' && w.label === 'UNMAPPED1'), true);
  assert.equal(res.warnings.some((w) => w.kind === 'currency' && w.label === 'TRY'), true);
  assert.equal(Math.round(res.unmappedSectorPct), 100);
});

test('computes 30D, 90D, and YTD benchmark window returns accurately', () => {
  const series = [
    { date: '2025-12-31', close: 100 },
    { date: '2026-09-10', close: 110 },
    { date: '2026-11-12', close: 120 },
    { date: '2026-12-14', close: 132 },
  ];

  const r30 = computeWindowReturnPct(series, '30D');
  const r90 = computeWindowReturnPct(series, '90D');
  const rYtd = computeWindowReturnPct(series, 'YTD');

  assert.equal(Math.round(r30.returnPct), 10); // 120 -> 132 = +10%
  assert.equal(Math.round(r90.returnPct), 20); // 110 -> 132 = +20%
  assert.equal(Math.round(rYtd.returnPct), 32); // 100 -> 132 = +32%
});

test('breached trailing stop above entry reports positive signed P&L instead of 0 loss', () => {
  const res = calculatePortfolioRisk({
    usdTryRate: 50,
    cashTry: 0,
    cashUsd: 0,
    positions: [
      {
        symbol: 'ASELS.IS',
        market: 'BIST',
        shares: 10,
        entryPrice: 300,
        currentPrice: 340, // profitable (+400 TRY)
        stopLoss: 345, // trailing stop breached above entry
        bucket: 'swing',
      },
    ],
  });

  assert.equal(res.breachedStops.length, 1);
  assert.equal(Math.round(res.breachedStops[0].pnlFromEntryTry), 400);
  assert.equal(Math.round(res.breachedPnlFromEntryTry), 400);
});
