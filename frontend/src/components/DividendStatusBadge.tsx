'use client';

import React from 'react';
import {
  DividendTier,
  classifyDividendTier,
} from '../lib/dividendTaxonomy';
import { SourceProvenanceChip, FreshnessIndicator } from './SourceProvenanceChip';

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

      <SourceProvenanceChip source={item.source} compact={compact} />
      <FreshnessIndicator
        timestamp={item.updatedAt || item.declaredAt}
        source={item.source}
        language={language}
        compact={compact}
      />
    </div>
  );
}
