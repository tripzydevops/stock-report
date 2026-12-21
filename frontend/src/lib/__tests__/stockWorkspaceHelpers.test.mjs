import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveCanonicalStockSymbol,
  buildStockDetailHref,
  scoreToLetterGrade,
  countActiveScreenerFilters,
} from '../stockWorkspaceHelpers.ts';

describe('stockWorkspaceHelpers', () => {
  describe('resolveCanonicalStockSymbol', () => {
    it('preserves US tickers and share-class dots/dashes', () => {
      assert.equal(resolveCanonicalStockSymbol('KO'), 'KO');
      assert.equal(resolveCanonicalStockSymbol(' brk.b ', 'US'), 'BRK.B');
      assert.equal(resolveCanonicalStockSymbol('BF-B', 'US'), 'BF-B');
    });

    it('ensures .IS suffix for BIST tickers without duplicating it', () => {
      assert.equal(resolveCanonicalStockSymbol('ASELS', 'BIST'), 'ASELS.IS');
      assert.equal(resolveCanonicalStockSymbol('THYAO.IS', 'BIST'), 'THYAO.IS');
      assert.equal(resolveCanonicalStockSymbol('thyao.is'), 'THYAO.IS');
    });
  });

  describe('buildStockDetailHref', () => {
    it('builds URL-encoded /stock/[symbol]?from= links', () => {
      assert.equal(buildStockDetailHref('KO', 'screener', 'US'), '/stock/KO?from=screener');
      assert.equal(buildStockDetailHref('ASELS', 'portfolio', 'BIST'), '/stock/ASELS.IS?from=portfolio');
      assert.equal(buildStockDetailHref('BRK.B'), '/stock/BRK.B?from=screener');
    });
  });

  describe('scoreToLetterGrade', () => {
    it('maps score boundaries to letter grades and handles null/NaN safely', () => {
      assert.deepEqual(scoreToLetterGrade(90), { grade: 'A+', tone: 'emerald' });
      assert.deepEqual(scoreToLetterGrade(85), { grade: 'A+', tone: 'emerald' });
      assert.deepEqual(scoreToLetterGrade(75), { grade: 'A', tone: 'emerald' });
      assert.deepEqual(scoreToLetterGrade(68), { grade: 'B+', tone: 'sky' });
      assert.deepEqual(scoreToLetterGrade(60), { grade: 'B', tone: 'sky' });
      assert.deepEqual(scoreToLetterGrade(52), { grade: 'C+', tone: 'amber' });
      assert.deepEqual(scoreToLetterGrade(45), { grade: 'C', tone: 'amber' });
      assert.deepEqual(scoreToLetterGrade(35), { grade: 'D', tone: 'rose' });
      assert.deepEqual(scoreToLetterGrade(20), { grade: 'F', tone: 'rose' });
      assert.deepEqual(scoreToLetterGrade(null), { grade: '—', tone: 'slate' });
      assert.deepEqual(scoreToLetterGrade(undefined), { grade: '—', tone: 'slate' });
      assert.deepEqual(scoreToLetterGrade(NaN), { grade: '—', tone: 'slate' });
    });
  });

  describe('countActiveScreenerFilters', () => {
    it('counts non-default preset, search text, and non-empty range filters', () => {
      assert.equal(countActiveScreenerFilters(null), 0);
      assert.equal(
        countActiveScreenerFilters({
          preset: 'none',
          search: '   ',
          filters: { peMin: '', peMax: '', sector: '' },
        }),
        0
      );
      assert.equal(
        countActiveScreenerFilters({
          preset: 'high_growth',
          search: 'ko',
          filters: { peMin: '10', peMax: '', divYieldMin: '2', sector: 'Consumer Staples' },
        }),
        5
      );
    });
  });
});
