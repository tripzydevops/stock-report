import test from 'node:test';
import assert from 'node:assert/strict';
import { inferDividendFrequency } from '../dividendFrequency.ts';

test('classifies clean monthly, quarterly, and semi-annual series', () => {
  const monthly = inferDividendFrequency(
    ['2026-06-30', '2026-07-31', '2026-08-31', '2026-09-30', '2026-10-30', '2026-11-30'],
    false
  );
  assert.deepEqual(monthly, { frequency: 'Monthly', freqDiv: 12 });

  const quarterly = inferDividendFrequency(
    ['2026-03-15', '2026-06-15', '2026-09-15', '2026-12-15'],
    false
  );
  assert.deepEqual(quarterly, { frequency: 'Quarterly', freqDiv: 4 });

  const semiAnnual = inferDividendFrequency(
    ['2024-04-03', '2024-09-27', '2025-03-28', '2025-09-30'],
    true
  );
  assert.deepEqual(semiAnnual, { frequency: 'Semi-Annual', freqDiv: 2 });
});

test('falls back safely on single or sparse payouts without guessing Annual', () => {
  assert.deepEqual(inferDividendFrequency(['2026-11-30'], false), { frequency: 'Quarterly', freqDiv: 4 });
  assert.deepEqual(inferDividendFrequency(['2026-11-30'], true), { frequency: 'Semi-Annual', freqDiv: 2 });
  assert.deepEqual(inferDividendFrequency(['2026-05-01', '2026-11-30'], false), { frequency: 'Quarterly', freqDiv: 4 });
});

test('handles monthly series with a special dividend or one missing month', () => {
  // Special dividend 4 days after regular payout
  const withSpecial = inferDividendFrequency(
    ['2026-07-31', '2026-08-31', '2026-09-04', '2026-09-30', '2026-10-30', '2026-11-30'],
    false
  );
  assert.deepEqual(withSpecial, { frequency: 'Monthly', freqDiv: 12 });

  // One missing month (August skipped -> 61-day gap among 30-day gaps)
  const withMissingMonth = inferDividendFrequency(
    ['2026-06-30', '2026-07-31', '2026-09-30', '2026-10-30', '2026-11-30'],
    false
  );
  assert.deepEqual(withMissingMonth, { frequency: 'Monthly', freqDiv: 12 });
});
