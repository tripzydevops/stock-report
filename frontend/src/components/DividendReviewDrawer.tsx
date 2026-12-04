'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  Ban,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import type { DividendReviewItem } from '../lib/dividendReviewHandler';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';

export interface DividendReviewSubmission {
  id: string;
  review_status: 'RESOLVED' | 'IGNORED' | 'PENDING';
  net_amount?: number;
  is_confirmed?: boolean;
  resolution_notes?: string;
}

interface DividendReviewDrawerProps {
  item: DividendReviewItem | null;
  isOpen: boolean;
  submitting: boolean;
  error?: string | null;
  language: 'tr' | 'en';
  onClose: () => void;
  onSubmit: (payload: DividendReviewSubmission) => Promise<boolean>;
}

export default function DividendReviewDrawer({
  item,
  isOpen,
  submitting,
  error,
  language,
  onClose,
  onSubmit,
}: DividendReviewDrawerProps) {
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const netInputRef = useRef<HTMLInputElement | null>(null);

  const [netValue, setNetValue] = useState<string>('');
  const [notesValue, setNotesValue] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !item) return;
    setNetValue(
      item.net_amount !== null && item.net_amount !== undefined ? String(item.net_amount) : ''
    );
    setNotesValue(item.resolution_notes || '');
    setValidationError(null);
  }, [isOpen, item]);

  useModalFocusTrap({
    isOpen,
    containerRef: drawerRef,
    initialFocusRef: netInputRef,
    onClose,
  });

  if (!isOpen || !item) {
    return null;
  }

  const trimmedNote = notesValue.trim();

  const handleResolve = async () => {
    if (submitting) return;
    if (!trimmedNote) {
      setValidationError(
        language === 'tr'
          ? 'Onayla & Çöz işlemi için çözüm notu zorunludur.'
          : 'Resolution note is required to mark a record RESOLVED.'
      );
      return;
    }

    const parsedNet = Number(netValue);
    if (netValue.trim() !== '' && (!Number.isFinite(parsedNet) || parsedNet < 0)) {
      setValidationError(
        language === 'tr'
          ? 'Doğrulanmış Net DPS geçerli bir pozitif sayı olmalıdır.'
          : 'Verified Net DPS must be a valid non-negative number.'
      );
      return;
    }

    setValidationError(null);
    const payload: DividendReviewSubmission = {
      id: item.id,
      review_status: 'RESOLVED',
      resolution_notes: trimmedNote,
    };
    if (Number.isFinite(parsedNet) && parsedNet > 0) {
      payload.net_amount = parsedNet;
      payload.is_confirmed = true;
    }

    const ok = await onSubmit(payload);
    if (ok) {
      onClose();
    }
  };

  const handleIgnore = async () => {
    if (submitting) return;
    setValidationError(null);
    const ok = await onSubmit({
      id: item.id,
      review_status: 'IGNORED',
      ...(trimmedNote ? { resolution_notes: trimmedNote } : {}),
    });
    if (ok) {
      onClose();
    }
  };

  const handleReopen = async () => {
    if (submitting) return;
    setValidationError(null);
    const ok = await onSubmit({
      id: item.id,
      review_status: 'PENDING',
      ...(trimmedNote ? { resolution_notes: trimmedNote } : {}),
    });
    if (ok) {
      onClose();
    }
  };

  const currentStatus = item.review_status || 'PENDING';
  const isFinalized = currentStatus === 'RESOLVED' || currentStatus === 'IGNORED';

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dividend-review-drawer-title"
        data-testid="dividend-review-drawer"
        className="relative z-10 w-full max-w-md h-full overflow-y-auto bg-white dark:bg-[#0F1624] border-l border-slate-200 dark:border-[#1E293B] shadow-2xl p-5 flex flex-col justify-between gap-5"
      >
        <div className="space-y-4">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-[#1E293B] pb-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                <h3
                  id="dividend-review-drawer-title"
                  className="text-base font-black text-slate-900 dark:text-white"
                >
                  {item.symbol}
                </h3>
                <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#162238] text-[10px] font-mono text-slate-600 dark:text-slate-300">
                  {item.currency}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                    currentStatus === 'RESOLVED'
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                      : currentStatus === 'IGNORED'
                      ? 'bg-slate-500/15 text-slate-400 border-slate-500/30'
                      : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                  }`}
                >
                  {currentStatus}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {language === 'tr'
                  ? 'Temettü İnceleme Detayları & KAP Doğrulama'
                  : 'Dividend Review Details & KAP Verification'}
              </p>
            </div>
            <button
              type="button"
              data-testid="drawer-close-btn"
              onClick={onClose}
              aria-label={language === 'tr' ? 'Kapat' : 'Close'}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#162238] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Metadata Grid */}
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {language === 'tr' ? 'Brüt DPS' : 'Gross DPS'}
              </div>
              <div
                data-testid="drawer-gross-dps"
                className="mt-0.5 font-mono font-bold text-slate-900 dark:text-white tabular-nums"
              >
                {item.gross_amount !== null && item.gross_amount !== undefined ? item.gross_amount : 'N/A'}
              </div>
            </div>

            <div className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {language === 'tr' ? 'Net DPS' : 'Net DPS'}
              </div>
              <div
                data-testid="drawer-net-dps"
                className="mt-0.5 font-mono font-bold text-slate-900 dark:text-white tabular-nums"
              >
                {item.net_amount !== null && item.net_amount !== undefined ? item.net_amount : 'N/A'}
              </div>
            </div>

            <div className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {language === 'tr' ? 'Hak Kullanım (Ex-Date)' : 'Ex-Date'}
              </div>
              <div
                data-testid="drawer-ex-date"
                className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-white tabular-nums"
              >
                {item.ex_date}
              </div>
            </div>

            <div className="rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {language === 'tr' ? 'Ödeme Tarihi' : 'Payment Date'}
              </div>
              <div
                data-testid="drawer-payment-date"
                className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-white tabular-nums"
              >
                {item.payment_date || 'N/A'}
              </div>
            </div>

            <div className="col-span-2 rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {language === 'tr' ? 'Kaynak' : 'Source'}
              </div>
              <div
                data-testid="drawer-source"
                className="mt-0.5 font-mono text-[11px] font-semibold text-sky-400 break-all"
              >
                {item.source}
              </div>
            </div>

            <div className="col-span-2 rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-2.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {language === 'tr' ? 'İnceleme Nedeni' : 'Review Reason'}
              </div>
              <div
                data-testid="drawer-review-reason"
                className="mt-0.5 font-mono text-[11px] font-semibold text-amber-400 break-all"
              >
                {item.review_reason || 'GROSS_EQUALS_NET_REVIEW'}
              </div>
            </div>
          </div>

          {item.reviewed_by && (
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 p-2.5 text-[11px] text-emerald-300 space-y-0.5">
              <div>
                <strong>{language === 'tr' ? 'İnceleyen:' : 'Reviewed by:'}</strong> {item.reviewed_by}
              </div>
              {item.reviewed_at && (
                <div className="font-mono text-[10px] opacity-80">{item.reviewed_at}</div>
              )}
            </div>
          )}

          {/* Admin Resolution Inputs */}
          <div className="space-y-3 pt-1">
            <div>
              <label
                htmlFor="drawer-net-input"
                className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                {language === 'tr' ? 'Doğrulanmış Net DPS' : 'Verified Net DPS'}
              </label>
              <input
                ref={netInputRef}
                id="drawer-net-input"
                data-testid="drawer-net-input"
                type="number"
                step="0.0001"
                min="0"
                value={netValue}
                onChange={(e) => setNetValue(e.target.value)}
                placeholder="0.0000"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-300 dark:border-[#1E293B] text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label
                htmlFor="drawer-notes-input"
                className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                {language === 'tr'
                  ? 'Çözüm Notu (Çözüldü için zorunlu)'
                  : 'Resolution Note (required for RESOLVED)'}
              </label>
              <textarea
                id="drawer-notes-input"
                data-testid="drawer-notes-input"
                rows={3}
                value={notesValue}
                onChange={(e) => {
                  setNotesValue(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder={
                  language === 'tr'
                    ? 'Örn: KAP bildirim #12345 ile net temettü doğrulandı...'
                    : 'e.g. Verified against KAP disclosure #12345...'
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0A0F1A] border border-slate-300 dark:border-[#1E293B] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {(validationError || error) && (
            <div
              data-testid="drawer-validation-error"
              className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400 flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{validationError || error}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="border-t border-slate-200 dark:border-[#1E293B] pt-3 space-y-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              data-testid="drawer-resolve-btn"
              onClick={handleResolve}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{language === 'tr' ? 'Onayla & Çöz' : 'Confirm & Resolve'}</span>
            </button>

            <button
              type="button"
              disabled={submitting}
              data-testid="drawer-ignore-btn"
              onClick={handleIgnore}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-slate-100 text-xs font-semibold cursor-pointer"
            >
              <Ban className="w-3.5 h-3.5" />
              <span>{language === 'tr' ? 'Yoksay' : 'Mark Ignored'}</span>
            </button>
          </div>

          {isFinalized && (
            <button
              type="button"
              disabled={submitting}
              data-testid="drawer-reopen-btn"
              onClick={handleReopen}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#162238] hover:border-amber-500/40 border border-slate-200 dark:border-[#1E293B] text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{language === 'tr' ? 'Bekleyen Olarak Yeniden Aç' : 'Reopen as Pending'}</span>
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
