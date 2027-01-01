import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyQuickAnalyzeSummary,
  STRONG_MOMENTUM_Z_THRESHOLD,
  CLEAN_ENTRY_PASS_RATIO_THRESHOLD,
} from '../quickAnalyzeSummary.ts';

test('classifyQuickAnalyzeSummary covers all 4 quadrants and boundary cutoffs', () => {
  assert.equal(STRONG_MOMENTUM_Z_THRESHOLD, 1.0);
  assert.equal(CLEAN_ENTRY_PASS_RATIO_THRESHOLD, 0.6);

  const q1 = classifyQuickAnalyzeSummary({ zScore: 1.0, passedRules: 3, totalRules: 5, market: 'BIST' });
  assert.equal(q1.quadrant, 'STRONG_CLEAN');
  assert.match(q1.detailEn, /relative to other BIST stocks/i);

  const q2 = classifyQuickAnalyzeSummary({ zScore: 1.97, passedRules: 1, totalRules: 4, market: 'BIST' });
  assert.equal(q2.quadrant, 'STRONG_STRETCHED');
  assert.match(q2.titleTr, /Uzamış/);

  const q3 = classifyQuickAnalyzeSummary({ zScore: 0.99, passedRules: 3, totalRules: 4, market: 'US' });
  assert.equal(q3.quadrant, 'WEAK_CLEAN');
  assert.match(q3.detailEn, /relative to other US stocks/i);

  const q4 = classifyQuickAnalyzeSummary({ zScore: -0.5, passedRules: 1, totalRules: 4, market: 'US' });
  assert.equal(q4.quadrant, 'WEAK_STRETCHED');
});

test('classifyQuickAnalyzeSummary handles missing Z-score and avoids advisory words', () => {
  const missing = classifyQuickAnalyzeSummary({ zScore: null, passedRules: 2, totalRules: 4, market: 'BIST' });
  assert.equal(missing.quadrant, 'NO_MOMENTUM_DATA');

  const all = [
    classifyQuickAnalyzeSummary({ zScore: 1.5, passedRules: 4, totalRules: 4, market: 'US' }),
    classifyQuickAnalyzeSummary({ zScore: 1.5, passedRules: 1, totalRules: 4, market: 'BIST' }),
    classifyQuickAnalyzeSummary({ zScore: 0.2, passedRules: 3, totalRules: 4, market: 'US' }),
    classifyQuickAnalyzeSummary({ zScore: -1.0, passedRules: 0, totalRules: 4, market: 'BIST' }),
  ];
  for (const r of all) {
    assert.doesNotMatch(r.titleEn + ' ' + r.detailEn, /\b(buy|sell|hold|wait for a pullback|trail your stop)\b/i);
    assert.doesNotMatch(r.titleTr + ' ' + r.detailTr, /\b(alın|satın|bekle|tut)\b/i);
  }
});
