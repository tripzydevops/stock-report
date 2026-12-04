/**
 * Core domain logic, presets, and validation helpers for Admin-Configurable Direct Crypto Billing.
 * Pure ESM so both Next.js routes and Node.js unit tests can import directly.
 */

export const PLAN_CATALOG = {
  PRO: {
    tier: 'PRO',
    label: 'Pro',
    monthlyUsd: 19,
    yearlyUsd: 190,
    features: [
      'Full Dividend Ops & Yield Strategy v1.1',
      'Expanded AI Copilot & Playbook runs',
      'Multi-market BIST, US & TEFAS analytics',
    ],
  },
  PRO_PLUS: {
    tier: 'PRO_PLUS',
    label: 'Pro+',
    monthlyUsd: 39,
    yearlyUsd: 390,
    features: [
      'Everything in Pro',
      'Highest AI Copilot & Multi-Agent quotas',
      'Priority report archives & live portfolio exports',
    ],
  },
};

export const VALID_NETWORK_TYPES = ['EVM', 'SOLANA', 'TRON', 'OTHER'];
export const VALID_VERIFICATION_MODES = ['AUTO_EVM_RPC', 'MANUAL_REVIEW'];
export const VALID_INVOICE_STATUSES = [
  'PENDING',
  'SUBMITTED',
  'VERIFIED',
  'MANUAL_REVIEW',
  'EXPIRED',
  'REJECTED',
];

export const CRYPTO_RAIL_PRESETS = [
  {
    key: 'polygon-usdc',
    label: 'Polygon USDC',
    network: 'POLYGON',
    network_type: 'EVM',
    chain_id: 137,
    coin: 'USDC',
    token_contract: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    token_decimals: 6,
    rpc_url: 'https://polygon-bor-rpc.publicnode.com',
    explorer_tx_url_template: 'https://polygonscan.com/tx/{tx}',
    min_confirmations: 5,
    verification_mode: 'AUTO_EVM_RPC',
    warning_note: 'Do not forget to select the "Polygon Network" and send native USDC.',
  },
  {
    key: 'polygon-usdt',
    label: 'Polygon USDT',
    network: 'POLYGON',
    network_type: 'EVM',
    chain_id: 137,
    coin: 'USDT',
    token_contract: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F',
    token_decimals: 6,
    rpc_url: 'https://polygon-bor-rpc.publicnode.com',
    explorer_tx_url_template: 'https://polygonscan.com/tx/{tx}',
    min_confirmations: 5,
    verification_mode: 'AUTO_EVM_RPC',
    warning_note: 'Do not forget to select the "Polygon Network" before sending USDT.',
  },
  {
    key: 'base-usdc',
    label: 'Base USDC',
    network: 'BASE',
    network_type: 'EVM',
    chain_id: 8453,
    coin: 'USDC',
    token_contract: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    token_decimals: 6,
    rpc_url: 'https://base-rpc.publicnode.com',
    explorer_tx_url_template: 'https://basescan.org/tx/{tx}',
    min_confirmations: 3,
    verification_mode: 'AUTO_EVM_RPC',
    warning_note: 'Select the "Base" network before transferring USDC.',
  },
  {
    key: 'arbitrum-usdc',
    label: 'Arbitrum USDC',
    network: 'ARBITRUM',
    network_type: 'EVM',
    chain_id: 42161,
    coin: 'USDC',
    token_contract: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    token_decimals: 6,
    rpc_url: 'https://arbitrum-one-rpc.publicnode.com',
    explorer_tx_url_template: 'https://arbiscan.io/tx/{tx}',
    min_confirmations: 3,
    verification_mode: 'AUTO_EVM_RPC',
    warning_note: 'Select the "Arbitrum One" network before transferring USDC.',
  },
  {
    key: 'arbitrum-usdt',
    label: 'Arbitrum USDT',
    network: 'ARBITRUM',
    network_type: 'EVM',
    chain_id: 42161,
    coin: 'USDT',
    token_contract: '0xFd086bC7CD5C481Dcc9C85ebE478A1C0b69FCbb9',
    token_decimals: 6,
    rpc_url: 'https://arbitrum-one-rpc.publicnode.com',
    explorer_tx_url_template: 'https://arbiscan.io/tx/{tx}',
    min_confirmations: 3,
    verification_mode: 'AUTO_EVM_RPC',
    warning_note: 'Select the "Arbitrum One" network before transferring USDT.',
  },
  {
    key: 'ethereum-usdc',
    label: 'Ethereum USDC',
    network: 'ETHEREUM',
    network_type: 'EVM',
    chain_id: 1,
    coin: 'USDC',
    token_contract: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    token_decimals: 6,
    rpc_url: 'https://ethereum-rpc.publicnode.com',
    explorer_tx_url_template: 'https://etherscan.io/tx/{tx}',
    min_confirmations: 2,
    verification_mode: 'AUTO_EVM_RPC',
    warning_note: 'Select Ethereum (ERC-20). Note: Ethereum gas fees are higher than L2s.',
  },
  {
    key: 'ethereum-usdt',
    label: 'Ethereum USDT',
    network: 'ETHEREUM',
    network_type: 'EVM',
    chain_id: 1,
    coin: 'USDT',
    token_contract: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    token_decimals: 6,
    rpc_url: 'https://ethereum-rpc.publicnode.com',
    explorer_tx_url_template: 'https://etherscan.io/tx/{tx}',
    min_confirmations: 2,
    verification_mode: 'AUTO_EVM_RPC',
    warning_note: 'Select Ethereum (ERC-20) before sending USDT.',
  },
  {
    key: 'bsc-usdt',
    label: 'BNB Chain (BEP20) USDT',
    network: 'BSC',
    network_type: 'EVM',
    chain_id: 56,
    coin: 'USDT',
    token_contract: '0x55d398326f99059fF775485246999027B3197955',
    token_decimals: 18,
    rpc_url: 'https://bsc-rpc.publicnode.com',
    explorer_tx_url_template: 'https://bscscan.com/tx/{tx}',
    min_confirmations: 5,
    verification_mode: 'AUTO_EVM_RPC',
    warning_note: 'Select "BNB Smart Chain (BEP20)" before sending USDT.',
  },
  {
    key: 'bsc-usdc',
    label: 'BNB Chain (BEP20) USDC',
    network: 'BSC',
    network_type: 'EVM',
    chain_id: 56,
    coin: 'USDC',
    token_contract: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
    token_decimals: 18,
    rpc_url: 'https://bsc-rpc.publicnode.com',
    explorer_tx_url_template: 'https://bscscan.com/tx/{tx}',
    min_confirmations: 5,
    verification_mode: 'AUTO_EVM_RPC',
    warning_note: 'Select "BNB Smart Chain (BEP20)" before sending USDC.',
  },
  {
    key: 'solana-usdc',
    label: 'Solana USDC (Manual Verification)',
    network: 'SOLANA',
    network_type: 'SOLANA',
    chain_id: null,
    coin: 'USDC',
    token_contract: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    token_decimals: 6,
    rpc_url: null,
    explorer_tx_url_template: 'https://solscan.io/tx/{tx}',
    min_confirmations: 1,
    verification_mode: 'MANUAL_REVIEW',
    warning_note: 'Select the "Solana (SPL)" network before sending USDC.',
  },
  {
    key: 'tron-usdt',
    label: 'Tron TRC20 USDT (Manual Verification)',
    network: 'TRON',
    network_type: 'TRON',
    chain_id: null,
    coin: 'USDT',
    token_contract: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
    token_decimals: 6,
    rpc_url: null,
    explorer_tx_url_template: 'https://tronscan.org/#/transaction/{tx}',
    min_confirmations: 1,
    verification_mode: 'MANUAL_REVIEW',
    warning_note: 'Select the "TRON (TRC20)" network before sending USDT.',
  },
];

const EVM_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;
const EVM_TX_REGEX = /^0x[a-fA-F0-9]{64}$/;
const SOLANA_BASE58_ADDRESS_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SOLANA_TX_REGEX = /^[1-9A-HJ-NP-Za-km-z]{64,96}$/;
const TRON_ADDRESS_REGEX = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const TRON_TX_REGEX = /^(0x)?[a-fA-F0-9]{64}$/;

export function validateWalletAddress(address, networkType = 'EVM') {
  const trimmed = String(address || '').trim();
  const type = String(networkType || 'EVM').trim().toUpperCase();
  if (!trimmed) {
    return { valid: false, error: 'Wallet address is required.' };
  }
  if (type === 'EVM') {
    if (!EVM_ADDRESS_REGEX.test(trimmed)) {
      return { valid: false, error: 'EVM wallet address must be a valid 0x40-hex address.' };
    }
    return { valid: true, normalized: trimmed };
  }
  if (type === 'SOLANA') {
    if (!SOLANA_BASE58_ADDRESS_REGEX.test(trimmed)) {
      return { valid: false, error: 'Solana wallet address must be a valid base58 public key (32-44 chars).' };
    }
    return { valid: true, normalized: trimmed };
  }
  if (type === 'TRON') {
    if (!TRON_ADDRESS_REGEX.test(trimmed)) {
      return { valid: false, error: 'Tron TRC20 wallet address must start with T and be 34 base58 characters.' };
    }
    return { valid: true, normalized: trimmed };
  }
  if (trimmed.length < 16 || /\s/.test(trimmed)) {
    return { valid: false, error: 'Wallet address must be at least 16 non-whitespace characters.' };
  }
  return { valid: true, normalized: trimmed };
}

export function validateTokenContract(contract, networkType = 'EVM') {
  if (contract === null || contract === undefined || String(contract).trim() === '') {
    return { valid: true, normalized: null };
  }
  const trimmed = String(contract).trim();
  const type = String(networkType || 'EVM').trim().toUpperCase();
  if (type === 'EVM') {
    if (!EVM_ADDRESS_REGEX.test(trimmed)) {
      return { valid: false, error: 'EVM token contract must be a valid 0x40-hex contract address (or blank for native coin).' };
    }
    return { valid: true, normalized: trimmed };
  }
  if (type === 'SOLANA' && !SOLANA_BASE58_ADDRESS_REGEX.test(trimmed)) {
    return { valid: false, error: 'Solana mint address must be valid base58.' };
  }
  if (type === 'TRON' && !TRON_ADDRESS_REGEX.test(trimmed)) {
    return { valid: false, error: 'Tron TRC20 contract address must start with T (34 chars).' };
  }
  return { valid: true, normalized: trimmed };
}

export function validateTxHash(txHash, networkType = 'EVM') {
  const trimmed = String(txHash || '').trim();
  const type = String(networkType || 'EVM').trim().toUpperCase();
  if (!trimmed) {
    return { valid: false, error: 'Transaction hash is required.' };
  }
  if (type === 'EVM') {
    if (!EVM_TX_REGEX.test(trimmed)) {
      return { valid: false, error: 'EVM transaction hash must be 0x followed by 64 hex characters.' };
    }
    return { valid: true, normalized: trimmed.toLowerCase() };
  }
  if (type === 'SOLANA') {
    if (!SOLANA_TX_REGEX.test(trimmed)) {
      return { valid: false, error: 'Solana transaction signature must be valid base58 (64-96 chars).' };
    }
    return { valid: true, normalized: trimmed };
  }
  if (type === 'TRON') {
    if (!TRON_TX_REGEX.test(trimmed)) {
      return { valid: false, error: 'Tron transaction hash must be 64 hex characters.' };
    }
    return { valid: true, normalized: trimmed.replace(/^0x/i, '').toLowerCase() };
  }
  if (trimmed.length < 16 || /\s/.test(trimmed)) {
    return { valid: false, error: 'Transaction reference must be at least 16 non-whitespace characters.' };
  }
  return { valid: true, normalized: trimmed };
}

/**
 * Validates and normalizes create/update payloads for public.crypto_payment_rails.
 * Supports partial patching when existingRail is supplied.
 */
export function normalizeRailInput(payload, existingRail = null) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'Request payload must be a JSON object.' };
  }

  const pick = (key, fallback) => (payload[key] !== undefined ? payload[key] : fallback);

  const networkType = String(pick('network_type', existingRail?.network_type ?? 'EVM'))
    .trim()
    .toUpperCase();
  if (!VALID_NETWORK_TYPES.includes(networkType)) {
    return { ok: false, error: `Invalid network_type "${networkType}".` };
  }

  const label = String(pick('label', existingRail?.label ?? '')).trim();
  if (!label) {
    return { ok: false, error: 'Rail label is required (e.g., "Polygon USDC").' };
  }

  const network = String(pick('network', existingRail?.network ?? '')).trim().toUpperCase();
  if (!network) {
    return { ok: false, error: 'Network name is required (e.g., POLYGON, BASE, SOLANA).' };
  }

  const coin = String(pick('coin', existingRail?.coin ?? '')).trim().toUpperCase();
  if (!coin) {
    return { ok: false, error: 'Coin symbol is required (e.g., USDC, USDT).' };
  }

  const rawAddress = pick('wallet_address', existingRail?.wallet_address ?? '');
  const addrCheck = validateWalletAddress(rawAddress, networkType);
  if (!addrCheck.valid) {
    return { ok: false, error: addrCheck.error };
  }

  const rawContract = pick('token_contract', existingRail?.token_contract ?? null);
  const contractCheck = validateTokenContract(rawContract, networkType);
  if (!contractCheck.valid) {
    return { ok: false, error: contractCheck.error };
  }

  const rawDecimals = pick('token_decimals', existingRail?.token_decimals ?? 6);
  const tokenDecimals = Number(rawDecimals);
  if (!Number.isInteger(tokenDecimals) || tokenDecimals < 0 || tokenDecimals > 18) {
    return { ok: false, error: 'token_decimals must be an integer between 0 and 18.' };
  }

  const rawConfirmations = pick('min_confirmations', existingRail?.min_confirmations ?? 5);
  const minConfirmations = Number(rawConfirmations);
  if (!Number.isInteger(minConfirmations) || minConfirmations < 1 || minConfirmations > 200) {
    return { ok: false, error: 'min_confirmations must be an integer between 1 and 200.' };
  }

  const rawVerificationMode = pick(
    'verification_mode',
    existingRail?.verification_mode ?? (networkType === 'EVM' ? 'AUTO_EVM_RPC' : 'MANUAL_REVIEW')
  );
  const verificationMode = String(rawVerificationMode).trim().toUpperCase();
  if (!VALID_VERIFICATION_MODES.includes(verificationMode)) {
    return { ok: false, error: `Invalid verification_mode "${verificationMode}".` };
  }
  if (verificationMode === 'AUTO_EVM_RPC' && networkType !== 'EVM') {
    return {
      ok: false,
      error: 'AUTO_EVM_RPC verification is only supported for EVM networks; select MANUAL_REVIEW for non-EVM chains.',
    };
  }

  const rawChainId = pick('chain_id', existingRail?.chain_id ?? null);
  let chainId = null;
  if (rawChainId !== null && rawChainId !== undefined && String(rawChainId).trim() !== '') {
    chainId = Number(rawChainId);
    if (!Number.isInteger(chainId) || chainId <= 0) {
      return { ok: false, error: 'chain_id must be a positive integer when provided.' };
    }
  }

  const rawRpcUrl = pick('rpc_url', existingRail?.rpc_url ?? null);
  const rpcUrl = rawRpcUrl && String(rawRpcUrl).trim() ? String(rawRpcUrl).trim() : null;
  if (verificationMode === 'AUTO_EVM_RPC' && !rpcUrl) {
    return { ok: false, error: 'rpc_url is required when verification_mode is AUTO_EVM_RPC.' };
  }
  if (rpcUrl && !/^https?:\/\//i.test(rpcUrl)) {
    return { ok: false, error: 'rpc_url must start with http:// or https://.' };
  }

  const rawExplorer = pick('explorer_tx_url_template', existingRail?.explorer_tx_url_template ?? null);
  const explorerTemplate =
    rawExplorer && String(rawExplorer).trim() ? String(rawExplorer).trim() : null;

  const rawWarning = pick('warning_note', existingRail?.warning_note ?? null);
  const warningNote = rawWarning && String(rawWarning).trim() ? String(rawWarning).trim().slice(0, 300) : null;

  const isActive =
    payload.is_active !== undefined ? Boolean(payload.is_active) : existingRail?.is_active ?? true;
  const isDefault =
    payload.is_default !== undefined ? Boolean(payload.is_default) : existingRail?.is_default ?? false;

  return {
    ok: true,
    value: {
      label: label.slice(0, 100),
      network: network.slice(0, 40),
      network_type: networkType,
      chain_id: chainId,
      coin: coin.slice(0, 20),
      wallet_address: addrCheck.normalized,
      token_contract: contractCheck.normalized,
      token_decimals: tokenDecimals,
      rpc_url: rpcUrl,
      explorer_tx_url_template: explorerTemplate,
      min_confirmations: minConfirmations,
      verification_mode: verificationMode,
      warning_note: warningNote,
      is_active: isActive,
      is_default: isDefault,
    },
  };
}

/**
 * Adds a 4-decimal micro-suffix (0.0001 .. 0.0999) so each invoice has a distinct expected amount.
 */
export function generateUniqueInvoiceAmount(baseAmountUsd, seedNumber = null) {
  const base = Number(baseAmountUsd);
  if (!Number.isFinite(base) || base <= 0) {
    throw new Error('baseAmountUsd must be a positive number.');
  }
  const rawOffset =
    typeof seedNumber === 'number' && Number.isFinite(seedNumber)
      ? Math.max(1, Math.min(999, Math.abs(Math.round(seedNumber))))
      : 1 + Math.floor(Math.random() * 999);
  const amount = base + rawOffset / 10000;
  return Number(amount.toFixed(4));
}

export function formatExplorerTxUrl(template, txHash) {
  if (!template || !txHash) return null;
  const hash = String(txHash).trim();
  if (template.includes('{tx}')) {
    return template.replace('{tx}', encodeURIComponent(hash));
  }
  return `${template.replace(/\/$/, '')}/${encodeURIComponent(hash)}`;
}

export function computeExtendedExpiry(currentExpiresAt, durationDays, now = new Date()) {
  const days = Number(durationDays) || 30;
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const currentMs = currentExpiresAt ? new Date(currentExpiresAt).getTime() : 0;
  const anchorMs = Number.isFinite(currentMs) && currentMs > nowMs ? currentMs : nowMs;
  return new Date(anchorMs + days * 24 * 60 * 60 * 1000).toISOString();
}

export function getPlanDetails(planTier, billingCycle) {
  const tier = String(planTier || '').trim().toUpperCase();
  const cycle = String(billingCycle || '').trim().toUpperCase();
  const plan = PLAN_CATALOG[tier];
  if (!plan) return null;
  if (cycle === 'MONTHLY') {
    return { planTier: tier, billingCycle: cycle, baseAmountUsd: plan.monthlyUsd, durationDays: 30 };
  }
  if (cycle === 'YEARLY') {
    return { planTier: tier, billingCycle: cycle, baseAmountUsd: plan.yearlyUsd, durationDays: 365 };
  }
  return null;
}

export function sanitizeRailForPublic(rail) {
  if (!rail || typeof rail !== 'object') return null;
  return {
    id: rail.id,
    label: rail.label,
    network: rail.network,
    network_type: rail.network_type,
    chain_id: rail.chain_id,
    coin: rail.coin,
    wallet_address: rail.wallet_address,
    token_contract: rail.token_contract,
    token_decimals: rail.token_decimals,
    explorer_tx_url_template: rail.explorer_tx_url_template,
    min_confirmations: rail.min_confirmations,
    verification_mode: rail.verification_mode,
    warning_note: rail.warning_note,
    is_active: Boolean(rail.is_active),
    is_default: Boolean(rail.is_default),
  };
}
