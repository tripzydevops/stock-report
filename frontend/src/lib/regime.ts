export interface RegimeStatus {
  status: 'Bullish' | 'Neutral' | 'Bearish';
  close: number;
  trend: 'up' | 'down' | 'flat';
  changePct?: number;
  return5d?: number;
  drawdownFromPeakPct?: number;
  high52w?: number;
  descriptionTr?: string;
  descriptionEn?: string;
  isCorrection?: boolean;
  recommendedEquityPct?: number;
  recommendedCashPct?: number;
  strategyTiltTr?: string;
  strategyTiltEn?: string;
}
