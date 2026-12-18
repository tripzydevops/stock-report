'use client';

import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { Pagination } from './Pagination';

import { AssetData } from '../lib/supabaseClient';
import { normalizeSearch } from '../lib/searchNormalize';

export type { AssetData };

interface AssetTableProps {
  assets: AssetData[];
  onSelectAsset?: (asset: AssetData) => void;
}

export default function AssetTable({ assets, onSelectAsset }: AssetTableProps) {
  const { t, language } = useLanguage();
  const [filter, setFilter] = useState('All');
  const [quickPreset, setQuickPreset] = useState<'all' | 'oversold' | 'gainers' | 'losers' | 'uptrend'>('all');
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sortConfig, setSortConfig] = useState<{ key: keyof AssetData; direction: 'asc' | 'desc' } | null>({
    key: 'changePercent',
    direction: 'desc'
  });

  const markets = ['All', 'US', 'BIST', 'TEFAS'];

  const applyPreset = (preset: 'all' | 'oversold' | 'gainers' | 'losers' | 'uptrend') => {
    setQuickPreset(preset);
    setCurrentPage(1);
    if (preset === 'oversold') setSortConfig({ key: 'rsi', direction: 'asc' });
    else if (preset === 'gainers') setSortConfig({ key: 'changePercent', direction: 'desc' });
    else if (preset === 'losers') setSortConfig({ key: 'changePercent', direction: 'asc' });
    else setSortConfig({ key: 'changePercent', direction: 'desc' });
  };

  const filteredAssets = assets.filter(a => {
    const matchesMarket = filter === 'All' || a.market === filter;
    const matchesSearch = search === '' || 
      normalizeSearch(a.symbol).includes(normalizeSearch(search)) || 
      normalizeSearch(a.name).includes(normalizeSearch(search));
    if (!matchesMarket || !matchesSearch) return false;
    if (quickPreset === 'oversold') return typeof a.rsi === 'number' && a.rsi > 0 && a.rsi <= 35;
    if (quickPreset === 'gainers') return (a.changePercent ?? 0) > 0;
    if (quickPreset === 'losers') return (a.changePercent ?? 0) < 0;
    if (quickPreset === 'uptrend') return String(a.emaStatus || '').includes('Above 200');
    return true;
  });

  const sortedAssets = [...filteredAssets].sort((a, b) => {
    if (!sortConfig) return 0;
    const { key, direction } = sortConfig;
    const aVal = a[key] ?? 0;
    const bVal = b[key] ?? 0;
    if (aVal < bVal) return direction === 'asc' ? -1 : 1;
    if (aVal > bVal) return direction === 'asc' ? 1 : -1;
    return 0;
  });

  const paginatedAssets = sortedAssets.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const requestSort = (key: keyof AssetData) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const getEmaBadge = (status: string) => {
    if (status.includes('Above 200')) return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-400';
    if (status.includes('Below 200')) return 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-400';
    return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-400';
  };

  const getEmaLabel = (status: string) => {
    if (status.includes('Above 200')) return t.assetTable.above200Ema;
    if (status.includes('Below 200')) return t.assetTable.below200Ema;
    if (status.includes('Near 50')) return t.assetTable.near50Ema;
    return status;
  };

  const getRsiBadge = (rsi: number) => {
    if (rsi >= 70) return 'text-amber-500 font-bold';
    if (rsi <= 35) return 'text-emerald-500 font-bold';
    return 'text-gray-600 dark:text-gray-300';
  };

  return (
    <div className="w-full bg-white dark:bg-gray-800 shadow-sm rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
      <div className="p-4 sm:p-5 border-b border-gray-200 dark:border-gray-700 flex flex-col md:flex-row justify-between items-start md:items-center gap-3 bg-gray-50/50 dark:bg-gray-800/50">
        <div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">
            {language === 'tr' ? `Takip Edilen Varlık Evreni (${assets.length} Toplam)` : `Tracked Assets Universe (${assets.length} Total)`}
          </h2>
          <p className="text-xs text-gray-500">{t.assetTable.subtitle}</p>
        </div>
        
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <input
            type="text"
            placeholder={t.assetTable.searchPlaceholder}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3 py-1.5 text-xs rounded-xl bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 w-full sm:w-48"
          />

          <div className="flex space-x-1">
            {markets.map(m => (
              <button
                key={m}
                onClick={() => {
                  setFilter(m);
                  setCurrentPage(1);
                }}
                className={`px-3 py-1.5 text-xs rounded-xl font-bold transition-all cursor-pointer ${
                  filter === m 
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/30' 
                    : 'bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-600'
                }`}
              >
                {m === 'All' ? t.common.all : m}
              </button>
            ))}
          </div>
        </div>
      </div>
      
      {/* Monafy-Inspired Quick Filter Presets */}
      <div className="px-4 sm:px-5 py-2.5 border-b border-gray-200 dark:border-gray-700 bg-gray-50/30 dark:bg-gray-900/30 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mr-1 whitespace-nowrap">
          {language === 'tr' ? 'Hızlı Filtre:' : 'Quick Filter:'}
        </span>
        {(
          [
            { id: 'all', label: language === 'tr' ? 'Tümü' : 'All' },
            { id: 'oversold', label: language === 'tr' ? 'Aşırı Satım (RSI ≤ 35)' : 'Oversold (RSI ≤ 35)' },
            { id: 'gainers', label: language === 'tr' ? 'Yükselenler' : 'Top Gainers' },
            { id: 'losers', label: language === 'tr' ? 'Düşenler' : 'Top Losers' },
            { id: 'uptrend', label: language === 'tr' ? 'EMA 200 Üstü' : 'Above EMA 200' },
          ] as const
        ).map((p) => {
          const active = quickPreset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer border ${
                active
                  ? 'bg-blue-600 text-white border-blue-500'
                  : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-blue-400'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      <div className="overflow-x-auto max-h-[550px] overflow-y-auto">
        <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700 text-sm">
          <thead className="bg-gray-50 dark:bg-gray-900/80 sticky top-0 z-10 backdrop-blur">
            <tr>
              <th onClick={() => requestSort('symbol')} className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider cursor-pointer hover:text-blue-500">
                {language === 'tr' ? 'Sembol' : 'Symbol'} {sortConfig?.key === 'symbol' && (sortConfig.direction === 'asc' ? '↑' : '↓')}
              </th>
              <th onClick={() => requestSort('name')} className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider cursor-pointer hover:text-blue-500 hidden sm:table-cell">
                {language === 'tr' ? 'Şirket Adı' : 'Company Name'}
              </th>
              <th onClick={() => requestSort('market')} className="px-5 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider cursor-pointer hover:text-blue-500 hidden md:table-cell">
                {language === 'tr' ? 'Piyasa' : 'Market'}
              </th>
              <th onClick={() => requestSort('price')} className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wider cursor-pointer hover:text-blue-500">
                {t.assetTable.colPrice} {sortConfig?.key === 'price' && (sortConfig.direction === 'asc' ? '↑' : '↓')}
              </th>
              <th onClick={() => requestSort('changePercent')} className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wider cursor-pointer hover:text-blue-500">
                {t.assetTable.colChange} {sortConfig?.key === 'changePercent' && (sortConfig.direction === 'asc' ? '↑' : '↓')}
              </th>
              <th onClick={() => requestSort('rsi')} className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wider cursor-pointer hover:text-blue-500">
                {t.assetTable.colRsi} {sortConfig?.key === 'rsi' && (sortConfig.direction === 'asc' ? '↑' : '↓')}
              </th>
              <th onClick={() => requestSort('emaStatus')} className="px-5 py-3 text-center text-xs font-semibold text-gray-500 uppercase tracking-wider cursor-pointer hover:text-blue-500 hidden sm:table-cell">
                {t.assetTable.colEma}
              </th>
              <th onClick={() => requestSort('volumeRatio')} className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wider cursor-pointer hover:text-blue-500 hidden md:table-cell">
                {t.assetTable.colVolume}
              </th>
              <th className="px-5 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wider">
                {language === 'tr' ? 'Geçmiş' : 'History'}
              </th>
            </tr>
          </thead>
          <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
            {paginatedAssets.map((asset) => (
              <tr 
                key={asset.id} 
                onClick={() => onSelectAsset?.(asset)}
                className="hover:bg-blue-50/50 dark:hover:bg-blue-950/30 cursor-pointer transition-colors group"
                title={language === 'tr' ? `${asset.symbol} fiyat geçmişi ve indikatörleri görüntüleyin` : `Click to view ${asset.symbol} daily OHLCV price history & indicators`}
              >
                <td className="px-5 py-3.5 whitespace-nowrap font-bold text-gray-900 dark:text-white">
                  {asset.symbol}
                  <div className="text-[11px] text-gray-500 sm:hidden">{asset.name}</div>
                </td>
                <td className="px-5 py-3.5 whitespace-nowrap text-gray-500 dark:text-gray-300 hidden sm:table-cell">{asset.name}</td>
                <td className="px-5 py-3.5 whitespace-nowrap hidden md:table-cell">
                  <span className="text-xs font-semibold px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                    {asset.market}
                  </span>
                </td>
                <td className="px-5 py-3.5 whitespace-nowrap text-right text-gray-900 dark:text-white font-bold">
                  {asset.market === 'US' ? '$' : '₺'}{asset.price.toFixed(2)}
                </td>
                <td className={`px-5 py-3.5 whitespace-nowrap text-right font-bold ${asset.changePercent >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                  {asset.changePercent > 0 ? '+' : ''}{asset.changePercent.toFixed(2)}%
                </td>
                <td className={`px-5 py-3.5 whitespace-nowrap text-right ${getRsiBadge(asset.rsi)}`}>
                  {asset.rsi > 0 ? asset.rsi.toFixed(1) : '-'}
                </td>
                <td className="px-5 py-3.5 whitespace-nowrap text-center hidden sm:table-cell">
                  <span className={`px-2.5 py-0.5 inline-flex text-xs leading-5 font-semibold rounded-full ${getEmaBadge(asset.emaStatus)}`}>
                    {getEmaLabel(asset.emaStatus)}
                  </span>
                </td>
                <td className="px-5 py-3.5 whitespace-nowrap text-right text-gray-500 dark:text-gray-300 hidden md:table-cell">
                  {asset.volumeRatio > 0 ? `${asset.volumeRatio.toFixed(2)}x` : '-'}
                </td>
                <td className="px-5 py-3.5 whitespace-nowrap text-right">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectAsset?.(asset);
                    }}
                    className="px-2.5 py-1 text-xs font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900 rounded-lg border border-blue-200 dark:border-blue-800 transition-all inline-flex items-center gap-1 group-hover:shadow-sm cursor-pointer"
                  >
                    <span>📊</span>
                    <span>OHLCV</span>
                  </button>
                </td>
              </tr>
            ))}
            {sortedAssets.length === 0 && (
              <tr>
                <td colSpan={9} className="px-6 py-8 text-center text-gray-500 dark:text-gray-400">
                  {language === 'tr' ? `"${search}" için eşleşen varlık bulunamadı.` : `No matching assets found for "${search}".`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {sortedAssets.length > 0 && (
        <Pagination
          currentPage={currentPage}
          totalItems={sortedAssets.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={[15, 25, 50, 100]}
        />
      )}
    </div>
  );
}
