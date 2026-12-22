import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bistWithholdingRateForDate,
  buildDividendYieldBands,
} from '../dividendYieldBandsMath.ts';

function makeWeeklyDates(startYear, count) {
  const out = [];
  const start = Date.parse(`${startYear}-01-05T00:00:00Z`);
  for (let i = 0; i < count; i++) {
    const d = new Date(start + i * 7 * 86_400_000);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

test('computes trailing 12M dividend yield bands with 365-day warmup and zero look-ahead', () => {
  const dates = makeWeeklyDates(2022, 160); // ~3.1 years
  // Price starts at 100 and drifts to 80 (yield rises from 4% -> 5%)
  const bars = dates.map((date, idx) => ({
    date,
    close: 100 - (idx / 160) * 20,
  }));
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
  assert.equal(res.currentIsNetBased, false);
  // Warmup: first charted point must be >= firstDiv + 365 days (2023-03-15)
  assert.ok(res.windowStart >= '2023-03-15', `expected windowStart >= 2023-03-15, got ${res.windowStart}`);
  assert.ok(res.p50 > 4.2 && res.p50 < 4.8, `expected median ~4.5%, got ${res.p50}`);
  assert.ok(res.current > 4.9 && res.current < 5.1, `expected current ~5.0%, got ${res.current}`);
  assert.equal(res.percentileRank, 100);
  assert.ok(res.paymentCount >= 11);
});

test('grosses up BIST net-only payouts with statutory withholding (15% post-Dec 2024, 10% pre-Dec 2024)', () => {
  const dates = makeWeeklyDates(2022, 200); // ~3.8 years
  const bars = dates.map((date) => ({ date, close: 100 }));
  // Gross 5.0 in 2022-2024, then net 4.25 in 2025 (= 5.0 gross at 15% WHT)
  const dividends = [
    { ex_date: '2022-03-10', amount: 5.0, currency: 'TRY' },
    { ex_date: '2023-03-10', amount: 5.0, currency: 'TRY' },
    { ex_date: '2024-03-10', amount: 5.0, currency: 'TRY' },
    { ex_date: '2025-06-10', amount: 0, gross_amount: null, net_amount: 4.25, currency: 'TRY' },
  ];

  const res = buildDividendYieldBands(bars, dividends, { currency: 'TRY', isBist: true, sampleEvery: 1 });
  assert.equal(res.available, true);
  assert.equal(res.usedGrossedUpNet, true);
  assert.equal(res.usedNetFallback, false);
  assert.equal(res.currentIsNetBased, false);
  // Grossed-up 4.25 / 0.85 = 5.0% -> matches historical gross 5.0% and gets a valid percentileRank
  assert.ok(Math.abs(res.current - 5.0) < 1e-6, `expected 5.0%, got ${res.current}`);
  assert.equal(res.p50, 5.0);
  assert.equal(res.percentileRank, 100);
});

test('bistWithholdingRateForDate enforces exact 2021-12-22 and 2024-12-22 decree boundaries', () => {
  assert.equal(bistWithholdingRateForDate('2021-12-21'), 0.15);
  assert.equal(bistWithholdingRateForDate('2021-12-22'), 0.1);
  assert.equal(bistWithholdingRateForDate('2024-12-21'), 0.1);
  assert.equal(bistWithholdingRateForDate('2024-12-22'), 0.15);
});

test('excludes non-BIST net-fallback points from gross percentiles and omits percentileRank when latest is net-based', () => {
  const dates = makeWeeklyDates(2022, 200);
  const bars = dates.map((date) => ({ date, close: 100 }));
  const dividends = [
    { ex_date: '2022-03-10', amount: 5.0, currency: 'USD' },
    { ex_date: '2023-03-10', amount: 5.0, currency: 'USD' },
    { ex_date: '2024-03-10', amount: 5.0, currency: 'USD' },
    { ex_date: '2025-06-10', amount: 0, gross_amount: null, net_amount: 3.0, currency: 'USD' },
  ];

  const res = buildDividendYieldBands(bars, dividends, { currency: 'USD', isBist: false, sampleEvery: 1 });
  assert.equal(res.available, true);
  assert.equal(res.usedNetFallback, true);
  assert.equal(res.usedGrossedUpNet, false);
  assert.equal(res.currentIsNetBased, true);
  assert.equal(res.percentileRank, null);
  assert.equal(res.p50, 5.0);
});

test('marks zero-yield spans for skipped-year payer and excludes them from percentiles', () => {
  const dates = makeWeeklyDates(2022, 200);
  const bars = dates.map((date) => ({ date, close: 100 }));
  // Pays 2022 & 2023, skips 2024, pays 2025
  const dividends = [
    { ex_date: '2022-03-10', amount: 5.0, currency: 'TRY' },
    { ex_date: '2023-03-10', amount: 5.0, currency: 'TRY' },
    { ex_date: '2025-06-10', amount: 8.0, currency: 'TRY' },
  ];

  const res = buildDividendYieldBands(bars, dividends, { currency: 'TRY', isBist: true, sampleEvery: 1 });
  assert.equal(res.available, true);
  assert.ok(res.zeroYieldSpans > 50, `expected >50 zero-yield weeks, got ${res.zeroYieldSpans}`);
  assert.ok(res.p50 >= 5.0 && res.p50 <= 8.0);
});

test('enforces exact 365-day boundary and clips outliers above maxYieldPct (35%)', () => {
  // 2023-01-01 to 2025-01-01
  const bars = [
    { date: '2024-01-01', close: 100 }, // exactly 365d after 2023-01-01 -> rolled off
    ...makeWeeklyDates(2024, 30).map((d) => ({ date: d, close: 100 })),
    { date: '2024-08-15', close: 10 }, // 5 / 10 = 50% > 35% -> clipped
  ];
  const dividends = [
    { ex_date: '2023-01-01', amount: 5.0, currency: 'USD' },
    { ex_date: '2024-01-02', amount: 5.0, currency: 'USD' },
  ];

  const res = buildDividendYieldBands(bars, dividends, { currency: 'USD', sampleEvery: 1, maxYieldPct: 35 });
  assert.equal(res.available, true);
  // 2024-01-01 is exactly 365 days after 2023-01-01 -> strict `dm > windowStartMs` rolls it off
  const boundaryPt = res.points.find((p) => p.date === '2024-01-01');
  assert.equal(boundaryPt.yieldPct, null);
  assert.equal(res.clippedCount, 1);
  assert.equal(res.p90, 5.0);
});

test('filters out mismatched currency dividends and handles non-dividend stocks cleanly', () => {
  const dates = makeWeeklyDates(2024, 60);
  const bars = dates.map((date) => ({ date, close: 50 }));

  const mismatch = buildDividendYieldBands(
    bars,
    [{ ex_date: '2023-02-01', amount: 2.0, currency: 'USD' }],
    { currency: 'TRY', sampleEvery: 1 }
  );
  assert.equal(mismatch.available, false);
  assert.equal(mismatch.reason, 'no_dividends');

  const none = buildDividendYieldBands(bars, [], { currency: 'USD' });
  assert.equal(none.available, false);
  assert.equal(none.reason, 'no_dividends');
});

test('marks currentIsStale and omits percentileRank when latest TTM yield has lapsed to 0%', () => {
  // Bars from 2022 through late 2026; payouts in 2022-2025, skipped 2026 (lapsed > 365d)
  const dates = makeWeeklyDates(2022, 250);
  const bars = dates.map((date) => ({ date, close: 100 }));
  const dividends = [
    { ex_date: '2022-06-30', amount: 4.0, currency: 'TRY' },
    { ex_date: '2023-07-31', amount: 4.0, currency: 'TRY' },
    { ex_date: '2024-07-25', amount: 4.0, currency: 'TRY' },
    { ex_date: '2025-07-24', amount: 2.0, currency: 'TRY' },
  ];

  const res = buildDividendYieldBands(bars, dividends, { currency: 'TRY', isBist: true, sampleEvery: 1 });
  assert.equal(res.available, true);
  assert.equal(res.currentIsStale, true);
  assert.equal(res.percentileRank, null);
  assert.equal(res.current, 2.0);
});
