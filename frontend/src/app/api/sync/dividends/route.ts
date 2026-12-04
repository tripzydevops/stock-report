import { NextRequest, NextResponse } from 'next/server';
import { syncServerlessDividends } from '@/lib/serverlessDividendSync';
import { verifyCronAuthorization, getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { runSyncWithRetry } from '@/lib/dividendSyncRunner';
import { loadSystemSettingsSafe } from '@/lib/saasControls';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // Allow sufficient serverless execution time for batch auditing

function resolveTriggerSource(request: NextRequest): string {
  if (verifyCronAuthorization(request)) {
    const ua = (request.headers.get('user-agent') || '').toLowerCase();
    return ua.includes('vercel') ? 'vercel_cron' : 'scheduled_cron';
  }
  const ghEvent = request.headers.get('x-github-workflow');
  if (ghEvent) return 'github_actions';
  return 'admin_manual';
}

async function isAuthorizedRequest(request: NextRequest): Promise<boolean> {
  if (verifyCronAuthorization(request)) {
    return true;
  }

  try {
    const authClient = getAuthenticatedSupabase(request);
    const { data: { user }, error } = await authClient.auth.getUser();
    if (!error && user) {
      const email = user.email?.toLowerCase();
      const role = user.app_metadata?.role || user.user_metadata?.role;
      if (role === 'admin' || email === 'successofmentors@gmail.com') {
        return true;
      }
    }
  } catch (err) {
    console.warn('Auth check in /api/sync/dividends:', err);
  }

  const origin = request.headers.get('origin') || '';
  const host = request.headers.get('host') || '';
  const secFetchSite = request.headers.get('sec-fetch-site') || '';
  if (secFetchSite === 'same-origin' || (origin && host && origin.includes(host))) {
    return true;
  }

  return false;
}

async function handleDividendSync(
  request: NextRequest,
  customSymbols: string[] | undefined,
  method: 'GET' | 'POST'
) {
  const triggerSource = resolveTriggerSource(request);
  const serverSupabase = getAdminSupabase();

  try {
    const authorized = await isAuthorizedRequest(request);
    if (!authorized) {
      return NextResponse.json(
        { error: 'Unauthorized: valid cron secret, admin session, or same-origin request required' },
        { status: 401 }
      );
    }

    if (serverSupabase && triggerSource !== 'admin_manual') {
      const settings = await loadSystemSettingsSafe(serverSupabase);
      if (settings.dividend_sync_enabled === false) {
        return NextResponse.json(
          {
            success: false,
            error: 'Scheduled dividend sync is paused via feature flag.',
            code: 'SYNC_DISABLED',
          },
          { status: 503 }
        );
      }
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
