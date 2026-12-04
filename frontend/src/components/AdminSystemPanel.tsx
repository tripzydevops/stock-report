'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Sliders,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Layers,
} from 'lucide-react';
import {
  DEFAULT_PLANS,
  DEFAULT_SYSTEM_SETTINGS,
  type PlanEntitlement,
  type SystemSettingsState,
} from '../lib/saasControls';

interface AdminSystemPanelProps {
  buildHeaders: (json?: boolean) => Record<string, string>;
  language: string;
}

interface AiUsageSummary {
  callsToday: number;
  calls7d: number;
  blocked7d: number;
  activeUsers7d: number;
  byEndpoint: Record<string, number>;
  byPlan: Record<string, number>;
  recentLogs: Array<{
    id: string;
    user_email: string | null;
    client_key: string | null;
    endpoint: string;
    plan_tier: string;
    outcome: string;
    created_at: string;
  }>;
}

export default function AdminSystemPanel({ buildHeaders, language }: AdminSystemPanelProps) {
  const isTr = language === 'tr';

  const [settings, setSettings] = useState<SystemSettingsState>(DEFAULT_SYSTEM_SETTINGS);
  const [plans, setPlans] = useState<PlanEntitlement[]>([
    DEFAULT_PLANS.FREE as PlanEntitlement,
    DEFAULT_PLANS.PRO as PlanEntitlement,
    DEFAULT_PLANS.PRO_PLUS as PlanEntitlement,
  ]);
  const [savingPlanTier, setSavingPlanTier] = useState<string | null>(null);
  const [planMessage, setPlanMessage] = useState<string | null>(null);

  const [reason, setReason] = useState('');
  const [aiUsage, setAiUsage] = useState<AiUsageSummary>({
    callsToday: 0,
    calls7d: 0,
    blocked7d: 0,
    activeUsers7d: 0,
    byEndpoint: {},
    byPlan: {},
    recentLogs: [],
  });

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fetchSystem = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [sysRes, plansRes] = await Promise.all([
        fetch('/api/admin/system', { headers: buildHeaders() }),
        fetch('/api/admin/plans', { headers: buildHeaders() }),
      ]);
      const data = await sysRes.json();
      if (!sysRes.ok) {
        setErrorMsg(data?.error || `HTTP ${sysRes.status}`);
        return;
      }
      if (data.settings) setSettings(data.settings);
      if (data.aiUsage) setAiUsage(data.aiUsage);
      if (Array.isArray(data.plans) && data.plans.length > 0) {
        setPlans(data.plans);
      } else if (plansRes.ok) {
        const plansJson = await plansRes.json();
        if (Array.isArray(plansJson?.plans) && plansJson.plans.length > 0) {
          setPlans(plansJson.plans);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed loading system settings');
    } finally {
      setLoading(false);
    }
  }, [buildHeaders]);

  useEffect(() => {
    fetchSystem();
  }, [fetchSystem]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/admin/system', {
        method: 'PATCH',
        headers: buildHeaders(true),
        body: JSON.stringify({
          ...settings,
          reason: reason.trim() || 'Admin Console system settings update',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      if (data.settings) setSettings(data.settings);
      setReason('');
      setSuccessMsg('System feature flags & AI quotas saved.');
      await fetchSystem();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed saving system settings');
    } finally {
      setSaving(false);
    }
  };

  const handlePlanFieldChange = (
    tier: PlanEntitlement['tier'],
    field: keyof PlanEntitlement,
    value: string | number | null
  ) => {
    setPlans((prev) =>
      prev.map((p) => (p.tier === tier ? { ...p, [field]: value } : p))
    );
  };

  const handleSavePlan = async (plan: PlanEntitlement) => {
    if (savingPlanTier) return;
    setSavingPlanTier(plan.tier);
    setErrorMsg(null);
    setPlanMessage(null);
    try {
      const res = await fetch('/api/admin/plans', {
        method: 'PATCH',
        headers: buildHeaders(true),
        body: JSON.stringify({
          tier: plan.tier,
          display_name: plan.display_name,
          portfolio_limit: plan.portfolio_limit,
          watchlist_limit: plan.watchlist_limit,
          ai_monthly_limit: plan.ai_monthly_limit,
          monthly_price_usd: plan.monthly_price_usd,
          yearly_price_usd: plan.yearly_price_usd,
          reason: `Updated entitlements for ${plan.tier}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      setPlanMessage(`Saved entitlements for ${plan.display_name} (${plan.tier}).`);
      await fetchSystem();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed saving plan entitlements');
    } finally {
      setSavingPlanTier(null);
    }
  };

  return (
    <div data-testid="admin-tab-system" className="space-y-6">
      {/* Feature Flags & AI Quotas Form */}
      <form
        data-testid="admin-system-flags-form"
        onSubmit={handleSaveSettings}
        className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Sliders className="w-4 h-4 text-sky-400" />
              <span>
                {isTr
                  ? 'Özellik Anahtarları & AI Günlük Limitleri'
                  : 'Platform Feature Flags & AI Daily Quotas'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Control maintenance write-lock, registrations, crypto checkout, dividend sync, cash-flow strategy, and daily AI caps.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchSystem}
            className="p-2 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-slate-300 hover:text-white cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {errorMsg && (
          <div className="px-3.5 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <label className="rounded-xl bg-[#0A0F1A] border border-[#1E293B] p-3.5 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="font-bold text-white">Maintenance Mode</div>
              <div className="text-[11px] text-slate-400">Banner + block non-admin writes</div>
            </div>
            <input
              type="checkbox"
              data-testid="flag-maintenance-mode"
              checked={settings.maintenance_mode}
              onChange={(e) =>
                setSettings((p) => ({ ...p, maintenance_mode: e.target.checked }))
              }
              className="w-4 h-4 cursor-pointer"
            />
          </label>

          <label className="rounded-xl bg-[#0A0F1A] border border-[#1E293B] p-3.5 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="font-bold text-white">Allow New Signups</div>
              <div className="text-[11px] text-slate-400">Enable Sign Up in AuthModal</div>
            </div>
            <input
              type="checkbox"
              data-testid="flag-signups-enabled"
              checked={settings.signups_enabled}
              onChange={(e) =>
                setSettings((p) => ({ ...p, signups_enabled: e.target.checked }))
              }
              className="w-4 h-4 cursor-pointer"
            />
          </label>

          <label className="rounded-xl bg-[#0A0F1A] border border-[#1E293B] p-3.5 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="font-bold text-white">AI Copilot Enabled</div>
              <div className="text-[11px] text-slate-400">Global AI endpoints toggle</div>
            </div>
            <input
              type="checkbox"
              data-testid="flag-ai-enabled"
              checked={settings.ai_copilot_enabled}
              onChange={(e) =>
                setSettings((p) => ({ ...p, ai_copilot_enabled: e.target.checked }))
              }
              className="w-4 h-4 cursor-pointer"
            />
          </label>

          <label className="rounded-xl bg-[#0A0F1A] border border-[#1E293B] p-3.5 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="font-bold text-white">Crypto Checkout</div>
              <div className="text-[11px] text-slate-400">Allow new invoices on /billing</div>
            </div>
            <input
              type="checkbox"
              data-testid="flag-crypto-checkout"
              checked={settings.crypto_checkout_enabled}
              onChange={(e) =>
                setSettings((p) => ({ ...p, crypto_checkout_enabled: e.target.checked }))
              }
              className="w-4 h-4 cursor-pointer"
            />
          </label>

          <label className="rounded-xl bg-[#0A0F1A] border border-[#1E293B] p-3.5 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="font-bold text-white">Dividend Sync</div>
              <div className="text-[11px] text-slate-400">Scheduled & cron scraper runs</div>
            </div>
            <input
              type="checkbox"
              data-testid="flag-dividend-sync"
              checked={settings.dividend_sync_enabled}
              onChange={(e) =>
                setSettings((p) => ({ ...p, dividend_sync_enabled: e.target.checked }))
              }
              className="w-4 h-4 cursor-pointer"
            />
          </label>

          <label className="rounded-xl bg-[#0A0F1A] border border-[#1E293B] p-3.5 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="font-bold text-white">Cash-Flow Strategy v1.1</div>
              <div className="text-[11px] text-slate-400">Dividend Strategy Lab view</div>
            </div>
            <input
              type="checkbox"
              data-testid="flag-cashflow-strategy"
              checked={settings.new_feature_cashflow_strategy}
              onChange={(e) =>
                setSettings((p) => ({ ...p, new_feature_cashflow_strategy: e.target.checked }))
              }
              className="w-4 h-4 cursor-pointer"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div className="md:col-span-2">
            <label className="block text-[11px] text-slate-400 mb-1">
              Maintenance Banner Message
            </label>
            <input
              type="text"
              data-testid="flag-maintenance-message"
              value={settings.maintenance_message}
              onChange={(e) =>
                setSettings((p) => ({ ...p, maintenance_message: e.target.value }))
              }
              placeholder="Scheduled maintenance window in progress..."
              className="w-full px-3 py-1.5 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-amber-300"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">FREE Daily AI Quota</label>
            <input
              type="number"
              min={0}
              max={10000}
              data-testid="quota-limit-free"
              value={settings.ai_daily_limit_free}
              onChange={(e) =>
                setSettings((p) => ({ ...p, ai_daily_limit_free: Number(e.target.value || 0) }))
              }
              className="w-full px-3 py-1.5 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-white font-mono"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">PRO Quota</label>
              <input
                type="number"
                min={0}
                max={10000}
                data-testid="quota-limit-pro"
                value={settings.ai_daily_limit_pro}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, ai_daily_limit_pro: Number(e.target.value || 0) }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-emerald-300 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">PRO+ Quota</label>
              <input
                type="number"
                min={0}
                max={10000}
                data-testid="quota-limit-pro-plus"
                value={settings.ai_daily_limit_pro_plus}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    ai_daily_limit_pro_plus: Number(e.target.value || 0),
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-sky-300 font-mono"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1E293B]">
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Optional audit note..."
            className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-xs text-slate-200"
          />
          <button
            type="submit"
            disabled={saving}
            data-testid="admin-save-system-btn"
            className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save System Settings'}
          </button>
        </div>
      </form>

      {/* Plan Entitlements & Pricing Editor (public.plans) */}
      <div
        data-testid="admin-plans-editor"
        className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Layers className="w-4 h-4 text-amber-400" />
              <span>Plan Entitlements & Pricing (`public.plans`)</span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Single source of truth enforced by `/api/portfolio/positions`, `/api/watchlist`, AI quotas, and `/billing` pricing. Leave limit blank for Unlimited.
            </p>
          </div>
        </div>

        {planMessage && (
          <div className="px-3.5 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{planMessage}</span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1E293B] text-slate-400 text-[11px]">
              <tr>
                <th className="p-2.5">Tier</th>
                <th className="p-2.5">Display Name</th>
                <th className="p-2.5">Portfolio Limit</th>
                <th className="p-2.5">Watchlist Limit</th>
                <th className="p-2.5">Monthly AI</th>
                <th className="p-2.5">USD / Mo</th>
                <th className="p-2.5">USD / Yr</th>
                <th className="p-2.5 text-right">Save</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]">
              {plans.map((p) => (
                <tr key={p.tier} data-testid={`admin-plan-row-${p.tier}`}>
                  <td className="p-2.5 font-mono font-bold text-white">{p.tier}</td>
                  <td className="p-2.5">
                    <input
                      type="text"
                      value={p.display_name}
                      onChange={(e) => handlePlanFieldChange(p.tier, 'display_name', e.target.value)}
                      className="w-32 px-2 py-1 rounded bg-[#0A0F1A] border border-[#1E293B] text-white"
                    />
                  </td>
                  <td className="p-2.5">
                    <input
                      type="number"
                      min={1}
                      data-testid={`admin-plan-portfolio-${p.tier}`}
                      value={p.portfolio_limit ?? ''}
                      placeholder="Unlimited"
                      onChange={(e) =>
                        handlePlanFieldChange(
                          p.tier,
                          'portfolio_limit',
                          e.target.value === '' ? null : Number(e.target.value)
                        )
                      }
                      className="w-24 px-2 py-1 rounded bg-[#0A0F1A] border border-[#1E293B] text-white font-mono"
                    />
                  </td>
                  <td className="p-2.5">
                    <input
                      type="number"
                      min={1}
                      value={p.watchlist_limit ?? ''}
                      placeholder="Unlimited"
                      onChange={(e) =>
                        handlePlanFieldChange(
                          p.tier,
                          'watchlist_limit',
                          e.target.value === '' ? null : Number(e.target.value)
                        )
                      }
                      className="w-24 px-2 py-1 rounded bg-[#0A0F1A] border border-[#1E293B] text-white font-mono"
                    />
                  </td>
                  <td className="p-2.5">
                    <input
                      type="number"
                      min={0}
                      data-testid={`admin-plan-ai-monthly-${p.tier}`}
                      value={p.ai_monthly_limit}
                      onChange={(e) =>
                        handlePlanFieldChange(p.tier, 'ai_monthly_limit', Number(e.target.value || 0))
                      }
                      className="w-24 px-2 py-1 rounded bg-[#0A0F1A] border border-[#1E293B] text-sky-300 font-mono"
                    />
                  </td>
                  <td className="p-2.5">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={p.monthly_price_usd}
                      onChange={(e) =>
                        handlePlanFieldChange(p.tier, 'monthly_price_usd', Number(e.target.value || 0))
                      }
                      className="w-20 px-2 py-1 rounded bg-[#0A0F1A] border border-[#1E293B] text-emerald-300 font-mono"
                    />
                  </td>
                  <td className="p-2.5">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={p.yearly_price_usd}
                      onChange={(e) =>
                        handlePlanFieldChange(p.tier, 'yearly_price_usd', Number(e.target.value || 0))
                      }
                      className="w-20 px-2 py-1 rounded bg-[#0A0F1A] border border-[#1E293B] text-emerald-300 font-mono"
                    />
                  </td>
                  <td className="p-2.5 text-right">
                    <button
                      type="button"
                      disabled={savingPlanTier === p.tier}
                      data-testid={`admin-save-plan-${p.tier}`}
                      onClick={() => handleSavePlan(p)}
                      className="px-3 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                    >
                      {savingPlanTier === p.tier ? 'Saving...' : 'Save'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* AI Usage & Cost Telemetry */}
      <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          <span>AI Copilot Usage & Quota Telemetry (Last 7 Days)</span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg bg-[#0A0F1A] border border-[#1E293B] p-3">
            <div className="text-[11px] text-slate-400">Allowed Today (UTC)</div>
            <div data-testid="ai-usage-today" className="text-lg font-black text-white font-mono mt-0.5">
              {aiUsage.callsToday}
            </div>
          </div>
          <div className="rounded-lg bg-[#0A0F1A] border border-[#1E293B] p-3">
            <div className="text-[11px] text-slate-400">Allowed (7d)</div>
            <div data-testid="ai-usage-7d" className="text-lg font-black text-emerald-400 font-mono mt-0.5">
              {aiUsage.calls7d}
            </div>
          </div>
          <div className="rounded-lg bg-[#0A0F1A] border border-[#1E293B] p-3">
            <div className="text-[11px] text-slate-400">Blocked / Quota Hit (7d)</div>
            <div data-testid="ai-usage-blocked" className="text-lg font-black text-amber-400 font-mono mt-0.5">
              {aiUsage.blocked7d}
            </div>
          </div>
          <div className="rounded-lg bg-[#0A0F1A] border border-[#1E293B] p-3">
            <div className="text-[11px] text-slate-400">Active AI Actors (7d)</div>
            <div className="text-lg font-black text-sky-400 font-mono mt-0.5">
              {aiUsage.activeUsers7d}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1E293B] text-slate-400 text-[11px]">
              <tr>
                <th className="p-2.5">Timestamp</th>
                <th className="p-2.5">Actor</th>
                <th className="p-2.5">Endpoint</th>
                <th className="p-2.5">Plan</th>
                <th className="p-2.5">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]">
              {aiUsage.recentLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-4 text-center text-slate-400">
                    No AI Copilot requests logged in the last 7 days.
                  </td>
                </tr>
              ) : (
                aiUsage.recentLogs.slice(0, 20).map((log) => (
                  <tr key={log.id} className="hover:bg-[#162238]/30">
                    <td className="p-2.5 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                      {String(log.created_at || '').slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="p-2.5 font-mono text-[11px] text-slate-200">
                      {log.user_email || log.client_key || 'anonymous'}
                    </td>
                    <td className="p-2.5 font-mono text-[11px] text-sky-300">{log.endpoint}</td>
                    <td className="p-2.5 font-mono text-[11px] text-white">{log.plan_tier}</td>
                    <td className="p-2.5">
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border ${
                          log.outcome === 'ALLOWED'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {log.outcome}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
