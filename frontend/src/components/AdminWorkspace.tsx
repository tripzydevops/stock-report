'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Shield,
  ArrowLeft,
  RefreshCw,
  Activity,
  Database,
  FileCheck2,
  Users,
  AlertTriangle,
  CheckCircle2,
  Coins,
  Play,
  Search,
  Lock,
  Sliders,
  TrendingUp,
  FlaskConical,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import DividendOpsDashboard from './DividendOpsDashboard';
import AdminBillingPanel from './AdminBillingPanel';
import AdminUsersPanel from './AdminUsersPanel';
import AdminSystemPanel from './AdminSystemPanel';
import AdminBacktestPanel from './AdminBacktestPanel';
import AdminSignalsUnderTestPanel from './AdminSignalsUnderTestPanel';
import type {
  AdminOverviewResponse,
  AdminCatalogAssetItem,
  AdminAuditLogEntry,
} from '../lib/adminHandlers';

type AdminTab = 'overview' | 'data-ops' | 'catalog' | 'backtest' | 'signals-test' | 'users' | 'billing' | 'system' | 'audit-logs';

export default function AdminWorkspace() {
  const { user, session, isAdmin, isDemoMode, isLoading } = useAuth();
  const { language } = useLanguage();
  const isTr = language === 'tr';

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  // Asset Catalog state
  const [catalogItems, setCatalogItems] = useState<AdminCatalogAssetItem[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogMarket, setCatalogMarket] = useState<'ALL' | 'BIST' | 'US' | 'TEFAS'>('ALL');
  const [missingSectorOnly, setMissingSectorOnly] = useState(false);
  const [sectorDrafts, setSectorDrafts] = useState<Record<string, string>>({});
  const [activeDrafts, setActiveDrafts] = useState<Record<string, boolean>>({});
  const [savingAssetId, setSavingAssetId] = useState<string | null>(null);
  const [catalogSavedId, setCatalogSavedId] = useState<string | null>(null);

  // Audit Logs state
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  // Manual dividend sync trigger state
  const [syncTriggering, setSyncTriggering] = useState(false);
  const [syncTriggerMessage, setSyncTriggerMessage] = useState<string | null>(null);

  const authorized = Boolean(!isLoading && user && !isDemoMode && isAdmin);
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

  const fetchOverview = useCallback(async () => {
    if (!authorized) return;
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const res = await fetch('/api/admin/overview', { headers: buildHeaders() });
      const data = await res.json();
      if (!res.ok) {
        setOverviewError(data?.error || `HTTP ${res.status}`);
        return;
      }
      setOverview(data as AdminOverviewResponse);
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Failed to load admin overview');
    } finally {
      setLoadingOverview(false);
    }
  }, [authorized, buildHeaders]);

  const fetchCatalog = useCallback(async () => {
    if (!authorized) return;
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const params = new URLSearchParams();
      if (catalogSearch.trim()) params.set('q', catalogSearch.trim());
      if (catalogMarket !== 'ALL') params.set('market', catalogMarket);
      if (missingSectorOnly) params.set('missing_sector', 'true');
      params.set('limit', '100');

      const res = await fetch(`/api/admin/catalog?${params.toString()}`, {
        headers: buildHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        setCatalogError(data?.error || `HTTP ${res.status}`);
        return;
      }
      const items: AdminCatalogAssetItem[] = Array.isArray(data.items) ? data.items : [];
      setCatalogItems(items);
      const nextSectors: Record<string, string> = {};
      const nextActive: Record<string, boolean> = {};
      for (const item of items) {
        nextSectors[item.id] = item.sector || '';
        nextActive[item.id] = item.is_active !== false;
      }
      setSectorDrafts(nextSectors);
      setActiveDrafts(nextActive);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Failed to load asset catalog');
    } finally {
      setLoadingCatalog(false);
    }
  }, [authorized, buildHeaders, catalogSearch, catalogMarket, missingSectorOnly]);

  const fetchAuditLogs = useCallback(async () => {
    if (!authorized) return;
    setLoadingAudit(true);
    setAuditError(null);
    try {
      const res = await fetch('/api/admin/audit-logs?limit=50', { headers: buildHeaders() });
      const data = await res.json();
      if (!res.ok) {
        setAuditError(data?.error || `HTTP ${res.status}`);
        return;
      }
      setAuditLogs(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Failed to load audit logs');
    } finally {
      setLoadingAudit(false);
    }
  }, [authorized, buildHeaders]);

  useEffect(() => {
    if (authorized) {
      fetchOverview();
    }
  }, [authorized, fetchOverview]);

  useEffect(() => {
    if (!authorized) return;
    if (activeTab === 'catalog') {
      fetchCatalog();
    } else if (activeTab === 'audit-logs') {
      fetchAuditLogs();
    }
  }, [authorized, activeTab, fetchCatalog, fetchAuditLogs]);

  const handleSaveCatalogItem = async (item: AdminCatalogAssetItem) => {
    if (!authorized || savingAssetId) return;
    setSavingAssetId(item.id);
    setCatalogError(null);
    setCatalogSavedId(null);
    try {
      const res = await fetch('/api/admin/catalog', {
        method: 'PATCH',
        headers: buildHeaders(true),
        body: JSON.stringify({
          id: item.id,
          sector: sectorDrafts[item.id] ?? '',
          is_active: activeDrafts[item.id] ?? item.is_active,
          reason: `Admin console update for ${item.symbol}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCatalogError(data?.error || `HTTP ${res.status}`);
        return;
      }
      setCatalogSavedId(item.id);
      await fetchCatalog();
      await fetchOverview();
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Failed saving asset');
    } finally {
      setSavingAssetId(null);
    }
  };

  const handleTriggerDividendSync = async () => {
    if (!authorized || syncTriggering) return;
    setSyncTriggering(true);
    setSyncTriggerMessage(null);
    try {
      const res = await fetch('/api/sync/dividends', {
        method: 'POST',
        headers: buildHeaders(true),
      });
      const data = await res.json();
      if (!res.ok) {
        setSyncTriggerMessage(`Sync error: ${data?.error || `HTTP ${res.status}`}`);
      } else {
        setSyncTriggerMessage(
          `Sync completed (${data?.status || 'OK'}): processed ${data?.recordsProcessed ?? data?.auditedCount ?? 0}`
        );
      }
      await fetchOverview();
    } catch (err) {
      setSyncTriggerMessage(err instanceof Error ? err.message : 'Sync trigger failed');
    } finally {
      setSyncTriggering(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#0A0F1A] text-slate-200 flex items-center justify-center p-6">
        <div className="text-sm font-mono text-slate-400">
          {isTr ? 'Yönetici oturumu doğrulanıyor...' : 'Verifying admin session...'}
        </div>
      </div>
    );
  }

  if (!authorized) {
    return (
      <div
        data-testid="admin-access-denied"
        className="min-h-screen bg-[#0A0F1A] text-slate-100 flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full rounded-2xl bg-[#0F1624] border border-[#1E293B] p-6 text-center space-y-4 shadow-2xl">
          <div className="w-12 h-12 mx-auto rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-black text-white">
            {isTr ? 'Yönetici Erişimi Gerekli (403)' : 'Admin Access Required (403)'}
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            {isTr
              ? 'Bu konsol yalnızca yetkili VektorFin yöneticilerine açıktır. Demo modunda veya standart kullanıcı hesabıyla erişilemez.'
              : 'This console is restricted to authorized VektorFin administrators. Demo mode and standard user accounts cannot access admin operations.'}
          </p>
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isTr ? "VektorFin'e Dön" : 'Back to VektorFin'}</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="admin-workspace" className="min-h-screen bg-[#0A0F1A] text-slate-100">
      {/* Top Admin Header */}
      <header className="border-b border-[#1E293B] bg-[#0F1624]/95 sticky top-0 z-30 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-black text-white truncate">
                {isTr ? 'VektorFin Yönetici Konsolu' : 'VektorFin Admin Console'}
              </h1>
              <div className="text-[11px] font-mono text-slate-400 truncate">
                {overview?.actor?.email || user?.email} ·{' '}
                <span className="text-amber-400 font-bold">
                  {overview?.actor?.role || 'ADMIN'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                fetchOverview();
                if (activeTab === 'catalog') fetchCatalog();
                if (activeTab === 'audit-logs') fetchAuditLogs();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#162238] border border-[#1E293B] hover:border-sky-500/40 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
              <span>{isTr ? 'Yenile' : 'Refresh'}</span>
            </button>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isTr ? 'Uygulamaya Dön' : 'Back to App'}</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Sub-navigation tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-[#1E293B] pb-3">
          {(
            [
              { id: 'overview', labelEn: 'Executive Overview', labelTr: 'Genel Bakış', icon: Activity },
              { id: 'data-ops', labelEn: 'Data Ops & Review Queue', labelTr: 'Veri Op. & İnceleme', icon: FileCheck2 },
              { id: 'catalog', labelEn: 'Asset Catalog & Sectors', labelTr: 'Varlık Kataloğu', icon: Database },
              { id: 'backtest', labelEn: 'DRIP Backtest', labelTr: 'DRIP Backtest', icon: TrendingUp },
              { id: 'signals-test', labelEn: 'Signals Under Test', labelTr: 'Test Sinyalleri', icon: FlaskConical },
              { id: 'users', labelEn: 'Users & Plans', labelTr: 'Kullanıcılar & Planlar', icon: Users },
              { id: 'billing', labelEn: 'Billing & Crypto', labelTr: 'Ödeme & Kripto', icon: Coins },
              { id: 'system', labelEn: 'AI & Feature Flags', labelTr: 'AI & Ayarlar', icon: Sliders },
              { id: 'audit-logs', labelEn: 'Admin Audit Logs', labelTr: 'Denetim Kayıtları', icon: Shield },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`admin-nav-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                  active
                    ? 'bg-sky-600 text-white border-sky-500'
                    : 'bg-[#0F1624] text-slate-300 border-[#1E293B] hover:border-slate-600'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{isTr ? tab.labelTr : tab.labelEn}</span>
              </button>
            );
          })}
        </div>

        {overviewError && (
          <div className="px-4 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{overviewError}</span>
          </div>
        )}

        {/* TAB 1: EXECUTIVE OVERVIEW */}
        {activeTab === 'overview' && (
          <div data-testid="admin-tab-overview" className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-1">
                <div className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">
                  Pipeline / Source Health
                </div>
                <div className="flex items-baseline gap-2">
                  <span
                    data-testid="admin-overview-pipeline-health"
                    className="text-xl font-black text-white"
                  >
                    {overview?.syncHealth?.healthStatus || '—'}
                  </span>
                  <span className="text-xs font-mono text-amber-400">
                    Source: {overview?.syncHealth?.sourceHealth || '—'}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-400">
                  7d fails: {overview?.syncHealth?.failedRuns7d ?? 0} · Age:{' '}
                  {overview?.syncHealth?.ageHours !== null && overview?.syncHealth?.ageHours !== undefined
                    ? `${overview.syncHealth.ageHours.toFixed(1)}h`
                    : 'N/A'}
                </div>
              </div>

              <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-1">
                <div className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">
                  Pending Review Queue
                </div>
                <div
                  data-testid="admin-overview-review-count"
                  className="text-xl font-black text-amber-400 font-mono tabular-nums"
                >
                  {overview?.syncHealth?.reviewQueueCount ?? 0}
                </div>
                <div className="text-[11px] text-slate-400">
                  Gross=Net & unverified dividend flags
                </div>
              </div>

              <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-1">
                <div className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">
                  Asset Catalog
                </div>
                <div
                  data-testid="admin-overview-active-assets"
                  className="text-xl font-black text-white font-mono tabular-nums"
                >
                  {overview?.catalog?.activeAssets ?? 0} / {overview?.catalog?.totalAssets ?? 0}
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  Missing sectors: {overview?.catalog?.missingSectorCount ?? 0} · BIST{' '}
                  {overview?.catalog?.byMarket?.BIST ?? 0} / US {overview?.catalog?.byMarket?.US ?? 0} / TEFAS{' '}
                  {overview?.catalog?.byMarket?.TEFAS ?? 0}
                </div>
              </div>

              <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-1">
                <div className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-sky-400" />
                  <span>Users & Activity</span>
                </div>
                <div
                  data-testid="admin-overview-users"
                  className="text-xl font-black text-white font-mono tabular-nums"
                >
                  {overview?.platform?.totalUsers ?? 0} users ({overview?.platform?.paidUsers ?? 0} paid)
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  Open Pos: {overview?.platform?.openPositionsCount ?? 0} · Signals:{' '}
                  {overview?.platform?.openSignalsCount ?? 0}
                </div>
              </div>
            </div>

            {/* Freshness + Crypto-Friendly SaaS Readiness */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-3">
                <div className="text-xs font-bold text-white uppercase tracking-wider">
                  Market Data Freshness
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs font-mono">
                  <div className="rounded-lg bg-[#0A0F1A] border border-[#1E293B] p-3">
                    <div className="text-[10px] text-slate-400">Latest Price</div>
                    <div className="mt-1 font-bold text-emerald-400">
                      {overview?.freshness?.latestPriceDate || 'N/A'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#0A0F1A] border border-[#1E293B] p-3">
                    <div className="text-[10px] text-slate-400">Latest FX</div>
                    <div className="mt-1 font-bold text-sky-400">
                      {overview?.freshness?.latestFxDate || 'N/A'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#0A0F1A] border border-[#1E293B] p-3">
                    <div className="text-[10px] text-slate-400">Reports ({overview?.platform?.reportsCount ?? 0})</div>
                    <div className="mt-1 font-bold text-slate-200">
                      {overview?.freshness?.latestReportAt
                        ? overview.freshness.latestReportAt.slice(0, 10)
                        : 'N/A'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-white uppercase tracking-wider">
                    <Coins className="w-4 h-4 text-emerald-400" />
                    <span>SaaS & Crypto Billing Readiness</span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold">
                    SCHEMA READY
                  </span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  `public.user_profiles` includes RBAC roles (`USER`, `SUPPORT`, `DATA_ADMIN`, `SUPER_ADMIN`), plan
                  tiers (`FREE`, `PRO`, `PRO_PLUS`), and crypto-native billing columns (`billing_provider` supporting{' '}
                  `nowpayments`, `coinbase_commerce`, `btcpay`, `x402`, plus `billing_asset` and `plan_expires_at`).
                </p>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DATA OPS & REVIEW QUEUE */}
        {activeTab === 'data-ops' && (
          <div data-testid="admin-tab-data-ops" className="space-y-4">
            <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-white">Manual Sync Controls</div>
                <div className="text-xs text-slate-400">
                  Trigger a live Yahoo/API dividend sync run or inspect and resolve flagged Gross=Net records below.
                </div>
                {syncTriggerMessage && (
                  <div className="mt-1.5 text-xs font-mono text-sky-400">{syncTriggerMessage}</div>
                )}
              </div>
              <button
                type="button"
                disabled={syncTriggering}
                data-testid="admin-trigger-dividend-sync"
                onClick={handleTriggerDividendSync}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{syncTriggering ? 'Running Sync...' : 'Run Dividend Sync'}</span>
              </button>
            </div>

            {overview?.syncHealth && (
              <DividendOpsDashboard
                syncHealth={overview.syncHealth}
                isAdmin={true}
                accessToken={accessToken}
                language={language}
                onRefreshStatus={fetchOverview}
              />
            )}
          </div>
        )}

        {/* TAB 3: ASSET CATALOG & SECTORS */}
        {activeTab === 'catalog' && (
          <div data-testid="admin-tab-catalog" className="space-y-4">
            <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    data-testid="catalog-search-input"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Search symbol, name, sector..."
                    className="pl-8 pr-3 py-1.5 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-xs text-white focus:outline-none focus:border-sky-500"
                  />
                </div>
                {(['ALL', 'BIST', 'US', 'TEFAS'] as const).map((mkt) => (
                  <button
                    key={mkt}
                    type="button"
                    onClick={() => setCatalogMarket(mkt)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      catalogMarket === mkt
                        ? 'bg-sky-600 text-white border-sky-500'
                        : 'bg-[#0A0F1A] text-slate-300 border-[#1E293B]'
                    }`}
                  >
                    {mkt}
                  </button>
                ))}
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer ml-2">
                  <input
                    type="checkbox"
                    checked={missingSectorOnly}
                    onChange={(e) => setMissingSectorOnly(e.target.checked)}
                    className="rounded border-slate-600"
                  />
                  <span>Missing Sector Only</span>
                </label>
              </div>
              <span className="text-xs font-mono text-slate-400">{catalogItems.length} assets</span>
            </div>

            {catalogError && (
              <div className="px-4 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
                {catalogError}
              </div>
            )}

            <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1E293B] text-slate-400 text-[11px]">
                  <tr>
                    <th className="p-3">Symbol</th>
                    <th className="p-3">Name</th>
                    <th className="p-3">Market / Class</th>
                    <th className="p-3">Sector</th>
                    <th className="p-3">Active</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E293B]">
                  {loadingCatalog ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-400">
                        Loading catalog...
                      </td>
                    </tr>
                  ) : catalogItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-400">
                        No assets match current filters.
                      </td>
                    </tr>
                  ) : (
                    catalogItems.map((row) => (
                      <tr key={row.id} data-testid={`catalog-row-${row.id}`} className="hover:bg-[#162238]/30">
                        <td className="p-3 font-mono font-bold text-white">{row.symbol}</td>
                        <td className="p-3 text-slate-300">{row.name}</td>
                        <td className="p-3 font-mono text-[11px] text-slate-400">
                          {row.market} · {row.asset_class} · {row.currency}
                        </td>
                        <td className="p-3">
                          <input
                            type="text"
                            data-testid={`catalog-sector-input-${row.id}`}
                            value={sectorDrafts[row.id] ?? ''}
                            onChange={(e) =>
                              setSectorDrafts((prev) => ({ ...prev, [row.id]: e.target.value }))
                            }
                            placeholder="Assign sector..."
                            className="w-44 px-2 py-1 rounded bg-[#0A0F1A] border border-[#1E293B] text-xs text-white focus:outline-none focus:border-sky-500"
                          />
                        </td>
                        <td className="p-3">
                          <input
                            type="checkbox"
                            data-testid={`catalog-active-toggle-${row.id}`}
                            checked={activeDrafts[row.id] ?? row.is_active}
                            onChange={(e) =>
                              setActiveDrafts((prev) => ({ ...prev, [row.id]: e.target.checked }))
                            }
                            className="rounded border-slate-600 cursor-pointer"
                          />
                        </td>
                        <td className="p-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            {catalogSavedId === row.id && (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                            )}
                            <button
                              type="button"
                              disabled={savingAssetId === row.id}
                              data-testid={`catalog-save-${row.id}`}
                              onClick={() => handleSaveCatalogItem(row)}
                              className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              {savingAssetId === row.id ? 'Saving...' : 'Save'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: USERS & PLANS */}
        {activeTab === 'users' && (
          <AdminUsersPanel
            buildHeaders={buildHeaders}
            language={language}
            onUsersUpdated={fetchOverview}
          />
        )}

        {/* TAB 5: BILLING & CRYPTO */}
        {activeTab === 'billing' && (
          <AdminBillingPanel buildHeaders={buildHeaders} language={language} />
        )}

        {/* TAB 6: AI & FEATURE FLAGS */}
        {activeTab === 'system' && (
          <AdminSystemPanel buildHeaders={buildHeaders} language={language} />
        )}

        {/* TAB 7: AUDIT LOGS */}
        {activeTab === 'audit-logs' && (
          <div data-testid="admin-tab-audit-logs" className="space-y-4">
            {auditError && (
              <div className="px-4 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
                {auditError}
              </div>
            )}

            <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] overflow-x-auto">
              <table data-testid="admin-audit-table" className="w-full text-left text-xs">
                <thead className="border-b border-[#1E293B] text-slate-400 text-[11px]">
                  <tr>
                    <th className="p-3">Timestamp</th>
                    <th className="p-3">Actor</th>
                    <th className="p-3">Action</th>
                    <th className="p-3">Target</th>
                    <th className="p-3">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E293B]">
                  {loadingAudit ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-slate-400">
                        Loading audit logs...
                      </td>
                    </tr>
                  ) : auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-slate-400">
                        No admin audit entries recorded yet.
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#162238]/30">
                        <td className="p-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                          {String(log.created_at || '').slice(0, 19).replace('T', ' ')}
                        </td>
                        <td className="p-3 font-mono text-[11px] text-slate-200">
                          {log.actor_email}{' '}
                          <span className="text-amber-400">({log.actor_role})</span>
                        </td>
                        <td className="p-3">
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30 font-mono text-[10px] font-bold">
                            {log.action}
                          </span>
                        </td>
                        <td className="p-3 font-mono text-[11px] text-slate-300">
                          {log.target_type}
                          {log.target_id ? `:${log.target_id}` : ''}
                        </td>
                        <td className="p-3 text-slate-300">{log.reason || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'backtest' && (
          <AdminBacktestPanel buildHeaders={buildHeaders} isTr={isTr} />
        )}

        {activeTab === 'signals-test' && (
          <AdminSignalsUnderTestPanel accessToken={accessToken} isTr={isTr} />
        )}
      </main>
    </div>
  );
}
