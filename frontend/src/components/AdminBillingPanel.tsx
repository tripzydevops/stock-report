'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Coins,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Edit3,
  Trash2,
  ExternalLink,
  RefreshCw,
  Star,
} from 'lucide-react';
import {
  CRYPTO_RAIL_PRESETS,
  formatExplorerTxUrl,
  type CryptoPaymentRail,
  type CryptoPaymentInvoice,
  type NetworkType,
  type VerificationMode,
} from '../lib/cryptoBilling';

interface AdminBillingPanelProps {
  buildHeaders: (json?: boolean) => Record<string, string>;
  language: string;
}

interface InvoiceSummary {
  totalCount: number;
  pendingCount: number;
  manualReviewCount: number;
  verifiedCount: number;
  verifiedVolumeUsd: number;
}

interface RailFormState {
  id: string | null;
  label: string;
  network: string;
  network_type: NetworkType;
  chain_id: string;
  coin: string;
  wallet_address: string;
  token_contract: string;
  token_decimals: string;
  rpc_url: string;
  explorer_tx_url_template: string;
  min_confirmations: string;
  verification_mode: VerificationMode;
  warning_note: string;
  is_active: boolean;
  is_default: boolean;
  reason: string;
}

function emptyRailForm(): RailFormState {
  const firstPreset = CRYPTO_RAIL_PRESETS[0];
  return {
    id: null,
    label: firstPreset.label,
    network: firstPreset.network,
    network_type: firstPreset.network_type as NetworkType,
    chain_id: firstPreset.chain_id !== null ? String(firstPreset.chain_id) : '',
    coin: firstPreset.coin,
    wallet_address: '',
    token_contract: firstPreset.token_contract || '',
    token_decimals: String(firstPreset.token_decimals),
    rpc_url: firstPreset.rpc_url || '',
    explorer_tx_url_template: firstPreset.explorer_tx_url_template || '',
    min_confirmations: String(firstPreset.min_confirmations),
    verification_mode: firstPreset.verification_mode as VerificationMode,
    warning_note: firstPreset.warning_note || '',
    is_active: true,
    is_default: false,
    reason: '',
  };
}

function railToForm(rail: CryptoPaymentRail): RailFormState {
  return {
    id: rail.id,
    label: rail.label || '',
    network: rail.network || '',
    network_type: rail.network_type || 'EVM',
    chain_id: rail.chain_id !== null && rail.chain_id !== undefined ? String(rail.chain_id) : '',
    coin: rail.coin || '',
    wallet_address: rail.wallet_address || '',
    token_contract: rail.token_contract || '',
    token_decimals: String(rail.token_decimals ?? 6),
    rpc_url: rail.rpc_url || '',
    explorer_tx_url_template: rail.explorer_tx_url_template || '',
    min_confirmations: String(rail.min_confirmations ?? 5),
    verification_mode: rail.verification_mode || 'AUTO_EVM_RPC',
    warning_note: rail.warning_note || '',
    is_active: rail.is_active !== false,
    is_default: Boolean(rail.is_default),
    reason: '',
  };
}

export default function AdminBillingPanel({ buildHeaders, language }: AdminBillingPanelProps) {
  const isTr = language === 'tr';

  const [rails, setRails] = useState<CryptoPaymentRail[]>([]);
  const [loadingRails, setLoadingRails] = useState(false);
  const [railsError, setRailsError] = useState<string | null>(null);
  const [railsMessage, setRailsMessage] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<RailFormState>(emptyRailForm);
  const [savingRail, setSavingRail] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [invoices, setInvoices] = useState<CryptoPaymentInvoice[]>([]);
  const [summary, setSummary] = useState<InvoiceSummary>({
    totalCount: 0,
    pendingCount: 0,
    manualReviewCount: 0,
    verifiedCount: 0,
    verifiedVolumeUsd: 0,
  });
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [invoicesError, setInvoicesError] = useState<string | null>(null);
  const [actionInvoiceId, setActionInvoiceId] = useState<string | null>(null);
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});

  const fetchRails = useCallback(async () => {
    setLoadingRails(true);
    setRailsError(null);
    try {
      const res = await fetch('/api/admin/billing/rails', { headers: buildHeaders() });
      const data = await res.json();
      if (!res.ok) {
        setRailsError(data?.error || `HTTP ${res.status}`);
        return;
      }
      setRails(Array.isArray(data.rails) ? data.rails : []);
    } catch (err) {
      setRailsError(err instanceof Error ? err.message : 'Failed to load crypto payment rails');
    } finally {
      setLoadingRails(false);
    }
  }, [buildHeaders]);

  const fetchInvoices = useCallback(async () => {
    setLoadingInvoices(true);
    setInvoicesError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      const res = await fetch(`/api/admin/billing/invoices?${params.toString()}`, {
        headers: buildHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        setInvoicesError(data?.error || `HTTP ${res.status}`);
        return;
      }
      setInvoices(Array.isArray(data.items) ? data.items : []);
      if (data.summary) {
        setSummary(data.summary);
      }
    } catch (err) {
      setInvoicesError(err instanceof Error ? err.message : 'Failed to load billing invoices');
    } finally {
      setLoadingInvoices(false);
    }
  }, [buildHeaders, statusFilter]);

  useEffect(() => {
    fetchRails();
  }, [fetchRails]);

  useEffect(() => {
    fetchInvoices();
  }, [fetchInvoices]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const applyPreset = (presetKey: string) => {
    if (presetKey === 'custom') return;
    const preset = CRYPTO_RAIL_PRESETS.find((p) => p.key === presetKey);
    if (!preset) return;
    setForm((prev) => ({
      ...prev,
      label: preset.label,
      network: preset.network,
      network_type: preset.network_type as NetworkType,
      chain_id: preset.chain_id !== null ? String(preset.chain_id) : '',
      coin: preset.coin,
      token_contract: preset.token_contract || '',
      token_decimals: String(preset.token_decimals),
      rpc_url: preset.rpc_url || '',
      explorer_tx_url_template: preset.explorer_tx_url_template || '',
      min_confirmations: String(preset.min_confirmations),
      verification_mode: preset.verification_mode as VerificationMode,
      warning_note: preset.warning_note || '',
    }));
  };

  const handleSaveRail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRail) return;
    setSavingRail(true);
    setRailsError(null);
    setRailsMessage(null);

    try {
      const payload = {
        ...(form.id ? { id: form.id } : {}),
        label: form.label,
        network: form.network,
        network_type: form.network_type,
        chain_id: form.chain_id ? Number(form.chain_id) : null,
        coin: form.coin,
        wallet_address: form.wallet_address,
        token_contract: form.token_contract.trim() || null,
        token_decimals: Number(form.token_decimals || 6),
        rpc_url: form.rpc_url.trim() || null,
        explorer_tx_url_template: form.explorer_tx_url_template.trim() || null,
        min_confirmations: Number(form.min_confirmations || 5),
        verification_mode: form.verification_mode,
        warning_note: form.warning_note.trim() || null,
        is_active: form.is_active,
        is_default: form.is_default,
        reason: form.reason.trim() || undefined,
      };

      const res = await fetch('/api/admin/billing/rails', {
        method: form.id ? 'PATCH' : 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setRailsError(data?.error || `HTTP ${res.status}`);
        return;
      }
      setRailsMessage(
        form.id
          ? `Updated payout rail: ${data?.rail?.coin} on ${data?.rail?.network}`
          : `Added payout rail: ${data?.rail?.coin} on ${data?.rail?.network}`
      );
      setShowForm(false);
      await fetchRails();
    } catch (err) {
      setRailsError(err instanceof Error ? err.message : 'Failed saving payment rail');
    } finally {
      setSavingRail(false);
    }
  };

  const handleQuickPatchRail = async (
    rail: CryptoPaymentRail,
    patch: Record<string, unknown>,
    reason: string
  ) => {
    setRailsError(null);
    setRailsMessage(null);
    try {
      const res = await fetch('/api/admin/billing/rails', {
        method: 'PATCH',
        headers: buildHeaders(true),
        body: JSON.stringify({ id: rail.id, ...patch, reason }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRailsError(data?.error || `HTTP ${res.status}`);
        return;
      }
      setRailsMessage(`Updated ${rail.label}.`);
      await fetchRails();
    } catch (err) {
      setRailsError(err instanceof Error ? err.message : 'Failed updating rail');
    }
  };

  const handleDeleteRail = async (rail: CryptoPaymentRail) => {
    setRailsError(null);
    setRailsMessage(null);
    try {
      const res = await fetch('/api/admin/billing/rails', {
        method: 'DELETE',
        headers: buildHeaders(true),
        body: JSON.stringify({ id: rail.id, reason: `Removed ${rail.label} from Admin Console` }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRailsError(data?.error || `HTTP ${res.status}`);
        return;
      }
      setRailsMessage(`Deleted ${rail.label}.`);
      await fetchRails();
    } catch (err) {
      setRailsError(err instanceof Error ? err.message : 'Failed deleting rail');
    }
  };

  const handleInvoiceAction = async (
    invoice: CryptoPaymentInvoice,
    action: 'APPROVE' | 'REJECT'
  ) => {
    if (actionInvoiceId) return;
    const note = (rejectNotes[invoice.id] || '').trim();
    if (action === 'REJECT' && !note) {
      setInvoicesError('Please enter a short rejection note before rejecting an invoice.');
      return;
    }

    setActionInvoiceId(invoice.id);
    setInvoicesError(null);
    try {
      const res = await fetch('/api/admin/billing/invoices', {
        method: 'PATCH',
        headers: buildHeaders(true),
        body: JSON.stringify({
          id: invoice.id,
          action,
          admin_notes: note || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setInvoicesError(data?.error || `HTTP ${res.status}`);
        return;
      }
      await fetchInvoices();
    } catch (err) {
      setInvoicesError(err instanceof Error ? err.message : 'Invoice update failed');
    } finally {
      setActionInvoiceId(null);
    }
  };

  const explorerMap = new Map<string, string | null>();
  for (const r of rails) {
    explorerMap.set(r.id, r.explorer_tx_url_template);
  }

  return (
    <div data-testid="admin-tab-billing" className="space-y-6">
      {/* SECTION 1: RECEIVING WALLETS & PAYMENT RAILS */}
      <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Coins className="w-4 h-4 text-emerald-400" />
              <span>
                {isTr
                  ? 'Alıcı Kripto Cüzdanları & Ağlar'
                  : 'Receiving Wallets, Networks & Coins'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {isTr
                ? 'Ödeme sayfasında kullanıcılara gösterilecek cüzdan adresini, ağı ve coini buradan istediğiniz zaman değiştirebilirsiniz.'
                : 'Change your receiving wallet address, network, coin, token contract, or verification mode anytime — live checkout updates immediately.'}
            </p>
          </div>
          <button
            type="button"
            data-testid="admin-add-rail-btn"
            onClick={() => {
              setForm(emptyRailForm());
              setShowForm(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isTr ? 'Yeni Ödeme Ağı Ekle' : 'Add Payment Rail'}</span>
          </button>
        </div>

        {railsError && (
          <div className="px-3.5 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{railsError}</span>
          </div>
        )}
        {railsMessage && (
          <div className="px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{railsMessage}</span>
          </div>
        )}

        {/* Create / Edit Form */}
        {showForm && (
          <form
            data-testid="admin-billing-rail-form"
            onSubmit={handleSaveRail}
            className="rounded-xl bg-[#0A0F1A] border border-sky-500/30 p-4 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-white uppercase tracking-wider">
                {form.id ? `Edit Payment Rail (${form.label})` : 'Add New Crypto Payment Rail'}
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[11px] text-slate-400">Load Network Preset:</label>
                <select
                  data-testid="admin-rail-preset-select"
                  defaultValue="custom"
                  onChange={(e) => applyPreset(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-xs text-white focus:outline-none focus:border-sky-500"
                >
                  <option value="custom">— Choose preset to autofill —</option>
                  {CRYPTO_RAIL_PRESETS.map((preset) => (
                    <option key={preset.key} value={preset.key}>
                      {preset.label} ({preset.coin} · {preset.network})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Display Label *</label>
                <input
                  type="text"
                  required
                  data-testid="admin-rail-label-input"
                  value={form.label}
                  onChange={(e) => setForm((p) => ({ ...p, label: e.target.value }))}
                  placeholder="e.g. Polygon USDC (Primary)"
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Network Name *</label>
                <input
                  type="text"
                  required
                  data-testid="admin-rail-network-input"
                  value={form.network}
                  onChange={(e) => setForm((p) => ({ ...p, network: e.target.value.toUpperCase() }))}
                  placeholder="POLYGON / BASE / ARBITRUM / SOLANA"
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Coin Symbol *</label>
                <input
                  type="text"
                  required
                  data-testid="admin-rail-coin-input"
                  value={form.coin}
                  onChange={(e) => setForm((p) => ({ ...p, coin: e.target.value.toUpperCase() }))}
                  placeholder="USDC / USDT / ETH"
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-white font-mono"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">
                  Receiving Wallet Address * (Public address only)
                </label>
                <input
                  type="text"
                  required
                  data-testid="admin-rail-address-input"
                  value={form.wallet_address}
                  onChange={(e) => setForm((p) => ({ ...p, wallet_address: e.target.value }))}
                  placeholder="0x..."
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-emerald-300 font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Network Family</label>
                <select
                  data-testid="admin-rail-network-type-select"
                  value={form.network_type}
                  onChange={(e) => {
                    const nt = e.target.value as NetworkType;
                    setForm((p) => ({
                      ...p,
                      network_type: nt,
                      verification_mode: nt === 'EVM' ? p.verification_mode : 'MANUAL_REVIEW',
                    }));
                  }}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-white"
                >
                  <option value="EVM">EVM (Polygon, Base, Arb, ETH, BSC)</option>
                  <option value="SOLANA">SOLANA</option>
                  <option value="TRON">TRON (TRC20)</option>
                  <option value="OTHER">OTHER</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Token Contract (blank for native gas coin)
                </label>
                <input
                  type="text"
                  data-testid="admin-rail-contract-input"
                  value={form.token_contract}
                  onChange={(e) => setForm((p) => ({ ...p, token_contract: e.target.value }))}
                  placeholder="0x3c499c..."
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-slate-200 font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Token Decimals</label>
                <input
                  type="number"
                  min={0}
                  max={18}
                  value={form.token_decimals}
                  onChange={(e) => setForm((p) => ({ ...p, token_decimals: e.target.value }))}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Verification Mode</label>
                <select
                  value={form.verification_mode}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      verification_mode: e.target.value as VerificationMode,
                    }))
                  }
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-white"
                >
                  <option value="AUTO_EVM_RPC" disabled={form.network_type !== 'EVM'}>
                    AUTO_EVM_RPC (Instant On-Chain)
                  </option>
                  <option value="MANUAL_REVIEW">MANUAL_REVIEW (Admin Approves)</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">
                  RPC URL {form.verification_mode === 'AUTO_EVM_RPC' ? '*' : '(optional)'}
                </label>
                <input
                  type="text"
                  value={form.rpc_url}
                  onChange={(e) => setForm((p) => ({ ...p, rpc_url: e.target.value }))}
                  placeholder="https://polygon-bor-rpc.publicnode.com"
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-slate-200 font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Chain ID</label>
                  <input
                    type="number"
                    value={form.chain_id}
                    onChange={(e) => setForm((p) => ({ ...p, chain_id: e.target.value }))}
                    placeholder="137"
                    className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Min Confirmations</label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={form.min_confirmations}
                    onChange={(e) => setForm((p) => ({ ...p, min_confirmations: e.target.value }))}
                    className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-white font-mono"
                  />
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">
                  Checkout Network Warning Banner
                </label>
                <input
                  type="text"
                  value={form.warning_note}
                  onChange={(e) => setForm((p) => ({ ...p, warning_note: e.target.value }))}
                  placeholder='Do not forget to select the "Polygon Network"...'
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-amber-300"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Explorer URL Template
                </label>
                <input
                  type="text"
                  value={form.explorer_tx_url_template}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, explorer_tx_url_template: e.target.value }))
                  }
                  placeholder="https://polygonscan.com/tx/{tx}"
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-slate-300 font-mono"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">
                  Audit Note (optional)
                </label>
                <input
                  type="text"
                  value={form.reason}
                  onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="Reason for wallet/network change..."
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0F1624] border border-[#1E293B] text-slate-200"
                />
              </div>

              <div className="flex items-end gap-4 pb-1">
                <label className="inline-flex items-center gap-1.5 text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                  />
                  <span>Active on checkout</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-amber-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_default}
                    onChange={(e) => setForm((p) => ({ ...p, is_default: e.target.checked }))}
                  />
                  <span>Default rail</span>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1E293B]">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-3 py-1.5 rounded-lg bg-[#162238] text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingRail}
                data-testid="admin-save-rail-btn"
                className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {savingRail ? 'Saving...' : form.id ? 'Save Changes' : 'Create Rail'}
              </button>
            </div>
          </form>
        )}

        {/* Rails List */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {loadingRails && rails.length === 0 ? (
            <div className="p-4 text-xs text-slate-400">Loading crypto payment rails...</div>
          ) : rails.length === 0 ? (
            <div className="p-4 text-xs text-slate-400">No crypto payment rails configured yet.</div>
          ) : (
            rails.map((rail) => (
              <div
                key={rail.id}
                data-testid={`admin-rail-card-${rail.id}`}
                className={`rounded-xl bg-[#0A0F1A] border p-4 space-y-2.5 ${
                  rail.is_default
                    ? 'border-emerald-500/40'
                    : rail.is_active
                    ? 'border-[#1E293B]'
                    : 'border-[#1E293B] opacity-70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">{rail.label}</span>
                      <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-mono text-[10px] font-bold">
                        {rail.coin} · {rail.network}
                      </span>
                      {rail.is_default && (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold inline-flex items-center gap-1">
                          <Star className="w-3 h-3" /> DEFAULT
                        </span>
                      )}
                      {!rail.is_active && (
                        <span className="px-2 py-0.5 rounded bg-slate-700/40 text-slate-400 text-[10px] font-bold">
                          INACTIVE
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 mt-1">
                      Mode: {rail.verification_mode} · Min conf: {rail.min_confirmations}
                      {rail.chain_id ? ` · Chain ID: ${rail.chain_id}` : ''}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg bg-[#0F1624] border border-[#1E293B] px-3 py-2 flex items-center justify-between gap-2">
                  <div className="font-mono text-xs text-emerald-300 break-all">
                    {rail.wallet_address}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(rail.id, rail.wallet_address)}
                    className="p-1.5 rounded bg-[#162238] text-slate-300 hover:text-white shrink-0 cursor-pointer"
                    title="Copy address"
                  >
                    {copiedId === rail.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {rail.warning_note && (
                  <div className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded px-2.5 py-1.5">
                    {rail.warning_note}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="text-[10px] font-mono text-slate-500 truncate max-w-[260px]">
                    {rail.token_contract ? `Contract: ${rail.token_contract}` : 'Native coin'}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`admin-edit-rail-${rail.id}`}
                      onClick={() => {
                        setForm(railToForm(rail));
                        setShowForm(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#162238] hover:bg-sky-600 text-slate-200 hover:text-white text-[11px] font-semibold cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    {!rail.is_default && (
                      <button
                        type="button"
                        onClick={() =>
                          handleQuickPatchRail(rail, { is_default: true, is_active: true }, 'Set default payout rail')
                        }
                        className="px-2.5 py-1 rounded bg-[#162238] hover:bg-emerald-600 text-slate-200 hover:text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Set Default
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        handleQuickPatchRail(
                          rail,
                          { is_active: !rail.is_active },
                          rail.is_active ? 'Paused rail' : 'Activated rail'
                        )
                      }
                      className="px-2.5 py-1 rounded bg-[#162238] text-slate-300 hover:text-white text-[11px] font-semibold cursor-pointer"
                    >
                      {rail.is_active ? 'Pause' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRail(rail)}
                      className="p-1.5 rounded bg-[#162238] hover:bg-rose-600 text-slate-400 hover:text-white cursor-pointer"
                      title="Delete rail"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* SECTION 2: INVOICES & PAYMENT APPROVALS */}
      <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-white">
              {isTr ? 'Kripto Faturaları & Ödeme Onayları' : 'Crypto Invoices & Payment Queue'}
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              Verified: <span className="text-emerald-400 font-mono">{summary.verifiedCount}</span> (${summary.verifiedVolumeUsd}) · Manual Review:{' '}
              <span className="text-amber-400 font-mono">{summary.manualReviewCount}</span> · Pending:{' '}
              <span className="text-sky-400 font-mono">{summary.pendingCount}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', 'MANUAL_REVIEW', 'SUBMITTED', 'PENDING', 'VERIFIED', 'REJECTED'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    statusFilter === st
                      ? 'bg-sky-600 text-white border-sky-500'
                      : 'bg-[#0A0F1A] text-slate-300 border-[#1E293B]'
                  }`}
                >
                  {st}
                </button>
              )
            )}
            <button
              type="button"
              onClick={fetchInvoices}
              className="p-1.5 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-slate-300 hover:text-white cursor-pointer"
              title="Refresh invoices"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingInvoices ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {invoicesError && (
          <div className="px-3.5 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
            {invoicesError}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1E293B] text-slate-400 text-[11px]">
              <tr>
                <th className="p-2.5">Created</th>
                <th className="p-2.5">User</th>
                <th className="p-2.5">Plan</th>
                <th className="p-2.5">Amount / Rail</th>
                <th className="p-2.5">Tx Hash</th>
                <th className="p-2.5">Status</th>
                <th className="p-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]">
              {loadingInvoices ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-400">
                    Loading invoices...
                  </td>
                </tr>
              ) : invoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-400">
                    No crypto billing invoices recorded yet.
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => {
                  const explorerUrl = formatExplorerTxUrl(
                    inv.rail_id ? explorerMap.get(inv.rail_id) : null,
                    inv.tx_hash
                  );
                  const canResolve = inv.status !== 'VERIFIED' && inv.status !== 'REJECTED';
                  return (
                    <tr key={inv.id} data-testid={`admin-invoice-row-${inv.id}`} className="hover:bg-[#162238]/30">
                      <td className="p-2.5 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                        {String(inv.created_at || '').slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="p-2.5 font-mono text-[11px] text-slate-200">
                        {inv.user_email || inv.user_id}
                      </td>
                      <td className="p-2.5 font-mono text-[11px] text-white">
                        {inv.plan_tier} · {inv.billing_cycle}
                      </td>
                      <td className="p-2.5 font-mono text-[11px] text-emerald-300">
                        {inv.expected_amount} {inv.coin} ({inv.network})
                      </td>
                      <td className="p-2.5 font-mono text-[11px] text-slate-300">
                        {inv.tx_hash ? (
                          explorerUrl ? (
                            <a
                              href={explorerUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                            >
                              <span>{inv.tx_hash.slice(0, 10)}…</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span>{inv.tx_hash.slice(0, 14)}…</span>
                          )
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="p-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                            inv.status === 'VERIFIED'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : inv.status === 'MANUAL_REVIEW' || inv.status === 'SUBMITTED'
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              : inv.status === 'REJECTED'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : 'bg-slate-700/40 text-slate-300 border-slate-600'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="p-2.5 text-right">
                        {canResolve ? (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <input
                              type="text"
                              placeholder="Note (req. to reject)"
                              value={rejectNotes[inv.id] || ''}
                              onChange={(e) =>
                                setRejectNotes((p) => ({ ...p, [inv.id]: e.target.value }))
                              }
                              className="w-32 px-2 py-1 rounded bg-[#0A0F1A] border border-[#1E293B] text-[11px] text-white"
                            />
                            <button
                              type="button"
                              disabled={actionInvoiceId === inv.id}
                              data-testid={`admin-approve-invoice-${inv.id}`}
                              onClick={() => handleInvoiceAction(inv, 'APPROVE')}
                              className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={actionInvoiceId === inv.id}
                              onClick={() => handleInvoiceAction(inv, 'REJECT')}
                              className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500">
                            {inv.verified_by || 'Finalized'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
