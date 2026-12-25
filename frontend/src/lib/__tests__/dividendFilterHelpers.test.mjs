import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyYieldBracket,
  computeTtmYieldBracket,
  classifyPayoutFrequency12m,
} from '../dividendFilterHelpers.ts';

test('classifyYieldBracket enforces half-open boundaries and separates zero/missing data', () => {
  assert.equal(classifyYieldBracket(null), 'NO_DATA');
  assert.equal(classifyYieldBracket(undefined), 'NO_DATA');
  assert.equal(classifyYieldBracket(0), 'NO_DATA');
  assert.equal(classifyYieldBracket(-2), 'NO_DATA');
  assert.equal(classifyYieldBracket(0.99), 'UNDER_1');
  assert.equal(classifyYieldBracket(1.0), '1_TO_5');
  assert.equal(classifyYieldBracket(4.99), '1_TO_5');
  assert.equal(classifyYieldBracket(5.0), '5_TO_10');
  assert.equal(classifyYieldBracket(9.99), '5_TO_10');
  assert.equal(classifyYieldBracket(10.0), '10_PLUS');
  assert.equal(classifyYieldBracket(18.5), '10_PLUS');
});

test('computeTtmYieldBracket excludes special dividends by default and flags includesSpecial when included', () => {
  const asOf = new Date('2026-12-25T00:00:00Z');
  const payments = [
    { date: '2026-03-15', amount: 0.75 },
    { date: '2026-06-15', amount: 0.75 },
    { date: '2026-09-15', amount: 0.75 },
    { date: '2026-12-15', amount: 0.75 },
    { date: '2026-11-01', amount: 9.0, isSpecial: true },
  ];

  // Regular sum = 3.00 / 100 = 3.0% -> 1_TO_5
  const regularOnly = computeTtmYieldBracket(payments, 100, { asOfDate: asOf });
  assert.equal(regularOnly.ttmYieldPct, 3);
  assert.equal(regularOnly.bracket, '1_TO_5');
  assert.equal(regularOnly.hasSpecialDividends, true);
  assert.equal(regularOnly.includesSpecial, false);

  // With special = 12.00 / 100 = 12.0% -> 10_PLUS + includesSpecial: true
  const withSpecial = computeTtmYieldBracket(payments, 100, { asOfDate: asOf, includeSpecial: true });
  assert.equal(withSpecial.ttmYieldPct, 12);
  assert.equal(withSpecial.bracket, '10_PLUS');
  assert.equal(withSpecial.includesSpecial, true);
});

test('classifyPayoutFrequency12m handles monthly, quarterly, missing months (Irregular), and new listings', () => {
  const asOf = new Date('2026-12-25T00:00:00Z');

  // 12 steady monthly payments
  const monthly = [
    '2026-01-15', '2026-02-15', '2026-03-15', '2026-04-15',
    '2026-05-15', '2026-06-15', '2026-07-15', '2026-08-15',
    '2026-09-15', '2026-10-15', '2026-11-15', '2026-12-15',
  ];
  assert.equal(classifyPayoutFrequency12m(monthly, { asOfDate: asOf }), 'Monthly');

  // 4 steady quarterly payments
  const quarterly = ['2026-03-15', '2026-06-15', '2026-09-15', '2026-12-15'];
  assert.equal(classifyPayoutFrequency12m(quarterly, { asOfDate: asOf }), 'Quarterly');

  // Missing months (skipped May–July -> 90+ day hole in a monthly payer) -> Irregular
  const missingMonths = [
    '2026-01-15', '2026-02-15', '2026-03-15', '2026-04-15',
    '2026-08-15', '2026-09-15', '2026-10-15', '2026-11-15', '2026-12-15',
  ];
  assert.equal(classifyPayoutFrequency12m(missingMonths, { asOfDate: asOf }), 'Irregular');

  // Newly listed fund with fewer than 4 payments -> Insufficient History
  const newListing = ['2026-10-15', '2026-11-15', '2026-12-15'];
  assert.equal(
    classifyPayoutFrequency12m(newListing, { asOfDate: asOf, isNewListing: true }),
    'Insufficient History'
  );
});
