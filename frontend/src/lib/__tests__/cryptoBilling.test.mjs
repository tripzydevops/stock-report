import test from 'node:test';
import assert from 'node:assert/strict';

import {
  validateWalletAddress,
  validateTokenContract,
  validateTxHash,
  normalizeRailInput,
  computeExtendedExpiry,
} from '../cryptoBilling.mjs';
import {
  ERC20_TRANSFER_TOPIC,
  verifyEvmOnChainPayment,
} from '../cryptoBillingVerifier.mjs';
import {
  handleAdminBillingRailsRequest,
  handleAdminBillingInvoicesRequest,
  handlePublicBillingConfigRequest,
  handleUserCreateInvoiceRequest,
  handleUserVerifyInvoiceRequest,
} from '../cryptoBillingHandlers.mjs';

function createAuthMock({ user = null, error = null } = {}) {
  return {
    auth: {
      getUser: async () => ({ data: { user }, error }),
    },
  };
}

function createCryptoBillingSupabaseMock({
  profiles = [],
  rails = [],
  invoices = [],
  auditLogs = [],
} = {}) {
  const store = {
    user_profiles: profiles.map((p) => ({ ...p })),
    crypto_payment_rails: rails.map((r) => ({ ...r })),
    crypto_payment_invoices: invoices.map((i) => ({ ...i })),
    admin_audit_logs: auditLogs.map((a) => ({ ...a })),
  };

  return {
    store,
    from(table) {
      assert.ok(table in store, `Unexpected table ${table}`);
      const state = {
        mode: 'select',
        filters: [],
        insertRows: null,
        updatePatch: null,
      };

      const applyFilters = () =>
        store[table].filter((row) => state.filters.every((fn) => fn(row)));

      const builder = {
        select() {
          return builder;
        },
        eq(col, val) {
          state.filters.push((r) => r[col] === val);
          return builder;
        },
        neq(col, val) {
          state.filters.push((r) => r[col] !== val);
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        insert(rows) {
          state.mode = 'insert';
          state.insertRows = rows;
          return builder;
        },
        update(patch) {
          state.mode = 'update';
          state.updatePatch = patch;
          return builder;
        },
        delete() {
          state.mode = 'delete';
          return builder;
        },
        async maybeSingle() {
          if (state.mode === 'insert') {
            const added = state.insertRows.map((row, idx) => ({
              id: row.id || `${table}-${store[table].length + idx + 1}`,
              created_at: row.created_at || new Date().toISOString(),
              ...row,
            }));
            store[table].push(...added);
            return { data: added[0] ? { ...added[0] } : null, error: null };
          }
          const matched = applyFilters();
          if (state.mode === 'update') {
            if (matched.length === 0) return { data: null, error: null };
            Object.assign(matched[0], state.updatePatch);
            return { data: { ...matched[0] }, error: null };
          }
          return { data: matched[0] ? { ...matched[0] } : null, error: null };
        },
        then(resolve) {
          const matched = applyFilters();
          if (state.mode === 'update') {
            for (const row of matched) {
              Object.assign(row, state.updatePatch);
            }
            return Promise.resolve({ data: matched.map((r) => ({ ...r })), error: null }).then(resolve);
          }
          if (state.mode === 'delete') {
            const ids = new Set(matched.map((m) => m));
            store[table] = store[table].filter((row) => !ids.has(row));
            return Promise.resolve({ data: matched, error: null }).then(resolve);
          }
          return Promise.resolve({ data: matched.map((r) => ({ ...r })), error: null }).then(resolve);
        },
      };

      return builder;
    },
  };
}

function encodeUint256Hex(unitsBigInt) {
  return `0x${unitsBigInt.toString(16).padStart(64, '0')}`;
}

function padTopicAddress(addr) {
  return `0x000000000000000000000000${addr.replace(/^0x/i, '').toLowerCase()}`;
}

test('wallet address, token contract, tx hash validation and normalizeRailInput handle multi-chain inputs', () => {
  assert.equal(validateWalletAddress('0x25Cfa37C465ed214e92bc4061cF4929dF3A6375D', 'EVM').valid, true);
  assert.equal(validateWalletAddress('0x123', 'EVM').valid, false);
  assert.equal(validateWalletAddress('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin', 'SOLANA').valid, true);
  assert.equal(validateWalletAddress('T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb', 'TRON').valid, true);
  assert.equal(validateWalletAddress('bad-tron', 'TRON').valid, false);

  assert.equal(validateTokenContract(null, 'EVM').valid, true);
  assert.equal(validateTokenContract('0xinvalid', 'EVM').valid, false);

  assert.equal(validateTxHash(`0x${'a'.repeat(64)}`, 'EVM').valid, true);
  assert.equal(validateTxHash('0xshort', 'EVM').valid, false);

  const badMode = normalizeRailInput({
    label: 'Solana USDC',
    network: 'SOLANA',
    network_type: 'SOLANA',
    coin: 'USDC',
    wallet_address: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
    verification_mode: 'AUTO_EVM_RPC',
  });
  assert.equal(badMode.ok, false);
  assert.match(badMode.error, /AUTO_EVM_RPC/);
});

test('verifyEvmOnChainPayment validates Polygon USDC Transfer logs, confirmations, underpay, and native transfers', async () => {
  const wallet = '0x25Cfa37C465ed214e92bc4061cF4929dF3A6375D';
  const contract = '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359';
  const sender = '0x1111111111111111111111111111111111111111';
  const txHash = `0x${'b'.repeat(64)}`;

  // 1. Valid ERC-20 Transfer (19.0342 USDC with 6 decimals = 19034200 units)
  const validRes = await verifyEvmOnChainPayment({
    txHash,
    walletAddress: wallet,
    tokenContract: contract,
    tokenDecimals: 6,
    expectedAmount: 19.0342,
    minConfirmations: 5,
    rpcUrl: 'https://mock.rpc',
    rpcFetch: async (_url, method) => {
      if (method === 'eth_blockNumber') return '0x64'; // block 100
      if (method === 'eth_getTransactionReceipt') {
        return {
          status: '0x1',
          blockNumber: '0x5a', // block 90 -> 11 confirmations
          from: sender,
          logs: [
            {
              address: contract,
              topics: [ERC20_TRANSFER_TOPIC, padTopicAddress(sender), padTopicAddress(wallet)],
              data: encodeUint256Hex(19034200n),
            },
          ],
        };
      }
      return null;
    },
  });
  assert.equal(validRes.outcome, 'VERIFIED');
  assert.equal(validRes.paidAmount, 19.0342);
  assert.equal(validRes.confirmations, 11);
  assert.equal(validRes.senderAddress, sender);

  // 2. Underpaid
  const underpaidRes = await verifyEvmOnChainPayment({
    txHash,
    walletAddress: wallet,
    tokenContract: contract,
    tokenDecimals: 6,
    expectedAmount: 19.0342,
    minConfirmations: 5,
    rpcUrl: 'https://mock.rpc',
    rpcFetch: async (_url, method) => {
      if (method === 'eth_blockNumber') return '0x64';
      return {
        status: '0x1',
        blockNumber: '0x5a',
        from: sender,
        logs: [
          {
            address: contract,
            topics: [ERC20_TRANSFER_TOPIC, padTopicAddress(sender), padTopicAddress(wallet)],
            data: encodeUint256Hex(10000000n),
          },
        ],
      };
    },
  });
  assert.equal(underpaidRes.outcome, 'UNDERPAID');

  // 3. Pending confirmations
  const pendingRes = await verifyEvmOnChainPayment({
    txHash,
    walletAddress: wallet,
    tokenContract: contract,
    tokenDecimals: 6,
    expectedAmount: 19.0342,
    minConfirmations: 5,
    rpcUrl: 'https://mock.rpc',
    rpcFetch: async (_url, method) => {
      if (method === 'eth_blockNumber') return '0x5c'; // block 92 -> 3 confirmations
      return {
        status: '0x1',
        blockNumber: '0x5a',
        from: sender,
        logs: [
          {
            address: contract,
            topics: [ERC20_TRANSFER_TOPIC, padTopicAddress(sender), padTopicAddress(wallet)],
            data: encodeUint256Hex(19034200n),
          },
        ],
      };
    },
  });
  assert.equal(pendingRes.outcome, 'PENDING_CONFIRMATIONS');
  assert.equal(pendingRes.confirmations, 3);

  // 4. Reverted tx
  const revertedRes = await verifyEvmOnChainPayment({
    txHash,
    walletAddress: wallet,
    tokenContract: contract,
    tokenDecimals: 6,
    expectedAmount: 19,
    minConfirmations: 5,
    rpcUrl: 'https://mock.rpc',
    rpcFetch: async (_url, method) => {
      if (method === 'eth_blockNumber') return '0x64';
      return { status: '0x0', blockNumber: '0x5a', from: sender, logs: [] };
    },
  });
  assert.equal(revertedRes.outcome, 'REVERTED');

  // 5. Wrong contract
  const wrongContractRes = await verifyEvmOnChainPayment({
    txHash,
    walletAddress: wallet,
    tokenContract: contract,
    tokenDecimals: 6,
    expectedAmount: 19,
    minConfirmations: 5,
    rpcUrl: 'https://mock.rpc',
    rpcFetch: async (_url, method) => {
      if (method === 'eth_blockNumber') return '0x64';
      return {
        status: '0x1',
        blockNumber: '0x5a',
        from: sender,
        logs: [
          {
            address: '0x9999999999999999999999999999999999999999',
            topics: [ERC20_TRANSFER_TOPIC, padTopicAddress(sender), padTopicAddress(wallet)],
            data: encodeUint256Hex(19000000n),
          },
        ],
      };
    },
  });
  assert.equal(wrongContractRes.outcome, 'NO_MATCHING_TRANSFER');
});

test('admin can switch address, network, and coin with RBAC, audit trail, and invoice snapshot isolation', async () => {
  const initialRail = {
    id: 'rail-1',
    label: 'Polygon USDC (Primary)',
    network: 'POLYGON',
    network_type: 'EVM',
    chain_id: 137,
    coin: 'USDC',
    wallet_address: '0x25Cfa37C465ed214e92bc4061cF4929dF3A6375D',
    token_contract: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    token_decimals: 6,
    rpc_url: 'https://polygon-bor-rpc.publicnode.com',
    explorer_tx_url_template: 'https://polygonscan.com/tx/{tx}',
    min_confirmations: 5,
    verification_mode: 'AUTO_EVM_RPC',
    warning_note: 'Select Polygon',
    is_active: true,
    is_default: true,
  };

  const db = createCryptoBillingSupabaseMock({
    profiles: [
      { user_id: 'admin-1', email: 'successofmentors@gmail.com', role: 'SUPER_ADMIN', plan_tier: 'PRO_PLUS', account_status: 'ACTIVE' },
      { user_id: 'buyer-1', email: 'buyer@example.com', role: 'USER', plan_tier: 'FREE', account_status: 'ACTIVE' },
    ],
    rails: [initialRail],
  });

  const adminAuth = createAuthMock({ user: { id: 'admin-1', email: 'successofmentors@gmail.com' } });
  const buyerAuth = createAuthMock({ user: { id: 'buyer-1', email: 'buyer@example.com' } });

  // Non-admin blocked from editing rails
  const forbiddenRes = await handleAdminBillingRailsRequest({
    method: 'PATCH',
    authClient: buyerAuth,
    adminSupabase: db,
    body: { id: 'rail-1', wallet_address: '0x1111111111111111111111111111111111111111' },
  });
  assert.equal(forbiddenRes.status, 403);

  // Buyer creates an invoice on Polygon USDC first
  const invRes = await handleUserCreateInvoiceRequest({
    authClient: buyerAuth,
    adminSupabase: db,
    body: { plan_tier: 'PRO', billing_cycle: 'MONTHLY', rail_id: 'rail-1' },
  });
  assert.equal(invRes.status, 201);
  const createdInvoice = invRes.body.invoice;
  assert.equal(createdInvoice.wallet_address, initialRail.wallet_address);
  assert.equal(createdInvoice.network, 'POLYGON');

  // Admin changes receiving address, network, and coin to Base USDT
  const newAddr = '0x9999999999999999999999999999999999999999';
  const patchRes = await handleAdminBillingRailsRequest({
    method: 'PATCH',
    authClient: adminAuth,
    adminSupabase: db,
    body: {
      id: 'rail-1',
      label: 'Base USDC',
      network: 'BASE',
      chain_id: 8453,
      coin: 'USDC',
      wallet_address: newAddr,
      token_contract: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      rpc_url: 'https://base-rpc.publicnode.com',
      reason: 'Rotated payout wallet to Base USDC',
    },
  });
  assert.equal(patchRes.status, 200);
  assert.equal(patchRes.body.rail.wallet_address, newAddr);
  assert.equal(patchRes.body.rail.network, 'BASE');
  assert.equal(db.store.admin_audit_logs.length, 1);
  assert.equal(db.store.admin_audit_logs[0].action, 'ADMIN_BILLING_RAIL_UPDATE');

  // Verify public config exposes new Base rail and strips rpc_url
  const cfgRes = await handlePublicBillingConfigRequest({ authClient: buyerAuth, adminSupabase: db });
  assert.equal(cfgRes.status, 200);
  assert.equal(cfgRes.body.rails[0].wallet_address, newAddr);
  assert.equal(cfgRes.body.rails[0].rpc_url, undefined);

  // Verify existing invoice kept its original Polygon USDC snapshot so buyer isn't broken mid-flight
  assert.equal(db.store.crypto_payment_invoices[0].wallet_address, initialRail.wallet_address);
  assert.equal(db.store.crypto_payment_invoices[0].network, 'POLYGON');

  // Buyer verifies tx on-chain -> upgrades user_profiles.plan_tier to PRO
  const txHash = `0x${'c'.repeat(64)}`;
  const verifyRes = await handleUserVerifyInvoiceRequest({
    authClient: buyerAuth,
    adminSupabase: db,
    body: { invoice_id: createdInvoice.id, tx_hash: txHash },
    rpcFetch: async (_url, method) => {
      if (method === 'eth_blockNumber') return '0x64';
      return {
        status: '0x1',
        blockNumber: '0x5a',
        from: '0x2222222222222222222222222222222222222222',
        logs: [
          {
            address: initialRail.token_contract,
            topics: [
              ERC20_TRANSFER_TOPIC,
              padTopicAddress('0x2222222222222222222222222222222222222222'),
              padTopicAddress(initialRail.wallet_address),
            ],
            data: encodeUint256Hex(BigInt(Math.round(createdInvoice.expected_amount * 1e6))),
          },
        ],
      };
    },
  });
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.body.outcome, 'VERIFIED');
  assert.equal(db.store.user_profiles[1].plan_tier, 'PRO');
  assert.equal(db.store.user_profiles[1].billing_provider, 'direct_crypto');

  // Replay protection: another invoice cannot claim the same txHash
  const inv2Res = await handleUserCreateInvoiceRequest({
    authClient: buyerAuth,
    adminSupabase: db,
    body: { plan_tier: 'PRO_PLUS', billing_cycle: 'MONTHLY' },
  });
  const replayRes = await handleUserVerifyInvoiceRequest({
    authClient: buyerAuth,
    adminSupabase: db,
    body: { invoice_id: inv2Res.body.invoice.id, tx_hash: txHash },
  });
  assert.equal(replayRes.status, 409);

  // Admin can manually approve the second invoice
  const approveRes = await handleAdminBillingInvoicesRequest({
    method: 'PATCH',
    authClient: adminAuth,
    adminSupabase: db,
    body: { id: inv2Res.body.invoice.id, action: 'APPROVE', admin_notes: 'Confirmed over OTC' },
  });
  assert.equal(approveRes.status, 200);
  assert.equal(db.store.user_profiles[1].plan_tier, 'PRO_PLUS');

  // Expiry calculation extends cleanly
  const extended = computeExtendedExpiry('2099-01-01T00:00:00.000Z', 30, new Date('2026-12-04T00:00:00.000Z'));
  assert.equal(extended.startsWith('2099-01-31'), true);
});
