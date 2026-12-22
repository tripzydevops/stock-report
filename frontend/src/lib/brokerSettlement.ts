export type BrokerPresetId = 'MIDAS' | 'CUSTOM';

export interface BrokerSettlementConfig {
  broker: BrokerPresetId;
  settlementLagDays: number;
}

export const BROKER_STORAGE_KEY = 'marketpulse_broker_settlement_v1';

export const DEFAULT_BROKER_CONFIG: BrokerSettlementConfig = {
  broker: 'MIDAS',
  settlementLagDays: 0, // Midas credits dividends same day (T+0)
};

export function clampSettlementLagDays(days: number): number {
  if (!Number.isFinite(days)) return 0;
  return Math.max(0, Math.min(5, Math.round(days)));
}

/**
 * Adds `businessDays` (skipping Saturday & Sunday) to an ISO `YYYY-MM-DD` date string.
 */
export function addBusinessDaysIso(isoDate: string, businessDays: number): string {
  const m = String(isoDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate;
  const lag = clampSettlementLagDays(businessDays);
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(dt.getTime())) return isoDate;

  let added = 0;
  while (added < lag) {
    dt.setUTCDate(dt.getUTCDate() + 1);
    const dow = dt.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      added += 1;
    }
  }
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes the expected broker credit date from the company's declared `paymentDate`
 * (falling back to `exDate` only when `paymentDate` is absent) plus the user's broker lag.
 * Broker settlement lag is scoped to BIST (`TRY`) payouts; USD/US payouts always use lag 0.
 */
export function computeCreditedDate(
  paymentDate: string | null | undefined,
  exDate: string | null | undefined,
  settlementLagDays: number,
  currency: string = 'TRY'
): string | null {
  const base = paymentDate || exDate || null;
  if (!base) return null;
  const effectiveLag = String(currency || 'TRY').trim().toUpperCase() === 'TRY' ? settlementLagDays : 0;
  return addBusinessDaysIso(base, effectiveLag);
}
