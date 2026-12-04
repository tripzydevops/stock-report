import {
  PLAN_CATALOG,
  CRYPTO_RAIL_PRESETS,
  formatExplorerTxUrl,
} from './cryptoBilling.mjs';

export { PLAN_CATALOG, CRYPTO_RAIL_PRESETS, formatExplorerTxUrl };

export type NetworkType = 'EVM' | 'SOLANA' | 'TRON' | 'OTHER';
export type VerificationMode = 'AUTO_EVM_RPC' | 'MANUAL_REVIEW';
export type InvoiceStatus =
  | 'PENDING'
  | 'SUBMITTED'
  | 'VERIFIED'
  | 'MANUAL_REVIEW'
  | 'EXPIRED'
  | 'REJECTED';

export interface CryptoPaymentRail {
  id: string;
  label: string;
  network: string;
  network_type: NetworkType;
  chain_id: number | null;
  coin: string;
  wallet_address: string;
  token_contract: string | null;
  token_decimals: number;
  rpc_url?: string | null;
  explorer_tx_url_template: string | null;
  min_confirmations: number;
  verification_mode: VerificationMode;
  warning_note: string | null;
  is_active: boolean;
  is_default: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface CryptoPaymentInvoice {
  id: string;
  user_id: string;
  user_email: string | null;
  rail_id: string | null;
  plan_tier: 'PRO' | 'PRO_PLUS';
  billing_cycle: 'MONTHLY' | 'YEARLY';
  duration_days: number;
  base_amount_usd: number;
  expected_amount: number;
  coin: string;
  network: string;
  network_type: NetworkType;
  chain_id: number | null;
  wallet_address: string;
  token_contract: string | null;
  token_decimals: number;
  status: InvoiceStatus;
  tx_hash: string | null;
  sender_address: string | null;
  paid_amount: number | null;
  confirmations: number | null;
  verification_details: Record<string, unknown> | null;
  admin_notes: string | null;
  verified_by: string | null;
  verified_at: string | null;
  expires_at: string;
  created_at: string;
  updated_at?: string;
}
