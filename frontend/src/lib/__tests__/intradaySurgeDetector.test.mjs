import test from 'node:test';
import assert from 'node:assert/strict';
import { detectLargeIntradayMoves } from '../intradaySurgeDetector.ts';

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
