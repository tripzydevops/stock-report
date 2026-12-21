import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inferDividendFrequency,
  resolveDividendFrequency,
} from '../dividendFrequency.ts';

test('classifies clean monthly, quarterly, and semi-annual series', () => {
  assert.deepEqual(
    inferDividendFrequency(['2026-06-30', '2026-07-31', '2026-08-31', '2026-09-30', '2026-10-30', '2026-11-30']),
    { frequency: 'Monthly', freqDiv: 12 }
  );
  assert.deepEqual(
    inferDividendFrequency(['2026-03-15', '2026-06-15', '2026-09-15', '2026-12-15']),
    { frequency: 'Quarterly', freqDiv: 4 }
  );
  assert.deepEqual(
    inferDividendFrequency(['2024-04-03', '2024-09-27', '2025-03-28', '2025-09-30']),
    { frequency: 'Semi-Annual', freqDiv: 2 }
  );
});

test('returns null on sparse payouts (< 3 ex-dates) and preserves stored frequency on sync', () => {
  assert.equal(inferDividendFrequency(['2026-11-30']), null);
  assert.equal(inferDividendFrequency(['2026-05-01', '2026-11-30']), null);

  // When inference returns null, existing stored frequency survives unchanged
  assert.deepEqual(resolveDividendFrequency(null, 'Monthly', false), {
    frequency: 'Monthly',
    freqDiv: 12,
    provisional: false,
  });

  // Brand-new asset with no stored frequency gets a provisional default
  assert.deepEqual(resolveDividendFrequency(null, null, true), {
    frequency: 'Annual',
    freqDiv: 1,
    provisional: true,
  });
  assert.deepEqual(resolveDividendFrequency(null, null, false), {
    frequency: 'Quarterly',
    freqDiv: 4,
    provisional: true,
  });
});

test('handles monthly series with a special dividend or one missing month', () => {
  assert.deepEqual(
    inferDividendFrequency(['2026-07-31', '2026-08-31', '2026-09-04', '2026-09-30', '2026-10-30', '2026-11-30']),
    { frequency: 'Monthly', freqDiv: 12 }
  );
  assert.deepEqual(
    inferDividendFrequency(['2026-06-30', '2026-07-31', '2026-09-30', '2026-10-30', '2026-11-30']),
    { frequency: 'Monthly', freqDiv: 12 }
  );
});
