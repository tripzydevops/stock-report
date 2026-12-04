/**
 * API handlers for Admin Crypto Billing Management (/api/admin/billing/*)
 * and User Crypto Checkout (/api/billing/*).
 * Pure ESM so Next.js routes and Node unit tests share identical logic.
 */

import { resolveAdminActor, recordAdminAuditLog } from './adminAuth.mjs';
import { loadSystemSettingsSafe, loadPlansSafe } from './saasControls.mjs';
import {
  PLAN_CATALOG,
  CRYPTO_RAIL_PRESETS,
  normalizeRailInput,
  validateTxHash,
  generateUniqueInvoiceAmount,
  computeExtendedExpiry,
  getPlanDetails,
  sanitizeRailForPublic,
} from './cryptoBilling.mjs';
import { verifyEvmOnChainPayment } from './cryptoBillingVerifier.mjs';

async function activatePlanForInvoice({
  adminSupabase,
  invoice,
  txHash = null,
  paidAmount = null,
  senderAddress = null,
  confirmations = null,
  verificationDetails = null,
  verifiedBy = 'AUTO_EVM_RPC',
  adminNotes = null,
}) {
  const nowIso = new Date().toISOString();
  const billingAsset = `${invoice.coin}_${invoice.network}`.toUpperCase();

  const { data: existingProfile } = await adminSupabase
    .from('user_profiles')
    .select('user_id, plan_tier, plan_expires_at, role, account_status')
    .eq('user_id', invoice.user_id)
    .maybeSingle();

  const nextExpiry = computeExtendedExpiry(
    existingProfile?.plan_expires_at || null,
    invoice.duration_days || 30
  );

  let updatedProfile = null;
  if (existingProfile) {
    const { data: profData, error: profErr } = await adminSupabase
      .from('user_profiles')
      .update({
        plan_tier: invoice.plan_tier,
        billing_provider: 'direct_crypto',
        billing_asset: billingAsset,
        plan_expires_at: nextExpiry,
        updated_at: nowIso,
      })
      .eq('user_id', invoice.user_id)
      .select('user_id, email, plan_tier, billing_provider, billing_asset, plan_expires_at')
      .maybeSingle();
    if (profErr) {
      throw new Error(`Failed updating user profile plan: ${profErr.message}`);
    }
    updatedProfile = profData;
  } else {
    const { data: profData, error: profErr } = await adminSupabase
      .from('user_profiles')
      .insert([
        {
          user_id: invoice.user_id,
          email: invoice.user_email || null,
          role: 'USER',
          plan_tier: invoice.plan_tier,
          account_status: 'ACTIVE',
          billing_provider: 'direct_crypto',
          billing_asset: billingAsset,
          plan_expires_at: nextExpiry,
          created_at: nowIso,
          updated_at: nowIso,
        },
      ])
      .select('user_id, email, plan_tier, billing_provider, billing_asset, plan_expires_at')
      .maybeSingle();
    if (profErr) {
      throw new Error(`Failed creating user profile plan: ${profErr.message}`);
    }
    updatedProfile = profData;
  }

  const invoicePatch = {
    status: 'VERIFIED',
    tx_hash: txHash ?? invoice.tx_hash ?? null,
    paid_amount: paidAmount ?? invoice.paid_amount ?? invoice.expected_amount,
    sender_address: senderAddress ?? invoice.sender_address ?? null,
    confirmations: confirmations ?? invoice.confirmations ?? null,
    verification_details: verificationDetails ?? invoice.verification_details ?? null,
    admin_notes: adminNotes !== null ? adminNotes : invoice.admin_notes ?? null,
    verified_by: verifiedBy,
    verified_at: nowIso,
    updated_at: nowIso,
  };

  const { data: updatedInvoice, error: invErr } = await adminSupabase
    .from('crypto_payment_invoices')
    .update(invoicePatch)
    .eq('id', invoice.id)
    .select('*')
    .maybeSingle();

  if (invErr) {
    throw new Error(`Failed updating verified invoice: ${invErr.message}`);
  }

  return { updatedInvoice, updatedProfile };
}

/**
 * Admin endpoint: manage configurable receiving crypto rails (address, network, coin, token contract).
 */
export async function handleAdminBillingRailsRequest({
  method,
  authClient,
  adminSupabase,
  query = {},
  body = null,
} = {}) {
  const minRole = method === 'GET' ? 'SUPPORT' : 'SUPER_ADMIN';
  const actor = await resolveAdminActor({
    authClient,
    adminSupabase,
    minRole,
  });
  if (!actor.ok) {
    return { status: actor.status, body: { error: actor.error } };
  }

  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  if (method === 'GET') {
    const { data, error } = await adminSupabase
      .from('crypto_payment_rails')
      .select('*')
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: true });

    if (error) {
      return { status: 500, body: { error: error.message } };
    }

    return {
      status: 200,
      body: {
        rails: data || [],
        presets: CRYPTO_RAIL_PRESETS,
        plans: PLAN_CATALOG,
      },
    };
  }

  if (method === 'POST') {
    const normalized = normalizeRailInput(body);
    if (!normalized.ok) {
      return { status: 400, body: { error: normalized.error } };
    }

    const row = normalized.value;
    if (row.is_default) {
      await adminSupabase
        .from('crypto_payment_rails')
        .update({ is_default: false, updated_at: new Date().toISOString() })
        .eq('is_default', true);
    }

    const nowIso = new Date().toISOString();
    const { data: created, error } = await adminSupabase
      .from('crypto_payment_rails')
      .insert([{ ...row, created_at: nowIso, updated_at: nowIso }])
      .select('*')
      .maybeSingle();

    if (error) {
      return { status: 500, body: { error: error.message } };
    }

    await recordAdminAuditLog(adminSupabase, {
      actorUserId: actor.actorUserId,
      actorEmail: actor.actorEmail,
      actorRole: actor.actorRole,
      action: 'ADMIN_BILLING_RAIL_CREATE',
      targetType: 'crypto_payment_rails',
      targetId: created?.id || null,
      beforeState: null,
      afterState: created,
      reason: body?.reason || `Added ${row.coin} rail on ${row.network}`,
    });

    return { status: 201, body: { rail: created } };
  }

  if (method === 'PATCH') {
    const id = body?.id ? String(body.id).trim() : null;
    if (!id) {
      return { status: 400, body: { error: 'Rail id is required.' } };
    }

    const { data: existing, error: fetchErr } = await adminSupabase
      .from('crypto_payment_rails')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr) {
      return { status: 500, body: { error: fetchErr.message } };
    }
    if (!existing) {
      return { status: 404, body: { error: `Crypto payment rail ${id} not found.` } };
    }

    const normalized = normalizeRailInput(body, existing);
    if (!normalized.ok) {
      return { status: 400, body: { error: normalized.error } };
    }

    const row = normalized.value;
    const nowIso = new Date().toISOString();

    if (row.is_default) {
      await adminSupabase
        .from('crypto_payment_rails')
        .update({ is_default: false, updated_at: nowIso })
        .neq('id', id)
        .eq('is_default', true);
    }

    const { data: updated, error: updateErr } = await adminSupabase
      .from('crypto_payment_rails')
      .update({ ...row, updated_at: nowIso })
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (updateErr) {
      return { status: 500, body: { error: updateErr.message } };
    }

    await recordAdminAuditLog(adminSupabase, {
      actorUserId: actor.actorUserId,
      actorEmail: actor.actorEmail,
      actorRole: actor.actorRole,
      action: 'ADMIN_BILLING_RAIL_UPDATE',
      targetType: 'crypto_payment_rails',
      targetId: id,
      beforeState: {
        label: existing.label,
        network: existing.network,
        coin: existing.coin,
        wallet_address: existing.wallet_address,
        token_contract: existing.token_contract,
        verification_mode: existing.verification_mode,
        is_active: existing.is_active,
        is_default: existing.is_default,
      },
      afterState: {
        label: updated?.label,
        network: updated?.network,
        coin: updated?.coin,
        wallet_address: updated?.wallet_address,
        token_contract: updated?.token_contract,
        verification_mode: updated?.verification_mode,
        is_active: updated?.is_active,
        is_default: updated?.is_default,
      },
      reason: body?.reason || `Updated ${row.coin} (${row.network}) payout rail`,
    });

    return { status: 200, body: { rail: updated } };
  }

  if (method === 'DELETE') {
    const id = String(body?.id || query?.id || '').trim();
    if (!id) {
      return { status: 400, body: { error: 'Rail id is required for deletion.' } };
    }

    const { data: allRails, error: listErr } = await adminSupabase
      .from('crypto_payment_rails')
      .select('*')
      .order('created_at', { ascending: true });

    if (listErr) {
      return { status: 500, body: { error: listErr.message } };
    }

    const target = (allRails || []).find((r) => String(r.id) === id);
    if (!target) {
      return { status: 404, body: { error: `Crypto payment rail ${id} not found.` } };
    }

    const remaining = (allRails || []).filter((r) => String(r.id) !== id);
    if (remaining.length === 0 && body?.force !== true) {
      return {
        status: 400,
        body: { error: 'Cannot delete the last remaining payment rail. Edit it or add a new rail first.' },
      };
    }

    const { error: delErr } = await adminSupabase
      .from('crypto_payment_rails')
      .delete()
      .eq('id', id);

    if (delErr) {
      return { status: 500, body: { error: delErr.message } };
    }

    if (target.is_default && remaining.length > 0) {
      const nextDefault = remaining.find((r) => r.is_active) || remaining[0];
      if (nextDefault) {
        await adminSupabase
          .from('crypto_payment_rails')
          .update({ is_default: true, updated_at: new Date().toISOString() })
          .eq('id', nextDefault.id);
      }
    }

    await recordAdminAuditLog(adminSupabase, {
      actorUserId: actor.actorUserId,
      actorEmail: actor.actorEmail,
      actorRole: actor.actorRole,
      action: 'ADMIN_BILLING_RAIL_DELETE',
      targetType: 'crypto_payment_rails',
      targetId: id,
      beforeState: target,
      afterState: null,
      reason: body?.reason || `Deleted ${target.coin} (${target.network}) payout rail`,
    });

    return { status: 200, body: { deletedId: id } };
  }

  return { status: 405, body: { error: `Method ${method} not allowed.` } };
}

/**
 * Admin endpoint: list crypto invoices and manually approve/reject submitted payments.
 */
export async function handleAdminBillingInvoicesRequest({
  method,
  authClient,
  adminSupabase,
  query = {},
  body = null,
} = {}) {
  const minRole = method === 'GET' ? 'SUPPORT' : 'SUPER_ADMIN';
  const actor = await resolveAdminActor({
    authClient,
    adminSupabase,
    minRole,
  });
  if (!actor.ok) {
    return { status: actor.status, body: { error: actor.error } };
  }

  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  if (method === 'GET') {
    const statusFilter = String(query.status || '').trim().toUpperCase();
    const { data, error } = await adminSupabase
      .from('crypto_payment_invoices')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      return { status: 500, body: { error: error.message } };
    }

    const all = data || [];
    const summary = {
      totalCount: all.length,
      pendingCount: all.filter((i) => i.status === 'PENDING' || i.status === 'SUBMITTED').length,
      manualReviewCount: all.filter((i) => i.status === 'MANUAL_REVIEW').length,
      verifiedCount: all.filter((i) => i.status === 'VERIFIED').length,
      verifiedVolumeUsd: Number(
        all
          .filter((i) => i.status === 'VERIFIED')
          .reduce((sum, i) => sum + Number(i.base_amount_usd || 0), 0)
          .toFixed(2)
      ),
    };

    const items =
      statusFilter && statusFilter !== 'ALL'
        ? all.filter((i) => String(i.status || '').toUpperCase() === statusFilter)
        : all;

    return { status: 200, body: { items, summary } };
  }

  if (method === 'PATCH') {
    const id = body?.id ? String(body.id).trim() : null;
    const action = String(body?.action || '').trim().toUpperCase();
    const adminNotes = body?.admin_notes !== undefined ? String(body.admin_notes || '').trim() : '';

    if (!id) {
      return { status: 400, body: { error: 'Invoice id is required.' } };
    }
    if (action !== 'APPROVE' && action !== 'REJECT') {
      return { status: 400, body: { error: 'Action must be APPROVE or REJECT.' } };
    }

    const { data: invoice, error: fetchErr } = await adminSupabase
      .from('crypto_payment_invoices')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr) {
      return { status: 500, body: { error: fetchErr.message } };
    }
    if (!invoice) {
      return { status: 404, body: { error: `Invoice ${id} not found.` } };
    }
    if (invoice.status === 'VERIFIED') {
      return { status: 400, body: { error: 'Invoice is already verified.' } };
    }

    if (action === 'REJECT') {
      if (!adminNotes) {
        return { status: 400, body: { error: 'admin_notes is required when rejecting an invoice.' } };
      }

      const nowIso = new Date().toISOString();
      const { data: updated, error: updErr } = await adminSupabase
        .from('crypto_payment_invoices')
        .update({
          status: 'REJECTED',
          admin_notes: adminNotes,
          verified_by: actor.actorEmail,
          verified_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', id)
        .select('*')
        .maybeSingle();

      if (updErr) {
        return { status: 500, body: { error: updErr.message } };
      }

      await recordAdminAuditLog(adminSupabase, {
        actorUserId: actor.actorUserId,
        actorEmail: actor.actorEmail,
        actorRole: actor.actorRole,
        action: 'ADMIN_INVOICE_REJECT',
        targetType: 'crypto_payment_invoices',
        targetId: id,
        beforeState: { status: invoice.status, plan_tier: invoice.plan_tier },
        afterState: { status: 'REJECTED', admin_notes: adminNotes },
        reason: adminNotes,
      });

      return { status: 200, body: { invoice: updated } };
    }

    // APPROVE
    try {
      const { updatedInvoice, updatedProfile } = await activatePlanForInvoice({
        adminSupabase,
        invoice,
        verifiedBy: actor.actorEmail,
        adminNotes: adminNotes || `Approved manually by ${actor.actorEmail}`,
      });

      await recordAdminAuditLog(adminSupabase, {
        actorUserId: actor.actorUserId,
        actorEmail: actor.actorEmail,
        actorRole: actor.actorRole,
        action: 'ADMIN_INVOICE_APPROVE',
        targetType: 'crypto_payment_invoices',
        targetId: id,
        beforeState: { status: invoice.status, user_id: invoice.user_id },
        afterState: {
          status: 'VERIFIED',
          plan_tier: invoice.plan_tier,
          plan_expires_at: updatedProfile?.plan_expires_at || null,
        },
        reason: adminNotes || `Manual approval for ${invoice.plan_tier} (${invoice.coin} ${invoice.network})`,
      });

      return { status: 200, body: { invoice: updatedInvoice, profile: updatedProfile } };
    } catch (err) {
      return { status: 500, body: { error: err instanceof Error ? err.message : 'Approval failed.' } };
    }
  }

  return { status: 405, body: { error: `Method ${method} not allowed.` } };
}

/**
 * Public/Authenticated checkout config endpoint: returns active rails (sans rpc_url),
 * plan pricing, and caller's profile & recent invoices if signed in.
 */
export async function handlePublicBillingConfigRequest({ authClient, adminSupabase } = {}) {
  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  const [railsRes, settings, plansMap] = await Promise.all([
    adminSupabase
      .from('crypto_payment_rails')
      .select('*')
      .eq('is_active', true)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: true }),
    loadSystemSettingsSafe(adminSupabase),
    loadPlansSafe(adminSupabase),
  ]);

  if (railsRes.error) {
    return { status: 500, body: { error: railsRes.error.message } };
  }

  const rails = (railsRes.data || []).map(sanitizeRailForPublic);
  const dynamicPlans = {
    PRO: {
      ...PLAN_CATALOG.PRO,
      label: plansMap.PRO?.display_name || PLAN_CATALOG.PRO.label,
      monthlyUsd: Number(plansMap.PRO?.monthly_price_usd ?? PLAN_CATALOG.PRO.monthlyUsd),
      yearlyUsd: Number(plansMap.PRO?.yearly_price_usd ?? PLAN_CATALOG.PRO.yearlyUsd),
      features: Array.isArray(plansMap.PRO?.features) && plansMap.PRO.features.length > 0
        ? plansMap.PRO.features
        : PLAN_CATALOG.PRO.features,
    },
    PRO_PLUS: {
      ...PLAN_CATALOG.PRO_PLUS,
      label: plansMap.PRO_PLUS?.display_name || PLAN_CATALOG.PRO_PLUS.label,
      monthlyUsd: Number(plansMap.PRO_PLUS?.monthly_price_usd ?? PLAN_CATALOG.PRO_PLUS.monthlyUsd),
      yearlyUsd: Number(plansMap.PRO_PLUS?.yearly_price_usd ?? PLAN_CATALOG.PRO_PLUS.yearlyUsd),
      features: Array.isArray(plansMap.PRO_PLUS?.features) && plansMap.PRO_PLUS.features.length > 0
        ? plansMap.PRO_PLUS.features
        : PLAN_CATALOG.PRO_PLUS.features,
    },
  };

  let user = null;
  if (authClient?.auth && typeof authClient.auth.getUser === 'function') {
    try {
      const { data } = await authClient.auth.getUser();
      user = data?.user || null;
    } catch {
      user = null;
    }
  }

  let profile = null;
  let invoices = [];
  if (user?.id) {
    const [profRes, invRes] = await Promise.all([
      adminSupabase
        .from('user_profiles')
        .select('user_id, email, role, plan_tier, account_status, billing_provider, billing_asset, plan_expires_at')
        .eq('user_id', user.id)
        .maybeSingle(),
      adminSupabase
        .from('crypto_payment_invoices')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(15),
    ]);
    profile = profRes.data || null;
    invoices = invRes.data || [];
  }

  return {
    status: 200,
    body: {
      rails,
      plans: dynamicPlans,
      cryptoCheckoutEnabled: settings.crypto_checkout_enabled !== false,
      profile,
      invoices,
    },
  };
}

/**
 * Creates a PENDING checkout invoice snapshotting the selected active rail.
 */
export async function handleUserCreateInvoiceRequest({ authClient, adminSupabase, body = null } = {}) {
  if (!authClient?.auth || typeof authClient.auth.getUser !== 'function') {
    return { status: 401, body: { error: 'Authentication required.' } };
  }

  const { data: authData, error: authErr } = await authClient.auth.getUser();
  const user = authData?.user || null;
  if (authErr || !user) {
    return { status: 401, body: { error: 'Unauthorized: please sign in to create a billing invoice.' } };
  }

  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  const [settings, plansMap] = await Promise.all([
    loadSystemSettingsSafe(adminSupabase),
    loadPlansSafe(adminSupabase),
  ]);

  if (settings.crypto_checkout_enabled === false) {
    return {
      status: 503,
      body: {
        error: 'Crypto checkout is temporarily paused by administrator.',
        code: 'CHECKOUT_DISABLED',
      },
    };
  }

  const plan = getPlanDetails(body?.plan_tier, body?.billing_cycle || 'MONTHLY');
  if (!plan) {
    return { status: 400, body: { error: 'Invalid plan_tier or billing_cycle.' } };
  }
  const dbPlan = plansMap[plan.planTier];
  if (dbPlan) {
    plan.baseAmountUsd =
      plan.billingCycle === 'YEARLY'
        ? Number(dbPlan.yearly_price_usd ?? plan.baseAmountUsd)
        : Number(dbPlan.monthly_price_usd ?? plan.baseAmountUsd);
  }

  const { data: activeRails, error: railsErr } = await adminSupabase
    .from('crypto_payment_rails')
    .select('*')
    .eq('is_active', true)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: true });

  if (railsErr) {
    return { status: 500, body: { error: railsErr.message } };
  }

  const railsList = activeRails || [];
  if (railsList.length === 0) {
    return { status: 400, body: { error: 'No active crypto payment rails are currently configured by admin.' } };
  }

  const requestedRailId = body?.rail_id ? String(body.rail_id).trim() : null;
  const selectedRail = requestedRailId
    ? railsList.find((r) => String(r.id) === requestedRailId)
    : railsList.find((r) => r.is_default) || railsList[0];

  if (!selectedRail) {
    return { status: 400, body: { error: 'Selected crypto payment rail is inactive or does not exist.' } };
  }

  const expectedAmount = generateUniqueInvoiceAmount(plan.baseAmountUsd);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 60 * 60 * 1000).toISOString();

  const row = {
    user_id: user.id,
    user_email: user.email || null,
    rail_id: selectedRail.id,
    plan_tier: plan.planTier,
    billing_cycle: plan.billingCycle,
    duration_days: plan.durationDays,
    base_amount_usd: plan.baseAmountUsd,
    expected_amount: expectedAmount,
    coin: selectedRail.coin,
    network: selectedRail.network,
    network_type: selectedRail.network_type || 'EVM',
    chain_id: selectedRail.chain_id ?? null,
    wallet_address: selectedRail.wallet_address,
    token_contract: selectedRail.token_contract ?? null,
    token_decimals: selectedRail.token_decimals ?? 6,
    status: 'PENDING',
    expires_at: expiresAt,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  };

  const { data: invoice, error: insErr } = await adminSupabase
    .from('crypto_payment_invoices')
    .insert([row])
    .select('*')
    .maybeSingle();

  if (insErr) {
    return { status: 500, body: { error: insErr.message } };
  }

  return {
    status: 201,
    body: {
      invoice,
      rail: sanitizeRailForPublic(selectedRail),
    },
  };
}

/**
 * Verifies a user's submitted transaction hash against the invoice snapshot and rail config.
 */
export async function handleUserVerifyInvoiceRequest({
  authClient,
  adminSupabase,
  body = null,
  rpcFetch = undefined,
} = {}) {
  if (!authClient?.auth || typeof authClient.auth.getUser !== 'function') {
    return { status: 401, body: { error: 'Authentication required.' } };
  }

  const { data: authData, error: authErr } = await authClient.auth.getUser();
  const user = authData?.user || null;
  if (authErr || !user) {
    return { status: 401, body: { error: 'Unauthorized: please sign in to verify payment.' } };
  }

  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  const invoiceId = body?.invoice_id ? String(body.invoice_id).trim() : null;
  const rawTxHash = body?.tx_hash ? String(body.tx_hash).trim() : '';
  if (!invoiceId) {
    return { status: 400, body: { error: 'invoice_id is required.' } };
  }

  const { data: invoice, error: invErr } = await adminSupabase
    .from('crypto_payment_invoices')
    .select('*')
    .eq('id', invoiceId)
    .maybeSingle();

  if (invErr) {
    return { status: 500, body: { error: invErr.message } };
  }
  if (!invoice) {
    return { status: 404, body: { error: 'Invoice not found.' } };
  }
  if (String(invoice.user_id) !== String(user.id)) {
    return { status: 403, body: { error: 'Forbidden: invoice belongs to another account.' } };
  }

  if (invoice.status === 'VERIFIED') {
    const { data: profile } = await adminSupabase
      .from('user_profiles')
      .select('user_id, email, plan_tier, billing_provider, billing_asset, plan_expires_at')
      .eq('user_id', user.id)
      .maybeSingle();
    return { status: 200, body: { outcome: 'VERIFIED', invoice, profile } };
  }

  if (invoice.status === 'REJECTED' || invoice.status === 'EXPIRED') {
    return { status: 400, body: { error: `Invoice is ${invoice.status}; please generate a new invoice.` } };
  }

  const txCheck = validateTxHash(rawTxHash, invoice.network_type || 'EVM');
  if (!txCheck.valid) {
    return { status: 400, body: { error: txCheck.error } };
  }
  const normalizedTxHash = txCheck.normalized;

  // Replay protection: ensure tx_hash is not already bound to a different invoice
  const { data: duplicate } = await adminSupabase
    .from('crypto_payment_invoices')
    .select('id, status')
    .eq('tx_hash', normalizedTxHash)
    .neq('id', invoiceId)
    .maybeSingle();

  if (duplicate) {
    return {
      status: 409,
      body: { error: 'This transaction hash has already been submitted for another invoice.' },
    };
  }

  // Load current rail verification settings (falls back cleanly if rail was later deleted)
  let rail = null;
  if (invoice.rail_id) {
    const { data: railData } = await adminSupabase
      .from('crypto_payment_rails')
      .select('id, verification_mode, rpc_url, min_confirmations')
      .eq('id', invoice.rail_id)
      .maybeSingle();
    rail = railData || null;
  }

  const useAutoEvm =
    String(invoice.network_type || 'EVM').toUpperCase() === 'EVM' &&
    rail?.verification_mode === 'AUTO_EVM_RPC' &&
    Boolean(rail?.rpc_url);

  const nowIso = new Date().toISOString();

  if (!useAutoEvm) {
    const { data: updated, error: updErr } = await adminSupabase
      .from('crypto_payment_invoices')
      .update({
        tx_hash: normalizedTxHash,
        status: 'MANUAL_REVIEW',
        verification_details: {
          mode: 'MANUAL_REVIEW',
          submittedAt: nowIso,
          reason: 'Queued for admin review.',
        },
        updated_at: nowIso,
      })
      .eq('id', invoiceId)
      .select('*')
      .maybeSingle();

    if (updErr) {
      return { status: 500, body: { error: updErr.message } };
    }

    return {
      status: 202,
      body: {
        outcome: 'MANUAL_REVIEW',
        message: 'Transaction hash recorded and queued for admin confirmation.',
        invoice: updated,
      },
    };
  }

  const checkResult = await verifyEvmOnChainPayment({
    txHash: normalizedTxHash,
    walletAddress: invoice.wallet_address,
    tokenContract: invoice.token_contract,
    tokenDecimals: invoice.token_decimals,
    expectedAmount: invoice.expected_amount,
    minConfirmations: rail.min_confirmations ?? 5,
    rpcUrl: rail.rpc_url,
    rpcFetch,
  });

  if (checkResult.outcome === 'VERIFIED') {
    try {
      const { updatedInvoice, updatedProfile } = await activatePlanForInvoice({
        adminSupabase,
        invoice,
        txHash: normalizedTxHash,
        paidAmount: checkResult.paidAmount,
        senderAddress: checkResult.senderAddress,
        confirmations: checkResult.confirmations,
        verificationDetails: checkResult.details,
        verifiedBy: 'AUTO_EVM_RPC',
      });
      return {
        status: 200,
        body: {
          outcome: 'VERIFIED',
          message: `Payment verified on-chain! ${invoice.plan_tier} is now active.`,
          invoice: updatedInvoice,
          profile: updatedProfile,
        },
      };
    } catch (err) {
      return { status: 500, body: { error: err instanceof Error ? err.message : 'Activation failed.' } };
    }
  }

  if (checkResult.outcome === 'PENDING_CONFIRMATIONS') {
    const { data: updated } = await adminSupabase
      .from('crypto_payment_invoices')
      .update({
        tx_hash: normalizedTxHash,
        status: 'SUBMITTED',
        paid_amount: checkResult.paidAmount,
        sender_address: checkResult.senderAddress,
        confirmations: checkResult.confirmations,
        verification_details: checkResult.details,
        updated_at: nowIso,
      })
      .eq('id', invoiceId)
      .select('*')
      .maybeSingle();

    return {
      status: 202,
      body: {
        outcome: 'PENDING_CONFIRMATIONS',
        message: checkResult.details?.reason || 'Waiting for additional block confirmations. Click Verify again shortly.',
        invoice: updated,
      },
    };
  }

  if (checkResult.outcome === 'UNDERPAID' || checkResult.outcome === 'RPC_ERROR') {
    const { data: updated } = await adminSupabase
      .from('crypto_payment_invoices')
      .update({
        tx_hash: normalizedTxHash,
        status: 'MANUAL_REVIEW',
        paid_amount: checkResult.paidAmount,
        sender_address: checkResult.senderAddress,
        confirmations: checkResult.confirmations,
        verification_details: checkResult.details,
        updated_at: nowIso,
      })
      .eq('id', invoiceId)
      .select('*')
      .maybeSingle();

    return {
      status: 202,
      body: {
        outcome: checkResult.outcome,
        message:
          checkResult.outcome === 'UNDERPAID'
            ? `${checkResult.details?.reason} Saved for admin review.`
            : 'Transaction submitted and queued for manual verification due to temporary RPC issue.',
        invoice: updated,
      },
    };
  }

  // NOT_FOUND / REVERTED / NO_MATCHING_TRANSFER: allow user to retry without locking tx_hash
  return {
    status: 400,
    body: {
      outcome: checkResult.outcome,
      error: checkResult.details?.reason || 'Transaction could not be verified on-chain.',
    },
  };
}
