import {
  handleAdminOverviewRequest as _handleOverview,
  handleAdminCatalogRequest as _handleCatalog,
  handleAdminAuditLogsRequest as _handleAuditLogs,
} from './adminHandlers.mjs';
import type { AdminRole } from './adminAuth';
import type { DividendOpsSyncHealth } from '../components/DividendOpsDashboard';

export interface AdminOverviewResponse {
  actor: {
    email: string;
    role: AdminRole;
  };
  syncHealth: DividendOpsSyncHealth;
  catalog: {
    totalAssets: number;
    activeAssets: number;
    missingSectorCount: number;
    byMarket: {
      BIST: number;
      US: number;
      TEFAS: number;
    };
  };
  platform: {
    totalUsers: number;
    paidUsers: number;
    openPositionsCount: number;
    openSignalsCount: number;
    reportsCount: number;
  };
  freshness: {
    latestPriceDate: string | null;
    latestFxDate: string | null;
    latestReportAt: string | null;
    latestReportType: string | null;
  };
  checkedAt: string;
}

export interface AdminCatalogAssetItem {
  id: string;
  symbol: string;
  name: string;
  asset_class: 'stock' | 'etf' | 'fund';
  market: string;
  currency: string;
  sector: string | null;
  is_active: boolean;
  updated_at?: string;
}

export interface AdminAuditLogEntry {
  id: string;
  actor_user_id: string | null;
  actor_email: string;
  actor_role: string;
  action: string;
  target_type: string;
  target_id: string | null;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  reason: string | null;
  created_at: string;
}

export async function handleAdminOverviewRequest(params: {
  authClient: unknown;
  adminSupabase: unknown;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  return _handleOverview(params as any) as Promise<{ status: number; body: Record<string, unknown> }>;
}

export async function handleAdminCatalogRequest(params: {
  method: 'GET' | 'PATCH';
  authClient: unknown;
  adminSupabase: unknown;
  query?: Record<string, string | undefined>;
  body?: unknown;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  return _handleCatalog(params as any) as Promise<{ status: number; body: Record<string, unknown> }>;
}

export async function handleAdminAuditLogsRequest(params: {
  authClient: unknown;
  adminSupabase: unknown;
  query?: Record<string, string | undefined>;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  return _handleAuditLogs(params as any) as Promise<{ status: number; body: Record<string, unknown> }>;
}
