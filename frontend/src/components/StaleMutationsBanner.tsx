'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Trash2 } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import {
  getStaleOfflineMutations,
  removeOfflineMutationItem,
  PORTFOLIO_MUTATIONS_STORAGE_KEY,
} from '@/lib/portfolioMutationStorage';

interface StaleMutationItem {
  clientOrderId: string;
  type: string;
  createdAt?: string;
  body?: {
    symbol?: string;
    shares?: number;
    quantity?: number;
    price?: number;
    currency?: string;
  };
}

interface StaleMutationsBannerProps {
  onApply?: (item: StaleMutationItem) => void;
  onDiscard?: (clientOrderId: string) => void;
}

export default function StaleMutationsBanner({ onApply, onDiscard }: StaleMutationsBannerProps) {
  const { language } = useLanguage();
  const isTr = language === 'tr';
  const [staleItems, setStaleItems] = useState<StaleMutationItem[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = () => {
    try {
      setStaleItems(getStaleOfflineMutations() as StaleMutationItem[]);
    } catch {
      setStaleItems([]);
    }
  };

  useEffect(() => {
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === PORTFOLIO_MUTATIONS_STORAGE_KEY) {
        refresh();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  if (staleItems.length === 0 && !notice) return null;

  const handleApply = (item: StaleMutationItem) => {
    if (onApply) {
      onApply(item);
      setNotice(
        isTr
          ? `${item.body?.symbol || item.type} işlemi sunucuya gönderildi (daha önce silindiyse otomatik yok sayılır).`
          : `${item.body?.symbol || item.type} action sent to server (if previously removed, it will be ignored).`
      );
    }
    refresh();
  };

  const handleDiscard = (clientOrderId: string, symbol?: string) => {
    if (onDiscard) {
      onDiscard(clientOrderId);
    } else {
      removeOfflineMutationItem(clientOrderId);
    }
    setNotice(
      isTr
        ? `${symbol || 'Bekleyen işlem'} yalnızca bu cihazdan kaldırıldı.`
        : `${symbol || 'Pending action'} discarded from this device.`
    );
    refresh();
  };

  return (
    <div className="mb-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs space-y-2.5">
      {staleItems.length > 0 && (
        <>
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-amber-900 dark:text-amber-200">
                {isTr
                  ? `${staleItems.length} eski bekleyen işlem onayınızı bekliyor (24+ saat)`
                  : `${staleItems.length} stale pending action(s) awaiting confirmation (24h+)`}
              </div>
              <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80 mt-0.5">
                {isTr
                  ? 'Eski çevrimdışı işlemler otomatik uygulanmaz. Kontrol edip uygulayın veya cihazdan kaldırın.'
                  : 'Older offline actions are not replayed automatically. Review and apply or discard.'}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {staleItems.map((item) => {
              const sym = String(item.body?.symbol || '').replace(/\.IS$/i, '');
              const qty = item.body?.shares ?? item.body?.quantity;
              const px = item.body?.price;
              const curr = item.body?.currency === 'USD' ? '$' : '₺';
              const dt = item.createdAt
                ? new Date(item.createdAt).toLocaleString(isTr ? 'tr-TR' : 'en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '';

              return (
                <div
                  key={item.clientOrderId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/70 dark:bg-[#0D1424]/80 border border-amber-500/20 px-3 py-2"
                >
                  <div className="min-w-0 font-mono text-[11px] text-slate-800 dark:text-slate-100">
                    <span className="font-bold">{item.type}</span>{' '}
                    {sym && <span className="font-bold">{sym}</span>}{' '}
                    {qty ? <span>× {qty}</span> : null}{' '}
                    {px ? <span>@ {curr}{Number(px).toFixed(2)}</span> : null}
                    {dt && <span className="ml-2 text-slate-500 dark:text-slate-400">({dt})</span>}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleApply(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      <span>{isTr ? 'Uygula' : 'Apply'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDiscard(item.clientOrderId, sym)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-200 dark:bg-[#162238] hover:bg-rose-500/20 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{isTr ? 'Vazgeç' : 'Discard'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {notice && (
        <div className="text-[11px] text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[10px] underline cursor-pointer shrink-0"
          >
            {isTr ? 'Gizle' : 'Dismiss'}
          </button>
        </div>
      )}
    </div>
  );
}
