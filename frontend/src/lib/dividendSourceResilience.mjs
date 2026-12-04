/**
 * Pure source-resilience, challenge-detection, and multi-source telemetry evaluation engine.
 * Compatibility: pure ES module (.mjs) for direct execution under Node test runner, CLI scripts, and Next.js.
 */

export const SOURCE_HEALTH_STATUS = {
  HEALTHY: 'HEALTHY',
  DEGRADED: 'DEGRADED',
  BLOCKED: 'BLOCKED',
};

export const DEFAULT_FINTABLES_BLOCKED_THRESHOLD = 3;

const CHALLENGE_URL_MARKERS = [
  '__cf_chl_rt_tk',
  '__cf_chl_jschl_tk',
  '/cdn-cgi/challenge-platform',
];

const CHALLENGE_TEXT_MARKERS = [
  'just a moment',
  'attention required',
  'cf-browser-verification',
  'verify you are human',
  'cloudflare',
  'turnstile',
  'hcaptcha',
  'checking your browser',
];

/**
 * Inspects HTTP status, final URL, page title, and HTML snippet to detect WAF/Cloudflare challenges.
 * Read-only classification; never attempts to bypass or solve challenges.
 */
export function detectChallengePage({
  status = 0,
  url = '',
  htmlSnippet = '',
  title = '',
} = {}) {
  const numStatus = Number(status) || 0;
  const normUrl = String(url || '').toLowerCase();
  const normTitle = String(title || '').toLowerCase();
  const normHtml = String(htmlSnippet || '').toLowerCase();

  for (const marker of CHALLENGE_URL_MARKERS) {
    if (normUrl.includes(marker)) {
      return { challenged: true, reason: `url_marker:${marker}` };
    }
  }

  const combinedText = `${normTitle}\n${normHtml}`;
  for (const marker of CHALLENGE_TEXT_MARKERS) {
    if (combinedText.includes(marker)) {
      if (marker === 'cloudflare' && numStatus >= 200 && numStatus < 300 && !normUrl.includes('__cf_chl')) {
        // Ignore benign CDN footer mentions on 200 OK pages unless accompanied by a challenge status/token
        continue;
      }
      return { challenged: true, reason: `text_marker:${marker}` };
    }
  }

  if (numStatus === 403 || numStatus === 429) {
    return { challenged: true, reason: `http_${numStatus}` };
  }

  return { challenged: false, reason: null };
}

/**
 * Classifies an individual source fetch/parse attempt into a canonical outcome.
 */
export function classifySourceOutcome({
  httpStatus = 0,
  challenged = false,
  parsedCount = 0,
  error = null,
  skipped = false,
} = {}) {
  if (skipped) return 'SKIPPED';
  const count = Math.max(0, Number(parsedCount) || 0);
  if (count > 0) return 'SUCCESS';
  if (challenged) return 'CHALLENGED';
  const status = Number(httpStatus) || 0;
  if (status >= 200 && status < 300 && !error) {
    return 'PARSER_REGRESSION';
  }
  return 'ERROR';
}

export function getIndividualSourceHealth(entry) {
  if (!entry || typeof entry !== 'object') return 'DEGRADED';
  const outcome = entry.outcome || classifySourceOutcome(entry);
  if (outcome === 'SKIPPED') return 'SKIPPED';
  if (outcome === 'SUCCESS' && (Number(entry.parsedCount) || 0) > 0) return 'HEALTHY';
  const httpStatus = Number(entry.httpStatus) || 0;
  if (outcome === 'CHALLENGED' || entry.challenged === true || httpStatus === 403 || httpStatus === 429) {
    return 'BLOCKED';
  }
  return 'DEGRADED';
}

function normalizeSourceEntry(key, raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const httpStatus = Number(raw.httpStatus ?? raw.status ?? 0) || 0;
  const parsedCount = Math.max(0, Math.round(Number(raw.parsedCount ?? raw.count ?? 0) || 0));
  const challenged = Boolean(raw.challenged);
  const skipped = Boolean(raw.skipped) || raw.outcome === 'SKIPPED';
  const error = raw.error ? String(raw.error) : null;
  const outcome = raw.outcome || classifySourceOutcome({
    httpStatus,
    challenged,
    parsedCount,
    error,
    skipped,
  });

  const normalized = {
    source: raw.source || key,
    httpStatus,
    finalUrl: raw.finalUrl || null,
    challenged,
    challengeReason: raw.challengeReason || null,
    parsedCount,
    outcome,
    fallbackUsed: Boolean(raw.fallbackUsed),
    error,
  };
  normalized.health = getIndividualSourceHealth(normalized);
  return normalized;
}

/**
 * Evaluates a single multi-source scrape or smoke-guard execution from per-source telemetry.
 */
export function evaluateMultiSourceRun(sourceTelemetry = {}) {
  const safeMap = sourceTelemetry && typeof sourceTelemetry === 'object' ? sourceTelemetry : {};
  const orderedKeys = ['fintables', 'temettuhisseleri', 'isyatirim'];
  const entries = {};

  for (const key of orderedKeys) {
    const normalized = normalizeSourceEntry(key, safeMap[key]);
    if (normalized) {
      entries[key] = normalized;
    }
  }
  for (const [key, val] of Object.entries(safeMap)) {
    if (!entries[key]) {
      const normalized = normalizeSourceEntry(key, val);
      if (normalized) entries[key] = normalized;
    }
  }

  const succeededSources = [];
  const challengedSources = [];
  const parserRegressionSources = [];
  const failedSources = [];

  for (const [key, entry] of Object.entries(entries)) {
    if (entry.outcome === 'SUCCESS' && entry.parsedCount > 0) {
      succeededSources.push(key);
    } else if (entry.outcome === 'CHALLENGED' || entry.challenged) {
      challengedSources.push(key);
    } else if (entry.outcome === 'PARSER_REGRESSION') {
      parserRegressionSources.push(key);
    } else if (entry.outcome !== 'SKIPPED') {
      failedSources.push(key);
    }
  }

  const fintablesEntry = entries.fintables || null;
  const fintablesSucceeded = Boolean(fintablesEntry && fintablesEntry.outcome === 'SUCCESS' && fintablesEntry.parsedCount > 0);
  const passed = succeededSources.length > 0;
  const usedFallback = passed && !fintablesSucceeded;

  let sourceHealth = SOURCE_HEALTH_STATUS.BLOCKED;
  let verdict = 'FAIL';
  let warning = null;

  if (fintablesSucceeded) {
    sourceHealth = SOURCE_HEALTH_STATUS.HEALTHY;
    verdict = 'PASS';
  } else if (passed) {
    sourceHealth = SOURCE_HEALTH_STATUS.DEGRADED;
    verdict = 'PASS_WITH_WARNING';
    const fintablesDetail = fintablesEntry?.challenged
      ? `challenged (${fintablesEntry.challengeReason || `HTTP ${fintablesEntry.httpStatus || 403}`})`
      : fintablesEntry?.outcome === 'PARSER_REGRESSION'
      ? 'returned HTTP 200 with 0 parsed rows (parser regression?)'
      : fintablesEntry?.error || `HTTP ${fintablesEntry?.httpStatus || 0}`;
    warning = `Primary source fintables ${fintablesDetail}; fallback succeeded via ${succeededSources.join(', ')}.`;
  } else {
    sourceHealth = SOURCE_HEALTH_STATUS.BLOCKED;
    verdict = 'FAIL';
  }

  const perSourceHealth = {};
  for (const [key, entry] of Object.entries(entries)) {
    perSourceHealth[key] = entry.health || getIndividualSourceHealth(entry);
  }

  return {
    passed,
    usedFallback,
    sourceHealth,
    perSourceHealth,
    verdict,
    succeededSources,
    challengedSources,
    parserRegressionSources,
    failedSources,
    warning,
    entries,
  };
}

function inferTelemetryFromLegacyRun(run) {
  const breakdown = run?.source_breakdown;
  if (!breakdown || typeof breakdown !== 'object' || Object.keys(breakdown).length === 0) {
    return null;
  }

  const keys = Object.keys(breakdown);
  const hasFintables = keys.some((k) => k.startsWith('FINTABLES'));
  const hasTemettu = keys.some((k) => k.startsWith('TEMETTUHISSELERI'));
  const hasIsYatirim = keys.some((k) => k.startsWith('ISYATIRIM'));

  const sumBucket = (prefix) =>
    keys
      .filter((k) => k.startsWith(prefix))
      .reduce((acc, k) => acc + (Number(breakdown[k]?.extracted) || 0), 0);

  return {
    fintables: {
      source: 'fintables',
      httpStatus: hasFintables ? 200 : 0,
      challenged: !hasFintables && (hasTemettu || hasIsYatirim),
      challengeReason: !hasFintables && (hasTemettu || hasIsYatirim) ? 'legacy_fallback_inferred' : null,
      parsedCount: sumBucket('FINTABLES'),
      outcome: hasFintables ? 'SUCCESS' : 'CHALLENGED',
      fallbackUsed: false,
      error: null,
    },
    temettuhisseleri: {
      source: 'temettuhisseleri',
      httpStatus: hasTemettu ? 200 : 0,
      challenged: false,
      challengeReason: null,
      parsedCount: sumBucket('TEMETTUHISSELERI'),
      outcome: hasTemettu ? 'SUCCESS' : 'SKIPPED',
      fallbackUsed: !hasFintables && hasTemettu,
      error: null,
    },
    isyatirim: {
      source: 'isyatirim',
      httpStatus: hasIsYatirim ? 200 : 0,
      challenged: false,
      challengeReason: null,
      parsedCount: sumBucket('ISYATIRIM'),
      outcome: hasIsYatirim ? 'SUCCESS' : 'SKIPPED',
      fallbackUsed: !hasFintables && !hasTemettu && hasIsYatirim,
      error: null,
    },
  };
}

function isFintablesBlockedEntry(fintablesEntry) {
  if (!fintablesEntry || typeof fintablesEntry !== 'object') return false;
  if (fintablesEntry.challenged === true || fintablesEntry.outcome === 'CHALLENGED') return true;
  const st = Number(fintablesEntry.httpStatus) || 0;
  return st === 403 || st === 429;
}

/**
 * Evaluates historical source health, consecutive Fintables blocks, and source alerts from dividend_sync_runs.
 */
export function evaluateSourceHealthFromRuns(
  runs = [],
  { fintablesBlockedThreshold = DEFAULT_FINTABLES_BLOCKED_THRESHOLD } = {}
) {
  const terminalRuns = [...(Array.isArray(runs) ? runs : [])]
    .filter((r) => r && r.status !== 'RETRYING')
    .sort((a, b) => {
      const tA = Date.parse(a?.finished_at || a?.completed_at || a?.created_at || a?.started_at || '') || 0;
      const tB = Date.parse(b?.finished_at || b?.completed_at || b?.created_at || b?.started_at || '') || 0;
      return tB - tA;
    });

  if (terminalRuns.length === 0) {
    return {
      sourceHealth: SOURCE_HEALTH_STATUS.DEGRADED,
      perSourceHealth: {},
      fintablesConsecutiveBlocks: 0,
      fintablesRepeatedlyBlocked: false,
      latestSourceTelemetry: null,
      sourceAlerts: [],
    };
  }

  let latestTelemetry = null;
  let latestPerSourceHealth = {};
  let latestSourceHealth = null;
  let fintablesConsecutiveBlocks = 0;
  let countingBlocks = true;

  for (let i = 0; i < terminalRuns.length; i++) {
    const run = terminalRuns[i];
    const hasExplicitTelemetry =
      run?.source_telemetry &&
      typeof run.source_telemetry === 'object' &&
      Object.keys(run.source_telemetry).length > 0;

    const telemetry = hasExplicitTelemetry ? run.source_telemetry : inferTelemetryFromLegacyRun(run);
    const evalResult = telemetry ? evaluateMultiSourceRun(telemetry) : null;
    const runSourceHealth =
      run?.source_health ||
      evalResult?.sourceHealth ||
      (run?.status === 'FAILED' ? SOURCE_HEALTH_STATUS.BLOCKED : SOURCE_HEALTH_STATUS.HEALTHY);

    if (i === 0) {
      latestTelemetry = evalResult ? evalResult.entries : telemetry;
      latestPerSourceHealth = evalResult ? evalResult.perSourceHealth : {};
      latestSourceHealth = runSourceHealth;
    }

    if (countingBlocks) {
      if (isFintablesBlockedEntry(telemetry?.fintables)) {
        fintablesConsecutiveBlocks += 1;
      } else if (telemetry?.fintables) {
        countingBlocks = false;
      } else if (run?.status === 'SUCCESS' || run?.status === 'PARTIAL') {
        countingBlocks = false;
      }
    }
  }

  const threshold = Math.max(1, Math.round(Number(fintablesBlockedThreshold) || DEFAULT_FINTABLES_BLOCKED_THRESHOLD));
  const fintablesRepeatedlyBlocked = fintablesConsecutiveBlocks >= threshold;
  const sourceHealth = latestSourceHealth || SOURCE_HEALTH_STATUS.HEALTHY;

  const sourceAlerts = [];
  if (sourceHealth === SOURCE_HEALTH_STATUS.BLOCKED) {
    sourceAlerts.push({
      severity: 'critical',
      code: 'ALL_SOURCES_BLOCKED',
      message: 'All configured BIST dividend sources failed or returned challenge responses on the latest sync.',
    });
  } else if (fintablesRepeatedlyBlocked) {
    sourceAlerts.push({
      severity: 'warning',
      code: 'FINTABLES_REPEATEDLY_BLOCKED',
      message: `Primary source Fintables was blocked/challenged for ${fintablesConsecutiveBlocks} consecutive sync runs (threshold: ${threshold}); fallback kept pipeline operational.`,
    });
  } else if (sourceHealth === SOURCE_HEALTH_STATUS.DEGRADED) {
    sourceAlerts.push({
      severity: 'warning',
      code: 'FINTABLES_FALLBACK_ACTIVE',
      message: 'Primary source Fintables was unavailable on the latest run; dividend sync succeeded via fallback source.',
    });
  }

  return {
    sourceHealth,
    perSourceHealth: latestPerSourceHealth,
    fintablesConsecutiveBlocks,
    fintablesRepeatedlyBlocked,
    latestSourceTelemetry: latestTelemetry,
    sourceAlerts,
  };
}
