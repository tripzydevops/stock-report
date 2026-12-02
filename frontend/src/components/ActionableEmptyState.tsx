'use client';

import React from 'react';

export type EmptyStateVariant =
  | 'no_data'
  | 'confirmed_only_empty'
  | 'source_failure'
  | 'stale_data'
  | 'auth_required'
  | 'offline';

interface ActionableEmptyStateProps {
  variant: EmptyStateVariant;
  language?: 'tr' | 'en';
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  testId?: string;
  actionTestId?: string;
}

const DEFAULTS: Record<
  EmptyStateVariant,
  {
    icon: string;
    en: { title: string; description: string; action: string };
    tr: { title: string; description: string; action: string };
  }
> = {
  no_data: {
    icon: '🔍',
    en: {
      title: 'No upcoming items match your filters.',
      description: 'Reset active filters to browse all available market records.',
      action: 'Reset Filters',
    },
    tr: {
      title: 'Seçili filtrelere uygun kayıt bulunamadı.',
      description: 'Mevcut tüm piyasa kayıtlarını görmek için aktif filtreleri sıfırlayabilirsiniz.',
      action: 'Filtreleri Sıfırla',
    },
  },
  confirmed_only_empty: {
    icon: '💧',
    en: {
      title: 'No confirmed items match your filters.',
      description: 'Disable the Confirmed-only filter to inspect projected or inferred entries.',
      action: 'Disable Confirmed-Only Filter',
    },
    tr: {
      title: 'Kesinleşmiş kayıt bulunamadı.',
      description: 'Tahmini (T+2) kayıtları görmek için "Sadece Kesinleşenler" filtresini kapatabilirsiniz.',
      action: 'Sadece Kesinleşenler Filtresini Kapat',
    },
  },
  source_failure: {
    icon: '⚠️',
    en: {
      title: 'Could not refresh market data.',
      description: 'Confirmed holdings are unaffected, but live market feeds failed to load.',
      action: 'Retry',
    },
    tr: {
      title: 'Piyasa verileri yenilenemedi.',
      description: 'Onaylı portföy kayıtlarınız etkilenmedi ancak canlı veri kaynağı yanıt vermedi.',
      action: 'Tekrar Dene',
    },
  },
  stale_data: {
    icon: '⏳',
    en: {
      title: 'Data is older than expected.',
      description: 'Estimates and feed timestamps are past their freshness threshold.',
      action: 'Refresh Source',
    },
    tr: {
      title: 'Veriler beklenenden eski.',
      description: 'Tahminler ve kaynak zaman damgaları güncellik eşiğini aştı.',
      action: 'Kaynağı Yenile',
    },
  },
  auth_required: {
    icon: '🔐',
    en: {
      title: 'Sign in to see your portfolio data.',
      description: 'Your personal holdings, orders, and transfers require an authenticated session.',
      action: 'Sign In',
    },
    tr: {
      title: 'Portföy verilerinizi görmek için giriş yapın.',
      description: 'Kişisel varlıklarınız, emirleriniz ve transferleriniz için oturum açmanız gerekir.',
      action: 'Giriş Yap',
    },
  },
  offline: {
    icon: '📡',
    en: {
      title: 'You are offline; actions are queued.',
      description: 'Pending actions are saved locally and retried when you reconnect. Server confirmation is still required.',
      action: 'Retry When Online',
    },
    tr: {
      title: 'Çevrimdışısınız; işlemler kuyruğa alındı.',
      description: 'Bekleyen işlemler yerelde saklanır ve bağlandığınızda yeniden denenir. Sunucu onayı hâlâ gereklidir.',
      action: 'Bağlanınca Tekrar Dene',
    },
  },
};

export function ActionableEmptyState({
  variant,
  language = 'en',
  title,
  description,
  actionLabel,
  onAction,
  testId = 'actionable-empty-state',
  actionTestId = 'actionable-empty-state-btn',
}: ActionableEmptyStateProps) {
  const cfg = DEFAULTS[variant];
  const copy = language === 'tr' ? cfg.tr : cfg.en;

  return (
    <div
      data-testid={testId}
      data-variant={variant}
      className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-8 text-center space-y-3"
    >
      <div className="text-2xl">{cfg.icon}</div>
      <div className="text-sm font-bold text-gray-800 dark:text-gray-200">
        {title || copy.title}
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400 max-w-md mx-auto">
        {description || copy.description}
      </p>
      {onAction && (
        <button
          type="button"
          data-testid={actionTestId}
          onClick={onAction}
          className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors cursor-pointer"
        >
          {actionLabel || copy.action}
        </button>
      )}
    </div>
  );
}
