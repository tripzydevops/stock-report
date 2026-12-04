/**
 * On-chain EVM JSON-RPC payment verifier (ERC-20 Transfer logs + native coin transfers).
 * Pure ESM with injectable `rpcFetch` so unit tests run offline deterministically.
 */

export const ERC20_TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

async function defaultJsonRpcCall(rpcUrl, method, params) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method,
        params,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`RPC HTTP ${res.status}`);
    }
    const json = await res.json();
    if (json?.error) {
      throw new Error(json.error.message || 'JSON-RPC error');
    }
    return json?.result ?? null;
  } finally {
    clearTimeout(timeout);
  }
}

function parseHexTopicAddress(topic) {
  const cleaned = String(topic || '').toLowerCase();
  if (!/^0x[a-f0-9]{64}$/.test(cleaned)) return null;
  return `0x${cleaned.slice(-40)}`;
}

/**
 * Converts a decimal number (e.g. 19.0342) and tokenDecimals (e.g. 6) into scaled BigInt units.
 */
export function decimalAmountToUnits(amount, decimals = 6) {
  const safeDecimals = Math.max(0, Math.min(18, Number(decimals) || 6));
  const normalized = Number(amount).toFixed(Math.min(6, safeDecimals));
  const [intPart, fracPart = ''] = normalized.split('.');
  const paddedFrac = fracPart.padEnd(safeDecimals, '0').slice(0, safeDecimals);
  return BigInt(`${intPart}${paddedFrac}`);
}

export function unitsToDecimalAmount(unitsBigInt, decimals = 6) {
  const safeDecimals = Math.max(0, Math.min(18, Number(decimals) || 6));
  const divisor = 10 ** Math.min(safeDecimals, 6);
  const scaleShift = safeDecimals > 6 ? 10n ** BigInt(safeDecimals - 6) : 1n;
  const scaled = unitsBigInt / scaleShift;
  return Number(scaled) / divisor;
}

/**
 * Verifies an EVM transaction hash via JSON-RPC against an invoice's snapshot parameters.
 */
export async function verifyEvmOnChainPayment({
  txHash,
  walletAddress,
  tokenContract = null,
  tokenDecimals = 6,
  expectedAmount,
  minConfirmations = 5,
  rpcUrl,
  rpcFetch = defaultJsonRpcCall,
}) {
  if (!rpcUrl) {
    return {
      outcome: 'RPC_ERROR',
      paidAmount: null,
      senderAddress: null,
      confirmations: 0,
      details: { reason: 'Missing RPC URL for EVM verification.' },
    };
  }

  let receipt;
  let latestBlockHex;
  try {
    [receipt, latestBlockHex] = await Promise.all([
      rpcFetch(rpcUrl, 'eth_getTransactionReceipt', [txHash]),
      rpcFetch(rpcUrl, 'eth_blockNumber', []),
    ]);
  } catch (err) {
    return {
      outcome: 'RPC_ERROR',
      paidAmount: null,
      senderAddress: null,
      confirmations: 0,
      details: {
        reason: err instanceof Error ? err.message : 'Failed contacting EVM JSON-RPC endpoint.',
      },
    };
  }

  if (!receipt) {
    return {
      outcome: 'NOT_FOUND',
      paidAmount: null,
      senderAddress: null,
      confirmations: 0,
      details: { reason: 'Transaction receipt not found yet on chain.' },
    };
  }

  if (receipt.status && String(receipt.status).toLowerCase() !== '0x1') {
    return {
      outcome: 'REVERTED',
      paidAmount: 0,
      senderAddress: receipt.from ? String(receipt.from).toLowerCase() : null,
      confirmations: 0,
      details: { reason: `Transaction failed on-chain (status: ${receipt.status}).` },
    };
  }

  const txBlock = receipt.blockNumber ? parseInt(receipt.blockNumber, 16) : 0;
  const latestBlock = latestBlockHex ? parseInt(latestBlockHex, 16) : txBlock;
  const confirmations = txBlock > 0 && latestBlock >= txBlock ? latestBlock - txBlock + 1 : 0;

  const targetWallet = String(walletAddress || '').trim().toLowerCase();
  const targetContract = tokenContract ? String(tokenContract).trim().toLowerCase() : null;
  const safeDecimals = Math.max(0, Math.min(18, Number(tokenDecimals) || 6));

  let matchedUnits = 0n;
  let senderAddress = receipt.from ? String(receipt.from).toLowerCase() : null;
  let matchedTransfers = 0;

  if (targetContract) {
    const logs = Array.isArray(receipt.logs) ? receipt.logs : [];
    for (const log of logs) {
      const logAddress = String(log?.address || '').toLowerCase();
      const topics = Array.isArray(log?.topics) ? log.topics : [];
      if (logAddress !== targetContract) continue;
      if (String(topics[0] || '').toLowerCase() !== ERC20_TRANSFER_TOPIC) continue;
      const fromAddr = parseHexTopicAddress(topics[1]);
      const toAddr = parseHexTopicAddress(topics[2]);
      if (toAddr !== targetWallet) continue;
      const rawData = String(log?.data || '0x0');
      let valueUnits = 0n;
      try {
        valueUnits = BigInt(rawData);
      } catch {
        continue;
      }
      matchedUnits += valueUnits;
      matchedTransfers += 1;
      if (fromAddr) {
        senderAddress = fromAddr;
      }
    }
  } else {
    // Native currency transfer (e.g., ETH / MATIC / BNB) when tokenContract is blank
    let txObj = null;
    try {
      txObj = await rpcFetch(rpcUrl, 'eth_getTransactionByHash', [txHash]);
    } catch (err) {
      return {
        outcome: 'RPC_ERROR',
        paidAmount: null,
        senderAddress,
        confirmations,
        details: {
          reason: err instanceof Error ? err.message : 'Failed loading transaction object for native transfer.',
        },
      };
    }
    if (txObj && String(txObj.to || '').toLowerCase() === targetWallet && txObj.value) {
      matchedUnits = BigInt(txObj.value);
      matchedTransfers = 1;
      if (txObj.from) senderAddress = String(txObj.from).toLowerCase();
    }
  }

  if (matchedTransfers === 0 || matchedUnits <= 0n) {
    return {
      outcome: 'NO_MATCHING_TRANSFER',
      paidAmount: 0,
      senderAddress,
      confirmations,
      details: {
        reason: targetContract
          ? `No Transfer event to ${targetWallet} found for contract ${targetContract}.`
          : `Transaction recipient did not match ${targetWallet}.`,
      },
    };
  }

  const paidAmount = Number(unitsToDecimalAmount(matchedUnits, safeDecimals).toFixed(6));
  const expectedUnits = decimalAmountToUnits(expectedAmount, safeDecimals);
  // Allow tiny 0.0001 rounding tolerance in token units
  const toleranceUnits = decimalAmountToUnits(0.0001, safeDecimals);
  const sufficientAmount = matchedUnits + toleranceUnits >= expectedUnits;

  if (!sufficientAmount) {
    return {
      outcome: 'UNDERPAID',
      paidAmount,
      senderAddress,
      confirmations,
      details: {
        expectedAmount: Number(expectedAmount),
        paidAmount,
        reason: `Received ${paidAmount}, which is below expected ${expectedAmount}.`,
      },
    };
  }

  const requiredConf = Math.max(1, Number(minConfirmations) || 5);
  if (confirmations < requiredConf) {
    return {
      outcome: 'PENDING_CONFIRMATIONS',
      paidAmount,
      senderAddress,
      confirmations,
      details: {
        confirmations,
        minConfirmations: requiredConf,
        reason: `Waiting for confirmations (${confirmations}/${requiredConf}).`,
      },
    };
  }

  return {
    outcome: 'VERIFIED',
    paidAmount,
    senderAddress,
    confirmations,
    details: {
      blockNumber: txBlock,
      confirmations,
      matchedTransfers,
      tokenContract: targetContract,
    },
  };
}
