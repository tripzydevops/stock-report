import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BROKER_CONFIG,
  addBusinessDaysIso,
  computeCreditedDate,
} from '../brokerSettlement.ts';

test('Midas default is 0-day lag (same-day credit)', () => {
  assert.equal(DEFAULT_BROKER_CONFIG.broker, 'MIDAS');
  assert.equal(DEFAULT_BROKER_CONFIG.settlementLagDays, 0);
  assert.equal(computeCreditedDate('2026-09-30', '2026-09-28', 0), '2026-09-30');
});

test('month-end payment lands in different months for lag 0 (Midas) vs lag 2', () => {
  // 2026-09-30 is Wednesday
  const midasDate = computeCreditedDate('2026-09-30', '2026-09-28', 0);
  const lag2Date = computeCreditedDate('2026-09-30', '2026-09-28', 2);
  assert.equal(midasDate, '2026-09-30');
  assert.equal(lag2Date, '2026-10-02');
  assert.notEqual(midasDate.slice(0, 7), lag2Date.slice(0, 7));
});

test('settlement lag skips weekends cleanly', () => {
  // 2026-10-02 is Friday -> +1 biz day = Mon 2026-10-05, +2 biz days = Tue 2026-10-06
  assert.equal(addBusinessDaysIso('2026-10-02', 1), '2026-10-05');
  assert.equal(addBusinessDaysIso('2026-10-02', 2), '2026-10-06');
});

test('falls back to exDate when paymentDate is null', () => {
  assert.equal(computeCreditedDate(null, '2026-05-12', 0, 'TRY'), '2026-05-12');
  assert.equal(computeCreditedDate(null, '2026-05-12', 2, 'TRY'), '2026-05-14');
});

test('scopes BIST broker lag to TRY payouts only (USD payouts stay unchanged)', () => {
  assert.equal(computeCreditedDate('2026-09-30', '2026-09-15', 2, 'USD'), '2026-09-30');
  assert.equal(computeCreditedDate('2026-09-30', '2026-09-15', 2, 'TRY'), '2026-10-02');
});
