/**
 * Server-side validation helpers for SELL order availability and 409 Conflict mapping.
 * Pure ES module so Node unit tests and Next.js route handlers share the exact rules.
 */

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeSymbol(symbol) {
  return String(symbol || '').replace(/\.IS$/i, '').trim().toUpperCase();
}

/**
 * Validates that an authenticated user owns the target open position (explicit positionId),
 * requestedShares is strictly positive, and confirmedShares - active Pending SELL orders
 * covers the request without double-counting an idempotent retry using the same idempotencyKey.
 */
export async function validateSellPositionAvailability({
  authSupabase,
  userId,
  positionId,
  cleanSym,
  requestedShares,
  idempotencyKey = null,
  isHistoricalImport = false,
}) {
  if (isHistoricalImport === true) {
    return { ok: true, bypassedForHistoricalImport: true };
  }

  const trimmedId = typeof positionId === 'string' ? positionId.trim() : '';
  if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
    return {
      ok: false,
      status: 400,
      body: {
        error: 'Explicit valid positionId UUID is required for SELL orders.',
        code: 'MISSING_POSITION_ID',
      },
    };
  }

  const reqQty = Number(requestedShares);
  if (!Number.isFinite(reqQty) || reqQty <= 0) {
    return {
      ok: false,
      status: 400,
      body: {
        error: 'Requested sell quantity must be a strictly positive number.',
        code: 'INVALID_QUANTITY',
      },
    };
  }

  const { data: ownedPos, error: posErr } = await authSupabase
    .from('portfolio_positions')
    .select('id, user_id, quantity, is_open, asset_id')
    .eq('id', trimmedId)
    .eq('user_id', userId)
    .eq('is_open', true)
    .maybeSingle();

  if (posErr) {
    return {
      ok: false,
      status: 500,
      body: {
        error: `Failed to verify position ownership: ${posErr.message}`,
      },
    };
  }

  if (!ownedPos) {
    return {
      ok: false,
      status: 404,
      body: {
        error: 'Position not found or does not belong to the authenticated user.',
        code: 'POSITION_NOT_FOUND',
        positionId: trimmedId,
      },
    };
  }

  const normalizedSym = normalizeSymbol(cleanSym);
  const symbolCandidates = normalizedSym ? [normalizedSym, `${normalizedSym}.IS`] : [];
  let activePendingOrders = [];

  if (symbolCandidates.length > 0 && typeof authSupabase.from === 'function') {
    const ordersQuery = authSupabase
      .from('portfolio_orders')
      .select('id, quantity, order_ref, symbol, side, status')
      .eq('user_id', userId)
      .eq('side', 'SELL')
      .eq('status', 'Pending')
      .in('symbol', symbolCandidates);

    const { data: pendingRows, error: pendingErr } = await ordersQuery;
    if (pendingErr) {
      return {
        ok: false,
        status: 500,
        body: {
          error: `Failed to verify pending sell reservations: ${pendingErr.message}`,
        },
      };
    }
    if (Array.isArray(pendingRows)) {
      activePendingOrders = pendingRows;
    }
  }

  const trimmedKey = idempotencyKey ? String(idempotencyKey).trim() : '';
  const pendingSellQuantity = activePendingOrders
    .filter((o) => {
      if (trimmedKey && o?.order_ref && String(o.order_ref).trim() === trimmedKey) {
        return false;
      }
      return true;
    })
    .reduce((sum, o) => {
      const qty = Number(o?.quantity);
      return Number.isFinite(qty) && qty > 0 ? sum + qty : sum;
    }, 0);

  const confirmedQuantity = Number(ownedPos.quantity) || 0;
  const availableQuantity = Math.max(0, Number((confirmedQuantity - pendingSellQuantity).toFixed(8)));

  if (reqQty > availableQuantity + 1e-9) {
    return {
      ok: false,
      status: 409,
      body: {
        error: `Requested sell quantity (${reqQty}) exceeds available shares (${availableQuantity}) for position ${trimmedId}.`,
        code: 'OVERSELL_CONFLICT',
        positionId: trimmedId,
        confirmedQuantity,
        pendingSellQuantity: Number(pendingSellQuantity.toFixed(8)),
        availableQuantity,
        requestedQuantity: reqQty,
      },
    };
  }

  return {
    ok: true,
    position: ownedPos,
    confirmedQuantity,
    pendingSellQuantity: Number(pendingSellQuantity.toFixed(8)),
    availableQuantity,
  };
}

/**
 * Maps PostgreSQL execute_portfolio_holding_and_order SELL oversell errors
 * (e.g., concurrent requests passing pre-flight before row lock) to HTTP 409 Conflict.
 */
export function mapSellRpcConflictError({
  rpcErrorMessage,
  positionId,
  requestedShares,
  currentAvailableQuantity,
}) {
  const msg = String(rpcErrorMessage || '');
  if (!msg) return null;

  const isInsufficientQty = msg.includes('Insufficient quantity');
  const isNoOpenPosition = msg.includes('No open position found');
  if (!isInsufficientQty && !isNoOpenPosition) {
    return null;
  }

  let availableQuantity = currentAvailableQuantity;
  if (availableQuantity === undefined || availableQuantity === null || !Number.isFinite(Number(availableQuantity))) {
    const match = msg.match(/holding:\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (match) {
      availableQuantity = Number(match[1]);
    } else if (isNoOpenPosition) {
      availableQuantity = 0;
    } else {
      availableQuantity = 0;
    }
  }

  return {
    status: 409,
    body: {
      error: msg,
      code: 'OVERSELL_CONFLICT',
      positionId: positionId || null,
      availableQuantity: Math.max(0, Number(availableQuantity) || 0),
      requestedQuantity: Number(requestedShares),
    },
  };
}
