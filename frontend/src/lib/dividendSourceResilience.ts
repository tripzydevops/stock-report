import {
  SOURCE_HEALTH_STATUS as _SOURCE_HEALTH_STATUS,
  DEFAULT_FINTABLES_BLOCKED_THRESHOLD as _DEFAULT_BLOCKED_THRESHOLD,
  detectChallengePage as _detectChallengePage,
  classifySourceOutcome as _classifySourceOutcome,
  getIndividualSourceHealth as _getIndividualSourceHealth,
  evaluateMultiSourceRun as _evaluateMultiSourceRun,
  evaluateSourceHealthFromRuns as _evaluateSourceHealthFromRuns,
} from './dividendSourceResilience.mjs';

export type SourceHealthStatus = 'HEALTHY' | 'DEGRADED' | 'BLOCKED';
export type IndividualSourceHealth = 'HEALTHY' | 'DEGRADED' | 'BLOCKED' | 'SKIPPED';
export type SourceOutcome = 'SUCCESS' | 'CHALLENGED' | 'PARSER_REGRESSION' | 'ERROR' | 'SKIPPED';

export interface SingleSourceTelemetry {
  source: string;
  httpStatus: number;
  finalUrl?: string | null;
  challenged: boolean;
  challengeReason?: string | null;
  parsedCount: number;
  outcome: SourceOutcome;
  health?: IndividualSourceHealth;
  fallbackUsed: boolean;
  error?: string | null;
}

export interface SourceTelemetryMap {
  fintables?: SingleSourceTelemetry;
  temettuhisseleri?: SingleSourceTelemetry;
  isyatirim?: SingleSourceTelemetry;
  [key: string]: SingleSourceTelemetry | undefined;
}

export interface MultiSourceEvaluation {
  passed: boolean;
  usedFallback: boolean;
  sourceHealth: SourceHealthStatus;
  perSourceHealth: Record<string, IndividualSourceHealth>;
  verdict: 'PASS' | 'PASS_WITH_WARNING' | 'FAIL';
  succeededSources: string[];
  challengedSources: string[];
  parserRegressionSources: string[];
  failedSources: string[];
  warning: string | null;
  entries: SourceTelemetryMap;
}

export interface SourceHealthAlert {
  severity: 'warning' | 'critical';
  code: string;
  message: string;
}

export interface SourceHealthSummary {
  sourceHealth: SourceHealthStatus;
  perSourceHealth: Record<string, IndividualSourceHealth>;
  fintablesConsecutiveBlocks: number;
  fintablesRepeatedlyBlocked: boolean;
  latestSourceTelemetry: SourceTelemetryMap | null;
  sourceAlerts: SourceHealthAlert[];
}

export const SOURCE_HEALTH_STATUS = _SOURCE_HEALTH_STATUS as {
  HEALTHY: 'HEALTHY';
  DEGRADED: 'DEGRADED';
  BLOCKED: 'BLOCKED';
};

export const DEFAULT_FINTABLES_BLOCKED_THRESHOLD: number = _DEFAULT_BLOCKED_THRESHOLD;

export function detectChallengePage(input: {
  status?: number;
  url?: string;
  htmlSnippet?: string;
  title?: string;
}): { challenged: boolean; reason: string | null } {
  return _detectChallengePage(input) as { challenged: boolean; reason: string | null };
}

export function classifySourceOutcome(input: {
  httpStatus?: number;
  challenged?: boolean;
  parsedCount?: number;
  error?: string | null;
  skipped?: boolean;
}): SourceOutcome {
  return _classifySourceOutcome(input as any) as SourceOutcome;
}

export function getIndividualSourceHealth(entry: Partial<SingleSourceTelemetry>): IndividualSourceHealth {
  return _getIndividualSourceHealth(entry as any) as IndividualSourceHealth;
}

export function evaluateMultiSourceRun(sourceTelemetry: SourceTelemetryMap): MultiSourceEvaluation {
  return _evaluateMultiSourceRun(sourceTelemetry as any) as MultiSourceEvaluation;
}

export function evaluateSourceHealthFromRuns(
  runs: Array<Record<string, any>> = [],
  options?: { fintablesBlockedThreshold?: number }
): SourceHealthSummary {
  return _evaluateSourceHealthFromRuns(runs as any, options) as SourceHealthSummary;
}
