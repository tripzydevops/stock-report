import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from './supabaseServer';
import { evaluateAiAccessAndRecordUsage, recordAllowedAiUsage } from './saasControls';

export interface AiQuotaPrepResult {
  blockedResponse: NextResponse | null;
  commitSuccess: () => Promise<{
    used: number;
    limit: number;
    remaining: number;
    resetAt: string;
  }>;
}

/**
 * Checks AI kill-switch, user suspension status, and per-plan monthly/daily quotas BEFORE calling
 * upstream models, while deferring ALLOWED log persistence until `commitSuccess()` runs after success.
 */
export async function prepareAiRouteQuota(
  request: NextRequest,
  endpoint: string
): Promise<AiQuotaPrepResult> {
  const forwarded = request.headers.get('x-forwarded-for') || '';
  const clientIp = forwarded.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'anonymous';
  const adminSupabase = getAdminSupabase();

  const access = await evaluateAiAccessAndRecordUsage({
    authClient: getAuthenticatedSupabase(request),
    adminSupabase,
    endpoint,
    clientKey: `ip:${clientIp}`,
    recordOnAllow: false,
  });

  if (!access.allowed) {
    return {
      blockedResponse: NextResponse.json(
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
      ),
      commitSuccess: async () => ({
        used: access.usedThisPeriod,
        limit: access.monthlyLimit,
        remaining: 0,
        resetAt: access.resetAt,
      }),
    };
  }

  return {
    blockedResponse: null,
    commitSuccess: () =>
      recordAllowedAiUsage({
        adminSupabase,
        endpoint,
        access,
      }),
  };
}

export async function enforceAiRouteQuota(
  request: NextRequest,
  endpoint: string
): Promise<NextResponse | null> {
  const prep = await prepareAiRouteQuota(request, endpoint);
  if (prep.blockedResponse) return prep.blockedResponse;
  await prep.commitSuccess();
  return null;
}
