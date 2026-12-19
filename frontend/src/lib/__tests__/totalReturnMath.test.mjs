import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeTickerKey,
  extractDividendSymbolFromNote,
  aggregateConfirmedDividendsBySymbol,
  computeHoldingTotalReturn,
  buildDividendAdjustedSeries,
  resolveAssetDividendPerShare,
  pickHistoricalRateOnOrBeforeDate,
} from '../totalReturnMath.ts';

describe('totalReturnMath', () => {
  describe('normalizeTickerKey & extractDividendSymbolFromNote', () => {
    it('parses standard BIST and US dividend tags', () => {
      assert.equal(
        extractDividendSymbolFromNote('Nakit Temettü: THYAO (100 adet @ ₺3.4) [DIVIDEND:main:THYAO.IS:2026-06-15]'),
        'THYAO'
      );
      assert.equal(
        extractDividendSymbolFromNote('Nakit Temettü: KO (50 adet @ $0.53) [DIVIDEND:us:KO:2026-09-15]'),
        'KO'
      );
    });

    it('preserves dots and dashes in US share classes like BRK.B and BF-B', () => {
      assert.equal(normalizeTickerKey('BRK.B'), 'BRK.B');
      assert.equal(normalizeTickerKey('BF-B'), 'BF-B');
      assert.equal(
        extractDividendSymbolFromNote('Dividend [DIVIDEND:us:BRK.B:2026-04-01]'),
        'BRK.B'
      );
      assert.equal(
        extractDividendSymbolFromNote('Dividend [DIVIDEND:us:BF-B:2026-04-01]'),
        'BF-B'
      );
    });

    it('returns null safely on malformed or missing fields', () => {
      assert.equal(extractDividendSymbolFromNote(null), null);
      assert.equal(extractDividendSymbolFromNote(''), null);
      assert.equal(extractDividendSymbolFromNote('Manual dividend without tag'), null);
      assert.equal(extractDividendSymbolFromNote('[DIVIDEND:main::2026-04-01]'), null);
      assert.equal(extractDividendSymbolFromNote('[DIVIDEND:main:   :2026-04-01]'), null);
    });
  });

  describe('aggregateConfirmedDividendsBySymbol', () => {
    it('converts mixed currencies using payment-time fxRate and reconciles total exactly', () => {
      const transfers = [
        {
          id: '1',
          transferType: 'DIVIDEND',
          amount: 100,
          currency: 'USD',
          transferDate: '2026-03-15',
          fxRate: 35,
          notes: 'KO div [DIVIDEND:main:KO:2026-03-13]',
        },
        {
          id: '2',
          transferType: 'DIVIDEND',
          amount: 50,
          currency: 'USD',
          transferDate: '2026-06-15',
          fxRate: 38,
          notes: 'KO div [DIVIDEND:main:KO:2026-06-15]',
        },
        {
          id: '3',
          transferType: 'DIVIDEND',
          amount: 500,
          currency: 'TRY',
          transferDate: '2026-05-01',
          fxRate: 36,
          notes: 'Manual unattributed dividend',
        },
        {
          id: '4',
          transferType: 'DEPOSIT',
          amount: 10000,
          currency: 'TRY',
          transferDate: '2026-01-01',
        },
      ];

      const summary = aggregateConfirmedDividendsBySymbol(transfers, 40);
      assert.ok(Math.abs(summary.bySymbol['KO'].amountUSD - 150) < 1e-6);
      // 100 * 35 + 50 * 38 = 3500 + 1900 = 5400 (NOT 150 * 40 = 6000)
      assert.ok(Math.abs(summary.bySymbol['KO'].amountTRY - 5400) < 1e-6);
      assert.ok(Math.abs(summary.bySymbol['KO'].nativeAmount - 150) < 1e-6);
      assert.equal(summary.bySymbol['KO'].nativeCurrency, 'USD');
      assert.equal(summary.bySymbol['KO'].usedFallbackFx, false);

      // Reconciles attributed + unattributed === total
      assert.ok(Math.abs(summary.unattributedTRY - 500) < 1e-6);
      assert.ok(Math.abs(summary.totalTRY - 5900) < 1e-6);
    });

    it('uses stored payment-time fxRate for USD dividends so TRY value does not drift with live FX', () => {
      const transfers = [
        {
          id: '10',
          transferType: 'DIVIDEND',
          amount: 25,
          currency: 'USD',
          transferDate: '2026-03-15',
          fxRate: 36.2,
          notes: 'Nakit Temettü: KO (50 adet @ $0.50) [DIVIDEND:us:KO:2026-03-13]',
        },
      ];

      const atLive40 = aggregateConfirmedDividendsBySymbol(transfers, 40);
      const atLive45 = aggregateConfirmedDividendsBySymbol(transfers, 45);

      assert.ok(Math.abs(atLive40.bySymbol['KO'].amountTRY - 905) < 1e-6);
      assert.equal(atLive40.bySymbol['KO'].amountTRY, atLive45.bySymbol['KO'].amountTRY);
      assert.equal(atLive40.bySymbol['KO'].usedFallbackFx, false);
    });

    it('falls back to live usdTryRate and sets usedFallbackFx when fxRate is missing on a USD dividend', () => {
      const transfers = [
        {
          id: '11',
          transferType: 'DIVIDEND',
          amount: 25,
          currency: 'USD',
          transferDate: '2026-03-15',
          fxRate: null,
          notes: 'Nakit Temettü: KO (50 adet @ $0.50) [DIVIDEND:us:KO:2026-03-13]',
        },
      ];

      const summary = aggregateConfirmedDividendsBySymbol(transfers, 42);
      assert.ok(Math.abs(summary.bySymbol['KO'].amountUSD - 25) < 1e-6);
      assert.ok(Math.abs(summary.bySymbol['KO'].amountTRY - 1050) < 1e-6);
      assert.equal(summary.bySymbol['KO'].usedFallbackFx, true);
      assert.equal(summary.bySymbol['KO'].hasApproxFx, true);
    });

    it('flags hasApproxFx when a stored-rate dividend carries the [FX_APPROX] tag', () => {
      const transfers = [
        {
          id: '12',
          transferType: 'DIVIDEND',
          amount: 25,
          currency: 'USD',
          transferDate: '2026-03-15',
          fxRate: 36.5,
          notes: 'Nakit Temettü: KO (50 adet @ $0.50) [DIVIDEND:us:KO:2026-03-13] [FX_APPROX]',
        },
      ];
      const summary = aggregateConfirmedDividendsBySymbol(transfers, 42);
      assert.equal(summary.bySymbol['KO'].usedFallbackFx, false);
      assert.equal(summary.bySymbol['KO'].hasApproxFx, true);
    });
  });

  describe('pickHistoricalRateOnOrBeforeDate', () => {
    it('resolves a weekend pay date to the prior Friday close and never looks ahead to Monday', () => {
      const friTs = Math.floor(Date.parse('2026-03-13T16:00:00Z') / 1000);
      const monTs = Math.floor(Date.parse('2026-03-16T16:00:00Z') / 1000);
      // Pay date is Sunday 2026-03-15 -> must pick Friday (36.20), not Monday (36.90)
      const rate = pickHistoricalRateOnOrBeforeDate([friTs, monTs], [36.2, 36.9], '2026-03-15');
      assert.equal(rate, 36.2);
    });
  });

  describe('computeHoldingTotalReturn', () => {
    it('computes Price P&L + Confirmed Dividends using remaining cost basis consistently', () => {
      const res = computeHoldingTotalReturn({
        shares: 100,
        entryPrice: 60,
        currentPrice: 59,
        currency: 'USD',
        confirmedDividends: {
          symbolKey: 'KO',
          amountTRY: 3600,
          amountUSD: 100,
          nativeAmount: 100,
          nativeCurrency: 'USD',
          payoutCount: 1,
          usedFallbackFx: false,
        },
      });

      assert.equal(res.costBasis, 6000);
      assert.equal(res.pricePnl, -100);
      assert.equal(res.dividendsNative, 100);
      assert.equal(res.totalReturn, 0);
      assert.ok(Math.abs(res.totalReturnPct) < 1e-6);
    });
  });

  describe('buildDividendAdjustedSeries', () => {
    const bars = [
      { date: '2026-01-02', close: 100 },
      { date: '2026-01-03', close: 100 },
      { date: '2026-01-06', close: 98 },
      { date: '2026-01-10', close: 100 },
    ];

    it('returns identical Price and Total Return when dividends are missing or empty', () => {
      const pts = buildDividendAdjustedSeries(bars, []);
      assert.equal(pts.length, 4);
      pts.forEach((p) => assert.equal(p.totalReturnPct, p.pricePct));
    });

    it('enforces window boundaries: excludes day before and exact window start, includes day after', () => {
      const divs = [
        { ex_date: '2026-01-01', gross_amount: 5 }, // day before windowStart -> excluded
        { ex_date: '2026-01-02', gross_amount: 5 }, // exact windowStart -> excluded
        { ex_date: '2026-01-03', gross_amount: 2 }, // day after windowStart -> included
        { ex_date: '2026-01-11', gross_amount: 5 }, // day after windowEnd -> excluded
      ];

      const pts = buildDividendAdjustedSeries(bars, divs);
      assert.equal(pts[0].totalReturnPct, 0);
      // Day 1 (2026-01-03): reinvested $2 at close 100 -> 1.02 shares -> +2.00%
      assert.equal(pts[1].pricePct, 0);
      assert.equal(pts[1].totalReturnPct, 2);
      // Day 3 (2026-01-10): close back to 100 -> 1.02 * 100 = 102 -> +2.00%
      assert.equal(pts[3].pricePct, 0);
      assert.equal(pts[3].totalReturnPct, 2);
    });

    it('falls back to net_amount when gross_amount is null and amount is 0 (live BIST schema)', () => {
      assert.ok(
        Math.abs(
          resolveAssetDividendPerShare({
            ex_date: '2026-09-30',
            amount: '0.000000',
            gross_amount: null,
            net_amount: '5.7349',
          }) - 5.7349
        ) < 1e-4
      );
      assert.equal(
        resolveAssetDividendPerShare({
          ex_date: '2026-09-30',
          amount: '5.00',
          review_status: 'rejected',
        }),
        0
      );
    });

    it('reinvests a weekend/holiday ex-date on the next available trading bar and honors last-bar boundary', () => {
      // 2026-01-03 (Sat) & 2026-01-04 (Sun) are non-trading days; next bar is 2026-01-05 (Mon)
      const holidayBars = [
        { date: '2026-01-02', close: 100 },
        { date: '2026-01-05', close: 98 },
        { date: '2026-01-09', close: 100 },
      ];
      const divs = [
        { ex_date: '2026-01-04', gross_amount: 2 }, // Sunday -> reinvested at Monday close (98)
        { ex_date: '2026-01-09', gross_amount: 1 }, // exact last bar -> included and reinvested at 100
      ];

      const pts = buildDividendAdjustedSeries(holidayBars, divs);
      // Monday: shares = 1 * (1 + 2/98) = 100/98 -> value = 100 -> 0.00% total return vs -2.00% price
      assert.equal(pts[1].pricePct, -2);
      assert.equal(pts[1].totalReturnPct, 0);
      // Friday (last bar): shares = (100/98) * (1 + 1/100) = 101/98 -> value = 103.0612 -> +3.06%
      assert.equal(pts[2].pricePct, 0);
      assert.equal(pts[2].totalReturnPct, 3.06);
    });

    it('stays finite and deterministic even if an anomalous dividend exceeds the close price', () => {
      const pts = buildDividendAdjustedSeries(
        [
          { date: '2026-01-02', close: 10 },
          { date: '2026-01-05', close: 10 },
        ],
        [{ ex_date: '2026-01-05', gross_amount: 15 }]
      );
      // shares = 1 * (1 + 15/10) = 2.5 -> value = 25 -> +150%
      assert.equal(Number.isFinite(pts[1].totalReturnPct), true);
      assert.equal(pts[1].totalReturnPct, 150);
    });
  });

  describe('computeHoldingTotalReturn with partial sales', () => {
    it('uses remaining shares cost basis as the denominator after a partial sale', () => {
      // Originally bought 200 shares @ $60 ($12,000), sold 100 shares, 100 remain ($6,000 remaining cost basis).
      // Collected $300 in confirmed dividends over the life of the holding.
      const res = computeHoldingTotalReturn({
        shares: 100,
        entryPrice: 60,
        currentPrice: 63,
        currency: 'USD',
        confirmedDividends: {
          symbolKey: 'KO',
          amountTRY: 10800,
          amountUSD: 300,
          nativeAmount: 300,
          nativeCurrency: 'USD',
          payoutCount: 3,
          usedFallbackFx: false,
        },
      });

      assert.equal(res.costBasis, 6000);
      assert.equal(res.pricePnl, 300);
      assert.equal(res.totalReturn, 600);
      assert.ok(Math.abs(res.priceReturnPct - 5) < 1e-6);
      assert.ok(Math.abs(res.dividendReturnPct - 5) < 1e-6);
      assert.ok(Math.abs(res.totalReturnPct - 10) < 1e-6);
    });
  });
});
