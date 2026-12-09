'use client';

import React, { useEffect, useState } from 'react';
import { X, Building2, CheckCircle2, Save } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

interface BrokerProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const BROKER_PRESETS: Record<
  string,
  { label: string; bistPct: number; usUsd: number; timing: 'ex_date' | 'payment_date' }
> = {
  midas: { label: 'Midas (BIST %0 · ABD $1.50)', bistPct: 0.0, usUsd: 1.5, timing: 'ex_date' },
  is_yatirim: { label: 'İş Yatırım', bistPct: 0.2, usUsd: 15.0, timing: 'payment_date' },
  garanti: { label: 'Garanti BBVA Yatırım', bistPct: 0.2, usUsd: 15.0, timing: 'payment_date' },
  akbank: { label: 'Akbank Yatırım', bistPct: 0.2, usUsd: 15.0, timing: 'payment_date' },
  ibkr: { label: 'Interactive Brokers (IBKR)', bistPct: 0.05, usUsd: 1.0, timing: 'payment_date' },
  other: { label: 'Diğer / Özel (Custom)', bistPct: 0.15, usUsd: 0.0, timing: 'payment_date' },
};

export default function BrokerProfileModal({ isOpen, onClose }: BrokerProfileModalProps) {
  const { session } = useAuth();
  const { language } = useLanguage();
  const isTr = language === 'tr';

  const [broker, setBroker] = useState('midas');
  const [bistPct, setBistPct] = useState('0');
  const [usUsd, setUsUsd] = useState('1.5');
  const [timing, setTiming] = useState<'ex_date' | 'payment_date'>('ex_date');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !session?.access_token) return;
    setSaved(false);
    setError(null);
    fetch('/api/me/broker-settings', {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setBroker(d.broker_platform || 'midas');
        setBistPct(String(d.bist_commission_pct ?? 0));
        setUsUsd(String(d.us_commission_usd ?? 1.5));
        setTiming(d.dividend_credit_timing === 'payment_date' ? 'payment_date' : 'ex_date');
      })
      .catch(() => {});
  }, [isOpen, session?.access_token]);

  if (!isOpen) return null;

  const handlePresetChange = (next: string) => {
    setBroker(next);
    setSaved(false);
    const preset = BROKER_PRESETS[next];
    if (preset) {
      setBistPct(String(preset.bistPct));
      setUsUsd(String(preset.usUsd));
      setTiming(preset.timing);
    }
  };

  const handleSave = async () => {
    if (!session?.access_token) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch('/api/me/broker-settings', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          broker_platform: broker,
          bist_commission_pct: parseFloat(bistPct) || 0,
          us_commission_usd: parseFloat(usUsd) || 0,
          dividend_credit_timing: timing,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || `HTTP ${res.status}`);
      } else {
        setSaved(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#0F1624] border border-[#1E293B] p-5 text-slate-100 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-bold text-white">
              {isTr ? 'Aracı Kurum & Komisyon Profili' : 'Broker & Commission Profile'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              {isTr ? 'Aracı Kurum / Platform' : 'Broker Platform'}
            </label>
            <select
              value={broker}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-white text-xs"
            >
              {Object.entries(BROKER_PRESETS).map(([key, p]) => (
                <option key={key} value={key}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                {isTr ? 'BIST Komisyon (%)' : 'BIST Commission (%)'}
              </label>
              <input
                type="number"
                min={0}
                max={5}
                step={0.01}
                value={bistPct}
                onChange={(e) => {
                  setBistPct(e.target.value);
                  setSaved(false);
                }}
                className="w-full px-3 py-2 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-white font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                {isTr ? 'ABD Hisse Ücreti ($)' : 'US Stock Fee ($)'}
              </label>
              <input
                type="number"
                min={0}
                max={50}
                step={0.25}
                value={usUsd}
                onChange={(e) => {
                  setUsUsd(e.target.value);
                  setSaved(false);
                }}
                className="w-full px-3 py-2 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-white font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              {isTr ? 'Temettü Cüzdana Aktarım Zamanı' : 'Dividend Wallet Credit Timing'}
            </label>
            <select
              value={timing}
              onChange={(e) => {
                setTiming(e.target.value === 'payment_date' ? 'payment_date' : 'ex_date');
                setSaved(false);
              }}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-white text-xs"
            >
              <option value="ex_date">
                {isTr ? 'Hak Kullanım Günü — T+0 (Midas)' : 'Ex-Dividend Date — T+0 (Midas)'}
              </option>
              <option value="payment_date">
                {isTr ? 'Takas Ödeme Günü — T+2 (Bankalar)' : 'Settlement Pay Date — T+2 (Banks)'}
              </option>
            </select>
          </div>
        </div>

        {error && <div className="text-xs text-rose-400">{error}</div>}
        {saved && (
          <div className="text-xs text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{isTr ? 'Aracı kurum ayarları kaydedildi.' : 'Broker settings saved.'}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
          >
            {isTr ? 'Kapat' : 'Close'}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? (isTr ? 'Kaydediliyor...' : 'Saving...') : isTr ? 'Kaydet' : 'Save'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
