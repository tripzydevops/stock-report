import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from './supabaseServer';
import { evaluateAiAccessAndRecordUsage } from './saasControls';

/**
 * Shared server-side guard for all AI endpoints.
 * Checks kill-switch, user suspension status, and per-plan monthly/daily quotas,
 * returning a NextResponse error if blocked or null if allowed.
 */
export async function enforceAiRouteQuota(
  request: NextRequest,
  endpoint: string
): Promise<NextResponse | null> {
  const forwarded = request.headers.get('x-forwarded-for') || '';
  const clientIp = forwarded.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'anonymous';

  const access = await evaluateAiAccessAndRecordUsage({
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
    endpoint,
    clientKey: `ip:${clientIp}`,
  });

  if (!access.allowed) {
    return NextResponse.json(
      {
        error: access.error || 'AI request denied.',
        code: access.code,
        usedToday: access.usedToday,
        dailyLimit: access.dailyLimit,
        usedThisPeriod: access.usedThisPeriod,
        monthlyLimit: access.monthlyLimit,
        remaining: access.remaining,
        resetAt: access.resetAt,
        planTier: access.planTier,
      },
      { status: access.status || 429 }
    );
  }

  return null;
}
