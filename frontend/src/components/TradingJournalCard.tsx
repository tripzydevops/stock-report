'use client';

import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { isCashDefensivePosition } from '../lib/portfolioRisk';
import { useLanguage } from '../context/LanguageContext';
import { BookOpen, AlertTriangle, TrendingUp } from 'lucide-react';

type BucketType = 'swing' | 'recovery' | 'core' | 'dividend';

interface OpenPosRow {
  id: string;
  symbol: string;
  quantity: number;
  avg_entry_price: number;
  stop_loss: number | null;
  target_price: number | null;
  entry_date: string | null;
  bucket: BucketType;
}

interface SellOrderRow {
  symbol: string;
  quantity: number;
  price: number;
  status?: string | null;
  executed_at: string | null;
  notes: string | null;
}

function parsePnlFromNotes(notes: string | null): number | null {
  if (!notes) return null;
  // 1. Explicit "Realized P&L: ₺+52.00" or "Realized P&L: -₺52.00"
  const explicitMatch = notes.match(/Realized\s+P&L:\s*([+-])?\s*[₺$]?\s*([+-]?\d+(?:[.,]\d+)?)/i);
  if (explicitMatch) {
    const prefixSign = explicitMatch[1] || '';
    const numStr = explicitMatch[2].replace(',', '.');
    const combined = numStr.startsWith('+') || numStr.startsWith('-') ? numStr : `${prefixSign}${numStr}`;
    const n = Number(combined);
    return Number.isFinite(n) ? n : null;
  }
  // 2. Signed parenthetical P&L like "(+₺376.38 / +7.56%)" or "(-₺120.50)"
  const parenMatch = notes.match(/\(([+-])\s*[₺$]\s*(\d+(?:[.,]\d+)?)/);
  if (parenMatch) {
    const n = Number(`${parenMatch[1]}${parenMatch[2].replace(',', '.')}`);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export default function TradingJournalCard() {
  const { language } = useLanguage();
  const isTr = language === 'tr';
  const [positions, setPositions] = useState<OpenPosRow[]>([]);
  const [sells, setSells] = useState<SellOrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const [posRes, sellRes] = await Promise.all([
          supabase
            .from('portfolio_positions')
            .select('id, quantity, avg_entry_price, stop_loss, target_price, entry_date, bucket, assets(symbol)')
            .eq('is_open', true)
            .gt('quantity', 0)
            .order('updated_at', { ascending: false })
            .limit(30),
          supabase
            .from('portfolio_orders')
            .select('symbol, quantity, price, status, executed_at, notes')
            .ilike('side', 'sell')
            .order('executed_at', { ascending: false })
            .limit(50),
        ]);

        if (!cancelled) {
          setPositions(
            (posRes.data || []).map((p: any) => ({
              id: String(p.id),
              symbol: String(p.assets?.symbol || '?'),
              quantity: Number(p.quantity) || 0,
              avg_entry_price: Number(p.avg_entry_price) || 0,
              stop_loss: p.stop_loss != null ? Number(p.stop_loss) : null,
              target_price: p.target_price != null ? Number(p.target_price) : null,
              entry_date: p.entry_date ? String(p.entry_date) : null,
              bucket: (p.bucket as BucketType) || 'swing',
            }))
          );
          const completedSells = ((sellRes.data || []) as SellOrderRow[]).filter((s) => {
            const st = String(s.status || '').toLowerCase();
            return st !== 'canceled' && st !== 'cancelled' && st !== 'rejected' && st !== 'pending';
          });
          setSells(completedSells);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const updateBucket = async (posId: string, nextBucket: BucketType) => {
    const prevBucket = positions.find((p) => p.id === posId)?.bucket || 'swing';
    setPositions((prev) => prev.map((p) => (p.id === posId ? { ...p, bucket: nextBucket } : p)));

    const { error } = await supabase
      .from('portfolio_positions')
      .update({ bucket: nextBucket })
      .eq('id', posId);

    if (error) {
      console.warn('Failed to update bucket:', error.message);
      setPositions((prev) => prev.map((p) => (p.id === posId ? { ...p, bucket: prevBucket } : p)));
    }
  };

  if (loading || (positions.length === 0 && sells.length === 0)) return null;

  const realizedPnls = sells.map((s) => parsePnlFromNotes(s.notes)).filter((v): v is number => v !== null);
  const totalRealized = realizedPnls.reduce((a, b) => a + b, 0);
  const wins = realizedPnls.filter((v) => v > 0).length;
  const winRate = realizedPnls.length > 0 ? Math.round((wins / realizedPnls.length) * 100) : null;

  const swingCount = positions.filter((p) => p.bucket === 'swing').length;
  const recoveryCount = positions.filter((p) => p.bucket === 'recovery').length;
  const coreCount = positions.filter((p) => p.bucket === 'core').length;
  const divCount = positions.filter((p) => p.bucket === 'dividend').length;
  const unprotectedSwings = positions.filter(
    (p) => p.bucket === 'swing' && p.stop_loss === null && !isCashDefensivePosition(p.symbol)
  );

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-indigo-400" />
          <h3 className="text-sm font-bold text-white">
            {isTr ? 'İşlem Günlüğü & Sepet Disiplini' : 'Trading Journal & Bucket Discipline'}
          </h3>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="text-xs font-semibold text-indigo-300 hover:text-indigo-200 cursor-pointer"
        >
          {expanded
            ? (isTr ? 'Pozisyon Sepetlerini Gizle' : 'Hide Position Buckets')
            : (isTr ? `Pozisyonları Etiketle (${positions.length})` : `Tag Positions (${positions.length})`)}
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">
            {isTr ? 'Kapalı Satışlar' : 'Closed Sells'}
          </div>
          <div className="text-base font-bold text-white mt-0.5">{sells.length}</div>
        </div>
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">
            {isTr ? 'Gerçekleşen K/Z' : 'Realized P&L'}
          </div>
          <div className={`text-base font-bold mt-0.5 ${totalRealized >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {totalRealized >= 0 ? '+' : ''}₺{Math.round(totalRealized).toLocaleString('en-US')}
          </div>
        </div>
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">
            {isTr ? 'Kazanma Oranı' : 'Realized Win Rate'}
          </div>
          <div className="text-base font-bold text-white mt-0.5 flex items-center gap-1">
            {winRate !== null ? `${winRate}%` : 'N/A'}
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
          </div>
        </div>
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">
            {isTr ? 'Sepetler (S / K / C / T)' : 'Buckets (S / R / C / D)'}
          </div>
          <div className="text-sm font-bold text-slate-200 mt-1">
            <span className="text-sky-400">{swingCount}</span> /{' '}
            <span className="text-amber-400">{recoveryCount}</span> /{' '}
            <span className="text-indigo-400">{coreCount}</span> /{' '}
            <span className="text-emerald-400">{divCount}</span>
          </div>
        </div>
      </div>

      {unprotectedSwings.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>
            {isTr ? (
              <>
                <strong>{unprotectedSwings.length}</strong> Swing pozisyonunda stop-loss yok (
                {unprotectedSwings.map((p) => p.symbol.replace('.IS', '')).join(', ')}). Uzun vadeli veya kurtarma ise etiketleyin.
              </>
            ) : (
              <>
                <strong>{unprotectedSwings.length}</strong> Swing position(s) have no stop-loss (
                {unprotectedSwings.map((p) => p.symbol.replace('.IS', '')).join(', ')}). Tag as Recovery, Core, or Dividend if not a strict swing trade.
              </>
            )}
          </span>
        </div>
      )}

      {/* Expandable Bucket Tagger */}
      {expanded && (
        <div className="overflow-x-auto pt-2 border-t border-slate-800">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="text-slate-400 border-b border-slate-800">
                <th className="py-1.5 pr-3">{isTr ? 'Sembol' : 'Ticker'}</th>
                <th className="py-1.5 pr-3">{isTr ? 'Giriş' : 'Entry'}</th>
                <th className="py-1.5 pr-3">Stop</th>
                <th className="py-1.5">{isTr ? 'Strateji Sepeti' : 'Strategy Bucket'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {positions.map((p) => (
                <tr key={p.id}>
                  <td className="py-2 pr-3 font-bold text-white">{p.symbol.replace('.IS', '')}</td>
                  <td className="py-2 pr-3 font-mono text-slate-300">{p.avg_entry_price.toFixed(2)}</td>
                  <td className="py-2 pr-3 font-mono text-slate-400">
                    {p.stop_loss !== null ? p.stop_loss.toFixed(2) : (isTr ? 'Yok' : 'None')}
                  </td>
                  <td className="py-2">
                    <div className="inline-flex items-center gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                      {(['swing', 'recovery', 'core', 'dividend'] as BucketType[]).map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => updateBucket(p.id, b)}
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                            p.bucket === b
                              ? b === 'recovery'
                                ? 'bg-amber-600 text-white'
                                : 'bg-indigo-600 text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {b === 'recovery'
                            ? (isTr ? 'Kurtarma/DCA' : 'Recovery/DCA')
                            : b === 'dividend'
                              ? (isTr ? 'Temettü' : 'Dividend')
                              : b === 'core'
                                ? 'Core'
                                : 'Swing'}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
