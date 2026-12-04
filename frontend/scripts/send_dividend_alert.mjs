#!/usr/bin/env node
/**
 * Operational alert dispatcher for failed or degraded dividend sync runs.
 * Pure Node ESM (zero external dependencies). Writes GitHub Job Summary and
 * optionally dispatches webhooks when env secrets are configured.
 */

import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { evaluateDividendSyncHealth } from '../src/lib/dividendMonitor.mjs';

async function fetchLiveHealthContext() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    return null;
  }

  try {
    const supabase = createClient(url, key, { auth: { persistSession: false } });
    const [{ data: runs }, { count: reviewCount }] = await Promise.all([
      supabase
        .from('dividend_sync_runs')
        .select('*')
        .order('completed_at', { ascending: false })
        .limit(30),
      supabase
        .from('asset_dividends')
        .select('id', { count: 'exact', head: true })
        .eq('review_status', 'PENDING'),
    ]);

    return evaluateDividendSyncHealth({
      runs: runs || [],
      reviewCount: reviewCount || 0,
    });
  } catch (err) {
    console.warn('[DividendAlert] Unable to fetch Supabase telemetry:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

function buildAlertMarkdown(context) {
  const serverUrl = process.env.GITHUB_SERVER_URL || 'https://github.com';
  const repo = process.env.GITHUB_REPOSITORY || 'unknown/repo';
  const runId = process.env.GITHUB_RUN_ID || '';
  const runUrl = runId ? `${serverUrl}/${repo}/actions/runs/${runId}` : 'N/A (local run)';
  const reason = process.env.ALERT_REASON || 'Dividend sync pipeline failure or CRITICAL health state';

  const status = context?.healthStatus || 'CRITICAL';
  const sourceHealth = context?.sourceHealth || 'UNKNOWN';
  const fintablesBlocks = context?.fintablesConsecutiveBlocks ?? 'unknown';
  const lastRun = context?.lastRun || null;
  const errSummary = lastRun?.error_summary || 'See workflow logs for full trace.';
  const alertLines = (context?.alerts || [])
    .map((a) => `- **${String(a.severity).toUpperCase()}** \`${a.code}\`: ${a.message}`)
    .join('\n');

  const telemetryMap = context?.latestSourceTelemetry || lastRun?.source_telemetry || null;
  const telemetryLines = telemetryMap && typeof telemetryMap === 'object'
    ? Object.entries(telemetryMap)
        .filter(([, val]) => val && typeof val === 'object')
        .map(([key, val]) => {
          const st = val.httpStatus ? `HTTP ${val.httpStatus}` : 'N/A';
          const flag = val.challenged ? `challenged (${val.challengeReason || 'WAF'})` : val.outcome;
          const fb = val.fallbackUsed ? ' [fallback]' : '';
          return `- **${key}:** ${flag} · ${st} · parsed=${val.parsedCount ?? 0}${fb}`;
        })
        .join('\n')
    : '';

  return [
    `## MarketPulse Dividend Sync Alert (${status} / Source: ${sourceHealth})`,
    '',
    `- **Reason:** ${reason}`,
    `- **Workflow Run:** ${runUrl}`,
    `- **Source Health:** ${sourceHealth}`,
    `- **Fintables Consecutive Blocks:** ${fintablesBlocks}`,
    `- **Consecutive Failures:** ${context?.consecutiveFailures ?? 'unknown'}`,
    `- **Failed Runs (7d):** ${context?.failedRuns7d ?? 'unknown'}`,
    `- **Pending Gross=Net Reviews:** ${context?.reviewQueueCount ?? 'unknown'}`,
    `- **Last Error Summary:** ${errSummary}`,
    telemetryLines ? `\n### Per-Source Telemetry\n${telemetryLines}` : '',
    alertLines ? `\n### Active Alerts\n${alertLines}` : '',
    '',
  ]
    .filter(Boolean)
    .join('\n');
}

async function postJsonWebhook(url, body, label) {
  if (!url) return;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      console.warn(`[DividendAlert] ${label} webhook returned HTTP ${res.status}`);
    } else {
      console.log(`[DividendAlert] Dispatched alert via ${label}`);
    }
  } catch (err) {
    console.warn(`[DividendAlert] ${label} webhook dispatch error:`, err instanceof Error ? err.message : String(err));
  }
}

export async function dispatchDividendAlert() {
  const context = await fetchLiveHealthContext();
  const markdown = buildAlertMarkdown(context);

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    try {
      fs.appendFileSync(summaryPath, `${markdown}\n`, 'utf8');
      console.log('[DividendAlert] Wrote alert summary to GITHUB_STEP_SUMMARY.');
    } catch (err) {
      console.warn('[DividendAlert] Failed writing GITHUB_STEP_SUMMARY:', err instanceof Error ? err.message : String(err));
    }
  }

  console.log(markdown);

  const plainText = markdown.replace(/[*`#]/g, '');

  const discordUrl = process.env.DISCORD_WEBHOOK_URL;
  const slackUrl = process.env.SLACK_WEBHOOK_URL || process.env.DIVIDEND_ALERT_WEBHOOK_URL;
  const tgToken = process.env.TELEGRAM_BOT_TOKEN;
  const tgChatId = process.env.TELEGRAM_CHAT_ID;

  if (!discordUrl && !slackUrl && !(tgToken && tgChatId)) {
    console.log('[DividendAlert] No external webhook secrets configured; step summary/stdout logged.');
    return { dispatched: false, context };
  }

  await Promise.all([
    postJsonWebhook(discordUrl, { content: plainText.slice(0, 1900) }, 'Discord'),
    postJsonWebhook(slackUrl, { text: plainText.slice(0, 3000) }, 'Slack/Generic'),
    tgToken && tgChatId
      ? postJsonWebhook(
          `https://api.telegram.org/bot${tgToken}/sendMessage`,
          { chat_id: tgChatId, text: plainText.slice(0, 3800) },
          'Telegram'
        )
      : Promise.resolve(),
  ]);

  return { dispatched: true, context };
}

if (process.argv[1]?.endsWith('send_dividend_alert.mjs')) {
  dispatchDividendAlert()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[DividendAlert] Unexpected error:', err);
      process.exit(0);
    });
}
