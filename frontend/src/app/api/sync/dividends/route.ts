import { NextRequest, NextResponse } from 'next/server';
import { syncServerlessDividends } from '@/lib/serverlessDividendSync';
import {
  verifyCronAuthorization,
  getAuthenticatedSupabase,
  requireAdminSupabase,
  hasServiceRoleKey,
} from '@/lib/supabaseServer';
import { runSyncWithRetry } from '@/lib/dividendSyncRunner';
import { loadSystemSettingsSafe } from '@/lib/saasControls';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // Allow sufficient serverless execution time for batch auditing

type AuthResult =
  | { authorized: true; triggerSource: 'vercel_cron' | 'scheduled_cron' | 'admin_manual' }
  | { authorized: false; triggerSource: 'unauthorized' };

/**
 * Authenticates the caller strictly via CRON_SECRET or a verified Admin JWT.
 * Never trusts client-spoofable Origin/Host/sec-fetch-site or x-github-workflow headers.
 */
async function authorizeDividendSyncRequest(
  request: NextRequest,
  method: 'GET' | 'POST'
): Promise<AuthResult> {
  if (verifyCronAuthorization(request)) {
    const ua = (request.headers.get('user-agent') || '').toLowerCase();
    return {
      authorized: true,
      triggerSource: ua.includes('vercel') ? 'vercel_cron' : 'scheduled_cron',
    };
  }

  // Prevent GET-based CSRF on cookie-authenticated admin sessions:
  // Vercel Cron uses GET + CRON_SECRET; manual admin triggers must use POST.
  if (method !== 'POST') {
    return { authorized: false, triggerSource: 'unauthorized' };
  }

  try {
    const authClient = getAuthenticatedSupabase(request);
    const { data: { user }, error } = await authClient.auth.getUser();
    if (!error && user) {
      const email = user.email?.toLowerCase();
      // Only trust server-managed app_metadata.role (never user-editable user_metadata)
      const appRole = user.app_metadata?.role;
      if (appRole === 'admin' || email === 'successofmentors@gmail.com') {
        return { authorized: true, triggerSource: 'admin_manual' };
      }
    }
  } catch (err) {
    console.warn('Auth check in /api/sync/dividends:', err);
  }

  return { authorized: false, triggerSource: 'unauthorized' };
}

async function handleDividendSync(
  request: NextRequest,
  customSymbols: string[] | undefined,
  method: 'GET' | 'POST'
) {
  try {
    const auth = await authorizeDividendSyncRequest(request, method);
    if (!auth.authorized) {
      return NextResponse.json(
        {
          error:
            method === 'GET'
              ? 'Unauthorized: GET requires a valid cron secret (use POST for admin sessions)'
              : 'Unauthorized: valid cron secret or authenticated admin session required',
        },
        { status: 401 }
      );
    }

    if (!hasServiceRoleKey()) {
      return NextResponse.json(
        {
          success: false,
          error: 'Server misconfiguration: SUPABASE_SERVICE_ROLE_KEY is required for dividend sync.',
          code: 'MISSING_SERVICE_ROLE_KEY',
        },
        { status: 500 }
      );
    }

    const triggerSource = auth.triggerSource;
    const serverSupabase = requireAdminSupabase('/api/sync/dividends');

    // Apply dividend_sync_enabled feature flag consistently regardless of trigger source
    const settings = await loadSystemSettingsSafe(serverSupabase);
    if (settings.dividend_sync_enabled === false) {
      return NextResponse.json(
        {
          success: false,
          error: 'Dividend sync is currently paused via dividend_sync_enabled feature flag.',
          code: 'SYNC_DISABLED',
        },
        { status: 503 }
      );
    }

    const outcome = await runSyncWithRetry({
      supabase: serverSupabase,
      triggerSource,
      maxAttempts: 3,
      baseBackoffMs: 1000,
      attemptTimeoutMs: 45000,
      executeAttempt: async () => syncServerlessDividends(customSymbols),
    });

    if (!outcome.ok || !outcome.result) {
      return NextResponse.json(
        {
          success: false,
          status: outcome.status,
          attemptsUsed: outcome.attemptsUsed,
          error: outcome.error || 'Dividend sync exhausted retries',
        },
        { status: 500 }
      );
    }

    const res = outcome.result;
    const message =
      method === 'GET'
        ? `Audited ${res.auditedCount} dividend assets. Found ${res.upcomingCount} upcoming confirmed ex-dates.`
        : `Audited ${res.auditedCount} dividend assets. Upserted ${res.upsertedCount} confirmed upcoming events into Supabase.`;

    return NextResponse.json({
      success: true,
      status: outcome.status,
      attemptsUsed: outcome.attemptsUsed,
      message,
      result: res,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error(`[API /api/sync/dividends ${method}] Error:`, err);
    return NextResponse.json(
      {
        success: false,
        error: errorMsg || 'Internal Server Error',
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const symbolsParam = url.searchParams.get('symbols');
  const customSymbols = symbolsParam
    ? symbolsParam.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean)
    : undefined;
  return handleDividendSync(request, customSymbols, 'GET');
}

export async function POST(request: NextRequest) {
  let customSymbols: string[] | undefined = undefined;
  try {
    const body = await request.json();
    if (Array.isArray(body?.symbols)) {
      customSymbols = body.symbols.map((s: string) => s.trim().toUpperCase()).filter(Boolean);
    }
  } catch {
    // Body is optional
  }
  return handleDividendSync(request, customSymbols, 'POST');
}
