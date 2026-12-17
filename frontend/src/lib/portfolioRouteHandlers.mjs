/**
 * Route handler implementations for portfolio transfers and position deletion.
 * Separated into pure ES module to facilitate fast unit and integration testing
 * under Node test runner without bundler dependency.
 */

import { getAuthenticatedSupabase } from './supabaseServer.ts';

const MAX_TRANSFER_AMOUNT = 1_000_000_000; // 1 Billion ceiling
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Handles cash transfers (DEPOSIT / WITHDRAWAL) with idempotency and solvency guards.
 */
export async function handlePortfolioTransfer(request, options = {}) {
  try {
    const authSupabase = options.authSupabase || getAuthenticatedSupabase(request);

    // 1. Session Auth Guard
    const { data: { user }, error: authError } = await authSupabase.auth.getUser();
    if (authError || !user) {
      return Response.json(
        { error: 'Authentication required. Please log in to manage cash transfers.' },
        { status: 401 }
      );
    }

    const idempotencyHeader = request.headers.get('Idempotency-Key') || request.headers.get('x-idempotency-key');
    const body = await request.json().catch(() => ({}));

    // 2. Strict Input Validation
    const rawType = String(body.transferType || body.type || '').trim().toUpperCase();
    if (!['DEPOSIT', 'WITHDRAWAL'].includes(rawType)) {
      return Response.json(
        { error: `Invalid transfer type '${rawType}'. Allowed types: DEPOSIT, WITHDRAWAL.` },
        { status: 400 }
      );
    }
    const resolvedType = rawType;

    const rawAmount = Number(body.amount);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > MAX_TRANSFER_AMOUNT) {
      return Response.json(
        { error: `Transfer amount must be a positive number up to ${MAX_TRANSFER_AMOUNT.toLocaleString()}.` },
        { status: 400 }
      );
    }

    const currency = String(body.currency || 'TRY').trim().toUpperCase();
    if (!['TRY', 'USD', 'EUR'].includes(currency)) {
      return Response.json(
        { error: `Invalid currency '${currency}'. Allowed currencies: TRY, USD, EUR.` },
        { status: 400 }
      );
    }

    const rawDate = body.transferDate ? String(body.transferDate).trim() : new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      return Response.json(
        { error: `Invalid transfer date format '${rawDate}'. Expected ISO YYYY-MM-DD format.` },
        { status: 400 }
      );
    }
    const parsedDate = new Date(`${rawDate}T00:00:00Z`);
    if (Number.isNaN(parsedDate.getTime())) {
      return Response.json(
        { error: `Invalid calendar date '${rawDate}'.` },
        { status: 400 }
      );
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    if (rawDate > todayIso) {
      return Response.json(
        { error: `Future transfer date '${rawDate}' is not allowed. Transfers must be today or earlier.` },
        { status: 400 }
      );
    }
    const transferDate = rawDate;

    const rawClientOrderId = body.client_order_id || idempotencyHeader || null;
    const clientOrderId = rawClientOrderId ? String(rawClientOrderId).trim() : null;
    if (clientOrderId && clientOrderId.length > 128) {
      return Response.json(
        { error: 'client_order_id exceeds maximum permitted length of 128 characters.' },
        { status: 400 }
      );
    }

    const rawFxRate = body.fxRate ?? body.fx_rate;
    const resolvedFxRate =
      rawFxRate !== undefined && rawFxRate !== null && rawFxRate !== '' && Number.isFinite(Number(rawFxRate)) && Number(rawFxRate) > 0
        ? Number(rawFxRate)
        : null;

    const rawNotes = typeof body.notes === 'string' ? body.notes.trim() : null;
    if (rawNotes && rawNotes.length > 500) {
      return Response.json(
        { error: 'notes exceeds maximum permitted length of 500 characters.' },
        { status: 400 }
      );
    }
    const notes = rawNotes;

    // 3. Atomic Execution via RPC (with direct insert fallback)
    const { data: rpcResult, error: rpcError } = await authSupabase.rpc('execute_portfolio_cash_transfer', {
      p_transfer_type: resolvedType,
      p_amount: rawAmount,
      p_currency: currency,
      p_transfer_date: transferDate,
      p_notes: notes,
      p_client_order_id: clientOrderId,
    });

    if (rpcError) {
      if (rpcError.message?.includes('INSUFFICIENT_CASH')) {
        const balMatch = rpcError.message.match(/Available balance\s*\(?([0-9]+(?:\.[0-9]+)?)\)?/i);
        const parsedAvailable = balMatch ? Number(balMatch[1]) : 0;
        return Response.json(
          {
            error: rpcError.message,
            code: 'INSUFFICIENT_CASH',
            currency,
            availableCash: Math.max(0, Number.isFinite(parsedAvailable) ? parsedAvailable : 0),
            requestedAmount: rawAmount,
          },
          { status: 409 }
        );
      }

      // If function is not yet created in remote DB, fallback to validated direct insert
      if (rpcError.message?.includes('function') && rpcError.message?.includes('does not exist')) {
        if (resolvedType === 'WITHDRAWAL') {
          const { data: allTransfers } = await authSupabase
            .from('portfolio_transfers')
            .select('amount, transfer_type, currency')
            .eq('user_id', user.id);
          const { data: allOrders } = await authSupabase
            .from('portfolio_orders')
            .select('total_amount, side, currency, status')
            .eq('user_id', user.id)
            .eq('status', 'Filled');

          let runningCash = 0;
          for (const t of allTransfers || []) {
            if (t.currency?.toUpperCase() === currency) {
              if (['DEPOSIT', 'DIVIDEND'].includes(t.transfer_type)) runningCash += Number(t.amount);
              else if (['WITHDRAWAL', 'TAX', 'FEE'].includes(t.transfer_type)) runningCash -= Number(t.amount);
            }
          }
          for (const o of allOrders || []) {
            if (o.currency?.toUpperCase() === currency) {
              if (o.side === 'SELL') runningCash += Number(o.total_amount);
              else if (o.side === 'BUY') runningCash -= Number(o.total_amount);
            }
          }

          if (rawAmount > runningCash) {
            return Response.json(
              {
                error: `INSUFFICIENT_CASH: Available balance (${Math.max(0, runningCash).toFixed(2)} ${currency}) is insufficient for withdrawal of ${rawAmount.toFixed(2)} ${currency}.`,
                code: 'INSUFFICIENT_CASH',
                currency,
                availableCash: Math.max(0, runningCash),
                requestedAmount: rawAmount,
              },
              { status: 409 }
            );
          }
        }

        const { data: insertedTransfer, error: insertError } = await authSupabase
          .from('portfolio_transfers')
          .insert([
            {
              user_id: user.id,
              transfer_type: resolvedType,
              amount: rawAmount,
              currency,
              transfer_date: transferDate,
              fx_rate: resolvedFxRate,
              notes,
              client_order_id: clientOrderId,
            },
          ])
          .select('*')
          .single();

        if (insertError) {
          const isUniqueViolation =
            insertError.code === '23505' ||
            insertError.message?.includes('duplicate key') ||
            insertError.message?.includes('idx_portfolio_transfers_user_client_order_id');

          if (isUniqueViolation && clientOrderId) {
            const { data: existingTransfer } = await authSupabase
              .from('portfolio_transfers')
              .select('*')
              .eq('user_id', user.id)
              .eq('client_order_id', clientOrderId)
              .maybeSingle();

            if (existingTransfer) {
              return Response.json(
                {
                  success: true,
                  deduplicated: true,
                  transfer: existingTransfer,
                  message: 'Duplicate cash transfer suppressed via database unique constraint.',
                },
                { status: 200 }
              );
            }
          }
          return Response.json(
            { error: `Failed to record cash transfer: ${insertError.message}` },
            { status: 500 }
          );
        }

        return Response.json(
          {
            success: true,
            transfer: insertedTransfer,
            transferType: resolvedType,
            amount: rawAmount,
            currency,
          },
          { status: 201 }
        );
      }

      return Response.json(
        { error: `Cash transfer transaction failed: ${rpcError.message}` },
        { status: 500 }
      );
    }

    if (rpcResult?.deduplicated === true) {
      return Response.json(
        {
          success: true,
          deduplicated: true,
          transfer: rpcResult.transfer,
          message: rpcResult.message || 'Duplicate cash transfer suppressed via database idempotency.',
        },
        { status: 200 }
      );
    }

    return Response.json(
      {
        success: true,
        transferId: rpcResult?.transfer_id,
        transferType: resolvedType,
        amount: rawAmount,
        currency,
      },
      { status: 201 }
    );
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    return Response.json({ error: errMsg || 'Internal Server Error' }, { status: 500 });
  }
}

/**
 * Handles position deletion scoped to user_id, preserving orders and transfers.
 */
export async function handleDeletePosition(request, options = {}) {
  try {
    const authSupabase = options.authSupabase || getAuthenticatedSupabase(request);
    const { data: { user }, error: authError } = await authSupabase.auth.getUser();
    if (authError || !user) {
      return Response.json(
        { error: 'Authentication required. Please log in to delete holdings.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const positionIdParam = searchParams.get('positionId') || searchParams.get('id');
    const body = await request.clone().json().catch(() => ({}));
    const rawPositionId = positionIdParam || body.positionId || body.id;

    if (!rawPositionId || typeof rawPositionId !== 'string') {
      return Response.json(
        { error: 'Explicit positionId parameter is required to delete a holding.' },
        { status: 400 }
      );
    }

    const trimmedId = rawPositionId.trim();
    if (!UUID_REGEX.test(trimmedId)) {
      return Response.json(
        { error: `Invalid positionId format '${trimmedId}'. Expected standard UUID format.` },
        { status: 400 }
      );
    }

    // 1. Fetch position scoped to user_id to verify existence & ownership
    const { data: existingPos, error: fetchErr } = await authSupabase
      .from('portfolio_positions')
      .select('id, user_id, asset_id, assets(symbol)')
      .eq('id', trimmedId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (fetchErr) {
      return Response.json(
        { error: `Failed to query position: ${fetchErr.message}` },
        { status: 500 }
      );
    }

    if (!existingPos) {
      return Response.json(
        { error: `Position '${trimmedId}' not found or belongs to another user.` },
        { status: 404 }
      );
    }

    // 1b. Block DELETE_POSITION when active Pending SELL orders exist for this position/symbol
    const rawPosSym = existingPos?.assets?.symbol || body?.symbol || searchParams.get('symbol') || '';
    let resolvedCleanSym = String(rawPosSym).replace(/\.IS$/i, '').trim().toUpperCase();
    if (!resolvedCleanSym && existingPos.asset_id) {
      const assetLookup = authSupabase
        .from('assets')
        .select('symbol')
        .eq('id', existingPos.asset_id);
      if (assetLookup && typeof assetLookup.maybeSingle === 'function') {
        const { data: assetRow } = await assetLookup.maybeSingle().catch(() => ({ data: null }));
        if (assetRow?.symbol) {
          resolvedCleanSym = String(assetRow.symbol).replace(/\.IS$/i, '').trim().toUpperCase();
        }
      }
    }

    if (resolvedCleanSym) {
      const ordersQuery = authSupabase
        .from('portfolio_orders')
        .select('id, quantity, symbol, side, status')
        .eq('user_id', user.id)
        .eq('side', 'SELL')
        .eq('status', 'Pending');

      if (ordersQuery && typeof ordersQuery.then === 'function') {
        const { data: pendingOrders, error: ordersErr } = await ordersQuery;
        if (ordersErr) {
          return Response.json(
            { error: `Failed to check pending sell orders: ${ordersErr.message}` },
            { status: 500 }
          );
        }
        const matchingPendingSells = (pendingOrders || []).filter((o) => {
          const orderSym = String(o?.symbol || '').replace(/\.IS$/i, '').trim().toUpperCase();
          return orderSym === resolvedCleanSym;
        });
        if (matchingPendingSells.length > 0) {
          const pendingSellShares = matchingPendingSells.reduce(
            (sum, o) => sum + (Number(o?.quantity) || 0),
            0
          );
          return Response.json(
            {
              error: `Cannot delete ${resolvedCleanSym}: ${matchingPendingSells.length} pending sell order(s) (${pendingSellShares} shares) must settle or be cancelled first.`,
              code: 'PENDING_SELLS_EXIST',
              positionId: trimmedId,
              pendingSellCount: matchingPendingSells.length,
              pendingSellShares,
            },
            { status: 409 }
          );
        }
      }
    }

    // 2. Delete strictly the target position; preserve orders and transfers as immutable audit records
    const { error: deleteErr } = await authSupabase
      .from('portfolio_positions')
      .delete()
      .eq('id', trimmedId)
      .eq('user_id', user.id);

    if (deleteErr) {
      return Response.json(
        { error: `Failed to delete position: ${deleteErr.message}` },
        { status: 500 }
      );
    }

    return Response.json(
      {
        success: true,
        deletedPositionId: trimmedId,
        message: 'Position removed successfully; order and cash transfer history preserved.',
      },
      { status: 200 }
    );
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    return Response.json({ error: errMsg || 'Internal Server Error' }, { status: 500 });
  }
}
