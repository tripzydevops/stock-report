'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Database,
  RefreshCw,
  Clock,
  Lock,
} from 'lucide-react';
import type { DividendSyncRunRecord, SourceCoverageSummary } from '../lib/dividendMonitor';
import type { DividendReviewItem } from '../lib/dividendReviewHandler';
import type { SourceHealthStatus, SourceTelemetryMap } from '../lib/dividendSourceResilience';

export interface DividendOpsSyncHealth {
  healthStatus: 'HEALTHY' | 'DEGRADED' | 'CRITICAL';
  sourceHealth?: SourceHealthStatus;
  fintablesConsecutiveBlocks?: number;
  fintablesRepeatedlyBlocked?: boolean;
  latestSourceTelemetry?: SourceTelemetryMap | null;
  lastSuccessAt?: string | null;
  ageHours: number | null;
  reviewQueueCount: number;
  consecutiveFailures: number;
  failedRuns7d: number;
  alerts?: Array<{ severity: 'warning' | 'critical'; code: string; message: string }>;
  sourceCoverage?: SourceCoverageSummary;
  recentRuns?: DividendSyncRunRecord[];
}

interface DividendOpsDashboardProps {
  syncHealth: DividendOpsSyncHealth;
  isAdmin: boolean;
  accessToken?: string | null;
  language: 'tr' | 'en';
  onRefreshStatus?: () => void;
}

type ReviewFilter = 'PENDING' | 'RESOLVED' | 'IGNORED' | 'ALL';

const RUN_STATUS_STYLE: Record<string, string> = {
  SUCCESS: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  PARTIAL: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  RETRYING: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
  FAILED: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
};

const FAMILY_BAR_COLOR: Record<string, string> = {
  KAP_OFFICIAL: 'bg-emerald-500',
  FINTABLES_CONFIRMED: 'bg-teal-400',
  FINTABLES_NET_INFERRED: 'bg-sky-500',
  GROSS_ONLY_UNCONFIRMED: 'bg-amber-500',
  REVIEW_FLAGGED: 'bg-rose-500',
  YAHOO_PROXY: 'bg-slate-500',
  OTHER: 'bg-slate-600',
};

export default function DividendOpsDashboard({
  syncHealth,
  isAdmin,
  accessToken,
  language,
  onRefreshStatus,
}: DividendOpsDashboardProps) {
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('PENDING');
  const [reviewItems, setReviewItems] = useState<DividendReviewItem[]>([]);
  const [reviewCounts, setReviewCounts] = useState<{ pending: number; resolved: number; ignored: number }>({
    pending: syncHealth.reviewQueueCount || 0,
    resolved: 0,
    ignored: 0,
  });
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [netDrafts, setNetDrafts] = useState<Record<string, string>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const fetchReviewQueue = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingQueue(true);
    setQueueError(null);
    try {
      const headers: Record<string, string> = {};
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
      const res = await fetch(`/api/dividends/review?status=${reviewFilter}&limit=50`, { headers });
      const data = await res.json();
      if (!res.ok) {
        setQueueError(data?.error || `HTTP ${res.status}`);
        return;
      }
      const items: DividendReviewItem[] = Array.isArray(data.items) ? data.items : [];
      setReviewItems(items);
      if (data.counts) {
        setReviewCounts({
          pending: Number(data.counts.pending) || 0,
          resolved: Number(data.counts.resolved) || 0,
          ignored: Number(data.counts.ignored) || 0,
        });
      }
      setNetDrafts((prev) => {
        const next = { ...prev };
        for (const it of items) {
          if (next[it.id] === undefined) {
            next[it.id] =
              it.net_amount !== null && it.net_amount !== undefined ? String(it.net_amount) : '';
          }
        }
        return next;
      });
    } catch (err) {
      setQueueError(err instanceof Error ? err.message : 'Failed to load review queue');
    } finally {
      setLoadingQueue(false);
    }
  }, [isAdmin, accessToken, reviewFilter]);

  useEffect(() => {
    if (isAdmin) {
      fetchReviewQueue();
    }
  }, [isAdmin, fetchReviewQueue]);

  const handleReviewAction = async (
    item: DividendReviewItem,
    nextStatus: 'RESOLVED' | 'IGNORED' | 'PENDING'
  ) => {
    if (!isAdmin || submittingId) return;
    setSubmittingId(item.id);
    setQueueError(null);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }

      const payload: Record<string, unknown> = {
        id: item.id,
        review_status: nextStatus,
        resolution_notes: noteDrafts[item.id] ?? item.resolution_notes ?? undefined,
      };

      if (nextStatus === 'RESOLVED') {
        const parsedNet = Number(netDrafts[item.id]);
        if (Number.isFinite(parsedNet) && parsedNet > 0) {
          payload.net_amount = parsedNet;
          payload.is_confirmed = true;
        }
      }

      const res = await fetch('/api/dividends/review', {
        method: 'PATCH',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setQueueError(data?.error || `HTTP ${res.status}`);
        return;
      }

      await fetchReviewQueue();
      onRefreshStatus?.();
    } catch (err) {
      setQueueError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSubmittingId(null);
    }
  };

  const coverage = syncHealth.sourceCoverage;
  const recentRuns = Array.isArray(syncHealth.recentRuns) ? syncHealth.recentRuns : [];
  const totalRows = coverage?.totalRows || 0;
  const confirmedRows = coverage?.confirmedRows || 0;
  const confirmedPct = totalRows > 0 ? ((confirmedRows / totalRows) * 100).toFixed(1) : '0.0';
  const sourceHealth = syncHealth.sourceHealth || 'HEALTHY';
  const sourceTelemetry = syncHealth.latestSourceTelemetry || null;
  const activeAlerts = Array.isArray(syncHealth.alerts) ? syncHealth.alerts : [];
  const sourceEntries = sourceTelemetry
    ? (['fintables', 'temettuhisseleri', 'isyatirim'] as const)
        .map((key) => ({ key, entry: sourceTelemetry[key] }))
        .filter((item) => Boolean(item.entry))
    : [];

  return (
    <div
      data-testid="dividend-ops-dashboard"
      className="rounded-xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-4 space-y-5"
    >
      {/* Header + Quick Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#1E293B] pb-3">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-sky-400" />
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            {language === 'tr' ? 'Temettü Senkron Operasyon Paneli v1.1' : 'Dividend Sync Operations Panel v1.1'}
          </h4>
        </div>
        <button
          type="button"
          onClick={() => {
            onRefreshStatus?.();
            if (isAdmin) fetchReviewQueue();
          }}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-[#162238] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#1E293B] hover:border-sky-500/50 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{language === 'tr' ? 'Yenile' : 'Refresh'}</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {language === 'tr' ? 'Pipeline Sağlığı' : 'Pipeline Health'}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-base font-black text-slate-900 dark:text-white">
              {syncHealth.healthStatus}
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {syncHealth.ageHours !== null ? `${syncHealth.ageHours.toFixed(1)}h` : 'N/A'}
            </span>
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {language === 'tr' ? 'Kaynak Sağlığı' : 'Source Health'}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <span
              data-testid="ops-source-health"
              className={`text-base font-black ${
                sourceHealth === 'HEALTHY'
                  ? 'text-emerald-400'
                  : sourceHealth === 'DEGRADED'
                  ? 'text-amber-400'
                  : 'text-rose-400'
              }`}
            >
              {sourceHealth}
            </span>
            {(syncHealth.fintablesConsecutiveBlocks ?? 0) > 0 && (
              <span className="text-[10px] font-mono text-amber-400">
                ({syncHealth.fintablesConsecutiveBlocks}x blk)
              </span>
            )}
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {language === 'tr' ? 'Son 7 Gün Hata' : 'Failed Runs (7d)'}
          </div>
          <div
            data-testid="ops-failed-runs-7d"
            className={`mt-1 text-base font-black font-mono tabular-nums ${
              syncHealth.failedRuns7d > 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {syncHealth.failedRuns7d}
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {language === 'tr' ? 'Onaylı Kapsam' : 'Confirmed Coverage'}
          </div>
          <div className="mt-1 text-base font-black font-mono tabular-nums text-slate-900 dark:text-white">
            {confirmedRows.toLocaleString()} / {totalRows.toLocaleString()}{' '}
            <span className="text-xs font-semibold text-emerald-400">({confirmedPct}%)</span>
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {language === 'tr' ? 'Brüt=Net İnceleme' : 'Pending Review Queue'}
          </div>
          <div
            className={`mt-1 text-base font-black font-mono tabular-nums ${
              syncHealth.reviewQueueCount > 0 ? 'text-amber-400' : 'text-emerald-400'
            }`}
          >
            {syncHealth.reviewQueueCount}
          </div>
        </div>
      </div>

      {/* Active Operational Alerts */}
      {activeAlerts.length > 0 && (
        <div
          data-testid="ops-active-alerts"
          className="space-y-1.5"
        >
          {activeAlerts.map((alert, idx) => (
            <div
              key={`${alert.code}-${idx}`}
              className={`px-3 py-2 rounded-lg border text-xs flex items-center gap-2 ${
                alert.severity === 'critical'
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono font-bold text-[10px]">{alert.code}</span>
              <span>{alert.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Per-Source Resilience Telemetry */}
      {sourceEntries.length > 0 && (
        <div
          data-testid="ops-source-telemetry"
          className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-3.5 space-y-2.5"
        >
          <div className="text-xs font-bold text-slate-900 dark:text-white">
            {language === 'tr' ? 'Kaynak Dayanıklılık Telemetrisi' : 'Per-Source Resilience Telemetry'}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {sourceEntries.map(({ key, entry }) => {
              if (!entry) return null;
              const outcomeLabel =
                entry.outcome === 'SUCCESS'
                  ? 'OK'
                  : entry.outcome === 'CHALLENGED'
                  ? 'WAF Challenged'
                  : entry.outcome === 'PARSER_REGRESSION'
                  ? 'Parser Regression'
                  : entry.outcome === 'SKIPPED'
                  ? 'Skipped'
                  : 'Error';
              const badgeCls =
                entry.outcome === 'SUCCESS'
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                  : entry.outcome === 'CHALLENGED'
                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                  : entry.outcome === 'SKIPPED'
                  ? 'bg-slate-500/15 text-slate-400 border-slate-500/30'
                  : 'bg-rose-500/15 text-rose-400 border-rose-500/30';
              return (
                <div
                  key={key}
                  data-testid={`ops-source-card-${key}`}
                  className="rounded-lg bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] p-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase text-slate-900 dark:text-white">{key}</span>
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${badgeCls}`}>
                      {outcomeLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    <span>HTTP {entry.httpStatus || 0}</span>
                    <span>parsed: {entry.parsedCount}</span>
                  </div>
                  {entry.fallbackUsed && (
                    <div className="text-[10px] font-semibold text-sky-400">Fallback active</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Source Coverage Breakdown + Recent Runs */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Source Coverage */}
        <div
          data-testid="ops-source-coverage"
          className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <Database className="w-3.5 h-3.5 text-sky-400" />
              <span>{language === 'tr' ? 'Kaynak Kapsam Dağılımı' : 'Source Coverage Breakdown'}</span>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              {totalRows.toLocaleString()} {language === 'tr' ? 'kayıt' : 'rows'}
            </span>
          </div>

          <div className="space-y-2">
            {(coverage?.byFamily || []).map((bucket) => (
              <div key={bucket.family} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-700 dark:text-slate-200">{bucket.label}</span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {bucket.count.toLocaleString()} ({bucket.sharePct}%) ·{' '}
                    <span className="text-emerald-400">{bucket.confirmedCount} ✓</span>
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-[#162238] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${FAMILY_BAR_COLOR[bucket.family] || 'bg-slate-500'}`}
                    style={{ width: `${Math.min(100, Math.max(bucket.count > 0 ? 2 : 0, bucket.sharePct))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Sync Runs */}
        <div
          data-testid="ops-recent-runs"
          className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <Clock className="w-3.5 h-3.5 text-emerald-400" />
              <span>{language === 'tr' ? 'Son Senkron Çalışmaları' : 'Recent Sync Runs'}</span>
            </div>
            <span className="text-[11px] font-mono text-slate-400">{recentRuns.length}</span>
          </div>

          {recentRuns.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {language === 'tr'
                ? 'Henüz kayıtlı senkron çalışması bulunmuyor.'
                : 'No recorded sync runs yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto max-h-60 overflow-y-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#1E293B]">
                  <tr>
                    <th className="py-1.5 pr-2">Trigger</th>
                    <th className="py-1.5 pr-2">Status</th>
                    <th className="py-1.5 pr-2">Attempt</th>
                    <th className="py-1.5 pr-2 text-right">Proc / Upd / Fail</th>
                    <th className="py-1.5 text-right">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-[#1E293B]">
                  {recentRuns.slice(0, 10).map((run, idx) => {
                    const proc = run.records_processed ?? run.audited_count ?? 0;
                    const upd = run.records_upserted ?? run.upserted_count ?? 0;
                    const fail = run.records_failed ?? run.error_count ?? 0;
                    const attempt = run.attempt_number ?? 1;
                    const maxAtt = run.max_attempts ?? 3;
                    return (
                      <tr key={run.id || `${run.started_at}-${idx}`} className="text-slate-700 dark:text-slate-300">
                        <td className="py-1.5 pr-2 font-mono">{run.trigger_source}</td>
                        <td className="py-1.5 pr-2">
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                              RUN_STATUS_STYLE[run.status] || RUN_STATUS_STYLE.FAILED
                            }`}
                          >
                            {run.status}
                          </span>
                        </td>
                        <td className="py-1.5 pr-2 font-mono tabular-nums">
                          {attempt}/{maxAtt}
                        </td>
                        <td className="py-1.5 pr-2 text-right font-mono tabular-nums">
                          {proc} / {upd} /{' '}
                          <span className={fail > 0 ? 'text-rose-400 font-bold' : ''}>{fail}</span>
                        </td>
                        <td className="py-1.5 text-right font-mono tabular-nums">
                          {((run.duration_ms || 0) / 1000).toFixed(1)}s
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Admin-gated Review Queue */}
      {isAdmin ? (
        <div
          data-testid="dividend-review-queue"
          className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-3.5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <ShieldCheck className="w-4 h-4 text-amber-400" />
              <span>
                {language === 'tr' ? 'Yönetici Doğrulama Kuyruğu (Brüt=Net)' : 'Admin Review Queue (Gross=Net)'}
              </span>
            </div>
            <div className="inline-flex rounded-lg bg-slate-200/70 dark:bg-[#162238] p-0.5 gap-1">
              {(['PENDING', 'RESOLVED', 'IGNORED', 'ALL'] as ReviewFilter[]).map((tab) => {
                const countBadge =
                  tab === 'PENDING'
                    ? reviewCounts.pending
                    : tab === 'RESOLVED'
                    ? reviewCounts.resolved
                    : tab === 'IGNORED'
                    ? reviewCounts.ignored
                    : null;
                return (
                  <button
                    key={tab}
                    type="button"
                    data-testid={`review-filter-${tab}`}
                    onClick={() => setReviewFilter(tab)}
                    className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                      reviewFilter === tab
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-white'
                    }`}
                  >
                    {tab}
                    {countBadge !== null ? ` (${countBadge})` : ''}
                  </button>
                );
              })}
            </div>
          </div>

          {queueError && (
            <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{queueError}</span>
            </div>
          )}

          {loadingQueue ? (
            <div className="py-4 text-xs text-slate-400">
              {language === 'tr' ? 'İnceleme kuyruğu yükleniyor...' : 'Loading review queue...'}
            </div>
          ) : reviewItems.length === 0 ? (
            <div className="py-4 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>
                {language === 'tr'
                  ? `${reviewFilter} durumunda bekleyen kayıt yok.`
                  : `No items in ${reviewFilter} queue.`}
              </span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {reviewItems.map((item) => (
                <div
                  key={item.id}
                  data-testid={`review-item-${item.symbol}`}
                  className="p-3 rounded-lg bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-black text-slate-900 dark:text-white">{item.symbol}</span>
                      <span className="text-[11px] font-mono text-slate-400">{item.ex_date}</span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[10px] font-bold">
                        {item.review_status || 'PENDING'}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        {item.review_reason || item.source}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      Gross: {item.gross_amount ?? 'N/A'} · Net: {item.net_amount ?? 'N/A'} · Creditable: {item.amount}
                    </div>
                    {item.reviewed_by && (
                      <div className="text-[10px] text-emerald-400">
                        Reviewed by {item.reviewed_by} {item.resolution_notes ? `· "${item.resolution_notes}"` : ''}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="number"
                      step="0.0001"
                      min="0"
                      aria-label={`Verified Net DPS for ${item.symbol}`}
                      data-testid={`review-net-input-${item.id}`}
                      value={netDrafts[item.id] ?? ''}
                      onChange={(e) => setNetDrafts((p) => ({ ...p, [item.id]: e.target.value }))}
                      placeholder="Net DPS"
                      className="w-24 px-2 py-1 rounded bg-slate-100 dark:bg-[#0A0F1A] border border-slate-300 dark:border-[#1E293B] text-xs font-mono text-slate-900 dark:text-white"
                    />
                    <input
                      type="text"
                      aria-label={`Resolution notes for ${item.symbol}`}
                      data-testid={`review-notes-input-${item.id}`}
                      value={noteDrafts[item.id] ?? item.resolution_notes ?? ''}
                      onChange={(e) => setNoteDrafts((p) => ({ ...p, [item.id]: e.target.value }))}
                      placeholder={language === 'tr' ? 'KAP notu...' : 'KAP note...'}
                      className="w-40 px-2 py-1 rounded bg-slate-100 dark:bg-[#0A0F1A] border border-slate-300 dark:border-[#1E293B] text-xs text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      disabled={submittingId === item.id}
                      data-testid={`review-resolve-btn-${item.id}`}
                      onClick={() => handleReviewAction(item, 'RESOLVED')}
                      className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      {language === 'tr' ? 'Onayla & Çöz' : 'Confirm & Resolve'}
                    </button>
                    <button
                      type="button"
                      disabled={submittingId === item.id}
                      data-testid={`review-ignore-btn-${item.id}`}
                      onClick={() => handleReviewAction(item, 'IGNORED')}
                      className="px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-slate-200 text-xs font-semibold cursor-pointer"
                    >
                      {language === 'tr' ? 'Yoksay' : 'Ignore'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div
          data-testid="dividend-review-admin-only"
          className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] px-3.5 py-2.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2"
        >
          <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>
            {language === 'tr'
              ? 'Brüt=Net manuel inceleme kuyruğunu düzenlemek için yönetici oturumu gereklidir.'
              : 'Admin session required to inspect or resolve items in the manual Gross=Net review queue.'}
          </span>
        </div>
      )}
    </div>
  );
}
