'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Star,
  Plus,
  Sparkles,
  Menu,
  TrendingUp,
  BarChart3,
  Coins,
  Activity,
  Briefcase,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import SidebarNav from './SidebarNav';
import AiTradeCoPilotModal, { type CoPilotAssetContext } from './AiTradeCoPilotModal';
import type { TabId } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { supabase, type CapitalTransfer } from '../lib/supabaseClient';
import {
  aggregateConfirmedDividendsBySymbol,
  buildDividendAdjustedSeries,
  computeHoldingTotalReturn,
  extractDividendSymbolFromNote,
  normalizeTickerKey,
  resolveAssetDividendPerShare,
  type AssetDividendRow,
} from '../lib/totalReturnMath';
import {
  SCREENER_STORAGE_KEY,
  buildStockDetailHref,
  countActiveScreenerFilters,
  parseStockSymbol,
  pickBestCandidateRow,
  scoreToLetterGrade,
  type GradeTone,
} from '../lib/stockWorkspaceHelpers';
import type { ScreenerRow } from '../hooks/useScreenerData';
import type { FinancialPeriodItem, StockFundamentals } from './AssetHistoryModal';
import {
  normalizeStatementRows,
  type FinancialStatementRow,
} from '../lib/financialTrendsHelpers';
import StockSummaryTab from './stock-detail/StockSummaryTab';
import StockFinancialsTab from './stock-detail/StockFinancialsTab';
import StockDividendsTab from './stock-detail/StockDividendsTab';
import StockSignalsPeersTab from './stock-detail/StockSignalsPeersTab';
import type { HistoricalRegimePoint } from '../app/api/market/regime-history/route';
import {
  fmtCompact,
  fmtMoney,
  type WorkspaceTab,
  type RangeKey,
  type FinPeriod,
  type OhlcBar,
  type AssetDividendFull,
  type TradeSignalRecord,
  type UserHoldingRecord,
  type ExtendedFundamentals,
} from './stock-detail/types';

const VALID_FROM_TABS: TabId[] = [
  'signals',
  'screener',
  'orb',
  'watchlist',
  'portfolio',
  'dividend',
  'forecast',
  'catalysts',
  'quant',
  'scorecard',
  'help',
  'assistant',
];

const HUB_LABELS: Record<TabId, { en: string; tr: string }> = {
  home: { en: 'Home', tr: 'Genel Bakış' },
  signals: { en: 'Trade Signals', tr: 'Al-Sat Sinyalleri' },
  screener: { en: 'Screener', tr: 'Tarayıcı' },
  orb: { en: 'Opening Direction', tr: 'Açılış Yönü' },
  watchlist: { en: 'Watchlist', tr: 'İzleme Listesi' },
  portfolio: { en: 'Portfolio', tr: 'Portföy' },
  dividend: { en: 'Dividends', tr: 'Temettü' },
  forecast: { en: 'Forecast', tr: 'Projeksiyon' },
  catalysts: { en: 'Catalysts', tr: 'Katalizörler' },
  quant: { en: 'Quant Hub', tr: 'Kantitatif Merkez' },
  scorecard: { en: 'Scorecard', tr: 'Skor Kartı' },
  help: { en: 'Help Center', tr: 'Yardım Merkezi' },
  assistant: { en: 'AI Assistant', tr: 'AI Asistan' },
};

function computeEma(values: number[], span: number): number[] {
  if (values.length === 0) return [];
  const out = new Array<number>(values.length);
  const alpha = 2 / (span + 1);
  let prev = values[0];
  out[0] = prev;
  for (let i = 1; i < values.length; i++) {
    prev = alpha * values[i] + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

function getRangeCutoff(latestDate: string, range: RangeKey): string {
  if (range === 'YTD') return `${latestDate.slice(0, 4)}-01-01`;
  const d = new Date(`${latestDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '1970-01-01';
  if (range === '1M') d.setUTCMonth(d.getUTCMonth() - 1);
  else if (range === '3M') d.setUTCMonth(d.getUTCMonth() - 3);
  else if (range === '6M') d.setUTCMonth(d.getUTCMonth() - 6);
  else d.setUTCFullYear(d.getUTCFullYear() - 1);
  return d.toISOString().slice(0, 10);
}

export default function StockDetailWorkspace({
  symbol,
  fromTab,
}: {
  symbol: string;
  fromTab?: string;
}) {
  const router = useRouter();
  const { user, isDemoMode, isAdmin } = useAuth();
  const { language } = useLanguage();
  const isTr = language === 'tr';

  const validFromTab: TabId = VALID_FROM_TABS.includes((fromTab || '').toLowerCase() as TabId)
    ? ((fromTab || '').toLowerCase() as TabId)
    : 'screener';

  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('summary');
  const [chartMode, setChartMode] = useState<'total' | 'price'>('total');
  const [chartRange, setChartRange] = useState<RangeKey>('1Y');
  const [finPeriod, setFinPeriod] = useState<FinPeriod>('quarterly');
  const [savedFilterCount, setSavedFilterCount] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [screenerRow, setScreenerRow] = useState<ScreenerRow | null>(null);
  const [assetMeta, setAssetMeta] = useState<{
    id: string;
    symbol: string;
    name: string;
    market: string;
    asset_class: string;
    currency: string;
    sector: string | null;
  } | null>(null);
  const [bars, setBars] = useState<OhlcBar[]>([]);
  const [dividends, setDividends] = useState<AssetDividendFull[]>([]);
  const [signals, setSignals] = useState<TradeSignalRecord[]>([]);
  const [marketRegimeByDate, setMarketRegimeByDate] = useState<Record<string, HistoricalRegimePoint>>({});
  const [peers, setPeers] = useState<ScreenerRow[]>([]);
  const [fundamentals, setFundamentals] = useState<ExtendedFundamentals | null>(null);
  const [loadingFundamentals, setLoadingFundamentals] = useState(true);
  const [statementHistory, setStatementHistory] = useState<FinancialStatementRow[]>([]);

  const [holding, setHolding] = useState<UserHoldingRecord | null>(null);
  const [dividendTransfers, setDividendTransfers] = useState<CapitalTransfer[]>([]);
  const [usdTryRate, setUsdTryRate] = useState<number>(38.5);
  const [isWatchlisted, setIsWatchlisted] = useState(false);
  const [isCoPilotOpen, setIsCoPilotOpen] = useState(false);
  const [showFullBio, setShowFullBio] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const cleanSym = useMemo(() => normalizeTickerKey(symbol), [symbol]);
  const isSym = `${cleanSym}.IS`;

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2400);
  };

  // Read active screener filter count for the Back breadcrumb badge
  useEffect(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.sessionStorage.getItem(SCREENER_STORAGE_KEY) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        setSavedFilterCount(countActiveScreenerFilters(parsed));
      }
    } catch {
      setSavedFilterCount(0);
    }
  }, []);

  // Load main stock data, price bars, dividends, signals, peers, and user position
  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      setLoadingFundamentals(true);
      setFundamentals(null);
      setBars([]);
      setDividends([]);
      setSignals([]);
      setPeers([]);
      setStatementHistory([]);
      setHolding(null);
      setDividendTransfers([]);
      setIsWatchlisted(false);

      const parsedSym = parseStockSymbol(symbol);
      if (!parsedSym.ok) {
        const displayBad = symbol.trim().toUpperCase() || symbol;
        setScreenerRow(null);
        setAssetMeta(null);
        setLoadingFundamentals(false);
        setError(isTr ? `${displayBad} veritabanında bulunamadı.` : `${displayBad} was not found in your database.`);
        setLoading(false);
        return;
      }
      const { rawSymbol: upperRaw, candidates: candidateSymbols } = parsedSym;

      try {
        // 1. Look up asset in v_asset_screener (falls back to assets table)
        const { data: scrData } = await supabase
          .from('v_asset_screener')
          .select('*')
          .in('symbol', candidateSymbols);

        const matchedScr = pickBestCandidateRow(scrData as ScreenerRow[] | null, candidateSymbols);
        let meta: {
          id: string;
          symbol: string;
          name: string;
          market: string;
          asset_class: string;
          currency: string;
          sector: string | null;
        } | null = null;

        if (matchedScr) {
          meta = {
            id: String(matchedScr.asset_id),
            symbol: String(matchedScr.symbol),
            name: String(matchedScr.name || matchedScr.symbol),
            market: String(matchedScr.market || (matchedScr.symbol.endsWith('.IS') ? 'BIST' : 'US')),
            asset_class: String(matchedScr.asset_class || 'stock'),
            currency: String(matchedScr.currency || (matchedScr.symbol.endsWith('.IS') ? 'TRY' : 'USD')),
            sector: matchedScr.sector || null,
          };
        } else {
          const { data: assetData } = await supabase
            .from('assets')
            .select('id, symbol, name, market, asset_class, currency, sector')
            .in('symbol', candidateSymbols);
          const a = pickBestCandidateRow(
            assetData as Array<{
              id: string;
              symbol: string;
              name: string | null;
              market: string | null;
              asset_class: string | null;
              currency: string | null;
              sector: string | null;
            }> | null,
            candidateSymbols
          );
          if (a) {
            meta = {
              id: String(a.id),
              symbol: String(a.symbol),
              name: String(a.name || a.symbol),
              market: String(a.market || (String(a.symbol).endsWith('.IS') ? 'BIST' : 'US')),
              asset_class: String(a.asset_class || 'stock'),
              currency: String(a.currency || (String(a.symbol).endsWith('.IS') ? 'TRY' : 'USD')),
              sector: a.sector || null,
            };
          }
        }

        if (cancelled) return;
        setScreenerRow(matchedScr);
        setAssetMeta(meta);

        if (!meta) {
          setLoadingFundamentals(false);
          setError(isTr ? `${upperRaw} veritabanında bulunamadı.` : `${upperRaw} was not found in your database.`);
          setLoading(false);
          return;
        }

        const resolvedCleanSym = normalizeTickerKey(meta.symbol);

        // 2. Kick off fundamentals API fetch using the winning row's canonical symbol (preserves .IS)
        fetch(`/api/assets/${encodeURIComponent(meta.symbol)}/fundamentals`)
          .then((r) => r.json())
          .then((json) => {
            if (!cancelled && json?.success && json?.data) {
              setFundamentals(json.data);
            }
          })
          .catch(() => {})
          .finally(() => {
            if (!cancelled) setLoadingFundamentals(false);
          });

        // 3. Fetch bars, dividends, signals, peers, FX rate, and multi-year statements in parallel
        const [priceRes, divRes, sigRes, peersRes, fxRes, stmtRes, regimeRes] = await Promise.all([
          supabase
            .from('price_history')
            .select('date, open, high, low, close, volume')
            .eq('asset_id', meta.id)
            .order('date', { ascending: false })
            .limit(1000),
          supabase
            .from('asset_dividends')
            .select('ex_date, payment_date, amount, gross_amount, net_amount, currency, yield_pct, payout_ratio, frequency, review_status')
            .eq('asset_id', meta.id)
            .order('ex_date', { ascending: false })
            .limit(40),
          supabase
            .from('trade_signals')
            .select('*')
            .eq('asset_id', meta.id)
            .order('signal_date', { ascending: false })
            .limit(6),
          meta.sector
            ? supabase
                .from('v_asset_screener')
                .select('*')
                .eq('market', meta.market)
                .eq('sector', meta.sector)
                .neq('asset_id', meta.id)
                .order('composite_score', { ascending: false })
                .limit(5)
            : Promise.resolve({ data: [] }),
          supabase
            .from('fx_rates')
            .select('rate')
            .eq('pair', 'USD/TRY')
            .order('date', { ascending: false })
            .limit(1),
          supabase
            .from('financial_statements')
            .select('period_type, period_end, fiscal_period, source, accounting_basis, currency, is_cumulative, derived, first_filed_at, filed_at, revenue, operating_income, ebitda, net_income, eps, operating_cash_flow, capex, free_cash_flow, total_cash, total_debt, stockholders_equity, shares_outstanding, operating_margin_pct, roe_pct, debt_to_equity')
            .eq('asset_id', meta.id)
            .order('period_end', { ascending: true }),
          fetch(`/api/market/regime-history?market=${encodeURIComponent(meta.market)}`)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        ]);

        if (cancelled) return;

        const mappedBars: OhlcBar[] = (priceRes.data || [])
          .map((p: Record<string, unknown>) => {
            const c = Number(p.close);
            return {
              date: String(p.date).slice(0, 10),
              open: p.open != null ? Number(p.open) : c,
              high: p.high != null ? Number(p.high) : c,
              low: p.low != null ? Number(p.low) : c,
              close: c,
              volume: p.volume != null ? Number(p.volume) : 0,
            };
          })
          .filter((b) => Number.isFinite(b.close) && b.close > 0)
          .reverse();

        setBars(mappedBars);
        setDividends((divRes.data || []) as AssetDividendFull[]);
        setSignals((sigRes.data || []) as TradeSignalRecord[]);
        setMarketRegimeByDate(
          (regimeRes?.regimes && typeof regimeRes.regimes === 'object'
            ? regimeRes.regimes
            : {}) as Record<string, HistoricalRegimePoint>
        );
        setPeers((peersRes.data || []) as ScreenerRow[]);
        setStatementHistory(normalizeStatementRows((stmtRes.data || []) as unknown[]));
        if (fxRes.data && fxRes.data.length > 0 && Number(fxRes.data[0].rate) > 0) {
          setUsdTryRate(Number(fxRes.data[0].rate));
        }

        // 4. Local watchlist check
        try {
          const rawWl = localStorage.getItem('market_pulse_watchlist_tickers');
          if (rawWl) {
            const arr = JSON.parse(rawWl);
            if (Array.isArray(arr) && arr.includes(resolvedCleanSym)) setIsWatchlisted(true);
          }
        } catch {}

        // 5. Authenticated user position, confirmed dividends, and DB watchlist status
        if (user && !isDemoMode) {
          const [posRes, txRes, wlRes] = await Promise.all([
            supabase
              .from('portfolio_positions')
              .select('id, quantity, avg_entry_price, bucket, asset_id, is_open')
              .eq('user_id', user.id)
              .eq('is_open', true)
              .gt('quantity', 0),
            supabase
              .from('portfolio_transfers')
              .select('id, transfer_type, amount, currency, transfer_date, fx_rate, notes')
              .eq('user_id', user.id)
              .eq('transfer_type', 'DIVIDEND'),
            supabase
              .from('watchlist_items')
              .select('id')
              .eq('asset_id', meta.id)
              .limit(1),
          ]);

          if (cancelled) return;

          const matchedPos = (posRes.data || []).find(
            (p: Record<string, unknown>) => p.asset_id === meta!.id
          );
          if (matchedPos) {
            setHolding({
              id: String(matchedPos.id),
              shares: Number(matchedPos.quantity) || 0,
              entryPrice: Number(matchedPos.avg_entry_price) || 0,
              currency: meta.currency,
              bucket: matchedPos.bucket ? String(matchedPos.bucket) : null,
              isDividend: String(matchedPos.bucket || '').toLowerCase() === 'dividend',
            });
          } else {
            setHolding(null);
          }

          setDividendTransfers(
            (txRes.data || []).map((t: Record<string, unknown>) => ({
              id: String(t.id),
              transferType: 'DIVIDEND' as const,
              amount: Number(t.amount) || 0,
              currency: String(t.currency || 'TRY'),
              transferDate: String(t.transfer_date || ''),
              fxRate: t.fx_rate != null ? Number(t.fx_rate) : null,
              notes: t.notes ? String(t.notes) : undefined,
            }))
          );

          if (wlRes.data && wlRes.data.length > 0) {
            setIsWatchlisted(true);
          }
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load stock details');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [symbol, cleanSym, isSym, user?.id, isDemoMode, isTr]);

  // Derived price stats
  const latestBar = bars.length > 0 ? bars[bars.length - 1] : null;
  const prevBar = bars.length > 1 ? bars[bars.length - 2] : null;
  const latestPrice = latestBar?.close ?? screenerRow?.latest_price ?? fundamentals?.analysts?.currentPrice ?? 0;
  const dayChangeAbs = latestBar && prevBar ? latestBar.close - prevBar.close : null;
  const dayChangePct = latestBar && prevBar && prevBar.close > 0 ? ((latestBar.close - prevBar.close) / prevBar.close) * 100 : null;
  const currency = assetMeta?.currency || (assetMeta?.market === 'BIST' ? 'TRY' : 'USD');
  const currPrefix = currency === 'TRY' ? '₺' : currency === 'EUR' ? '€' : '$';
  const displaySymbol = assetMeta?.symbol || symbol.toUpperCase();
  const displayName = assetMeta?.name || displaySymbol;
  const displayMarket = assetMeta?.market || (displaySymbol.endsWith('.IS') ? 'BIST' : 'US');
  const isEtf = assetMeta?.asset_class === 'etf';

  // Full 1Y Total Return pill for header
  const oneYearSeries = useMemo(() => {
    if (bars.length < 2) return [];
    const cutoff = getRangeCutoff(bars[bars.length - 1].date, '1Y');
    const slice = bars.filter((b) => b.date >= cutoff);
    return buildDividendAdjustedSeries(slice, dividends);
  }, [bars, dividends]);

  const header1Y = oneYearSeries.length >= 2 ? oneYearSeries[oneYearSeries.length - 1] : null;

  // Interactive chart series for selected range
  const chartSeries = useMemo(() => {
    if (bars.length < 2) return [];
    const cutoff = getRangeCutoff(bars[bars.length - 1].date, chartRange);
    const slice = bars.filter((b) => b.date >= cutoff);
    return buildDividendAdjustedSeries(slice, dividends);
  }, [bars, dividends, chartRange]);

  // User confirmed dividends & per-holding Total Return (keyed to winning row's symbol)
  const activeCleanSym = useMemo(() => normalizeTickerKey(assetMeta?.symbol || symbol), [assetMeta?.symbol, symbol]);
  const confirmedDivSummary = useMemo(
    () => aggregateConfirmedDividendsBySymbol(dividendTransfers, usdTryRate),
    [dividendTransfers, usdTryRate]
  );
  const tickerConfirmedDiv = confirmedDivSummary.bySymbol[activeCleanSym] || null;
  const tickerDivTransfers = useMemo(
    () =>
      dividendTransfers
        .filter((t) => extractDividendSymbolFromNote(t.notes) === activeCleanSym)
        .sort((a, b) => b.transferDate.localeCompare(a.transferDate)),
    [dividendTransfers, activeCleanSym]
  );

  const holdingTR = useMemo(() => {
    if (!holding) return null;
    return computeHoldingTotalReturn({
      shares: holding.shares,
      entryPrice: holding.entryPrice,
      currentPrice: latestPrice > 0 ? latestPrice : holding.entryPrice,
      currency: holding.currency,
      confirmedDividends: tickerConfirmedDiv,
    });
  }, [holding, latestPrice, tickerConfirmedDiv]);

  // Live technical indicators (computed from bars as fallback / Variant D status)
  const techSnapshot = useMemo(() => {
    if (bars.length < 25) return null;
    const closes = bars.map((b) => b.close);
    const highs = bars.map((b) => b.high);
    const lows = bars.map((b) => b.low);
    const eHi = computeEma(highs, 20);
    const eLo = computeEma(lows, 20);
    const e200 = bars.length >= 200 ? computeEma(closes, 200) : null;
    const n = bars.length - 1;
    const lastClose = closes[n];
    const lastE200 = e200 ? e200[n] : screenerRow?.ema_200 ?? null;

    let channelState: 'BREAKOUT' | 'HOLDING' | 'BELOW' = 'HOLDING';
    if (lastClose > eHi[n]) channelState = 'BREAKOUT';
    else if (lastClose < eLo[n]) channelState = 'BELOW';

    return {
      ema20Hi: eHi[n],
      ema20Lo: eLo[n],
      ema200: lastE200,
      aboveEma200: lastE200 !== null ? lastClose > lastE200 : null,
      channelState,
    };
  }, [bars, screenerRow?.ema_200]);

  const handleToggleWatchlist = async () => {
    const next = !isWatchlisted;
    setIsWatchlisted(next);

    // Sync localStorage
    try {
      const raw = localStorage.getItem('market_pulse_watchlist_tickers');
      const list: string[] = raw ? JSON.parse(raw) : [];
      const set = new Set(Array.isArray(list) ? list : []);
      if (next) set.add(activeCleanSym);
      else set.delete(activeCleanSym);
      localStorage.setItem('market_pulse_watchlist_tickers', JSON.stringify(Array.from(set)));
    } catch {}

    // Sync Supabase if signed in and asset_id known
    if (user && !isDemoMode && assetMeta?.id) {
      if (next) {
        const { error: insErr } = await supabase.from('watchlist_items').insert({ asset_id: assetMeta.id });
        if (insErr && !String(insErr.message).toLowerCase().includes('duplicate')) {
          setIsWatchlisted(false);
          showToast(insErr.message);
          return;
        }
      } else {
        await supabase.from('watchlist_items').delete().eq('asset_id', assetMeta.id);
      }
    }

    showToast(
      next
        ? isTr ? `${displaySymbol} izleme listesine eklendi` : `Added ${displaySymbol} to Watchlist`
        : isTr ? `${displaySymbol} izleme listesinden çıkarıldı` : `Removed ${displaySymbol} from Watchlist`
    );
  };

  const handleAddTrade = () => {
    const params = new URLSearchParams({
      tab: 'portfolio',
      addSymbol: displaySymbol,
      addName: displayName,
      addMarket: displayMarket === 'BIST' ? 'BIST' : 'US',
    });
    if (latestPrice > 0) params.set('addPrice', String(latestPrice.toFixed(2)));
    router.push(`/?${params.toString()}`);
  };

  const coPilotContext: CoPilotAssetContext | null = assetMeta
    ? {
        symbol: displaySymbol,
        name: displayName,
        market: displayMarket,
        currentPrice: latestPrice,
        entryPrice: holding?.entryPrice,
        shares: holding?.shares,
        currency,
        isDividend: holding?.isDividend || (screenerRow?.dividend_yield_pct ?? 0) > 2.5,
      }
    : null;

  const sourceLabel = (() => {
    const src = fundamentals?.financialsSource;
    if (src === 'sec_edgar') return 'SEC EDGAR (10-K / 10-Q)';
    if (src === 'isyatirim') return 'İş Yatırım MaliTablo (TRY)';
    if (displayMarket === 'BIST') return isTr ? 'Piyasa Verisi (BIST)' : 'Market Feed (BIST)';
    return isTr ? 'Piyasa Verisi (US)' : 'Market Feed (US)';
  })();

  // SVG chart builder
  const renderChart = () => {
    if (chartSeries.length < 2) {
      return (
        <div className="h-[220px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
          {isTr ? 'Bu aralık için yeterli fiyat geçmişi yok.' : 'Insufficient price history for this range.'}
        </div>
      );
    }

    const W = 760;
    const H = 230;
    const padL = 52;
    const padR = 18;
    const padT = 16;
    const padB = 28;
    const activeVals = chartSeries.map((p) => (chartMode === 'total' ? p.totalReturnPct : p.pricePct));
    const priceVals = chartSeries.map((p) => p.pricePct);
    const all = [...activeVals, ...(chartMode === 'total' ? priceVals : []), 0];
    const minRaw = Math.min(...all);
    const maxRaw = Math.max(...all);
    const pad = Math.max(1.5, (maxRaw - minRaw) * 0.1);
    const minV = minRaw - pad;
    const maxV = maxRaw + pad;

    const xOf = (i: number) => padL + (i / Math.max(1, chartSeries.length - 1)) * (W - padL - padR);
    const yOf = (v: number) => padT + ((maxV - v) / Math.max(0.01, maxV - minV)) * (H - padT - padB);
    const toPath = (arr: number[]) =>
      arr.map((v, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');

    const activePath = toPath(activeVals);
    const basePath = toPath(priceVals);
    const y0 = yOf(0);
    const areaPath = `${activePath} L${xOf(activeVals.length - 1).toFixed(1)},${y0.toFixed(1)} L${xOf(0).toFixed(1)},${y0.toFixed(1)} Z`;

    const ticks = [maxV - pad * 0.4, (maxV + minV) / 2, minV + pad * 0.4];
    const xIndices = Array.from(
      new Set([0, Math.floor(chartSeries.length * 0.25), Math.floor(chartSeries.length * 0.5), Math.floor(chartSeries.length * 0.75), chartSeries.length - 1])
    );

    const primaryColor = activeVals[activeVals.length - 1] >= 0 ? '#10b981' : '#f43f5e';

    return (
      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto min-w-[360px]" role="img" aria-label="Performance chart">
          {ticks.map((t, i) => {
            const y = yOf(t);
            return (
              <g key={i}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="currentColor" strokeOpacity="0.1" />
                <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#94a3b8" className="font-mono">
                  {t >= 0 ? '+' : ''}
                  {t.toFixed(1)}%
                </text>
              </g>
            );
          })}
          <line x1={padL} y1={y0} x2={W - padR} y2={y0} stroke="#64748b" strokeDasharray="4 4" strokeOpacity="0.6" />
          <path d={areaPath} fill={primaryColor} fillOpacity="0.12" />
          {chartMode === 'total' && (
            <path d={basePath} fill="none" stroke="#6366f1" strokeWidth="1.6" strokeDasharray="5 4" strokeOpacity="0.85" />
          )}
          <path d={activePath} fill="none" stroke={primaryColor} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
          {xIndices.map((idx) => (
            <text
              key={idx}
              x={xOf(idx)}
              y={H - 6}
              textAnchor={idx === 0 ? 'start' : idx === chartSeries.length - 1 ? 'end' : 'middle'}
              fontSize="11"
              fill="#94a3b8"
            >
              {chartSeries[idx].date.slice(2)}
            </text>
          ))}
        </svg>
      </div>
    );
  };

  // Multi-period financials table builder
  const renderFinancialsTable = (rows: FinancialPeriodItem[], isQuarterly: boolean) => {
    if (!rows || rows.length === 0) {
      return (
        <div className="p-8 text-center text-xs text-slate-500">
          {loadingFundamentals
            ? isTr
              ? 'Mali tablolar yükleniyor...'
              : 'Loading financial statements...'
            : isTr
              ? 'Bu varlık için mali tablo bulunamadı.'
              : 'No financial statement history available for this asset.'}
        </div>
      );
    }

    const hasDerived = isQuarterly && rows.some((p) => p.derived);
    const hasCumulative = isQuarterly && rows.some((p) => p.cumulative);

    const renderMetricRow = (
      label: string,
      valGetter: (p: FinancialPeriodItem) => number | null | undefined,
      growthGetter: (p: FinancialPeriodItem) => number | null | undefined,
      isEps = false
    ) => (
      <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
        <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">{label}</td>
        {rows.map((p, idx) => {
          const val = valGetter(p);
          const growth = growthGetter(p);
          return (
            <td key={idx} className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
              <div className="font-bold text-slate-900 dark:text-white">
                {val === null || val === undefined
                  ? '—'
                  : isEps
                    ? `${currPrefix}${Number(val).toFixed(2)}`
                    : fmtCompact(val, currPrefix, '', 2)}
              </div>
              {growth !== null && growth !== undefined ? (
                <div className={`text-[11px] font-semibold ${growth >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                  {growth >= 0 ? '+' : ''}
                  {growth.toFixed(1)}%
                </div>
              ) : (
                <div className="text-[11px] text-slate-400">—</div>
              )}
            </td>
          );
        })}
      </tr>
    );

    return (
      <>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#1E293B]">
              <tr>
                <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">{isTr ? 'Metrik' : 'Metric'}</th>
                {rows.map((p, idx) => {
                  const isDerived = Boolean(p.derived);
                  const isCumulative = Boolean(p.cumulative);
                  return (
                    <th
                      key={idx}
                      className="px-4 py-3 text-right font-semibold whitespace-nowrap"
                      title={
                        isCumulative
                          ? isTr
                            ? 'Kümülatif (TMS 29 enflasyon muhasebesi)'
                            : 'Cumulative YTD (TMS 29 inflation accounting)'
                          : isDerived
                            ? isTr
                              ? 'Türetilmiş Ç4 (Yıllık 10-K − İlk 9 Ay 10-Q; EPS hariç tutulur)'
                              : 'Derived Q4 (Full Year 10-K minus 9M 10-Q; EPS omitted)'
                            : undefined
                      }
                    >
                      <span>
                        {p.period}
                        {isDerived && <span className="ml-0.5 text-amber-500">*</span>}
                      </span>
                      {isCumulative && (
                        <span className="block text-[10px] font-semibold text-sky-500 normal-case">
                          {isTr ? 'Kümülatif' : 'Cumulative YTD'}
                        </span>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B]">
              {renderMetricRow(isTr ? 'Satış Gelirleri' : 'Sales (Revenue)', (p) => p.sales, (p) => p.salesGrowth)}
              {renderMetricRow(isTr ? 'FAVÖK (EBITDA)' : 'EBITDA', (p) => p.ebitda, (p) => p.ebitdaGrowth)}
              {renderMetricRow(isTr ? 'Net Kâr' : 'Net Income', (p) => p.netIncome, (p) => p.netIncomeGrowth)}
              {renderMetricRow(isTr ? 'Hisse Başı Kâr (EPS)' : 'Diluted EPS', (p) => p.eps, (p) => p.epsGrowth, true)}
            </tbody>
          </table>
        </div>
        {(hasDerived || hasCumulative) && (
          <div className="px-4 py-2.5 border-t border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0A0F1A]/70 space-y-1 text-[11px]">
            {hasDerived && (
              <p className="text-amber-600 dark:text-amber-400">
                {isTr
                  ? '* Ç4, yıllık 10-K raporundan ilk 9 aylık (10-Q) toplamın çıkarılmasıyla türetilmiştir; EPS boş bırakılır.'
                  : '* Q4 is derived from FY (10-K) minus 9M (10-Q); EPS is omitted.'}
              </p>
            )}
            {hasCumulative && (
              <p className="text-sky-600 dark:text-sky-400">
                {isTr
                  ? 'Kümülatif (TMS 29): Her dönem kendi dönem sonu satın alma gücüyle raporlanmıştır; dönemler arası çıkarma veya çeyreklik büyüme hesaplanmaz.'
                  : 'Cumulative YTD (TMS 29): Each period is reported in its own period-end purchasing power; no cross-period subtraction or QoQ growth is computed.'}
              </p>
            )}
          </div>
        )}
      </>
    );
  };

  const chartLast = chartSeries.length >= 2 ? chartSeries[chartSeries.length - 1] : null;
  const chartActivePct = chartLast ? (chartMode === 'total' ? chartLast.totalReturnPct : chartLast.pricePct) : null;
  const chartSpreadPct = chartLast ? chartLast.totalReturnPct - chartLast.pricePct : null;

  const keyStats = isEtf
    ? [
        { label: isTr ? 'Yönetim Ücreti' : 'Expense Ratio', value: screenerRow?.expense_ratio_pct != null ? `${screenerRow.expense_ratio_pct.toFixed(2)}%` : '—' },
        { label: 'AUM', value: fmtCompact(screenerRow?.aum, currPrefix) },
        { label: isTr ? 'Temettü Verimi' : 'Div Yield', value: screenerRow?.dividend_yield_pct != null ? `${screenerRow.dividend_yield_pct.toFixed(2)}%` : '—' },
        { label: '52W High Dist', value: screenerRow?.high_52w_dist_pct != null ? `${screenerRow.high_52w_dist_pct.toFixed(1)}%` : '—' },
        { label: 'RSI (14)', value: screenerRow?.rsi_14 != null ? screenerRow.rsi_14.toFixed(1) : '—' },
        { label: 'ATR %', value: screenerRow?.atr_pct != null ? `${screenerRow.atr_pct.toFixed(2)}%` : '—' },
        { label: 'EMA-200', value: techSnapshot?.ema200 != null ? fmtMoney(techSnapshot.ema200, currency) : '—' },
        { label: '52W Range', value: screenerRow?.low_52w && screenerRow?.high_52w ? `${fmtMoney(screenerRow.low_52w, currency)} – ${fmtMoney(screenerRow.high_52w, currency)}` : '—' },
      ]
    : [
        { label: isTr ? 'Piyasa Değeri' : 'Market Cap', value: fmtCompact(fundamentals?.capitalStructure?.marketCap ?? screenerRow?.market_cap, currPrefix) },
        { label: isTr ? 'F/K (Trailing)' : 'Trailing P/E', value: screenerRow?.pe_ratio && screenerRow.pe_ratio > 0 ? `${screenerRow.pe_ratio.toFixed(1)}x` : fundamentals?.keyData?.trailingPE ? `${fundamentals.keyData.trailingPE.toFixed(1)}x` : '—' },
        { label: isTr ? 'PD/DD' : 'Price / Book', value: fundamentals?.capitalStructure?.priceToBook ? `${fundamentals.capitalStructure.priceToBook.toFixed(2)}x` : '—' },
        { label: isTr ? 'Faaliyet Marjı' : 'Operating Margin', value: screenerRow?.operating_margin_pct != null ? `${screenerRow.operating_margin_pct.toFixed(1)}%` : '—' },
        { label: 'ROE', value: screenerRow?.roe_pct != null ? `${screenerRow.roe_pct.toFixed(1)}%` : '—' },
        { label: isTr ? 'Borç / Özkaynak' : 'Debt / Equity', value: screenerRow?.debt_to_equity_ratio != null ? `${screenerRow.debt_to_equity_ratio.toFixed(2)}x` : '—' },
        { label: isTr ? 'Temettü Verimi' : 'Div Yield', value: screenerRow?.dividend_yield_pct != null ? `${screenerRow.dividend_yield_pct.toFixed(2)}%` : '—' },
        { label: '52W Range', value: screenerRow?.low_52w && screenerRow?.high_52w ? `${fmtMoney(screenerRow.low_52w, currency)} – ${fmtMoney(screenerRow.high_52w, currency)}` : '—' },
      ];

  const factorRows = [
    { label: isTr ? 'Genel Skor' : 'Composite', score: screenerRow?.composite_score ?? null },
    { label: isTr ? 'Değerleme' : 'Value', score: screenerRow?.value_score ?? null },
    { label: isTr ? 'Büyüme' : 'Growth', score: screenerRow?.growth_score ?? null },
    { label: isTr ? 'Teknik Güç' : 'Strength / Momentum', score: screenerRow?.strength_score ?? null },
  ];

  const latestDivRow = dividends.find((d) => resolveAssetDividendPerShare(d) > 0) || null;
  const latestDivPerShare = latestDivRow ? resolveAssetDividendPerShare(latestDivRow) : null;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0A0F1A] text-slate-900 dark:text-slate-100 flex">
      {/* Persistent Left Sidebar (Koyfin pattern) */}
      <SidebarNav
        activeTab={validFromTab}
        onTabChange={(tab) => router.push(`/?tab=${tab}`)}
        usdTryRate={usdTryRate}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        isAdmin={isAdmin}
      />

      {/* Full-Page Stock Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky Ticker Identity Header (Seeking Alpha pattern) */}
        <header className="sticky top-0 z-20 bg-white/95 dark:bg-[#0F1624]/95 backdrop-blur border-b border-slate-200 dark:border-[#1E293B] px-4 sm:px-6 pt-3 pb-0">
          {/* Breadcrumb + Source Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(true)}
                className="lg:hidden p-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] text-slate-500 hover:text-slate-900 dark:hover:text-white"
                aria-label="Open navigation"
              >
                <Menu className="w-4 h-4" />
              </button>
              <Link
                href={`/?tab=${validFromTab}`}
                className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>
                  {isTr ? `${HUB_LABELS[validFromTab].tr}'e Dön` : `Back to ${HUB_LABELS[validFromTab].en}`}
                </span>
                {validFromTab === 'screener' && savedFilterCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 text-[11px] font-semibold">
                    {savedFilterCount} {isTr ? 'filtre aktif' : 'filters active'}
                  </span>
                )}
              </Link>
            </div>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{sourceLabel}</span>
          </div>

          {/* Identity + Price + Actions Row */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {displaySymbol}
                </h1>
                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                  {displayMarket} · {(assetMeta?.asset_class || 'stock').toUpperCase()}
                </span>
                {assetMeta?.sector && (
                  <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-[#1E293B]">
                    {assetMeta.sector}
                  </span>
                )}
                {header1Y && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
                    1Y {isTr ? 'Fiyat' : 'Price'}:{' '}
                    <span className={header1Y.pricePct >= 0 ? 'text-emerald-500' : 'text-rose-500'}>
                      {header1Y.pricePct >= 0 ? '+' : ''}
                      {header1Y.pricePct.toFixed(1)}%
                    </span>{' '}
                    · Total:{' '}
                    <span className={header1Y.totalReturnPct >= 0 ? 'text-emerald-500' : 'text-rose-500'}>
                      {header1Y.totalReturnPct >= 0 ? '+' : ''}
                      {header1Y.totalReturnPct.toFixed(1)}%
                    </span>
                  </span>
                )}
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5 truncate">{displayName}</p>
            </div>

            <div className="flex flex-wrap items-center gap-3 sm:gap-4">
              <div className="text-left lg:text-right font-mono tabular-nums">
                <div className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                  {latestPrice > 0 ? fmtMoney(latestPrice, currency) : '—'}
                </div>
                {dayChangePct !== null && (
                  <div className={`text-xs font-semibold ${dayChangePct >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                    {dayChangeAbs !== null && (dayChangeAbs >= 0 ? '+' : '')}
                    {dayChangeAbs !== null ? fmtMoney(dayChangeAbs, currency) : ''} ({dayChangePct >= 0 ? '+' : ''}
                    {dayChangePct.toFixed(2)}%)
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={handleToggleWatchlist}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold cursor-pointer transition-colors ${
                    isWatchlisted
                      ? 'bg-amber-500/15 text-amber-500 border-amber-500/30'
                      : 'bg-white dark:bg-[#0A0F1A] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#1E293B] hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Star className={`w-3.5 h-3.5 ${isWatchlisted ? 'fill-amber-400' : ''}`} />
                  <span>{isWatchlisted ? (isTr ? 'Takipte' : 'Watching') : (isTr ? 'Takip Et' : 'Watchlist')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleAddTrade}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{holding ? (isTr ? 'Al / Sat' : 'Trade') : (isTr ? 'Portföye Ekle' : 'Add Position')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsCoPilotOpen(true)}
                  disabled={!coPilotContext}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30 font-semibold cursor-pointer disabled:opacity-40"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>AI Co-Pilot</span>
                </button>
              </div>
            </div>
          </div>

          {/* Horizontal Sub-Navigation Tabs */}
          <nav className="flex items-center gap-1 overflow-x-auto whitespace-nowrap -mb-px text-xs sm:text-sm font-medium">
            {[
              { id: 'summary' as WorkspaceTab, labelEn: 'Summary', labelTr: 'Özet', icon: TrendingUp },
              { id: 'financials' as WorkspaceTab, labelEn: 'Financials', labelTr: 'Mali Tablolar', icon: BarChart3 },
              { id: 'dividends' as WorkspaceTab, labelEn: 'Dividends', labelTr: 'Temettü', icon: Coins },
              { id: 'technicals' as WorkspaceTab, labelEn: 'Signals & Technicals', labelTr: 'Sinyaller & Teknik', icon: Activity },
            ].map((t) => {
              const Icon = t.icon;
              const isActive = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 border-b-2 transition-colors cursor-pointer ${
                    isActive
                      ? 'border-blue-500 text-slate-900 dark:text-white font-semibold'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{isTr ? t.labelTr : t.labelEn}</span>
                </button>
              );
            })}
          </nav>
        </header>

        {/* Main Scrollable Content */}
        <main className="p-4 sm:p-6 max-w-[1440px] w-full space-y-5">
          {error && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-300 text-sm flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              <div className="xl:col-span-8 h-80 rounded-2xl bg-slate-200/70 dark:bg-slate-800/40 animate-pulse" />
              <div className="xl:col-span-4 h-80 rounded-2xl bg-slate-200/70 dark:bg-slate-800/40 animate-pulse" />
            </div>
          ) : (
            <>
              {/* TAB 1: SUMMARY */}
              {activeTab === 'summary' && (
                <StockSummaryTab
                  isTr={isTr}
                  chartMode={chartMode}
                  setChartMode={setChartMode}
                  chartRange={chartRange}
                  setChartRange={setChartRange}
                  chartActivePct={chartActivePct}
                  chartSpreadPct={chartSpreadPct}
                  renderChart={renderChart}
                  keyStats={keyStats}
                  fundamentals={fundamentals}
                  showFullBio={showFullBio}
                  setShowFullBio={setShowFullBio}
                  holding={holding}
                  holdingTR={holdingTR}
                  tickerConfirmedDiv={tickerConfirmedDiv}
                  handleAddTrade={handleAddTrade}
                  screenerRow={screenerRow}
                  factorRows={factorRows}
                />
              )}

              {/* TAB 2: FINANCIALS */}
              {activeTab === 'financials' && (
                <StockFinancialsTab
                  isTr={isTr}
                  language={language}
                  statementHistory={statementHistory}
                  finPeriod={finPeriod}
                  setFinPeriod={setFinPeriod}
                  bars={bars}
                  fundamentals={fundamentals}
                  market={assetMeta?.market || 'US'}
                  sourceLabel={sourceLabel}
                  currPrefix={currPrefix}
                  currency={currency}
                  renderFinancialsTable={renderFinancialsTable}
                />
              )}

              {/* TAB 3: DIVIDENDS */}
              {activeTab === 'dividends' && (
                <StockDividendsTab
                  isTr={isTr}
                  language={language}
                  currency={currency}
                  market={assetMeta?.market || 'US'}
                  bars={bars}
                  screenerRow={screenerRow}
                  holding={holding}
                  holdingTR={holdingTR}
                  latestDivPerShare={latestDivPerShare}
                  latestDivRow={latestDivRow}
                  tickerConfirmedDiv={tickerConfirmedDiv}
                  tickerDivTransfers={tickerDivTransfers}
                  dividends={dividends}
                />
              )}

              {/* TAB 4: SIGNALS & TECHNICALS */}
              {activeTab === 'technicals' && (
                <StockSignalsPeersTab
                  symbol={assetMeta?.symbol || ''}
                  isTr={isTr}
                  currency={currency}
                  techSnapshot={techSnapshot}
                  screenerRow={screenerRow}
                  signals={signals}
                  marketRegimeByDate={marketRegimeByDate}
                  peers={peers}
                  sector={assetMeta?.sector}
                  validFromTab={validFromTab}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* AI Co-Pilot Modal */}
      {isCoPilotOpen && coPilotContext && (
        <AiTradeCoPilotModal
          isOpen={isCoPilotOpen}
          onClose={() => setIsCoPilotOpen(false)}
          asset={coPilotContext}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white border border-slate-700 shadow-xl text-xs font-semibold">
          {toast}
        </div>
      )}
    </div>
  );
}
