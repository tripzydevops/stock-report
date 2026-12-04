import {
  handleAdminBillingRailsRequest as _handleAdminRails,
  handleAdminBillingInvoicesRequest as _handleAdminInvoices,
  handlePublicBillingConfigRequest as _handlePublicConfig,
  handleUserCreateInvoiceRequest as _handleCreateInvoice,
  handleUserVerifyInvoiceRequest as _handleVerifyInvoice,
} from './cryptoBillingHandlers.mjs';

export async function handleAdminBillingRailsRequest(params: {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  authClient: unknown;
  adminSupabase: unknown;
  query?: Record<string, string | undefined>;
  body?: unknown;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  return _handleAdminRails(params as any) as Promise<{ status: number; body: Record<string, unknown> }>;
}

export async function handleAdminBillingInvoicesRequest(params: {
  method: 'GET' | 'PATCH';
  authClient: unknown;
  adminSupabase: unknown;
  query?: Record<string, string | undefined>;
  body?: unknown;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  return _handleAdminInvoices(params as any) as Promise<{ status: number; body: Record<string, unknown> }>;
}

export async function handlePublicBillingConfigRequest(params: {
  authClient: unknown;
  adminSupabase: unknown;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  return _handlePublicConfig(params as any) as Promise<{ status: number; body: Record<string, unknown> }>;
}

export async function handleUserCreateInvoiceRequest(params: {
  authClient: unknown;
  adminSupabase: unknown;
  body?: unknown;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  return _handleCreateInvoice(params as any) as Promise<{ status: number; body: Record<string, unknown> }>;
}

export async function handleUserVerifyInvoiceRequest(params: {
  authClient: unknown;
  adminSupabase: unknown;
  body?: unknown;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  return _handleVerifyInvoice(params as any) as Promise<{ status: number; body: Record<string, unknown> }>;
}
