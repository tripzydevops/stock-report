'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  Search,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  Receipt,
} from 'lucide-react';
import type { AdminUserItem } from '../lib/saasControls';

interface AdminUsersPanelProps {
  buildHeaders: (json?: boolean) => Record<string, string>;
  language: string;
  onUsersUpdated?: () => void;
}

interface UsersSummary {
  totalUsers: number;
  activeUsers: number;
  suspendedUsers: number;
  paidUsers: number;
  byTier: { FREE: number; PRO: number; PRO_PLUS: number };
}

interface UserDraft {
  role: 'USER' | 'SUPPORT' | 'DATA_ADMIN' | 'SUPER_ADMIN';
  plan_tier: 'FREE' | 'PRO' | 'PRO_PLUS';
  account_status: 'ACTIVE' | 'SUSPENDED';
  plan_expires_at: string;
  reason: string;
}

export default function AdminUsersPanel({
  buildHeaders,
  language,
  onUsersUpdated,
}: AdminUsersPanelProps) {
  const isTr = language === 'tr';

  const [items, setItems] = useState<AdminUserItem[]>([]);
  const [summary, setSummary] = useState<UsersSummary>({
    totalUsers: 0,
    activeUsers: 0,
    suspendedUsers: 0,
    paidUsers: 0,
    byTier: { FREE: 0, PRO: 0, PRO_PLUS: 0 },
  });
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [savedUserId, setSavedUserId] = useState<string | null>(null);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [expandedInvoicesUserId, setExpandedInvoicesUserId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState<'ALL' | 'FREE' | 'PRO' | 'PRO_PLUS'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'SUSPENDED'>('ALL');
  const [drafts, setDrafts] = useState<Record<string, UserDraft>>({});

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      if (planFilter !== 'ALL') params.set('plan_tier', planFilter);
      if (statusFilter !== 'ALL') params.set('account_status', statusFilter);

      const res = await fetch(`/api/admin/users?${params.toString()}`, {
        headers: buildHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }

      const list: AdminUserItem[] = Array.isArray(data.items) ? data.items : [];
      setItems(list);
      if (data.summary) setSummary(data.summary);

      const nextDrafts: Record<string, UserDraft> = {};
      for (const u of list) {
        nextDrafts[u.user_id] = {
          role: u.role || 'USER',
          plan_tier: u.plan_tier || 'FREE',
          account_status: u.account_status || 'ACTIVE',
          plan_expires_at: u.plan_expires_at ? u.plan_expires_at.slice(0, 10) : '',
          reason: '',
        };
      }
      setDrafts(nextDrafts);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed loading users');
    } finally {
      setLoading(false);
    }
  }, [buildHeaders, search, planFilter, statusFilter]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const extendExpiry = (userId: string, days: number) => {
    setDrafts((prev) => {
      const current = prev[userId];
      if (!current) return prev;
      const baseMs =
        current.plan_expires_at && new Date(current.plan_expires_at).getTime() > Date.now()
          ? new Date(current.plan_expires_at).getTime()
          : Date.now();
      const nextIso = new Date(baseMs + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      return {
        ...prev,
        [userId]: { ...current, plan_expires_at: nextIso },
      };
    });
  };

  const handleSaveUser = async (user: AdminUserItem) => {
    const draft = drafts[user.user_id];
    if (!draft || savingUserId) return;

    setSavingUserId(user.user_id);
    setErrorMsg(null);
    setStatusMsg(null);
    setSavedUserId(null);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: buildHeaders(true),
        body: JSON.stringify({
          user_id: user.user_id,
          role: draft.role,
          plan_tier: draft.plan_tier,
          account_status: draft.account_status,
          plan_expires_at: draft.plan_expires_at
            ? new Date(`${draft.plan_expires_at}T23:59:59Z`).toISOString()
            : null,
          reason: draft.reason.trim() || `Admin user update for ${user.email || user.user_id}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      setSavedUserId(user.user_id);
      await fetchUsers();
      if (onUsersUpdated) onUsersUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed saving user');
    } finally {
      setSavingUserId(null);
    }
  };

  const handleResetAiUsage = async (user: AdminUserItem) => {
    if (savingUserId) return;
    setSavingUserId(user.user_id);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: buildHeaders(true),
        body: JSON.stringify({
          user_id: user.user_id,
          action: 'RESET_AI_USAGE',
          reason: `Manual AI quota reset for ${user.email || user.user_id}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      setStatusMsg(`Reset AI usage counter for ${user.email || user.user_id}.`);
      await fetchUsers();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed resetting AI usage');
    } finally {
      setSavingUserId(null);
    }
  };

  return (
    <div data-testid="admin-tab-users" className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-1">
          <div className="text-[11px] text-slate-400 uppercase font-semibold flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-sky-400" />
            <span>{isTr ? 'Toplam Kullanıcı' : 'Total Users'}</span>
          </div>
          <div data-testid="admin-users-total" className="text-xl font-black text-white font-mono">
            {summary.totalUsers}
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            FREE {summary.byTier.FREE} · PRO {summary.byTier.PRO} · PRO+ {summary.byTier.PRO_PLUS}
          </div>
        </div>

        <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-1">
          <div className="text-[11px] text-slate-400 uppercase font-semibold">
            {isTr ? 'Ücretli Üyeler' : 'Paid Subscribers'}
          </div>
          <div data-testid="admin-users-paid" className="text-xl font-black text-emerald-400 font-mono">
            {summary.paidUsers}
          </div>
          <div className="text-[11px] text-slate-400">PRO + PRO_PLUS</div>
        </div>

        <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-1">
          <div className="text-[11px] text-slate-400 uppercase font-semibold">
            {isTr ? 'Aktif Hesaplar' : 'Active Accounts'}
          </div>
          <div className="text-xl font-black text-white font-mono">{summary.activeUsers}</div>
          <div className="text-[11px] text-slate-400">Enabled status</div>
        </div>

        <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-1">
          <div className="text-[11px] text-slate-400 uppercase font-semibold">
            {isTr ? 'Askıya Alınanlar' : 'Suspended'}
          </div>
          <div className="text-xl font-black text-rose-400 font-mono">{summary.suspendedUsers}</div>
          <div className="text-[11px] text-slate-400">Blocked from AI & admin</div>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              data-testid="admin-users-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search email or user id..."
              className="pl-8 pr-3 py-1.5 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-xs text-white focus:outline-none focus:border-sky-500"
            />
          </div>

          {(['ALL', 'FREE', 'PRO', 'PRO_PLUS'] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setPlanFilter(tier)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                planFilter === tier
                  ? 'bg-sky-600 text-white border-sky-500'
                  : 'bg-[#0A0F1A] text-slate-300 border-[#1E293B]'
              }`}
            >
              {tier}
            </button>
          ))}

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'SUSPENDED')}
            className="px-2.5 py-1.5 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-xs text-slate-200"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="SUSPENDED">SUSPENDED</option>
          </select>
        </div>

        <button
          type="button"
          onClick={fetchUsers}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-xs text-slate-300 hover:text-white cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{items.length} users</span>
        </button>
      </div>

      {errorMsg && (
        <div className="px-4 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusMsg && (
        <div className="px-4 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Users Table */}
      <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#1E293B] text-slate-400 text-[11px]">
            <tr>
              <th className="p-3">User / Activity</th>
              <th className="p-3">Role</th>
              <th className="p-3">Plan Tier</th>
              <th className="p-3">Plan Expiry</th>
              <th className="p-3">Status</th>
              <th className="p-3">AI Calls (Mo / Today)</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1E293B]">
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-6 text-center text-slate-400">
                  Loading users...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-6 text-center text-slate-400">
                  No users match current filters.
                </td>
              </tr>
            ) : (
              items.map((u) => {
                const draft = drafts[u.user_id] || {
                  role: u.role,
                  plan_tier: u.plan_tier,
                  account_status: u.account_status,
                  plan_expires_at: u.plan_expires_at ? u.plan_expires_at.slice(0, 10) : '',
                  reason: '',
                };
                const recentInvoices = Array.isArray(u.recentInvoices) ? u.recentInvoices : [];
                const isExpanded = expandedInvoicesUserId === u.user_id;

                return (
                  <React.Fragment key={u.user_id}>
                    <tr
                      data-testid={`admin-user-row-${u.user_id}`}
                      className="hover:bg-[#162238]/30"
                    >
                      <td className="p-3">
                        <div className="font-mono font-bold text-white">{u.email || u.user_id}</div>
                        <div className="text-[10px] font-mono text-slate-400">
                          Joined {u.created_at ? u.created_at.slice(0, 10) : '—'}
                          {u.last_seen_at ? ` · Seen ${u.last_seen_at.slice(0, 10)}` : ''}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">
                          {u.billing_provider
                            ? `${u.billing_provider}${u.billing_asset ? ` · ${u.billing_asset}` : ''}`
                            : 'No billing method'}
                        </div>
                      </td>
                      <td className="p-3">
                        <select
                          data-testid={`admin-user-role-${u.user_id}`}
                          value={draft.role}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              [u.user_id]: { ...draft, role: e.target.value as UserDraft['role'] },
                            }))
                          }
                          className="px-2 py-1 rounded bg-[#0A0F1A] border border-[#1E293B] text-xs text-white font-mono"
                        >
                          <option value="USER">USER</option>
                          <option value="SUPPORT">SUPPORT</option>
                          <option value="DATA_ADMIN">DATA_ADMIN</option>
                          <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                        </select>
                      </td>
                      <td className="p-3">
                        <select
                          data-testid={`admin-user-plan-${u.user_id}`}
                          value={draft.plan_tier}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              [u.user_id]: {
                                ...draft,
                                plan_tier: e.target.value as UserDraft['plan_tier'],
                              },
                            }))
                          }
                          className="px-2 py-1 rounded bg-[#0A0F1A] border border-[#1E293B] text-xs text-emerald-300 font-mono"
                        >
                          <option value="FREE">FREE</option>
                          <option value="PRO">PRO</option>
                          <option value="PRO_PLUS">PRO_PLUS</option>
                        </select>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1">
                          <input
                            type="date"
                            value={draft.plan_expires_at}
                            onChange={(e) =>
                              setDrafts((p) => ({
                                ...p,
                                [u.user_id]: { ...draft, plan_expires_at: e.target.value },
                              }))
                            }
                            className="px-2 py-1 rounded bg-[#0A0F1A] border border-[#1E293B] text-[11px] font-mono text-slate-200"
                          />
                          <button
                            type="button"
                            onClick={() => extendExpiry(u.user_id, 30)}
                            className="px-1.5 py-1 rounded bg-[#162238] text-[10px] font-mono text-sky-300 hover:bg-sky-600 hover:text-white cursor-pointer"
                            title="Add 30 days"
                          >
                            +30d
                          </button>
                        </div>
                      </td>
                      <td className="p-3">
                        <select
                          data-testid={`admin-user-status-${u.user_id}`}
                          value={draft.account_status}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              [u.user_id]: {
                                ...draft,
                                account_status: e.target.value as UserDraft['account_status'],
                              },
                            }))
                          }
                          className={`px-2 py-1 rounded bg-[#0A0F1A] border border-[#1E293B] text-xs font-mono ${
                            draft.account_status === 'SUSPENDED' ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="SUSPENDED">SUSPENDED</option>
                        </select>
                      </td>
                      <td className="p-3 font-mono text-[11px] text-slate-300">
                        <span className="text-white font-bold">{u.aiCallsMonth ?? u.aiCalls7d}</span> / {u.aiCallsToday}
                      </td>
                      <td className="p-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {savedUserId === u.user_id && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          )}
                          <button
                            type="button"
                            disabled={savingUserId === u.user_id}
                            data-testid={`admin-user-reset-ai-${u.user_id}`}
                            onClick={() => handleResetAiUsage(u)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#162238] hover:bg-amber-600 text-amber-300 hover:text-white text-[11px] font-semibold cursor-pointer"
                            title="Reset AI monthly & daily usage counter"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reset AI</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`admin-user-invoices-toggle-${u.user_id}`}
                            onClick={() =>
                              setExpandedInvoicesUserId(isExpanded ? null : u.user_id)
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#162238] text-slate-300 hover:text-white text-[11px] font-semibold cursor-pointer"
                          >
                            <Receipt className="w-3 h-3" />
                            <span>Invoices ({recentInvoices.length})</span>
                          </button>
                          <button
                            type="button"
                            disabled={savingUserId === u.user_id}
                            data-testid={`admin-user-save-${u.user_id}`}
                            onClick={() => handleSaveUser(u)}
                            className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            {savingUserId === u.user_id ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr data-testid={`admin-user-invoices-panel-${u.user_id}`} className="bg-[#0A0F1A]">
                        <td colSpan={7} className="p-3">
                          {recentInvoices.length === 0 ? (
                            <div className="text-[11px] text-slate-400">
                              No billing invoices recorded for {u.email || u.user_id}.
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <div className="text-[11px] font-bold text-slate-300">
                                Recent Crypto Invoices ({u.email || u.user_id})
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                {recentInvoices.map((inv) => (
                                  <div
                                    key={inv.id}
                                    className="rounded-lg bg-[#0F1624] border border-[#1E293B] px-3 py-2 text-[11px] font-mono flex items-center justify-between gap-2"
                                  >
                                    <div>
                                      <span className="text-white font-bold">{inv.plan_tier}</span> ({inv.billing_cycle}) ·{' '}
                                      <span className="text-emerald-300">
                                        {inv.expected_amount} {inv.coin}
                                      </span>{' '}
                                      · {inv.network}
                                    </div>
                                    <span className="px-1.5 py-0.5 rounded bg-[#0A0F1A] border border-[#1E293B] text-[10px]">
                                      {inv.status}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
