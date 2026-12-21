import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDividendYieldBands } from '../dividendYieldBandsMath.ts';

function makeWeeklyDates(startYear, count) {
  const out = [];
  const start = Date.parse(`${startYear}-01-05T00:00:00Z`);
  for (let i = 0; i < count; i++) {
    const d = new Date(start + i * 7 * 86_400_000);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

test('computes trailing 12M dividend yield bands with zero look-ahead for quarterly payer', () => {
  const dates = makeWeeklyDates(2023, 120); // ~2.3 years
  // Price starts at 100 and drifts to 80 (yield rises from 4% -> 5%)
  const bars = dates.map((date, idx) => ({
    date,
    close: 100 - (idx / 120) * 20,
  }));
  // $1.00 quarterly dividend -> $4.00 TTM once 4 quarters are in
  const dividends = [
    { ex_date: '2022-03-15', amount: 1.0, currency: 'USD' },
    { ex_date: '2022-06-15', amount: 1.0, currency: 'USD' },
    { ex_date: '2022-09-15', amount: 1.0, currency: 'USD' },
    { ex_date: '2022-12-15', amount: 1.0, currency: 'USD' },
    { ex_date: '2023-03-15', amount: 1.0, currency: 'USD' },
    { ex_date: '2023-06-15', amount: 1.0, currency: 'USD' },
    { ex_date: '2023-09-15', amount: 1.0, currency: 'USD' },
    { ex_date: '2023-12-15', amount: 1.0, currency: 'USD' },
    { ex_date: '2024-03-15', amount: 1.0, currency: 'USD' },
    { ex_date: '2024-06-15', amount: 1.0, currency: 'USD' },
    { ex_date: '2024-09-15', amount: 1.0, currency: 'USD' },
    { ex_date: '2024-12-15', amount: 1.0, currency: 'USD' },
    { ex_date: '2025-03-15', amount: 1.0, currency: 'USD' },
    // Future dividend after last bar must NOT be included
    { ex_date: '2027-01-15', amount: 50.0, currency: 'USD' },
  ];

  const res = buildDividendYieldBands(bars, dividends, { currency: 'USD', sampleEvery: 1 });
  assert.equal(res.available, true);
  assert.equal(res.usedNetFallback, false);
  assert.ok(res.p50 > 4.2 && res.p50 < 4.7, `expected median ~4.4%, got ${res.p50}`);
  assert.ok(res.current > 4.9 && res.current < 5.1, `expected current ~5.0%, got ${res.current}`);
  assert.equal(res.percentileRank, 100);
});

test('marks zero-yield spans for skipped-year BIST payer and excludes them from percentiles', () => {
  const dates = makeWeeklyDates(2022, 160); // ~3 years
  const bars = dates.map((date) => ({ date, close: 100 }));
  // Pays in 2022, skips 2023 completely, pays again in 2024
  const dividends = [
    { ex_date: '2022-03-10', amount: 5.0, currency: 'TRY' },
    { ex_date: '2024-06-10', amount: 0, gross_amount: null, net_amount: 8.0, currency: 'TRY' },
  ];

  const res = buildDividendYieldBands(bars, dividends, { currency: 'TRY', isBist: true, sampleEvery: 1 });
  assert.equal(res.available, true);
  assert.equal(res.isBist, true);
  assert.equal(res.usedNetFallback, true);
  assert.ok(res.zeroYieldSpans > 50, `expected >50 zero-yield weeks, got ${res.zeroYieldSpans}`);
  // Median must come only from non-zero spans (5% and 8%), never dragged down to 0%
  assert.ok(res.p50 >= 5.0 && res.p50 <= 8.0, `expected median in [5, 8], got ${res.p50}`);
});

test('filters out mismatched currency dividends and handles non-dividend stocks cleanly', () => {
  const dates = makeWeeklyDates(2024, 30);
  const bars = dates.map((date) => ({ date, close: 50 }));

  const mismatch = buildDividendYieldBands(
    bars,
    [{ ex_date: '2024-02-01', amount: 2.0, currency: 'USD' }],
    { currency: 'TRY', sampleEvery: 1 }
  );
  assert.equal(mismatch.available, false);
  assert.equal(mismatch.reason, 'no_dividends');

  const none = buildDividendYieldBands(bars, [], { currency: 'USD' });
  assert.equal(none.available, false);
  assert.equal(none.reason, 'no_dividends');
});
