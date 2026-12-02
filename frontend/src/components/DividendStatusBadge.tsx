'use client';

import React from 'react';
import {
  DividendTier,
  classifyDividendTier,
  normalizeDividendSource,
  formatFreshnessLabel,
} from '../lib/dividendTaxonomy';

interface DividendStatusBadgeProps {
  item: {
    isConfirmed?: boolean;
    is_confirmed?: boolean;
    paymentStatus?: string;
    nextPaymentDate?: string;
    paymentDate?: string;
    estimatedNextDPS?: number | null;
    dps?: number;
    netAmount?: number | null;
    grossAmount?: number | null;
    grossDps?: number;
    source?: string;
    updatedAt?: string;
    declaredAt?: string;
  };
  language?: 'tr' | 'en';
  compact?: boolean;
}

export function DividendStatusBadge({
  item,
  language = 'en',
  compact = false,
}: DividendStatusBadgeProps) {
  const tier = classifyDividendTier(item) as DividendTier;
  const sourceChip = normalizeDividendSource(item.source);
  const freshness = formatFreshnessLabel(item.updatedAt || item.declaredAt, Date.now(), language);

  const tierStyles: Record<DividendTier, { bg: string; label: string; icon: string }> = {
    CONFIRMED: {
      bg: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700',
      label: language === 'tr' ? 'CONFIRMED (Kesinleşti)' : 'CONFIRMED',
      icon: '✓',
    },
    ESTIMATED: {
      bg: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700',
      label: language === 'tr' ? 'ESTIMATED (T+2 Tahmini)' : 'ESTIMATED (T+2 Inferred)',
      icon: '⏳',
    },
    GROSS_ONLY: {
      bg: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600',
      label: language === 'tr' ? 'GROSS ONLY (Sadece Brüt)' : 'GROSS ONLY',
      icon: 'ℹ',
    },
  };

  const style = tierStyles[tier];

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <span
        data-testid="dividend-status-badge"
        data-tier={tier}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-bold ${
          compact ? 'text-[10px]' : 'text-[11px]'
        } ${style.bg}`}
      >
        <span>{style.icon}</span>
        <span>{style.label}</span>
      </span>

      {sourceChip && (
        <span
          data-testid="dividend-source-chip"
          data-source={sourceChip.key}
          className={`inline-flex items-center px-1.5 py-0.5 rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 text-gray-600 dark:text-gray-300 font-semibold ${
            compact ? 'text-[9px]' : 'text-[10px]'
          }`}
        >
          {sourceChip.label}
        </span>
      )}

      {freshness && (
        <span
          data-testid="dividend-freshness"
          data-stale={freshness.isStale ? 'true' : 'false'}
          className={`inline-flex items-center px-1.5 py-0.5 rounded-md font-medium ${
            compact ? 'text-[9px]' : 'text-[10px]'
          } ${
            freshness.isStale
              ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40'
              : 'text-gray-500 dark:text-gray-400'
          }`}
        >
          {freshness.label}
        </span>
      )}
    </div>
  );
}
