'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Play, RefreshCw, AlertTriangle, TrendingUp } from 'lucide-react';
import type { DripBacktestRow } from '../app/api/admin/backtests/route';

interface AdminBacktestPanelProps {
  buildHeaders: (json?: boolean) => Record<string, string>;
  isTr: boolean;
}

export default function AdminBacktestPanel({ buildHeaders, isTr }: AdminBacktestPanelProps) {
  const [initial, setInitial] = useState('2000');
  const [monthly, setMonthly] = useState('1000');
  const [years, setYears] = useState('5');
  const [includeUs, setIncludeUs] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<DripBacktestRow[]>([]);
  const [startDate, setStartDate] = useState<string | null>(null);

  const runBacktest = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        initial: initial || '2000',
        monthly: monthly || '1000',
        years: years || '5',
        includeUs: includeUs ? 'true' : 'false',
      });
      const res = await fetch(`/api/admin/backtests?${params.toString()}`, {
        headers: buildHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || `HTTP ${res.status}`);
        return;
      }
      setRows(Array.isArray(data.results) ? data.results : []);
      setStartDate(data.startDate || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backtest failed');
    } finally {
      setLoading(false);
    }
  }, [buildHeaders, initial, monthly, years, includeUs]);

  useEffect(() => {
    runBacktest();
  }, [runBacktest]);

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] p-4 flex flex-wrap items-end gap-4">
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">
            {isTr ? 'Başlangıç Sermayesi' : 'Initial Capital'}
          </label>
          <input
            type="number"
            min={100}
            step={500}
            value={initial}
            onChange={(e) => setInitial(e.target.value)}
            className="w-32 px-3 py-1.5 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-xs font-mono text-white"
          />
        </div>

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">
            {isTr ? 'Aylık Ekleme' : 'Monthly Add'}
          </label>
          <input
            type="number"
            min={0}
            step={250}
            value={monthly}
            onChange={(e) => setMonthly(e.target.value)}
            className="w-32 px-3 py-1.5 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-xs font-mono text-white"
          />
        </div>

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">
            {isTr ? 'Süre (Yıl)' : 'Lookback (Years)'}
          </label>
          <select
            value={years}
            onChange={(e) => setYears(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[#0A0F1A] border border-[#1E293B] text-xs font-mono text-white"
          >
            <option value="1">1Y</option>
            <option value="3">3Y</option>
            <option value="5">5Y</option>
          </select>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer pb-1">
          <input
            type="checkbox"
            checked={includeUs}
            onChange={(e) => setIncludeUs(e.target.checked)}
            className="rounded border-[#1E293B] bg-[#0A0F1A]"
          />
          <span>{isTr ? 'ABD Karşılaştırma (MAIN, JEPQ, O...)' : 'Include US Benchmarks'}</span>
        </label>

        <button
          type="button"
          onClick={runBacktest}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
        >
          {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          <span>{isTr ? 'Simülasyonu Çalıştır' : 'Run DRIP Backtest'}</span>
        </button>

        {startDate && (
          <div className="ml-auto text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {isTr ? 'Başlangıç:' : 'From:'} {startDate} · BIST 0.21% + 0.15% slip
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Results Table */}
      <div className="rounded-xl bg-[#0F1624] border border-[#1E293B] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#1E293B] text-slate-400 text-[11px]">
            <tr>
              <th className="p-3">{isTr ? 'Sembol' : 'Symbol'}</th>
              <th className="p-3 text-right">{isTr ? 'Yatırılan' : 'Invested'}</th>
              <th className="p-3 text-right">{isTr ? 'Son Değer' : 'Final Value'}</th>
              <th className="p-3 text-right">{isTr ? 'Toplam Getiri' : 'Total Return'}</th>
              <th className="p-3 text-right">CAGR</th>
              <th className="p-3 text-right">Max DD</th>
              <th className="p-3 text-right">{isTr ? 'Net Temettü' : 'Net Divs'}</th>
              <th className="p-3 text-right">{isTr ? 'Lot' : 'Shares'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1E293B]">
            {loading ? (
              <tr>
                <td colSpan={8} className="p-6 text-center text-slate-400">
                  {isTr ? 'DRIP simülasyonu hesaplanıyor...' : 'Running DRIP simulation from Supabase...'}
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-6 text-center text-slate-400">
                  {isTr ? 'Açık pozisyon veya fiyat geçmişi bulunamadı.' : 'No open positions or price history found.'}
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const sym = r.currency === 'USD' ? '$' : '₺';
                const positive = r.retPct >= 0;
                return (
                  <tr key={r.symbol} className="hover:bg-[#162238]/30">
                    <td className="p-3 font-mono font-bold text-white whitespace-nowrap">
                      {r.symbol}
                      {r.isBenchmark && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30 text-[10px]">
                          US
                        </span>
                      )}
                      {r.splitFlags > 0 && (
                        <span
                          title="Possible unadjusted split detected"
                          className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[10px]"
                        >
                          {r.splitFlags} split?
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-right font-mono text-slate-300">
                      {sym}
                      {r.invested.toLocaleString()}
                    </td>
                    <td className="p-3 text-right font-mono font-semibold text-white">
                      {sym}
                      {r.finalVal.toLocaleString()}
                    </td>
                    <td
                      className={`p-3 text-right font-mono font-bold ${
                        positive ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {positive ? '+' : ''}
                      {r.retPct}%
                    </td>
                    <td className="p-3 text-right font-mono text-slate-300">
                      {r.cagrPct >= 0 ? '+' : ''}
                      {r.cagrPct}%
                    </td>
                    <td className="p-3 text-right font-mono text-rose-400">{r.maxDdPct}%</td>
                    <td className="p-3 text-right font-mono text-sky-400">
                      {sym}
                      {r.netDivs.toLocaleString()}
                    </td>
                    <td className="p-3 text-right font-mono text-slate-300">{r.shares}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
