import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sortTradeSignals,
  buildCachedSignalsEnvelope,
  parseFreshCachedSignals,
} from '../signalSorting.ts';

test('sortTradeSignals orders deterministically by date DESC, confidence DESC, symbol ASC without mutating input', () => {
  const input = [
    { symbol: 'THYAO', date: '2026-12-24', confidence: '54.30', strategy: 'Trend Pullback' },
    { symbol: 'ALARK', date: '2026-12-24', confidence: 54.3, strategy: 'Trend Pullback' },
    { symbol: 'CCOLA', date: '2026-12-25', confidence: 54.3, strategy: 'Trend Pullback' },
    { symbol: 'VRSK', date: '2026-12-24', confidence: 60, strategy: 'Volatility Squeeze' },
    { symbol: 'AKBNK', date: '2026-12-24', confidence: 54.3, strategy: 'Trend Pullback' },
  ];

  const snapshot = input.map((s) => s.symbol);
  const sorted = sortTradeSignals(input);

  // Input array must not be mutated
  assert.deepEqual(
    input.map((s) => s.symbol),
    snapshot
  );

  // Expected: 2026-12-25 CCOLA first, then 2026-12-24 VRSK (60), then equal-54.3 sorted A-Z: AKBNK, ALARK, THYAO
  assert.deepEqual(
    sorted.map((s) => s.symbol),
    ['CCOLA', 'VRSK', 'AKBNK', 'ALARK', 'THYAO']
  );
});

test('parseFreshCachedSignals rejects legacy arrays, previous-day caches, and expired caches', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  const sample = [{ symbol: 'TAVHL', date: '2026-12-25', confidence: 60 }];

  // Legacy raw array (missing timestamp/date) -> stale
  assert.equal(parseFreshCachedSignals(JSON.stringify(sample), now), null);

  // Previous local calendar day cache -> stale even if < 2 hours old
  const prevDay = new Date(2026, 11, 24, 23, 30, 0);
  const prevEnv = buildCachedSignalsEnvelope(sample, prevDay);
  assert.equal(
    parseFreshCachedSignals(JSON.stringify(prevEnv), new Date(2026, 11, 25, 0, 30, 0)),
    null
  );

  // Same day but > 2 hours old -> stale
  const oldSameDay = new Date('2026-12-25T09:00:00Z');
  const oldEnv = buildCachedSignalsEnvelope(sample, oldSameDay);
  assert.equal(parseFreshCachedSignals(JSON.stringify(oldEnv), now), null);

  // Same day and < 2 hours old -> fresh
  const freshDt = new Date('2026-12-25T11:30:00Z');
  const freshEnv = buildCachedSignalsEnvelope(sample, freshDt);
  const parsed = parseFreshCachedSignals(JSON.stringify(freshEnv), now);
  assert.ok(parsed);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].symbol, 'TAVHL');
});
