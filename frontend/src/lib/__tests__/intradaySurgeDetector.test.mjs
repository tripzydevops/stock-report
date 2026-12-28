import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLargeIntradayMoves,
  findFirstCrossingSlot,
  roundTo30MinSlotIso,
  isQuoteFromCurrentSession,
} from '../intradaySurgeDetector.ts';

test('detectLargeIntradayMoves flags BIST >= 4.5% and US >= 5.0%, prioritizes holdings, and dedupes', () => {
  const alerts = detectLargeIntradayMoves([
    { symbol: 'TKFEN.IS', market: 'BIST', prevClose: 168.2, livePrice: 182.1, volume: 2371182, avgVolume20d: 2400000, isHolding: true, asOfDate: '2026-12-24' },
    // Duplicate same symbol/date/direction should be ignored
    { symbol: 'TKFEN.IS', market: 'BIST', prevClose: 168.2, livePrice: 182.1, isHolding: true, asOfDate: '2026-12-24' },
    // Non-holding with bigger move should rank AFTER holding
    { symbol: 'SASA.IS', market: 'BIST', prevClose: 10.0, livePrice: 10.95, isHolding: false, asOfDate: '2026-12-24' },
    // Below BIST 4.5% threshold -> ignored
    { symbol: 'THYAO.IS', market: 'BIST', prevClose: 330.0, livePrice: 340.0, isHolding: false, asOfDate: '2026-12-24' },
    // US down -5.5% -> flagged
    { symbol: 'TSLA', market: 'US', prevClose: 200.0, livePrice: 189.0, isHolding: false, asOfDate: '2026-12-24' },
    // Null prices -> safely ignored
    { symbol: 'BAD', market: 'US', prevClose: null, livePrice: 100.0, isHolding: true, asOfDate: '2026-12-24' },
  ]);

  assert.equal(alerts.length, 3);
  assert.equal(alerts[0].symbol, 'TKFEN.IS');
  assert.equal(alerts[0].isHolding, true);
  assert.equal(alerts[0].direction, 'UP');
  assert.equal(alerts[0].changePct, 8.26);
  assert.equal(alerts[0].volRatio, 0.99);

  assert.equal(alerts[1].symbol, 'SASA.IS');
  assert.equal(alerts[2].symbol, 'TSLA');
  assert.equal(alerts[2].direction, 'DOWN');
  assert.equal(alerts[2].changePct, -5.5);
});

test('findFirstCrossingSlot returns earliest >= 4.5% slot even if stock later retreats', () => {
  const snapshots = [
    { slot_ts: '2026-12-25T07:30:00.000Z', fetched_at: '2026-12-25T07:37:02.000Z', change_pct: 1.2 },
    { slot_ts: '2026-12-25T08:30:00.000Z', fetched_at: '2026-12-25T08:37:04.000Z', change_pct: 4.85 }, // First crossing
    { slot_ts: '2026-12-25T09:00:00.000Z', fetched_at: '2026-12-25T09:07:01.000Z', change_pct: 6.1 },
    { slot_ts: '2026-12-25T10:30:00.000Z', fetched_at: '2026-12-25T10:37:03.000Z', change_pct: 2.1 }, // Retreated below threshold
  ];

  const first = findFirstCrossingSlot(snapshots, 4.5);
  assert.ok(first);
  assert.equal(first.firstObservedAt, '2026-12-25T08:37:04.000Z');
  assert.equal(first.direction, 'UP');
  assert.equal(first.changePct, 4.85);

  // Never crossed -> null
  assert.equal(
    findFirstCrossingSlot([{ slot_ts: '2026-12-25T08:30:00.000Z', change_pct: 3.9 }], 4.5),
    null
  );

  // roundTo30MinSlotIso rounds :37 down to :30 for idempotent upserts
  assert.equal(
    roundTo30MinSlotIso(new Date('2026-12-25T08:37:12.400Z')),
    '2026-12-25T08:30:00.000Z'
  );

  // Stale Friday close (2026-12-25) arriving at 10:07 Monday (2026-12-28) -> rejected
  assert.equal(isQuoteFromCurrentSession('2026-12-25', '2026-12-28'), false);
  assert.equal(isQuoteFromCurrentSession(null, '2026-12-28'), false);
  // Fresh Monday quote -> accepted
  assert.equal(isQuoteFromCurrentSession('2026-12-28', '2026-12-28'), true);

  // Peak tracking & faded intraday mover (e.g. VESBE peaked +9.93% at 12:37, closed +2.05%)
  assert.equal(first.peakChangePct, 6.1);
  const fadedAlerts = detectLargeIntradayMoves([
    { symbol: 'VESBE.IS', market: 'BIST', prevClose: 10.0, livePrice: 10.205, peakChangePct: 9.93, firstObservedAt: '2026-12-28T09:37:05Z', isHolding: false, asOfDate: '2026-12-28' },
    { symbol: 'ASTOR.IS', market: 'BIST', prevClose: 100.0, livePrice: 109.95, peakChangePct: 9.95, firstObservedAt: '2026-12-28T09:37:05Z', isHolding: false, asOfDate: '2026-12-28' },
  ]);
  assert.equal(fadedAlerts.length, 2);
  assert.equal(fadedAlerts[0].symbol, 'ASTOR.IS');
  assert.equal(fadedAlerts[0].isFaded, false);
  assert.equal(fadedAlerts[1].symbol, 'VESBE.IS');
  assert.equal(fadedAlerts[1].isFaded, true);
  assert.equal(fadedAlerts[1].peakChangePct, 9.93);
});
