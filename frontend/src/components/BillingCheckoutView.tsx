'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Coins,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  ShieldCheck,
  ExternalLink,
  Clock,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  PLAN_CATALOG,
  formatExplorerTxUrl,
  type CryptoPaymentRail,
  type CryptoPaymentInvoice,
} from '../lib/cryptoBilling';
import type { UserEntitlementsResponse } from '../lib/saasControls';

interface UserProfileSummary {
  user_id: string;
  email: string | null;
  role: string;
  plan_tier: 'FREE' | 'PRO' | 'PRO_PLUS';
  account_status: string;
  billing_provider: string | null;
  billing_asset: string | null;
  plan_expires_at: string | null;
}

export default function BillingCheckoutView() {
  const { user, session, isDemoMode, isLoading } = useAuth();
  const { language } = useLanguage();
  const isTr = language === 'tr';

  const [rails, setRails] = useState<CryptoPaymentRail[]>([]);
  const [plansCatalog, setPlansCatalog] = useState(PLAN_CATALOG);
  const [cryptoCheckoutEnabled, setCryptoCheckoutEnabled] = useState(true);
  const [entitlements, setEntitlements] = useState<UserEntitlementsResponse | null>(null);
  const [selectedRailId, setSelectedRailId] = useState<string>('');
  const [selectedPlan, setSelectedPlan] = useState<'PRO' | 'PRO_PLUS'>('PRO');
  const [billingCycle, setBillingCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');

  const [profile, setProfile] = useState<UserProfileSummary | null>(null);
  const [invoices, setInvoices] = useState<CryptoPaymentInvoice[]>([]);
  const [activeInvoice, setActiveInvoice] = useState<CryptoPaymentInvoice | null>(null);

  const [loadingConfig, setLoadingConfig] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [creatingInvoice, setCreatingInvoice] = useState(false);
  const [txHashInput, setTxHashInput] = useState('');
  const [verifyingTx, setVerifyingTx] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const accessToken = session?.access_token || null;

  const buildHeaders = useCallback(
    (json = false): Record<string, string> => {
      const headers: Record<string, string> = {};
      if (json) headers['Content-Type'] = 'application/json';
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      return headers;
    },
    [accessToken]
  );

  const loadConfig = useCallback(async () => {
    setLoadingConfig(true);
    setErrorMsg(null);
    try {
      const [res, entRes] = await Promise.all([
        fetch('/api/billing/config', { headers: buildHeaders() }),
        fetch('/api/me/entitlements', { headers: buildHeaders() }).catch(() => null),
      ]);
      const data = await res.json();
      if (entRes && entRes.ok) {
        const entData = await entRes.json().catch(() => null);
        if (entData?.plan && entData?.usage) {
          setEntitlements(entData as UserEntitlementsResponse);
        }
      }
      if (!res.ok) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      const nextRails: CryptoPaymentRail[] = Array.isArray(data.rails) ? data.rails : [];
      setRails(nextRails);
      if (data.plans?.PRO && data.plans?.PRO_PLUS) {
        setPlansCatalog(data.plans);
      }
      setCryptoCheckoutEnabled(data.cryptoCheckoutEnabled !== false);
      setSelectedRailId((prev) => {
        if (prev && nextRails.some((r) => r.id === prev)) return prev;
        const def = nextRails.find((r) => r.is_default) || nextRails[0];
        return def?.id || '';
      });
      setProfile(data.profile || null);
      const nextInvoices: CryptoPaymentInvoice[] = Array.isArray(data.invoices) ? data.invoices : [];
      setInvoices(nextInvoices);
      if (!activeInvoice) {
        const openInv = nextInvoices.find(
          (i) => i.status === 'PENDING' || i.status === 'SUBMITTED' || i.status === 'MANUAL_REVIEW'
        );
        if (openInv) setActiveInvoice(openInv);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed loading billing configuration.');
    } finally {
      setLoadingConfig(false);
    }
  }, [buildHeaders, activeInvoice]);

  useEffect(() => {
    if (!isLoading) {
      loadConfig();
    }
  }, [isLoading, loadConfig]);

  const selectedRail = useMemo(
    () => rails.find((r) => r.id === selectedRailId) || rails[0] || null,
    [rails, selectedRailId]
  );

  const activeInvoiceRail = useMemo(() => {
    if (!activeInvoice) return selectedRail;
    return rails.find((r) => r.id === activeInvoice.rail_id) || selectedRail;
  }, [activeInvoice, rails, selectedRail]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1500);
    } catch {
      // Ignore clipboard permission denials cleanly
    }
  };

  const handleGenerateInvoice = async () => {
    if (!user || isDemoMode || creatingInvoice || !selectedRail) return;
    setCreatingInvoice(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/billing/invoices', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          plan_tier: selectedPlan,
          billing_cycle: billingCycle,
          rail_id: selectedRail.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      setActiveInvoice(data.invoice);
      setTxHashInput('');
      setStatusMsg(
        isTr
          ? 'Ödeme faturası oluşturuldu. Aşağıdaki ağa tam tutarı gönderin.'
          : 'Transfer details generated below. Send the exact amount on the selected network.'
      );
      await loadConfig();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed creating invoice');
    } finally {
      setCreatingInvoice(false);
    }
  };

  const handleVerifyPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeInvoice || verifyingTx || !txHashInput.trim()) return;
    setVerifyingTx(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/billing/invoices/verify', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          invoice_id: activeInvoice.id,
          tx_hash: txHashInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      if (data.invoice) setActiveInvoice(data.invoice);
      if (data.profile) setProfile(data.profile);
      setStatusMsg(
        data.message ||
          (data.outcome === 'VERIFIED'
            ? 'Payment verified on-chain! Your plan is active.'
            : 'Transaction submitted.')
      );
      await loadConfig();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification request failed');
    } finally {
      setVerifyingTx(false);
    }
  };

  const planObj = plansCatalog[selectedPlan];
  const previewPrice = billingCycle === 'YEARLY' ? planObj.yearlyUsd : planObj.monthlyUsd;

  return (
    <div data-testid="billing-checkout-page" className="min-h-screen bg-[#0A0F1A] text-slate-100">
      <header className="border-b border-[#1E293B] bg-[#0F1624]/95 sticky top-0 z-30 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Coins className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-sm font-black text-white">
                {isTr ? 'MarketPulse Plan & Kripto Ödeme' : 'MarketPulse Plans & Crypto Billing'}
              </h1>
              <div className="text-[11px] font-mono text-slate-400">
                Direct On-Chain Settlement · Zero Processor Markup
              </div>
            </div>
          </div>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isTr ? 'Uygulamaya Dön' : 'Back to App'}</span>
          </Link>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Current Membership Banner + Live Usage Meters */}
        <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                {isTr ? 'Mevcut Üyelik' : 'Current Subscription'}
              </div>
              <div className="flex items-center gap-2.5">
                <span
                  data-testid="billing-current-plan"
                  className="text-lg font-black text-white font-mono"
                >
                  {profile?.plan_tier || entitlements?.plan?.tier || (user && !isDemoMode ? 'FREE' : 'GUEST / DEMO')}
                </span>
                {entitlements?.plan?.displayName && (
                  <span className="text-xs text-slate-400 font-semibold">
                    ({entitlements.plan.displayName})
                  </span>
                )}
                {entitlements?.plan?.isExpired && (
                  <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 font-mono text-[10px] font-bold">
                    EXPIRED
                  </span>
                )}
                {profile?.billing_asset && (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono text-[10px] font-bold">
                    {profile.billing_asset}
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-400">
                {profile?.plan_expires_at
                  ? `Active through ${profile.plan_expires_at.slice(0, 10)}`
                  : user && !isDemoMode
                  ? 'Choose a plan and pay directly with stablecoins below.'
                  : 'Sign in with a real account to upgrade your subscription.'}
              </div>
            </div>
          </div>

          {entitlements && (
            <div
              data-testid="billing-usage-meters"
              className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-[#1E293B]"
            >
              {(
                [
                  {
                    key: 'portfolio',
                    label: isTr ? 'Portföy Pozisyonları' : 'Portfolio Positions',
                    used: entitlements.usage.portfolio.used,
                    limit: entitlements.usage.portfolio.limit,
                    sub: entitlements.usage.portfolio.limit === null ? 'Unlimited' : 'Open holdings',
                  },
                  {
                    key: 'watchlist',
                    label: isTr ? 'İzleme Listesi' : 'Watchlist Symbols',
                    used: entitlements.usage.watchlist.used,
                    limit: entitlements.usage.watchlist.limit,
                    sub: entitlements.usage.watchlist.limit === null ? 'Unlimited' : 'Tracked assets',
                  },
                  {
                    key: 'ai',
                    label: isTr ? 'Aylık AI Copilot' : 'Monthly AI Copilot',
                    used: entitlements.usage.ai.used,
                    limit: entitlements.usage.ai.limit,
                    sub: `${entitlements.usage.ai.remaining} left · Resets ${entitlements.usage.ai.resetAt.slice(0, 10)}`,
                  },
                ] as const
              ).map((meter) => {
                const pct =
                  meter.limit && meter.limit > 0
                    ? Math.min(100, Math.round((meter.used / meter.limit) * 100))
                    : 0;
                const barColor =
                  meter.limit !== null && meter.used >= meter.limit
                    ? 'bg-rose-500'
                    : pct >= 85
                    ? 'bg-amber-500'
                    : 'bg-emerald-500';
                return (
                  <div
                    key={meter.key}
                    data-testid={`usage-meter-${meter.key}`}
                    className="rounded-lg bg-[#0A0F1A] border border-[#1E293B] p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-semibold">{meter.label}</span>
                      <span className="font-mono font-bold text-white">
                        {meter.used} / {meter.limit === null ? '∞' : meter.limit}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#162238] overflow-hidden">
                      <div
                        className={`h-full transition-all ${barColor}`}
                        style={{ width: meter.limit === null ? '15%' : `${pct}%` }}
                      />
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">{meter.sub}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusMsg && (
          <div className="px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Plan + Rail Selector + Transfer Details */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Select Plan & Network */}
          <div className="lg:col-span-6 rounded-xl bg-[#0F1624] border border-[#1E293B] p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-sky-400" />
                <span>1. Select Plan & Cycle</span>
              </h2>
              <div className="inline-flex rounded-lg bg-[#0A0F1A] border border-[#1E293B] p-0.5 text-xs">
                {(['MONTHLY', 'YEARLY'] as const).map((cycle) => (
                  <button
                    key={cycle}
                    type="button"
                    onClick={() => setBillingCycle(cycle)}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      billingCycle === cycle
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {cycle === 'MONTHLY' ? 'Monthly' : 'Yearly (Save ~17%)'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(['PRO', 'PRO_PLUS'] as const).map((tierKey) => {
                const plan = plansCatalog[tierKey];
                const price = billingCycle === 'YEARLY' ? plan.yearlyUsd : plan.monthlyUsd;
                const active = selectedPlan === tierKey;
                return (
                  <button
                    key={tierKey}
                    type="button"
                    data-testid={`billing-plan-${tierKey}`}
                    onClick={() => setSelectedPlan(tierKey)}
                    className={`text-left rounded-xl border p-4 transition-colors cursor-pointer space-y-2 ${
                      active
                        ? 'bg-sky-500/10 border-sky-500 text-white'
                        : 'bg-[#0A0F1A] border-[#1E293B] text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-baseline justify-between">
                      <span className="font-black text-sm">{plan.label}</span>
                      <span className="font-mono font-bold text-emerald-400">
                        ${price}
                        <span className="text-[10px] text-slate-400">
                          /{billingCycle === 'YEARLY' ? 'yr' : 'mo'}
                        </span>
                      </span>
                    </div>
                    <ul className="space-y-1 text-[11px] text-slate-400">
                      {plan.features.map((feat) => (
                        <li key={feat}>• {feat}</li>
                      ))}
                    </ul>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              <div className="text-sm font-bold text-white">2. Choose Coin & Network</div>
              {loadingConfig ? (
                <div className="text-xs text-slate-400">Loading active payment networks...</div>
              ) : rails.length === 0 ? (
                <div className="text-xs text-amber-300">
                  No crypto payment rails are currently enabled. Please contact support.
                </div>
              ) : (
                <div className="space-y-2">
                  {rails.map((rail) => {
                    const active = rail.id === selectedRail?.id;
                    return (
                      <button
                        key={rail.id}
                        type="button"
                        data-testid={`billing-rail-option-${rail.id}`}
                        onClick={() => setSelectedRailId(rail.id)}
                        className={`w-full text-left rounded-xl border p-3 flex items-center justify-between gap-3 cursor-pointer ${
                          active
                            ? 'bg-emerald-500/10 border-emerald-500 text-white'
                            : 'bg-[#0A0F1A] border-[#1E293B] text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-bold">{rail.label}</div>
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                            Asset: {rail.coin} · Network: {rail.network}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-[#0F1624] border border-[#1E293B] text-[10px] font-mono text-sky-300">
                          {rail.verification_mode === 'AUTO_EVM_RPC' ? 'Instant RPC' : 'Manual Check'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {!cryptoCheckoutEnabled && (
              <div
                data-testid="billing-checkout-paused"
                className="rounded-xl bg-amber-500/15 border border-amber-500/35 px-3.5 py-2.5 text-xs text-amber-200 flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  Crypto checkout is temporarily paused by administrator. Existing verified plans remain active.
                </span>
              </div>
            )}

            <button
              type="button"
              disabled={!user || isDemoMode || !selectedRail || creatingInvoice || !cryptoCheckoutEnabled}
              data-testid="billing-generate-invoice-btn"
              onClick={handleGenerateInvoice}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {creatingInvoice
                ? 'Creating Transfer Details...'
                : `Generate Payment Details (${previewPrice} ${selectedRail?.coin || 'USDC'})`}
            </button>
          </div>

          {/* Right: Transfer Details & Tx Hash Verification */}
          <div className="lg:col-span-6 rounded-xl bg-[#0F1624] border border-[#1E293B] p-5 space-y-4">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>3. Transfer Details</span>
            </h2>

            {!activeInvoice ? (
              <div className="rounded-xl bg-[#0A0F1A] border border-dashed border-[#1E293B] p-6 text-center space-y-2 text-xs text-slate-400">
                <Clock className="w-6 h-6 mx-auto text-slate-500" />
                <div>
                  Select a plan and network on the left, then click{' '}
                  <strong className="text-slate-200">Generate Payment Details</strong> to view the
                  exact transfer amount and receiving wallet address.
                </div>
              </div>
            ) : (
              <div data-testid="billing-transfer-details" className="space-y-3.5">
                <div className="rounded-xl bg-[#0A0F1A] border border-[#1E293B] divide-y divide-[#1E293B] text-xs">
                  <div className="p-3 flex items-center justify-between">
                    <span className="text-slate-400">Asset</span>
                    <span data-testid="invoice-coin" className="font-mono font-bold text-white">
                      {activeInvoice.coin}
                    </span>
                  </div>

                  <div className="p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Network</span>
                      <span
                        data-testid="invoice-network"
                        className="font-mono font-bold text-sky-300"
                      >
                        {activeInvoice.network}
                      </span>
                    </div>
                    {activeInvoiceRail?.warning_note && (
                      <div className="rounded-lg bg-amber-500/15 border border-amber-500/30 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <span>{activeInvoiceRail.warning_note}</span>
                      </div>
                    )}
                  </div>

                  <div className="p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-slate-400 text-[11px]">Exact Amount to Send</div>
                      <div
                        data-testid="invoice-expected-amount"
                        className="font-mono text-base font-black text-emerald-400 mt-0.5"
                      >
                        {activeInvoice.expected_amount} {activeInvoice.coin}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('amount', String(activeInvoice.expected_amount))}
                      className="px-2.5 py-1.5 rounded-lg bg-[#162238] text-slate-200 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedField === 'amount' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>Copy</span>
                    </button>
                  </div>

                  <div className="p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400 text-[11px]">Wallet Address</span>
                      <button
                        type="button"
                        onClick={() => handleCopy('address', activeInvoice.wallet_address)}
                        className="px-2 py-1 rounded bg-[#162238] text-slate-200 hover:text-white inline-flex items-center gap-1 text-[11px] cursor-pointer"
                      >
                        {copiedField === 'address' ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>Copy</span>
                      </button>
                    </div>
                    <div
                      data-testid="invoice-wallet-address"
                      className="font-mono text-xs text-white break-all bg-[#0F1624] border border-[#1E293B] rounded-lg p-2.5"
                    >
                      {activeInvoice.wallet_address}
                    </div>
                  </div>
                </div>

                {activeInvoice.status !== 'VERIFIED' ? (
                  <form onSubmit={handleVerifyPayment} className="space-y-2.5">
                    <label className="block text-xs font-semibold text-slate-300">
                      Paste Transaction Hash (TxID) after sending
                    </label>
                    <input
                      type="text"
                      required
                      data-testid="billing-tx-hash-input"
                      value={txHashInput}
                      onChange={(e) => setTxHashInput(e.target.value)}
                      placeholder={
                        activeInvoice.network_type === 'EVM'
                          ? '0x...'
                          : 'Paste transaction signature / hash...'
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="submit"
                      disabled={verifyingTx || !txHashInput.trim()}
                      data-testid="billing-verify-payment-btn"
                      className="w-full py-2 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    >
                      {verifyingTx ? 'Verifying On-Chain...' : 'Verify Payment & Activate Plan'}
                    </button>
                  </form>
                ) : (
                  <div className="rounded-lg bg-emerald-500/15 border border-emerald-500/30 p-3 text-xs text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Invoice verified! {activeInvoice.plan_tier} subscription activated.
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* User Invoice History */}
        <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Recent Billing Invoices
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1E293B] text-slate-400 text-[11px]">
                <tr>
                  <th className="p-2.5">Date</th>
                  <th className="p-2.5">Plan</th>
                  <th className="p-2.5">Amount</th>
                  <th className="p-2.5">Network</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5">Transaction</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-4 text-center text-slate-400">
                      No billing invoices yet.
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => {
                    const matchedRail = rails.find((r) => r.id === inv.rail_id);
                    const url = formatExplorerTxUrl(
                      matchedRail?.explorer_tx_url_template,
                      inv.tx_hash
                    );
                    return (
                      <tr key={inv.id} className="hover:bg-[#162238]/30">
                        <td className="p-2.5 font-mono text-[11px] text-slate-400">
                          {String(inv.created_at || '').slice(0, 16).replace('T', ' ')}
                        </td>
                        <td className="p-2.5 font-mono text-white">
                          {inv.plan_tier} ({inv.billing_cycle})
                        </td>
                        <td className="p-2.5 font-mono text-emerald-300">
                          {inv.expected_amount} {inv.coin}
                        </td>
                        <td className="p-2.5 font-mono text-slate-300">{inv.network}</td>
                        <td className="p-2.5">
                          <span
                            className={`px-2 py-0.5 rounded border font-mono text-[10px] font-bold ${
                              inv.status === 'VERIFIED'
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : inv.status === 'MANUAL_REVIEW' || inv.status === 'SUBMITTED'
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                : inv.status === 'REJECTED' || inv.status === 'EXPIRED'
                                ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                : 'bg-[#0A0F1A] text-slate-300 border-[#1E293B]'
                            }`}
                          >
                            {inv.status}
                          </span>
                        </td>
                        <td className="p-2.5 font-mono text-[11px]">
                          {inv.tx_hash ? (
                            <div className="inline-flex items-center gap-2">
                              {url ? (
                                <a
                                  href={url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                                >
                                  <span>{inv.tx_hash.slice(0, 10)}…</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              ) : (
                                <span>{inv.tx_hash.slice(0, 12)}…</span>
                              )}
                              {inv.status === 'SUBMITTED' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveInvoice(inv);
                                    setTxHashInput(inv.tx_hash || '');
                                  }}
                                  className="text-amber-300 hover:underline cursor-pointer"
                                >
                                  Re-check
                                </button>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setActiveInvoice(inv)}
                              className="text-sky-400 hover:underline cursor-pointer"
                            >
                              Resume
                            </button>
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
      </main>
    </div>
  );
}
