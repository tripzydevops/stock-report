export type RiskBucket = 'swing' | 'recovery' | 'core' | 'dividend';

export interface RiskPositionInput {
  symbol: string;
  market: string; // 'BIST' | 'US' | 'TEFAS' | ...
  currency?: string; // 'TRY' | 'USD'
  shares: number;
  entryPrice: number;
  currentPrice: number;
  stopLoss?: number | null;
  bucket?: RiskBucket | string | null;
  strategyType?: string | null;
  isDividend?: boolean;
  assetSector?: string | null;
  fundamentalSector?: string | null;
}

export interface PortfolioRiskInput {
  positions: RiskPositionInput[];
  cashTry: number;
  cashUsd: number;
  usdTryRate: number;
  fxDate?: string | null;
  thresholds?: {
    maxTickerPct?: number; // default 20
    maxSectorPct?: number; // default 35
    maxCurrencyPct?: number; // default 80
  };
}

export interface BreachedStopItem {
  symbol: string;
  market: string;
  currency: 'TRY' | 'USD';
  currentPrice: number;
  stopLoss: number;
  entryPrice: number;
  shares: number;
  pnlFromEntryTry: number;
  pnlFromEntryPct: number;
}

export interface ExposureBucket {
  key: string;
  valueTry: number;
  valueUsd: number;
  pctOfEquity: number;
  originalCurrency?: 'TRY' | 'USD';
  originalValue?: number;
}

export interface ConcentrationWarning {
  kind: 'ticker' | 'sector' | 'currency';
  label: string;
  pct: number;
  threshold: number;
  severity: 'red' | 'amber';
}

export interface PortfolioRiskSummary {
  usdTryRate: number;
  fxDate: string | null;
  totalEquityTry: number;
  totalEquityUsd: number;
  equityHoldingsTry: number;
  cashAndDefensiveTry: number;
  cashAndDefensiveUsd: number;
  cashAndDefensivePct: number;

  // Protected stop risk (strictly currentPrice > stopLoss)
  totalStopRiskTry: number;
  totalStopRiskUsd: number;
  totalStopRiskPct: number;
  protectedCount: number;

  // Breached stops (stopLoss > 0 && currentPrice <= stopLoss)
  breachedStops: BreachedStopItem[];
  breachedPnlFromEntryTry: number;

  // Distinct no-stop buckets
  unprotectedSwingCount: number;
  unprotectedSwingValueTry: number;
  unprotectedSwingSymbols: string[];

  recoveryNoStopCount: number;
  recoveryNoStopValueTry: number;
  recoveryNoStopSymbols: string[];

  coreDividendNoStopCount: number;
  coreDividendNoStopValueTry: number;

  // Exposures (normalized to TRY & USD)
  byTicker: ExposureBucket[];
  bySector: ExposureBucket[];
  unmappedSectorValueTry: number;
  unmappedSectorPct: number;
  byCurrency: ExposureBucket[];
  byMarket: ExposureBucket[];

  largestPosition: ExposureBucket | null;
  warnings: ConcentrationWarning[];
}

export interface PricePoint {
  date: string;
  close: number;
}

export type BenchmarkWindow = '30D' | '90D' | 'YTD';

export interface BenchmarkWindowResult {
  returnPct: number | null;
  startDate: string | null;
  endDate: string | null;
  latestClose: number | null;
}

const GENERIC_SECTOR_LABELS = new Set([
  '',
  'unknown',
  'other',
  'n/a',
  'na',
  'none',
  'bist pay piyasası',
  'bist pay piyasasi',
  'bist 100',
  'bist 30',
  'bist',
  'equities',
  'stock',
]);

const STATIC_BIST_SECTORS: Record<string, string> = {
  // Banks & Financials
  AKBNK: 'Financials',
  GARAN: 'Financials',
  ISCTR: 'Financials',
  YKBNK: 'Financials',
  VAKBN: 'Financials',
  HALKB: 'Financials',
  TSKB: 'Financials',
  SKBNK: 'Financials',
  ALBRK: 'Financials',
  ISMEN: 'Financials',
  TURSG: 'Insurance',
  ANSGR: 'Insurance',
  AGESA: 'Insurance',
  AKGRT: 'Insurance',
  // Holdings
  KCHOL: 'Conglomerates',
  SAHOL: 'Conglomerates',
  AGHOL: 'Conglomerates',
  ALARK: 'Conglomerates',
  DOHOL: 'Conglomerates',
  SISE: 'Industrials',
  // Energy & Utilities
  TUPRS: 'Energy',
  ENJSA: 'Utilities',
  ASTOR: 'Energy',
  GESAN: 'Energy',
  SMRTG: 'Energy',
  KONTR: 'Energy',
  EUPWR: 'Energy',
  AKSEN: 'Utilities',
  ODAS: 'Utilities',
  ZOREN: 'Utilities',
  // Industrials, Auto & Defense
  ASELS: 'Defense & Aerospace',
  TOASO: 'Automotive',
  FROTO: 'Automotive',
  DOAS: 'Automotive',
  TTRAK: 'Automotive',
  OTKAR: 'Automotive',
  EREGL: 'Basic Materials',
  KRDMD: 'Basic Materials',
  PETKM: 'Basic Materials',
  AKSA: 'Basic Materials',
  SASA: 'Basic Materials',
  HEKTS: 'Basic Materials',
  GUBRF: 'Basic Materials',
  BRSAN: 'Industrials',
  ARCLK: 'Consumer Durables',
  VESBE: 'Consumer Durables',
  CIMSA: 'Basic Materials',
  OYAKC: 'Basic Materials',
  // Aviation & Transport
  THYAO: 'Aviation',
  PGSUS: 'Aviation',
  TAVHL: 'Aviation',
  // Telecom & Tech
  TCELL: 'Telecom',
  TTKOM: 'Telecom',
  LOGO: 'Technology',
  MIATK: 'Technology',
  // Retail, Food & Consumer
  BIMAS: 'Consumer Staples',
  MGROS: 'Consumer Staples',
  SOKM: 'Consumer Staples',
  CCOLA: 'Consumer Staples',
  AEFES: 'Consumer Staples',
  ULKER: 'Consumer Staples',
  MAVI: 'Consumer Discretionary',
  // REITs (GYO)
  TRGYO: 'Real Estate',
  EKGYO: 'Real Estate',
  ISGYO: 'Real Estate',
  TORGYO: 'Real Estate',
  RYGYO: 'Real Estate',
  // Healthcare
  MPARK: 'Healthcare',
};

const TEFAS_MONEY_MARKET_CODES = new Set([
  'ZBJ',
  'PPN',
  'PPF',
  'NRG',
  'DLY',
  'FIL',
  'BGP',
  'TLY',
  'PRY',
  'HVT',
  'NVB',
  'IDL',
  'RPP',
  'IOO',
]);

export function cleanSymbol(symbol: string): string {
  return String(symbol || '')
    .replace(/\.IS$/i, '')
    .trim()
    .toUpperCase();
}

export function isCashDefensivePosition(symbol: string, market?: string | null): boolean {
  const clean = cleanSymbol(symbol);
  if (TEFAS_MONEY_MARKET_CODES.has(clean)) return true;
  if (String(market || '').toUpperCase() === 'TEFAS' && TEFAS_MONEY_MARKET_CODES.has(clean)) {
    return true;
  }
  return false;
}

export function resolveSector(
  symbol: string,
  assetSector?: string | null,
  fundamentalSector?: string | null
): string {
  const clean = cleanSymbol(symbol);
  const candidates = [fundamentalSector, assetSector];
  for (const raw of candidates) {
    const trimmed = String(raw || '').trim();
    if (trimmed && !GENERIC_SECTOR_LABELS.has(trimmed.toLowerCase())) {
      return trimmed;
    }
  }
  if (STATIC_BIST_SECTORS[clean]) {
    return STATIC_BIST_SECTORS[clean];
  }
  return 'Unknown';
}

export function normalizeBucket(pos: RiskPositionInput): RiskBucket {
  const b = String(pos.bucket || '').toLowerCase().trim();
  if (b === 'swing' || b === 'recovery' || b === 'core' || b === 'dividend') {
    return b;
  }
  const st = String(pos.strategyType || '').toUpperCase().trim();
  if (st === 'RECOVERY_DCA') return 'recovery';
  if (st === 'CORE') return 'core';
  if (st === 'CORE_DIVIDEND' || pos.isDividend) return 'dividend';
  return 'swing';
}

function resolveCurrency(pos: RiskPositionInput): 'TRY' | 'USD' {
  const c = String(pos.currency || '').toUpperCase().trim();
  if (c === 'USD') return 'USD';
  if (c === 'TRY' || c === 'TL') return 'TRY';
  return String(pos.market || '').toUpperCase() === 'US' ? 'USD' : 'TRY';
}

export function calculatePortfolioRisk(input: PortfolioRiskInput): PortfolioRiskSummary {
  const fx = input.usdTryRate > 0 ? input.usdTryRate : 1;
  const maxTickerPct = input.thresholds?.maxTickerPct ?? 20;
  const maxSectorPct = input.thresholds?.maxSectorPct ?? 35;
  const maxCurrencyPct = input.thresholds?.maxCurrencyPct ?? 80;

  const freeCashTry = Math.max(0, Number(input.cashTry) || 0);
  const freeCashUsd = Math.max(0, Number(input.cashUsd) || 0);

  let equityHoldingsTry = 0;
  let defensiveFundsTry = 0;
  let defensiveFundsUsd = 0;

  let totalStopRiskTry = 0;
  let protectedCount = 0;

  const breachedStops: BreachedStopItem[] = [];
  let breachedPnlFromEntryTry = 0;

  let unprotectedSwingCount = 0;
  let unprotectedSwingValueTry = 0;
  const unprotectedSwingSymbols: string[] = [];

  let recoveryNoStopCount = 0;
  let recoveryNoStopValueTry = 0;
  const recoveryNoStopSymbols: string[] = [];

  let coreDividendNoStopCount = 0;
  let coreDividendNoStopValueTry = 0;

  const tickerMap = new Map<string, { valueTry: number; currency: 'TRY' | 'USD'; originalValue: number }>();
  const sectorMap = new Map<string, number>();
  const currencyMap = new Map<string, number>();
  const marketMap = new Map<string, number>();
  let unmappedSectorValueTry = 0;

  // Seed cash into currency map (never double-counted with holdings)
  if (freeCashTry > 0) {
    currencyMap.set('TRY', (currencyMap.get('TRY') || 0) + freeCashTry);
  }
  if (freeCashUsd > 0) {
    currencyMap.set('USD', (currencyMap.get('USD') || 0) + freeCashUsd * fx);
  }

  for (const pos of input.positions) {
    const shares = Number(pos.shares) || 0;
    const currentPrice = Number(pos.currentPrice) || 0;
    const entryPrice = Number(pos.entryPrice) || 0;
    if (shares <= 0 || currentPrice <= 0) continue;

    const currency = resolveCurrency(pos);
    const nativeValue = shares * currentPrice;
    const valueTry = currency === 'USD' ? nativeValue * fx : nativeValue;
    const clean = cleanSymbol(pos.symbol);
    const market = String(pos.market || (currency === 'USD' ? 'US' : 'BIST')).toUpperCase();

    currencyMap.set(currency, (currencyMap.get(currency) || 0) + valueTry);

    // Money-market funds (e.g. ZBJ) are Cash / Defensive, not equity risk
    if (isCashDefensivePosition(pos.symbol, market)) {
      if (currency === 'USD') {
        defensiveFundsUsd += nativeValue;
      } else {
        defensiveFundsTry += nativeValue;
      }
      marketMap.set('Cash / Defensive', (marketMap.get('Cash / Defensive') || 0) + valueTry);
      continue;
    }

    equityHoldingsTry += valueTry;
    marketMap.set(market, (marketMap.get(market) || 0) + valueTry);

    const existingTicker = tickerMap.get(clean);
    tickerMap.set(clean, {
      valueTry: (existingTicker?.valueTry || 0) + valueTry,
      currency,
      originalValue: (existingTicker?.originalValue || 0) + nativeValue,
    });

    const sector = resolveSector(pos.symbol, pos.assetSector, pos.fundamentalSector);
    if (sector === 'Unknown') {
      unmappedSectorValueTry += valueTry;
    } else {
      sectorMap.set(sector, (sectorMap.get(sector) || 0) + valueTry);
    }

    const stopLoss = pos.stopLoss != null && Number(pos.stopLoss) > 0 ? Number(pos.stopLoss) : null;
    const bucket = normalizeBucket(pos);

    if (stopLoss !== null) {
      if (currentPrice > stopLoss) {
        const riskNative = (currentPrice - stopLoss) * shares;
        const riskTry = currency === 'USD' ? riskNative * fx : riskNative;
        totalStopRiskTry += riskTry;
        protectedCount += 1;
      } else {
        // Breached stop: current price is at or below stop-loss (signed P&L preserves trailing stops in profit)
        const pnlNative = entryPrice > 0 ? (currentPrice - entryPrice) * shares : 0;
        const pnlTry = currency === 'USD' ? pnlNative * fx : pnlNative;
        const pnlPct = entryPrice > 0 ? ((currentPrice - entryPrice) / entryPrice) * 100 : 0;
        breachedPnlFromEntryTry += pnlTry;
        breachedStops.push({
          symbol: clean,
          market,
          currency,
          currentPrice,
          stopLoss,
          entryPrice,
          shares,
          pnlFromEntryTry: pnlTry,
          pnlFromEntryPct: pnlPct,
        });
      }
    } else {
      // No stop-loss: classify cleanly by bucket
      if (bucket === 'swing') {
        unprotectedSwingCount += 1;
        unprotectedSwingValueTry += valueTry;
        if (!unprotectedSwingSymbols.includes(clean)) {
          unprotectedSwingSymbols.push(clean);
        }
      } else if (bucket === 'recovery') {
        recoveryNoStopCount += 1;
        recoveryNoStopValueTry += valueTry;
        if (!recoveryNoStopSymbols.includes(clean)) {
          recoveryNoStopSymbols.push(clean);
        }
      } else {
        // core or dividend: no stop by design
        coreDividendNoStopCount += 1;
        coreDividendNoStopValueTry += valueTry;
      }
    }
  }

  const cashAndDefensiveTry = freeCashTry + freeCashUsd * fx + defensiveFundsTry + defensiveFundsUsd * fx;
  const totalEquityTry = equityHoldingsTry + cashAndDefensiveTry;
  const totalEquityUsd = totalEquityTry / fx;
  const cashAndDefensiveUsd = cashAndDefensiveTry / fx;
  const cashAndDefensivePct = totalEquityTry > 0 ? (cashAndDefensiveTry / totalEquityTry) * 100 : 0;

  if (freeCashTry + freeCashUsd * fx > 0) {
    marketMap.set('Cash / Defensive', (marketMap.get('Cash / Defensive') || 0) + freeCashTry + freeCashUsd * fx);
  }

  const toBuckets = (entries: Array<[string, number, ('TRY' | 'USD')?, number?]>): ExposureBucket[] =>
    entries
      .map(([key, valueTry, originalCurrency, originalValue]) => ({
        key,
        valueTry,
        valueUsd: valueTry / fx,
        pctOfEquity: totalEquityTry > 0 ? (valueTry / totalEquityTry) * 100 : 0,
        originalCurrency,
        originalValue,
      }))
      .sort((a, b) => b.valueTry - a.valueTry);

  const byTicker = toBuckets(
    Array.from(tickerMap.entries()).map(([k, v]) => [k, v.valueTry, v.currency, v.originalValue])
  );
  const bySector = toBuckets(Array.from(sectorMap.entries()).map(([k, v]) => [k, v]));
  const byCurrency = toBuckets(Array.from(currencyMap.entries()).map(([k, v]) => [k, v]));
  const byMarket = toBuckets(Array.from(marketMap.entries()).map(([k, v]) => [k, v]));

  const unmappedSectorPct = totalEquityTry > 0 ? (unmappedSectorValueTry / totalEquityTry) * 100 : 0;
  const largestPosition = byTicker[0] || null;

  const warnings: ConcentrationWarning[] = [];
  for (const t of byTicker) {
    if (t.pctOfEquity > maxTickerPct) {
      warnings.push({
        kind: 'ticker',
        label: t.key,
        pct: t.pctOfEquity,
        threshold: maxTickerPct,
        severity: t.pctOfEquity > maxTickerPct + 10 ? 'red' : 'amber',
      });
    }
  }
  for (const s of bySector) {
    if (s.pctOfEquity > maxSectorPct) {
      warnings.push({
        kind: 'sector',
        label: s.key,
        pct: s.pctOfEquity,
        threshold: maxSectorPct,
        severity: s.pctOfEquity > maxSectorPct + 15 ? 'red' : 'amber',
      });
    }
  }
  for (const c of byCurrency) {
    if (c.pctOfEquity > maxCurrencyPct) {
      warnings.push({
        kind: 'currency',
        label: c.key,
        pct: c.pctOfEquity,
        threshold: maxCurrencyPct,
        severity: 'amber',
      });
    }
  }

  return {
    usdTryRate: fx,
    fxDate: input.fxDate ?? null,
    totalEquityTry,
    totalEquityUsd,
    equityHoldingsTry,
    cashAndDefensiveTry,
    cashAndDefensiveUsd,
    cashAndDefensivePct,
    totalStopRiskTry,
    totalStopRiskUsd: totalStopRiskTry / fx,
    totalStopRiskPct: totalEquityTry > 0 ? (totalStopRiskTry / totalEquityTry) * 100 : 0,
    protectedCount,
    breachedStops,
    breachedPnlFromEntryTry,
    unprotectedSwingCount,
    unprotectedSwingValueTry,
    unprotectedSwingSymbols,
    recoveryNoStopCount,
    recoveryNoStopValueTry,
    recoveryNoStopSymbols,
    coreDividendNoStopCount,
    coreDividendNoStopValueTry,
    byTicker,
    bySector,
    unmappedSectorValueTry,
    unmappedSectorPct,
    byCurrency,
    byMarket,
    largestPosition,
    warnings,
  };
}

export function computeWindowReturnPct(
  series: PricePoint[],
  window: BenchmarkWindow
): BenchmarkWindowResult {
  const sorted = series
    .filter((p) => p.date && Number.isFinite(p.close) && p.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (sorted.length < 2) {
    const last = sorted[sorted.length - 1];
    return {
      returnPct: null,
      startDate: null,
      endDate: last?.date ?? null,
      latestClose: last?.close ?? null,
    };
  }

  const latest = sorted[sorted.length - 1];
  const latestDate = new Date(`${latest.date}T00:00:00Z`);
  let targetStartIso: string;

  if (window === 'YTD') {
    targetStartIso = `${latestDate.getUTCFullYear()}-01-01`;
  } else {
    const days = window === '30D' ? 30 : 90;
    const startDt = new Date(latestDate.getTime() - days * 86400 * 1000);
    targetStartIso = startDt.toISOString().slice(0, 10);
  }

  // Pick the closest trading day on or before targetStartIso; fallback to earliest available point in window
  let basePoint: PricePoint | null = null;
  for (let i = sorted.length - 2; i >= 0; i--) {
    if (sorted[i].date <= targetStartIso) {
      basePoint = sorted[i];
      break;
    }
  }
  if (!basePoint) {
    basePoint = sorted[0];
  }

  const returnPct = ((latest.close - basePoint.close) / basePoint.close) * 100;
  return {
    returnPct,
    startDate: basePoint.date,
    endDate: latest.date,
    latestClose: latest.close,
  };
}
