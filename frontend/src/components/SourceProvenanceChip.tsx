'use client';

import React from 'react';
import {
  normalizeDividendSource,
  formatFreshnessLabel,
} from '../lib/dividendTaxonomy';

interface SourceProvenanceChipProps {
  source?: string | null;
  compact?: boolean;
  testId?: string;
}

export function SourceProvenanceChip({
  source,
  compact = false,
  testId = 'dividend-source-chip',
}: SourceProvenanceChipProps) {
  const sourceChip = normalizeDividendSource(source);
  if (!sourceChip) return null;

  return (
    <span
      data-testid={testId}
      data-source={sourceChip.key}
      className={`inline-flex items-center px-1.5 py-0.5 rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 text-gray-600 dark:text-gray-300 font-semibold ${
        compact ? 'text-[9px]' : 'text-[10px]'
      }`}
    >
      {sourceChip.label}
    </span>
  );
}

interface FreshnessIndicatorProps {
  timestamp?: string | null;
  source?: string | null;
  language?: 'tr' | 'en';
  compact?: boolean;
  testId?: string;
}

export function FreshnessIndicator({
  timestamp,
  source,
  language = 'en',
  compact = false,
  testId = 'dividend-freshness',
}: FreshnessIndicatorProps) {
  const sourceChip = normalizeDividendSource(source);
  const freshness = formatFreshnessLabel(timestamp, Date.now(), language, sourceChip?.key || null);
  if (!freshness) return null;

  const isOfficial = sourceChip?.key === 'KAP';
  const showWarning = freshness.isStale && !isOfficial;

  return (
    <span
      data-testid={testId}
      data-stale={freshness.isStale ? 'true' : 'false'}
      className={`inline-flex items-center px-1.5 py-0.5 rounded-md font-medium ${
        compact ? 'text-[9px]' : 'text-[10px]'
      } ${
        showWarning
          ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50'
          : 'text-gray-500 dark:text-gray-400'
      }`}
    >
      {showWarning ? '⚠ ' : ''}
      {freshness.label}
    </span>
  );
}
