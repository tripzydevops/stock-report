import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DIVIDEND_TIERS,
  classifyDividendTier,
  computeCreditablePayout,
  summarizeDividendCashFlow,
  normalizeDividendSource,
  formatFreshnessLabel,
} from '../dividendTaxonomy.mjs';

describe('dividendTaxonomy', () => {
  it('classifies CONFIRMED, ESTIMATED, and GROSS_ONLY accurately without inferring confirmation from source alone', () => {
    // Confirmed: explicit isConfirmed + net DPS + paymentDate
    assert.equal(
      classifyDividendTier({
        isConfirmed: true,
        netAmount: 3.4,
        nextPaymentDate: '2026-12-11',
        source: 'KAP',
      }),
      DIVIDEND_TIERS.CONFIRMED
    );

    // Source is KAP, but isConfirmed is false -> MUST remain ESTIMATED (never infer from source alone)
    assert.equal(
      classifyDividendTier({
        isConfirmed: false,
        netAmount: 3.4,
        nextPaymentDate: '2026-12-11',
        source: 'KAP',
      }),
      DIVIDEND_TIERS.ESTIMATED
    );

    // Gross announced, net not declared -> GROSS_ONLY
    assert.equal(
      classifyDividendTier({
        isConfirmed: true,
        grossAmount: 4.0,
        netAmount: null,
        nextPaymentDate: '2026-12-11',
        source: 'Fintables',
      }),
      DIVIDEND_TIERS.GROSS_ONLY
    );
  });

  it('keeps Confirmed Cash Flow and Projected Pipeline strictly separate and credits 0 for GROSS_ONLY', () => {
    const items = [
      {
        symbol: 'TCELL',
        shares: 10,
        currency: 'TRY',
        isConfirmed: true,
        netAmount: 3.4,
        nextPaymentDate: '2026-12-11',
      },
      {
        symbol: 'EREGL',
        shares: 20,
        currency: 'TRY',
        isConfirmed: false,
        netAmount: 2.0,
        nextPaymentDate: '2026-12-20',
      },
      {
        symbol: 'FROTO',
        shares: 5,
        currency: 'TRY',
        isConfirmed: false,
        grossAmount: 10.0,
        netAmount: 0,
        nextPaymentDate: '2026-12-25',
      },
    ];

    assert.equal(computeCreditablePayout(items[0]), 34);
    assert.equal(computeCreditablePayout(items[1]), 40);
    assert.equal(computeCreditablePayout(items[2]), 0);

    const summary = summarizeDividendCashFlow(items, 35);
    assert.equal(summary.confirmedTRY, 34);
    assert.equal(summary.projectedTRY, 40);
    assert.equal(summary.confirmedCount, 1);
    assert.equal(summary.projectedCount, 1);
    assert.equal(summary.grossOnlyCount, 1);
  });

  it('normalizes source provenance chips and formats freshness labels', () => {
    assert.deepEqual(normalizeDividendSource('kap_official'), { key: 'KAP', label: 'KAP' });
    assert.deepEqual(normalizeDividendSource('Fintables'), { key: 'FINTABLES', label: 'Fintables' });
    assert.deepEqual(normalizeDividendSource('isyatirim'), { key: 'IS_YATIRIM', label: 'İş Yatırım' });
    assert.deepEqual(normalizeDividendSource('yahoo_finance'), { key: 'YAHOO_FINANCE', label: 'Yahoo Finance' });

    const now = Date.parse('2026-12-02T10:00:00Z');
    const fresh = formatFreshnessLabel('2026-12-02T09:45:00Z', now, 'en', 'YAHOO_FINANCE');
    assert.equal(fresh.label, '15m ago');
    assert.equal(fresh.isStale, false);

    // Yahoo Finance estimate is stale after 24h (2 days old -> stale)
    const staleYahoo = formatFreshnessLabel('2026-11-30T10:00:00Z', now, 'en', 'YAHOO_FINANCE');
    assert.equal(staleYahoo.label, '2d ago');
    assert.equal(staleYahoo.isStale, true);

    // Official KAP disclosure is NOT stale at 2 days (7-day threshold)
    const freshKap = formatFreshnessLabel('2026-11-30T10:00:00Z', now, 'en', 'KAP');
    assert.equal(freshKap.label, '2d ago');
    assert.equal(freshKap.isStale, false);

    // Fintables is NOT stale at 36h (48h threshold)
    const freshFintables = formatFreshnessLabel('2026-11-30T22:00:00Z', now, 'en', 'FINTABLES');
    assert.equal(freshFintables.isStale, false);
  });

  it('uses authoritative currency field before falling back to market for USD/TRY conversion', () => {
    const summary = summarizeDividendCashFlow(
      [
        {
          symbol: 'BISTUSD',
          market: 'BIST',
          currency: 'USD',
          shares: 10,
          isConfirmed: true,
          netAmount: 2.0,
          nextPaymentDate: '2026-12-15',
        },
        {
          symbol: 'USTRY',
          market: 'US',
          currency: 'TRY',
          shares: 10,
          isConfirmed: true,
          netAmount: 5.0,
          nextPaymentDate: '2026-12-15',
        },
      ],
      40
    );
    // 10 * 2 USD * 40 TRY/USD = 800 TRY, plus 10 * 5 TRY = 50 TRY -> 850 TRY
    assert.equal(summary.confirmedTRY, 850);
    assert.equal(summary.confirmedUSD, 850 / 40);
  });
});
