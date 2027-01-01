export const STRONG_MOMENTUM_Z_THRESHOLD = 1.0;
export const CLEAN_ENTRY_PASS_RATIO_THRESHOLD = 0.6;

export type QuickAnalyzeQuadrant =
  | 'STRONG_CLEAN'
  | 'STRONG_STRETCHED'
  | 'WEAK_CLEAN'
  | 'WEAK_STRETCHED'
  | 'NO_MOMENTUM_DATA';

export interface QuickAnalyzeSummaryResult {
  quadrant: QuickAnalyzeQuadrant;
  titleTr: string;
  titleEn: string;
  detailTr: string;
  detailEn: string;
  tone: 'positive' | 'caution' | 'neutral';
}

/**
 * Deterministic 2x2 descriptive matrix pairing relative momentum (Factor Z-score)
 * with entry rule-check quality. Strictly observational — never outputs buy/sell/hold advice.
 *
 * Cutoffs:
 * - Strong momentum: composite Z-score >= +1.0σ within its market (BIST or US)
 * - Clean entry conditions: passed / total >= 0.60
 */
export function classifyQuickAnalyzeSummary(params: {
  zScore: number | null | undefined;
  passedRules: number;
  totalRules: number;
  market: 'BIST' | 'US' | string;
}): QuickAnalyzeSummaryResult {
  const { zScore, passedRules, totalRules, market } = params;
  const marketLabelTr = market === 'BIST' ? 'BIST' : 'ABD';
  const marketLabelEn = market === 'BIST' ? 'BIST' : 'US';
  const ratio = totalRules > 0 ? passedRules / totalRules : 0;
  const cleanEntry = ratio >= CLEAN_ENTRY_PASS_RATIO_THRESHOLD;

  if (zScore === null || zScore === undefined || !Number.isFinite(zScore)) {
    return {
      quadrant: 'NO_MOMENTUM_DATA',
      titleTr: cleanEntry ? 'Kural Uyumu Yüksek · Z-Skor Yok' : 'Sınırlı Kural Uyumu · Z-Skor Yok',
      titleEn: cleanEntry ? 'Higher Rule Alignment · No Z-Score' : 'Limited Rule Alignment · No Z-Score',
      detailTr: `Kontroller ${passedRules}/${totalRules} geçti; piyasa içi momentum verisi eşik dışında.`,
      detailEn: `${passedRules}/${totalRules} checks met; relative momentum score unavailable.`,
      tone: 'neutral',
    };
  }

  const strongMomentum = zScore >= STRONG_MOMENTUM_Z_THRESHOLD;

  if (strongMomentum && cleanEntry) {
    return {
      quadrant: 'STRONG_CLEAN',
      titleTr: 'Güçlü Momentum · Düzenli Teknik Yapı',
      titleEn: 'Strong Momentum · Aligned Technicals',
      detailTr: `Diğer ${marketLabelTr} hisselerine göre momentum yüksek (Z ≥ +${STRONG_MOMENTUM_Z_THRESHOLD.toFixed(1)}σ) ve kuralların ${passedRules}/${totalRules}'i karşılanıyor.`,
      detailEn: `Momentum is elevated relative to other ${marketLabelEn} stocks (Z ≥ +${STRONG_MOMENTUM_Z_THRESHOLD.toFixed(1)}σ) with ${passedRules}/${totalRules} checks met.`,
      tone: 'positive',
    };
  }

  if (strongMomentum && !cleanEntry) {
    return {
      quadrant: 'STRONG_STRETCHED',
      titleTr: 'Güçlü Momentum · Uzamış Giriş Koşulları',
      titleEn: 'Strong Momentum · Extended Entry',
      detailTr: `Diğer ${marketLabelTr} hisselerine göre momentum yüksek (Z ≥ +${STRONG_MOMENTUM_Z_THRESHOLD.toFixed(1)}σ), ancak kuralların yalnızca ${passedRules}/${totalRules}'i karşılanıyor.`,
      detailEn: `Momentum is elevated relative to other ${marketLabelEn} stocks (Z ≥ +${STRONG_MOMENTUM_Z_THRESHOLD.toFixed(1)}σ), while only ${passedRules}/${totalRules} checks are met.`,
      tone: 'caution',
    };
  }

  if (!strongMomentum && cleanEntry) {
    return {
      quadrant: 'WEAK_CLEAN',
      titleTr: 'Ilımlı/Zayıf Momentum · Düzenli Teknik Yapı',
      titleEn: 'Subdued Momentum · Aligned Technicals',
      detailTr: `Diğer ${marketLabelTr} hisselerine göre momentum düşük (Z < +${STRONG_MOMENTUM_Z_THRESHOLD.toFixed(1)}σ), ancak kuralların ${passedRules}/${totalRules}'i karşılanıyor.`,
      detailEn: `Momentum is subdued relative to other ${marketLabelEn} stocks (Z < +${STRONG_MOMENTUM_Z_THRESHOLD.toFixed(1)}σ), though ${passedRules}/${totalRules} checks are met.`,
      tone: 'neutral',
    };
  }

  return {
    quadrant: 'WEAK_STRETCHED',
    titleTr: 'Zayıf Momentum · Sınırlı Kural Uyumu',
    titleEn: 'Subdued Momentum · Limited Alignment',
    detailTr: `Diğer ${marketLabelTr} hisselerine göre momentum düşük (Z < +${STRONG_MOMENTUM_Z_THRESHOLD.toFixed(1)}σ) ve kuralların yalnızca ${passedRules}/${totalRules}'i karşılanıyor.`,
    detailEn: `Momentum is subdued relative to other ${marketLabelEn} stocks (Z < +${STRONG_MOMENTUM_Z_THRESHOLD.toFixed(1)}σ) with only ${passedRules}/${totalRules} checks met.`,
    tone: 'caution',
  };
}
