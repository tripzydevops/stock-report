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
import FinancialTrendCharts from './FinancialTrendCharts';
import ValuationBandsCard from './ValuationBandsCard';
import {
  normalizeStatementRows,
  type FinancialStatementRow,
} from '../lib/financialTrendsHelpers';

type WorkspaceTab = 'summary' | 'financials' | 'dividends' | 'technicals';
type RangeKey = '1M' | '3M' | '6M' | '1Y' | 'YTD';
type FinPeriod = 'quarterly' | 'annual' | 'ltm';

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

interface OhlcBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface AssetDividendFull extends AssetDividendRow {
  payment_date?: string | null;
  currency?: string | null;
  yield_pct?: number | null;
  payout_ratio?: number | null;
  frequency?: string | null;
}

interface TradeSignalRecord {
  id: string;
  strategy: string;
  status: string;
  signal_date: string;
  entry_price: number | null;
  stop_loss: number | null;
  target_1: number | null;
  target_2: number | null;
  risk_reward_ratio: number | null;
  confidence_score: number | null;
}

interface UserHoldingRecord {
  id: string;
  shares: number;
  entryPrice: number;
  currency: string;
  bucket?: string | null;
  isDividend: boolean;
}

interface ExtendedFundamentals extends StockFundamentals {
  financialsSource?: 'sec_edgar' | 'isyatirim' | 'yfinance' | string;
}

function fmtCompact(val: number | null | undefined, prefix = '', suffix = '', digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const num = Number(val);
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}${prefix}${(abs / 1e12).toFixed(digits)}T${suffix}`;
  if (abs >= 1e9) return `${sign}${prefix}${(abs / 1e9).toFixed(digits)}B${suffix}`;
  if (abs >= 1e6) return `${sign}${prefix}${(abs / 1e6).toFixed(digits)}M${suffix}`;
  if (abs >= 1e3 && !suffix) return `${sign}${prefix}${(abs / 1e3).toFixed(digits)}k`;
  return `${sign}${prefix}${abs.toFixed(digits)}${suffix}`;
}

function fmtMoney(val: number | null | undefined, curr = 'USD'): string {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const sym = curr.toUpperCase() === 'TRY' ? '₺' : curr.toUpperCase() === 'EUR' ? '€' : '$';
  const abs = Math.abs(Number(val));
  const sign = Number(val) < 0 ? '-' : '';
  return `${sign}${sym}${abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function gradeBadgeClass(tone: GradeTone): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
    case 'sky':
      return 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30';
    case 'amber':
      return 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30';
    case 'rose':
      return 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30';
    default:
      return 'bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-300 dark:border-slate-700';
  }
}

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
        const [priceRes, divRes, sigRes, peersRes, fxRes, stmtRes] = await Promise.all([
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
              .select('id, symbol, quantity, avg_cost, currency, bucket, is_dividend, asset_id')
              .eq('user_id', user.id)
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
            (p: Record<string, unknown>) =>
              p.asset_id === meta!.id || normalizeTickerKey(String(p.symbol || '')) === resolvedCleanSym
          );
          if (matchedPos) {
            setHolding({
              id: String(matchedPos.id),
              shares: Number(matchedPos.quantity) || 0,
              entryPrice: Number(matchedPos.avg_cost) || 0,
              currency: String(matchedPos.currency || meta.currency),
              bucket: matchedPos.bucket ? String(matchedPos.bucket) : null,
              isDividend: Boolean(matchedPos.is_dividend),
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
        .filter((t) => {
          const m = (t.notes || '').match(/\[DIVIDEND:[^:\]]*:([^:\]]+)(?::[^\]]*)?\]/i);
          return m && normalizeTickerKey(m[1]) === activeCleanSym;
        })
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
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                  {/* Left 8/12: Interactive Return Chart + Key Valuation Stats + Bio */}
                  <div className="xl:col-span-8 space-y-5 min-w-0">
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                              {chartMode === 'total'
                                ? isTr
                                  ? 'Toplam Getiri (Temettü Düzeltilmiş)'
                                  : 'Total Return (Div-Adjusted)'
                                : isTr
                                  ? 'Fiyat Getirisi (0%-endeksli)'
                                  : 'Price Return (0%-indexed)'}
                            </h2>
                            {chartActivePct !== null && (
                              <span
                                className={`text-xs font-mono font-bold ${
                                  chartActivePct >= 0 ? 'text-emerald-500' : 'text-rose-500'
                                }`}
                              >
                                {chartActivePct >= 0 ? '+' : ''}
                                {chartActivePct.toFixed(2)}% ({chartRange})
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {isTr
                              ? 'Temettüler temettü düşüş (ex-date) kapanışında yeniden yatırılmış varsayılır.'
                              : 'Dividends reinvested at each ex-date close (uses gross where available, net fallback on BIST).'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-0.5">
                            <button
                              type="button"
                              onClick={() => setChartMode('total')}
                              className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                                chartMode === 'total' ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              {isTr ? 'Toplam Getiri' : 'Total Return'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setChartMode('price')}
                              className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                                chartMode === 'price' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              {isTr ? 'Sadece Fiyat' : 'Price Only'}
                            </button>
                          </div>

                          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-0.5">
                            {(['1M', '3M', '6M', '1Y', 'YTD'] as RangeKey[]).map((rk) => (
                              <button
                                key={rk}
                                type="button"
                                onClick={() => setChartRange(rk)}
                                className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                                  chartRange === rk ? 'bg-blue-600 text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                {rk}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {renderChart()}

                      <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-200 dark:border-[#1E293B] text-xs text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-3 h-0.5 bg-emerald-500 inline-block rounded" />
                          <span>{chartMode === 'total' ? (isTr ? 'Toplam Getiri' : 'Total Return') : (isTr ? 'Fiyat Getirisi' : 'Price Return')}</span>
                        </span>
                        {chartMode === 'total' && (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-3 border-t-2 border-dashed border-indigo-400 inline-block" />
                            <span>{isTr ? 'Fiyat Baz Çizgisi' : 'Price Baseline'}</span>
                          </span>
                        )}
                        {chartSpreadPct !== null && chartSpreadPct > 0 && (
                          <span className="ml-auto font-mono font-semibold text-emerald-500">
                            {isTr ? 'Temettü katkısı:' : 'Dividend boost:'} +{chartSpreadPct.toFixed(2)}%
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Key Stats Grid */}
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-3">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        {isTr ? 'Temel Değerleme & Finansal Oranlar' : 'Key Valuation & Financial Stats'}
                      </h2>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {keyStats.map((s) => (
                          <div key={s.label} className="p-3 rounded-xl bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B]">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{s.label}</div>
                            <div className="text-sm font-bold font-mono tabular-nums mt-1 text-slate-900 dark:text-white">
                              {s.value}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Company Profile Bio */}
                    {fundamentals?.profile?.description && (
                      <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-2">
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                          {isTr ? 'Şirket Profili' : 'Company Profile'}
                        </h2>
                        <p className={`text-xs text-slate-600 dark:text-slate-300 leading-relaxed ${showFullBio ? '' : 'line-clamp-3'}`}>
                          {fundamentals.profile.description}
                        </p>
                        {fundamentals.profile.description.length > 260 && (
                          <button
                            type="button"
                            onClick={() => setShowFullBio((v) => !v)}
                            className="text-xs font-semibold text-blue-500 hover:underline cursor-pointer"
                          >
                            {showFullBio ? (isTr ? 'Daha az göster' : 'Show less') : (isTr ? 'Devamını oku' : 'Read more')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Right 4/12: Your Position & Factor Scorecard */}
                  <div className="xl:col-span-4 space-y-5 min-w-0">
                    {/* Your Position & Total Return */}
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Briefcase className="w-4 h-4 text-blue-500" />
                          <span>{isTr ? 'Pozisyonum & Toplam Getiri' : 'Your Position & Total Return'}</span>
                        </h2>
                        {holding?.bucket && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-indigo-500/15 text-indigo-500 capitalize">
                            {holding.bucket}
                          </span>
                        )}
                      </div>

                      {holding && holdingTR ? (
                        <div className="space-y-2.5 text-xs">
                          <div className="flex justify-between py-1.5 border-b border-slate-200 dark:border-[#1E293B]">
                            <span className="text-slate-500 dark:text-slate-400">{isTr ? 'Adet' : 'Shares Held'}</span>
                            <span className="font-mono font-semibold">{holding.shares.toLocaleString()}</span>
                          </div>
                          <div className="flex justify-between py-1.5 border-b border-slate-200 dark:border-[#1E293B]">
                            <span className="text-slate-500 dark:text-slate-400">{isTr ? 'Kalan Maliyet' : 'Remaining Cost Basis'}</span>
                            <span className="font-mono font-semibold">{fmtMoney(holdingTR.costBasis, holding.currency)}</span>
                          </div>
                          <div className="flex justify-between py-1.5 border-b border-slate-200 dark:border-[#1E293B]">
                            <span className="text-slate-500 dark:text-slate-400">{isTr ? 'Fiyat K/Z' : 'Unrealized Price P&L'}</span>
                            <span className={`font-mono font-semibold ${holdingTR.pricePnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                              {holdingTR.pricePnl >= 0 ? '+' : ''}
                              {fmtMoney(holdingTR.pricePnl, holding.currency)} ({holdingTR.priceReturnPct >= 0 ? '+' : ''}
                              {holdingTR.priceReturnPct.toFixed(2)}%)
                            </span>
                          </div>
                          <div className="flex justify-between items-start py-1.5 border-b border-slate-200 dark:border-[#1E293B]">
                            <span className="text-slate-500 dark:text-slate-400">{isTr ? 'Onaylı Net Temettü' : 'Confirmed Net Dividends'}</span>
                            <div className="text-right font-mono">
                              <div className="font-semibold text-purple-600 dark:text-purple-400">
                                +{fmtMoney(holdingTR.dividendsNative, holding.currency)} (+{holdingTR.dividendReturnPct.toFixed(2)}%)
                              </div>
                              {holding.currency.toUpperCase() === 'USD' && holdingTR.dividendsTRY > 0 && (
                                <div className="text-[11px] text-slate-400">
                                  ≈ ₺{holdingTR.dividendsTRY.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                                  {tickerConfirmedDiv?.hasApproxFx && <span className="ml-1 text-amber-500">~FX</span>}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="flex justify-between items-center p-3 rounded-xl bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B]">
                            <span className="font-bold">{isTr ? 'Toplam Getiri' : 'Total Return'}</span>
                            <span className={`font-mono font-bold text-sm ${holdingTR.totalReturn >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                              {holdingTR.totalReturn >= 0 ? '+' : ''}
                              {fmtMoney(holdingTR.totalReturn, holding.currency)} ({holdingTR.totalReturnPct >= 0 ? '+' : ''}
                              {holdingTR.totalReturnPct.toFixed(2)}%)
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="py-4 text-center space-y-3 text-xs text-slate-500 dark:text-slate-400">
                          <p>{isTr ? 'Portföyünüzde bu hisseden açık pozisyon bulunmuyor.' : 'You do not currently hold an open position in this asset.'}</p>
                          <button
                            type="button"
                            onClick={handleAddTrade}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{isTr ? 'Portföye Ekle' : 'Add to Portfolio'}</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Factor Grades & Quant Scorecard */}
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                            {isTr ? 'Kantitatif Skor Kartı' : 'Factor Grades & Quant Score'}
                          </h2>
                          {screenerRow?.value_band && (
                            <span className="text-[11px] font-semibold text-indigo-500">{screenerRow.value_band}</span>
                          )}
                        </div>
                        <div className="text-right font-mono">
                          <span className="text-2xl font-bold text-slate-900 dark:text-white">
                            {screenerRow?.composite_score != null ? screenerRow.composite_score.toFixed(0) : '—'}
                          </span>
                          <span className="text-xs text-slate-400"> / 100</span>
                        </div>
                      </div>
                      <div className="divide-y divide-slate-200 dark:divide-[#1E293B] text-xs">
                        {factorRows.map((f) => {
                          const { grade, tone } = scoreToLetterGrade(f.score);
                          return (
                            <div key={f.label} className="flex items-center justify-between py-2.5">
                              <span className="text-slate-600 dark:text-slate-300">{f.label}</span>
                              <div className="flex items-center gap-2">
                                {f.score !== null && <span className="font-mono text-slate-400">{f.score.toFixed(0)}</span>}
                                <span className={`px-2 py-0.5 rounded border font-mono font-bold text-xs min-w-[34px] text-center ${gradeBadgeClass(tone)}`}>
                                  {grade}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: FINANCIALS */}
              {activeTab === 'financials' && (
                <div className="space-y-5">
                  <FinancialTrendCharts
                    rows={statementHistory}
                    periodType={finPeriod === 'annual' ? 'annual' : 'quarterly'}
                    language={language}
                  />
                  <ValuationBandsCard
                    bars={bars}
                    statements={statementHistory}
                    fallbackShares={fundamentals?.keyData?.sharesOutstanding ?? null}
                    market={assetMeta?.market || 'US'}
                    language={language}
                  />
                  <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl overflow-hidden">
                    <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                          {isTr ? 'Gelir Tablosu & Büyüme' : 'Income Statement & Growth'}
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{sourceLabel}</p>
                      </div>
                      <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B] p-0.5 text-xs">
                        {(['quarterly', 'annual', 'ltm'] as FinPeriod[]).map((fp) => (
                          <button
                            key={fp}
                            type="button"
                            onClick={() => setFinPeriod(fp)}
                            className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                              finPeriod === fp ? 'bg-blue-600 text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            {fp === 'quarterly' ? (isTr ? 'Çeyreklik' : 'Quarterly') : fp === 'annual' ? (isTr ? 'Yıllık' : 'Annual') : 'LTM & CAGR'}
                          </button>
                        ))}
                      </div>
                    </div>

                    {finPeriod === 'quarterly' && renderFinancialsTable(fundamentals?.quarterlyFinancials || [], true)}
                    {finPeriod === 'annual' && renderFinancialsTable(fundamentals?.annualFinancials || [], false)}
                    {finPeriod === 'ltm' && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#1E293B]">
                            <tr>
                              <th className="px-4 py-3 text-left font-semibold">{isTr ? 'Metrik' : 'Metric'}</th>
                              <th className="px-4 py-3 text-right font-semibold">LTM</th>
                              <th className="px-4 py-3 text-right font-semibold">5Y CAGR</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B]">
                            {(fundamentals?.financialsGrowth || []).map((g, i) => (
                              <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="px-4 py-3 font-medium">{isTr ? g.labelTr || g.metric : g.metric}</td>
                                <td className="px-4 py-3 text-right font-mono font-bold">{fmtCompact(g.ltm, currPrefix)}</td>
                                <td className={`px-4 py-3 text-right font-mono font-semibold ${(g.cagr5y ?? 0) >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                                  {g.cagr5y !== null && g.cagr5y !== undefined ? `${g.cagr5y >= 0 ? '+' : ''}${g.cagr5y.toFixed(1)}%` : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Capital Structure Card */}
                  {fundamentals?.capitalStructure && (
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-3">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        {isTr ? 'Sermaye Yapısı & Bilanço' : 'Capital Structure & Balance Sheet'}
                      </h3>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                        {[
                          { label: isTr ? 'Piyasa Değeri' : 'Market Cap', value: fmtCompact(fundamentals.capitalStructure.marketCap, currPrefix) },
                          { label: 'Enterprise Value', value: fmtCompact(fundamentals.capitalStructure.enterpriseValue, currPrefix) },
                          { label: isTr ? 'Toplam Nakit' : 'Total Cash', value: fmtCompact(fundamentals.capitalStructure.totalCash, currPrefix) },
                          { label: isTr ? 'Toplam Borç' : 'Total Debt', value: fmtCompact(fundamentals.capitalStructure.totalDebt, currPrefix) },
                          { label: isTr ? 'Defter Değeri' : 'Book Value / Sh', value: fundamentals.capitalStructure.bookValue != null ? fmtMoney(fundamentals.capitalStructure.bookValue, currency) : '—' },
                        ].map((item) => (
                          <div key={item.label} className="p-3 rounded-xl bg-slate-50 dark:bg-[#0A0F1A] border border-slate-200 dark:border-[#1E293B]">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.label}</div>
                            <div className="text-sm font-bold font-mono mt-1">{item.value}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: DIVIDENDS */}
              {activeTab === 'dividends' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{isTr ? 'Temettü Verimi' : 'Dividend Yield'}</div>
                      <div className="text-lg font-bold font-mono mt-1">
                        {screenerRow?.dividend_yield_pct != null ? `${screenerRow.dividend_yield_pct.toFixed(2)}%` : '—'}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{isTr ? 'Maliyete Göre Verim' : 'Yield on Cost'}</div>
                      <div className="text-lg font-bold font-mono mt-1">
                        {holding && holdingTR && holdingTR.costBasis > 0 && latestDivPerShare
                          ? `${(((latestDivPerShare * (latestDivRow?.frequency === 'quarterly' ? 4 : latestDivRow?.frequency === 'monthly' ? 12 : 1)) / holding.entryPrice) * 100).toFixed(2)}%`
                          : '—'}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{isTr ? 'Son Hisse Başı Temettü' : 'Latest Payout / Share'}</div>
                      <div className="text-lg font-bold font-mono mt-1">
                        {latestDivPerShare ? fmtMoney(latestDivPerShare, latestDivRow?.currency || currency) : '—'}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{isTr ? 'Onaylı Alınan (Net)' : 'Confirmed Received (Net)'}</div>
                      <div className="text-lg font-bold font-mono mt-1 text-purple-600 dark:text-purple-400">
                        {tickerConfirmedDiv ? `+${fmtMoney(tickerConfirmedDiv.nativeAmount, tickerConfirmedDiv.nativeCurrency)}` : '—'}
                      </div>
                    </div>
                  </div>

                  {/* User Confirmed Net Payout Ledger */}
                  <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl overflow-hidden">
                    <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B]">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        {isTr ? 'Hesaba Geçen Onaylı Net Temettüler' : 'Confirmed Net Payout Ledger'}
                      </h2>
                    </div>
                    {tickerDivTransfers.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        {isTr ? 'Bu hisse için henüz onaylı temettü kaydı yok.' : 'No confirmed dividend ledger payouts recorded for this ticker yet.'}
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 border-b border-slate-200 dark:border-[#1E293B]">
                            <tr>
                              <th className="px-4 py-2.5 text-left">{isTr ? 'Ödeme Tarihi' : 'Pay Date'}</th>
                              <th className="px-4 py-2.5 text-right">{isTr ? 'Net Tutar' : 'Net Amount'}</th>
                              <th className="px-4 py-2.5 text-right">{isTr ? 'Ödeme Kuru' : 'Pay-Date FX'}</th>
                              <th className="px-4 py-2.5 text-left">{isTr ? 'Not' : 'Notes'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B]">
                            {tickerDivTransfers.map((t) => (
                              <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="px-4 py-2.5 font-mono">{t.transferDate}</td>
                                <td className="px-4 py-2.5 text-right font-mono font-semibold text-emerald-500">
                                  +{fmtMoney(t.amount, t.currency)}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                                  {t.fxRate ? t.fxRate.toFixed(4) : '—'}
                                </td>
                                <td className="px-4 py-2.5 text-slate-500 truncate max-w-xs">{t.notes || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Historical asset_dividends schedule */}
                  <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl overflow-hidden">
                    <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B]">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        {isTr ? 'Geçmiş Temettü Takvimi' : 'Historical Dividend Schedule'}
                      </h2>
                    </div>
                    {dividends.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        {isTr ? 'Temettü geçmişi bulunamadı.' : 'No dividend distribution history found for this asset.'}
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 border-b border-slate-200 dark:border-[#1E293B]">
                            <tr>
                              <th className="px-4 py-2.5 text-left">Ex-Date</th>
                              <th className="px-4 py-2.5 text-left">{isTr ? 'Ödeme Tarihi' : 'Pay Date'}</th>
                              <th className="px-4 py-2.5 text-right">{isTr ? 'Tutar / Adet' : 'Amount / Share'}</th>
                              <th className="px-4 py-2.5 text-right">{isTr ? 'Verim %' : 'Yield %'}</th>
                              <th className="px-4 py-2.5 text-center">{isTr ? 'Sıklık' : 'Freq'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B]">
                            {dividends.slice(0, 20).map((d, i) => {
                              const eff = resolveAssetDividendPerShare(d);
                              return (
                                <tr key={`${d.ex_date}-${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                  <td className="px-4 py-2.5 font-mono">{String(d.ex_date).slice(0, 10)}</td>
                                  <td className="px-4 py-2.5 font-mono text-slate-400">
                                    {d.payment_date ? String(d.payment_date).slice(0, 10) : '—'}
                                  </td>
                                  <td className="px-4 py-2.5 text-right font-mono font-semibold">
                                    {eff > 0 ? fmtMoney(eff, d.currency || currency) : '—'}
                                  </td>
                                  <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                                    {d.yield_pct != null ? `${Number(d.yield_pct).toFixed(2)}%` : '—'}
                                  </td>
                                  <td className="px-4 py-2.5 text-center text-slate-400 capitalize">{d.frequency || '—'}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: SIGNALS & TECHNICALS */}
              {activeTab === 'technicals' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
                      <div className="text-[11px] text-slate-500">{isTr ? 'EMA-200 Trendi' : 'Trend vs EMA-200'}</div>
                      <div className={`text-base font-bold font-mono mt-1 ${techSnapshot?.aboveEma200 ? 'text-emerald-500' : techSnapshot?.aboveEma200 === false ? 'text-rose-500' : 'text-slate-400'}`}>
                        {techSnapshot?.aboveEma200 === true ? 'ABOVE' : techSnapshot?.aboveEma200 === false ? 'BELOW' : '—'}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                        EMA200: {techSnapshot?.ema200 ? fmtMoney(techSnapshot.ema200, currency) : '—'}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
                      <div className="text-[11px] text-slate-500">RSI (14)</div>
                      <div className="text-base font-bold font-mono mt-1">
                        {screenerRow?.rsi_14 != null ? screenerRow.rsi_14.toFixed(1) : '—'}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {screenerRow?.rsi_14 != null
                          ? screenerRow.rsi_14 >= 70
                            ? 'Overbought'
                            : screenerRow.rsi_14 <= 30
                              ? 'Oversold'
                              : 'Neutral'
                          : '—'}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
                      <div className="text-[11px] text-slate-500">20 EMA Channel (Var D)</div>
                      <div
                        className={`text-base font-bold font-mono mt-1 ${
                          techSnapshot?.channelState === 'BREAKOUT'
                            ? 'text-emerald-500'
                            : techSnapshot?.channelState === 'BELOW'
                              ? 'text-rose-500'
                              : 'text-amber-500'
                        }`}
                      >
                        {techSnapshot?.channelState || '—'}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                        {techSnapshot ? `Hi ${techSnapshot.ema20Hi.toFixed(2)} · Lo ${techSnapshot.ema20Lo.toFixed(2)}` : '—'}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-xl p-4">
                      <div className="text-[11px] text-slate-500">ATR (14) %</div>
                      <div className="text-base font-bold font-mono mt-1">
                        {screenerRow?.atr_pct != null ? `${screenerRow.atr_pct.toFixed(2)}%` : '—'}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {isTr ? 'Günlük ortalama oynaklık' : 'Avg daily volatility'}
                      </div>
                    </div>
                  </div>

                  {/* Trade Signals */}
                  <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl overflow-hidden">
                    <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B]">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        {isTr ? 'Aktif & Son İşlem Sinyalleri' : 'Active & Recent Trade Signals'}
                      </h2>
                    </div>
                    {signals.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        {isTr ? 'Bu hisse için kayıtlı sinyal yok.' : 'No recorded trade signals for this asset.'}
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 border-b border-slate-200 dark:border-[#1E293B]">
                            <tr>
                              <th className="px-4 py-2.5 text-left">{isTr ? 'Strateji' : 'Strategy'}</th>
                              <th className="px-3 py-2.5 text-center">{isTr ? 'Durum' : 'Status'}</th>
                              <th className="px-3 py-2.5 text-center">{isTr ? 'Tarih' : 'Date'}</th>
                              <th className="px-3 py-2.5 text-right">{isTr ? 'Giriş' : 'Entry'}</th>
                              <th className="px-3 py-2.5 text-right">Stop</th>
                              <th className="px-3 py-2.5 text-right">{isTr ? 'Hedef 1' : 'Target 1'}</th>
                              <th className="px-3 py-2.5 text-right">R/R</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B]">
                            {signals.map((sig) => (
                              <tr key={sig.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="px-4 py-2.5 font-semibold">{sig.strategy}</td>
                                <td className="px-3 py-2.5 text-center uppercase text-[11px] font-bold">
                                  <span
                                    className={`px-2 py-0.5 rounded-full ${
                                      sig.status === 'open'
                                        ? 'bg-emerald-500/15 text-emerald-500'
                                        : 'bg-slate-200 dark:bg-slate-800 text-slate-400'
                                    }`}
                                  >
                                    {sig.status}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-center font-mono text-slate-400">{sig.signal_date}</td>
                                <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(sig.entry_price, currency)}</td>
                                <td className="px-3 py-2.5 text-right font-mono text-rose-500">{fmtMoney(sig.stop_loss, currency)}</td>
                                <td className="px-3 py-2.5 text-right font-mono text-emerald-500">{fmtMoney(sig.target_1, currency)}</td>
                                <td className="px-3 py-2.5 text-right font-mono">{sig.risk_reward_ratio != null ? `${Number(sig.risk_reward_ratio).toFixed(2)}x` : '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Same-Sector Peers */}
                  {peers.length > 0 && (
                    <div className="bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-[#1E293B] rounded-2xl overflow-hidden">
                      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B]">
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                          {isTr ? 'Aynı Sektör Benzerleri' : 'Same-Sector Peers'} ({assetMeta?.sector})
                        </h2>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 dark:bg-[#0A0F1A] text-slate-500 border-b border-slate-200 dark:border-[#1E293B]">
                            <tr>
                              <th className="px-4 py-2.5 text-left">{isTr ? 'Hisse' : 'Ticker'}</th>
                              <th className="px-3 py-2.5 text-right">{isTr ? 'Fiyat' : 'Price'}</th>
                              <th className="px-3 py-2.5 text-right">{isTr ? 'Skor' : 'Score'}</th>
                              <th className="px-3 py-2.5 text-right">P/E</th>
                              <th className="px-3 py-2.5 text-right">{isTr ? 'Temettü %' : 'Div Yield'}</th>
                              <th className="px-3 py-2.5 text-right">RSI</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-[#1E293B]">
                            {peers.map((peer) => (
                              <tr key={peer.asset_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="px-4 py-2.5">
                                  <Link
                                    href={buildStockDetailHref(peer.symbol, validFromTab, peer.market)}
                                    className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white hover:text-blue-500"
                                  >
                                    <span>{peer.symbol}</span>
                                    <ExternalLink className="w-3 h-3 opacity-50" />
                                  </Link>
                                  <span className="block text-[11px] text-slate-400 truncate max-w-[180px]">{peer.name}</span>
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(peer.latest_price, peer.currency)}</td>
                                <td className="px-3 py-2.5 text-right font-mono font-bold">
                                  {peer.composite_score != null ? peer.composite_score.toFixed(0) : '—'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono">
                                  {peer.pe_ratio != null && peer.pe_ratio > 0 ? `${peer.pe_ratio.toFixed(1)}x` : '—'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono">
                                  {peer.dividend_yield_pct != null ? `${peer.dividend_yield_pct.toFixed(2)}%` : '—'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono">{peer.rsi_14 != null ? peer.rsi_14.toFixed(1) : '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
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
