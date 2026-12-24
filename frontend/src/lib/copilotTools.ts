/**
 * AI Copilot v3 — Native Gemini Function-Calling Tool Declarations & Executors.
 *
 * Security & correctness invariants:
 * - User-scoped tools ALWAYS use `userSupabase` (RLS-enforced), never admin client.
 * - Pro/Admin tier gates are enforced inside tool executors (never left to prompt instructions).
 * - Strict argument validation: unknown fields rejected, symbols capped at 5, enums checked.
 * - Per-tool timeout guard (8s default) + compact JSON responses.
 * - Collects `verifiedTickers` (`displaySymbol -> canonicalSymbol`) so the UI only links real assets.
 */

import { computeEstimatedCashByCurrency } from './copilotSignalsContext';
import { buildMultiYearFinancialsSummary } from './copilotSkills';
import { calculatePortfolioRisk, type RiskPositionInput } from './portfolioRisk';
import {
  evaluateSuperinvestorStrategies,
  applyStrategyTierGate,
  type EvaluatedStrategyGroup,
  type RawFundamentalAsset,
  type StrategyId,
} from './superinvestorStrategies';

export type CopilotToolName =
  | 'get_portfolio_risk_summary'
  | 'get_active_trade_signals'
  | 'get_ticker_deep_dive'
  | 'get_market_regime_benchmarks'
  | 'get_superinvestor_picks'
  | 'get_dividend_calendar'
  | 'screen_assets'
  | 'get_multi_year_financials';

export interface CopilotToolContext {
  userSupabase: any;
  publicSupabase: any;
  isProUnlocked: boolean;
  usdTryRate?: number;
  now?: Date;
  toolTimeoutMs?: number;
}

export interface CopilotToolExecutionResult {
  tool: CopilotToolName;
  ok: boolean;
  data: Record<string, any>;
  sourceLabel: string;
  verifiedTickers: Record<string, string>;
  error?: string;
}

export const COPILOT_V3_TOOL_DECLARATIONS = [
  {
    name: 'get_portfolio_risk_summary',
    description:
      'Fetch the signed-in user open portfolio positions (with live prices, EMA200 trend, RSI, VolRatio, Screener score, 4 buckets), Portfolio Risk Desk metrics (total risk at stops, breached stops with signed P&L, unprotected swings, sector concentration), and estimated TRY/USD spendable cash.',
  },
  {
    name: 'get_active_trade_signals',
    description:
      'Fetch fresh open algorithmic trade signals ranked by freshness-weighted confidence, enriched with live price, EMA200 trend, RSI, VolRatio, Screener score, and pre-computed whole/fractional share budget fit against the user estimated cash.',
    parameters: {
      type: 'OBJECT',
      properties: {
        market: {
          type: 'STRING',
          enum: ['US', 'BIST', 'ALL'],
          description: 'Market filter: US, BIST, or ALL.',
        },
        max_age_days: {
          type: 'INTEGER',
          description: 'Maximum signal age in days (1 to 30, default 14).',
        },
        limit: {
          type: 'INTEGER',
          description: 'Maximum unique tickers to return (1 to 15, default 10).',
        },
      },
      required: ['market'],
    },
  },
  {
    name: 'get_ticker_deep_dive',
    description:
      'Fetch detailed live technicals (price, EMA200 trend, RSI, VolRatio), Screener fundamentals (score, P/E, rev growth, margin, D/E, div yield), open signal status, and recent KAP/news catalysts for up to 5 specific ticker symbols.',
    parameters: {
      type: 'OBJECT',
      properties: {
        symbols: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'List of 1 to 5 ticker symbols (e.g. ["ABBV", "THYAO"]).',
        },
      },
      required: ['symbols'],
    },
  },
  {
    name: 'get_market_regime_benchmarks',
    description:
      'Fetch current US and BIST market regime (bullish/neutral/bearish) and latest index closes from the market_regime table.',
  },
  {
    name: 'get_superinvestor_picks',
    description:
      'Fetch top stocks passing the Superinvestor fundamental checklists — 4 Core strategies (garp_conviction, balanced_risk, full_throttle, quality_dividend) plus 7 Legendary Investor strategies (buffett_value, graham_defensive, lynch_garp, fisher_growth, dreman_contrarian, ken_fisher_ps, klarman_deep_value) across US or BIST equities. Free tier receives top 5 without scores; Pro/Pro+ receives full scores and lists.',
    parameters: {
      type: 'OBJECT',
      properties: {
        market: {
          type: 'STRING',
          enum: ['US', 'BIST', 'ALL'],
          description: 'Market filter: US, BIST, or ALL.',
        },
        strategy: {
          type: 'STRING',
          enum: [
            'garp_conviction',
            'balanced_risk',
            'full_throttle',
            'quality_dividend',
            'buffett_value',
            'graham_defensive',
            'lynch_garp',
            'fisher_growth',
            'dreman_contrarian',
            'ken_fisher_ps',
            'klarman_deep_value',
            'ALL',
          ],
          description: 'Optional strategy preset filter (default ALL).',
        },
        limit: {
          type: 'INTEGER',
          description: 'Maximum rows per strategy to return (1 to 15, default 8).',
        },
      },
      required: ['market'],
    },
  },
  {
    name: 'get_dividend_calendar',
    description:
      'Fetch upcoming dividend ex-dates, payment dates, yields, confirmation status, and estimated projected dividend income (shares x dividend per share, separated by TRY and USD) for the user open holdings (highlighting dividend and core buckets).',
    parameters: {
      type: 'OBJECT',
      properties: {
        market: {
          type: 'STRING',
          enum: ['US', 'BIST', 'ALL'],
          description: 'Market filter: US, BIST, or ALL (default ALL).',
        },
        days_ahead: {
          type: 'INTEGER',
          description: 'Lookahead window in days (1 to 180, default 90).',
        },
        holdings_only: {
          type: 'BOOLEAN',
          description: 'If true, only return upcoming dividends for tickers the user currently holds.',
        },
      },
      required: [],
    },
  },
  {
    name: 'screen_assets',
    description:
      'Search and filter the full VektorFin Screener (v_asset_screener) across all US stocks, BIST stocks, ETFs, and TEFAS funds by market, asset class, dividend yield, monthly US dividend payers (e.g. O, AGNC, MAIN, STAG, JEPI, JEPQ, ADC, EPR, GAIN, GLAD, ORC, PSEC), maximum share price (for budget fit), EMA200 trend, RSI, or minimum score. Automatically excludes bogus ADR yield outliers (> 25%) on dividend screens.',
    parameters: {
      type: 'OBJECT',
      properties: {
        market: {
          type: 'STRING',
          enum: ['US', 'BIST', 'ALL'],
          description: 'Market filter: US, BIST, or ALL.',
        },
        asset_class: {
          type: 'STRING',
          enum: ['stock', 'etf', 'fund', 'ALL'],
          description: 'Optional asset class filter (default ALL).',
        },
        min_dividend_yield_pct: {
          type: 'NUMBER',
          description: 'Optional minimum dividend yield percentage (0 to 25).',
        },
        monthly_dividends_only: {
          type: 'BOOLEAN',
          description: 'If true, filter to known monthly dividend-paying US stocks, REITs, BDCs, and income ETFs.',
        },
        max_share_price: {
          type: 'NUMBER',
          description: 'Optional maximum share price ceiling in the asset currency (filters latest_price <= max_share_price without computing share counts).',
        },
        budget: {
          type: 'NUMBER',
          description: 'Optional cash budget to compute whole/fractional share fit (must match budget_currency; never mixes USD and TRY).',
        },
        budget_currency: {
          type: 'STRING',
          enum: ['USD', 'TRY'],
          description: 'Currency of the cash budget (USD or TRY). Required when budget is set with market=ALL.',
        },
        min_score: {
          type: 'NUMBER',
          description: 'Optional minimum Screener composite score (0 to 10).',
        },
        max_rsi: {
          type: 'NUMBER',
          description: 'Optional maximum RSI(14) (e.g. 40 for oversold setups).',
        },
        trend: {
          type: 'STRING',
          enum: ['ABOVE_EMA200', 'BELOW_EMA200', 'ALL'],
          description: 'Optional EMA200 trend filter (default ALL).',
        },
        sort_by: {
          type: 'STRING',
          enum: ['composite_score', 'dividend_yield_pct', 'rsi_14', 'volume_ratio'],
          description: 'Sort metric (default composite_score; use dividend_yield_pct for income screens).',
        },
        limit: {
          type: 'INTEGER',
          description: 'Maximum assets to return (1 to 15, default 10).',
        },
      },
      required: ['market'],
    },
  },
  {
    name: 'get_multi_year_financials',
    description:
      'Fetch 5-year annual financial statements (Revenue, Operating Margin %, Net Income, Free Cash Flow, FCF/Net Income %, ROE %, Debt-to-Equity) and multi-year summary metrics (5Y Rev CAGR, Positive FCF years, 5Y Avg ROE, split-adjusted 5Y Median P/E) plus explicit accounting-basis eligibility & data_quality flags for 1 to 5 tickers.',
    parameters: {
      type: 'OBJECT',
      properties: {
        symbols: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'Array of 1 to 5 ticker symbols (e.g. ["AAPL", "MSFT"] or ["THYAO.IS", "BIMAS.IS"]).',
        },
      },
      required: ['symbols'],
    },
  },
];

const KNOWN_US_MONTHLY_DIVIDEND_SYMBOLS = new Set([
  'O', 'AGNC', 'MAIN', 'STAG', 'TRIN', 'ADC', 'EPR', 'GAIN', 'GLAD', 'GOOD', 'LAND',
  'LTC', 'ORC', 'PSEC', 'JEPI', 'JEPQ', 'SPYI', 'QQQI', 'DIVO', 'XYLD',
  'QYLD', 'RYLD', 'BND', 'AGG', 'LQD', 'TLT', 'HYG', 'JNK', 'PFF', 'SGOV', 'BIL',
]);

const ALLOWED_TOOL_KEYS: Record<CopilotToolName, Set<string>> = {
  get_portfolio_risk_summary: new Set([]),
  get_active_trade_signals: new Set(['market', 'max_age_days', 'limit']),
  get_ticker_deep_dive: new Set(['symbols']),
  get_market_regime_benchmarks: new Set([]),
  get_superinvestor_picks: new Set(['market', 'strategy', 'limit']),
  get_dividend_calendar: new Set(['market', 'days_ahead', 'holdings_only']),
  screen_assets: new Set([
    'market',
    'asset_class',
    'min_dividend_yield_pct',
    'monthly_dividends_only',
    'max_share_price',
    'budget',
    'budget_currency',
    'min_score',
    'max_rsi',
    'trend',
    'sort_by',
    'limit',
  ]),
  get_multi_year_financials: new Set(['symbols']),
};

export function validateToolArgs(
  name: string,
  rawArgs: unknown
): { ok: true; tool: CopilotToolName; args: Record<string, any> } | { ok: false; error: string } {
  if (!(name in ALLOWED_TOOL_KEYS)) {
    return { ok: false, error: `Unknown tool: ${name}` };
  }
  const tool = name as CopilotToolName;
  const obj = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? (rawArgs as Record<string, any>) : {};

  // Reject unknown fields strictly
  const allowed = ALLOWED_TOOL_KEYS[tool];
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      return { ok: false, error: `Unknown argument '${key}' for tool '${tool}'` };
    }
  }

  if (tool === 'get_active_trade_signals') {
    const market = String(obj.market || 'ALL').trim().toUpperCase();
    if (!['US', 'BIST', 'ALL'].includes(market)) {
      return { ok: false, error: `Invalid market '${market}'. Expected US, BIST, or ALL.` };
    }
    const rawAge = obj.max_age_days != null ? Number(obj.max_age_days) : 14;
    if (!Number.isFinite(rawAge) || rawAge < 1 || rawAge > 30) {
      return { ok: false, error: 'max_age_days must be between 1 and 30.' };
    }
    const rawLimit = obj.limit != null ? Number(obj.limit) : 10;
    if (!Number.isFinite(rawLimit) || rawLimit < 1 || rawLimit > 15) {
      return { ok: false, error: 'limit must be between 1 and 15.' };
    }
    return {
      ok: true,
      tool,
      args: { market, max_age_days: Math.round(rawAge), limit: Math.round(rawLimit) },
    };
  }

  if (tool === 'get_ticker_deep_dive' || tool === 'get_multi_year_financials') {
    if (!Array.isArray(obj.symbols) || obj.symbols.length === 0) {
      return { ok: false, error: 'symbols must be a non-empty array of 1 to 5 tickers.' };
    }
    if (obj.symbols.length > 5) {
      return { ok: false, error: 'symbols array cannot exceed 5 tickers.' };
    }
    const cleaned: string[] = [];
    for (const s of obj.symbols) {
      const clean = String(s || '').trim().toUpperCase().replace(/\.IS$/i, '');
      if (!/^[A-Z0-9.-]{1,12}$/.test(clean)) {
        return { ok: false, error: `Invalid ticker symbol '${s}'.` };
      }
      if (!cleaned.includes(clean)) cleaned.push(clean);
    }
    return { ok: true, tool, args: { symbols: cleaned } };
  }

  if (tool === 'get_superinvestor_picks') {
    const market = String(obj.market || 'ALL').trim().toUpperCase();
    if (!['US', 'BIST', 'ALL'].includes(market)) {
      return { ok: false, error: `Invalid market '${market}'. Expected US, BIST, or ALL.` };
    }
    const strategy = obj.strategy ? String(obj.strategy).trim() : 'ALL';
    if (
      ![
        'garp_conviction',
        'balanced_risk',
        'full_throttle',
        'quality_dividend',
        'buffett_value',
        'graham_defensive',
        'lynch_garp',
        'fisher_growth',
        'dreman_contrarian',
        'ken_fisher_ps',
        'klarman_deep_value',
        'ALL',
      ].includes(strategy)
    ) {
      return { ok: false, error: `Invalid strategy '${strategy}'.` };
    }
    const rawLimit = obj.limit != null ? Number(obj.limit) : 8;
    if (!Number.isFinite(rawLimit) || rawLimit < 1 || rawLimit > 15) {
      return { ok: false, error: 'limit must be between 1 and 15.' };
    }
    return { ok: true, tool, args: { market, strategy, limit: Math.round(rawLimit) } };
  }

  if (tool === 'get_dividend_calendar') {
    const market = String(obj.market || 'ALL').trim().toUpperCase();
    if (!['US', 'BIST', 'ALL'].includes(market)) {
      return { ok: false, error: `Invalid market '${market}'. Expected US, BIST, or ALL.` };
    }
    const rawDays = obj.days_ahead != null ? Number(obj.days_ahead) : 90;
    if (!Number.isFinite(rawDays) || rawDays < 1 || rawDays > 180) {
      return { ok: false, error: 'days_ahead must be between 1 and 180.' };
    }
    const holdingsOnly = Boolean(obj.holdings_only);
    return { ok: true, tool, args: { market, days_ahead: Math.round(rawDays), holdings_only: holdingsOnly } };
  }

  if (tool === 'screen_assets') {
    const market = String(obj.market || 'ALL').trim().toUpperCase();
    if (!['US', 'BIST', 'ALL'].includes(market)) {
      return { ok: false, error: `Invalid market '${market}'. Expected US, BIST, or ALL.` };
    }
    const assetClass = obj.asset_class ? String(obj.asset_class).trim().toLowerCase() : 'all';
    if (!['stock', 'etf', 'fund', 'all'].includes(assetClass)) {
      return { ok: false, error: `Invalid asset_class '${obj.asset_class}'.` };
    }
    const minYield = obj.min_dividend_yield_pct != null ? Number(obj.min_dividend_yield_pct) : null;
    if (minYield !== null && (!Number.isFinite(minYield) || minYield < 0 || minYield > 25)) {
      return { ok: false, error: 'min_dividend_yield_pct must be between 0 and 25.' };
    }
    const maxSharePrice = obj.max_share_price != null ? Number(obj.max_share_price) : null;
    if (maxSharePrice !== null && (!Number.isFinite(maxSharePrice) || maxSharePrice <= 0)) {
      return { ok: false, error: 'max_share_price must be a positive number.' };
    }
    const budget = obj.budget != null ? Number(obj.budget) : null;
    if (budget !== null && (!Number.isFinite(budget) || budget <= 0)) {
      return { ok: false, error: 'budget must be a positive number.' };
    }
    let budgetCurrency: 'USD' | 'TRY' | null = obj.budget_currency
      ? (String(obj.budget_currency).trim().toUpperCase() as 'USD' | 'TRY')
      : null;
    if (budgetCurrency !== null && !['USD', 'TRY'].includes(budgetCurrency)) {
      return { ok: false, error: `Invalid budget_currency '${budgetCurrency}'. Expected USD or TRY.` };
    }
    if (budget !== null && budgetCurrency === null) {
      if (market === 'US') budgetCurrency = 'USD';
      else if (market === 'BIST') budgetCurrency = 'TRY';
      else return { ok: false, error: 'budget_currency (USD or TRY) is required when budget is set with market=ALL.' };
    }
    const minScore = obj.min_score != null ? Number(obj.min_score) : null;
    if (minScore !== null && (!Number.isFinite(minScore) || minScore < 0 || minScore > 10)) {
      return { ok: false, error: 'min_score must be between 0 and 10.' };
    }
    const maxRsi = obj.max_rsi != null ? Number(obj.max_rsi) : null;
    if (maxRsi !== null && (!Number.isFinite(maxRsi) || maxRsi < 1 || maxRsi > 100)) {
      return { ok: false, error: 'max_rsi must be between 1 and 100.' };
    }
    const trend = obj.trend ? String(obj.trend).trim().toUpperCase() : 'ALL';
    if (!['ABOVE_EMA200', 'BELOW_EMA200', 'ALL'].includes(trend)) {
      return { ok: false, error: `Invalid trend '${trend}'.` };
    }
    const sortBy = obj.sort_by ? String(obj.sort_by).trim() : 'composite_score';
    if (!['composite_score', 'dividend_yield_pct', 'rsi_14', 'volume_ratio'].includes(sortBy)) {
      return { ok: false, error: `Invalid sort_by '${sortBy}'.` };
    }
    const rawLimit = obj.limit != null ? Number(obj.limit) : 10;
    if (!Number.isFinite(rawLimit) || rawLimit < 1 || rawLimit > 15) {
      return { ok: false, error: 'limit must be between 1 and 15.' };
    }
    return {
      ok: true,
      tool,
      args: {
        market,
        asset_class: assetClass === 'all' ? 'ALL' : assetClass,
        min_dividend_yield_pct: minYield,
        monthly_dividends_only: Boolean(obj.monthly_dividends_only),
        max_share_price: maxSharePrice,
        budget,
        budget_currency: budgetCurrency,
        min_score: minScore,
        max_rsi: maxRsi,
        trend,
        sort_by: sortBy,
        limit: Math.round(rawLimit),
      },
    };
  }

  return { ok: true, tool, args: {} };
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

async function runPortfolioRiskSummary(ctx: CopilotToolContext): Promise<CopilotToolExecutionResult> {
  const verifiedTickers: Record<string, string> = {};
  const [posRes, ordersRes, transfersRes] = await Promise.all([
    ctx.userSupabase
      .from('portfolio_positions')
      .select('asset_id, quantity, avg_entry_price, entry_date, stop_loss, target_price, bucket, assets(symbol, market, currency, sector)')
      .eq('is_open', true)
      .gt('quantity', 0)
      .order('updated_at', { ascending: false })
      .limit(50),
    ctx.userSupabase
      .from('portfolio_orders')
      .select('side, status, quantity, price, total_amount, currency')
      .order('executed_at', { ascending: false })
      .limit(500),
    ctx.userSupabase
      .from('portfolio_transfers')
      .select('transfer_type, amount, currency')
      .limit(200),
  ]);

  if (posRes.error) {
    throw new Error(`Portfolio query failed: ${posRes.error.message}`);
  }

  const positions = Array.isArray(posRes.data) ? posRes.data : [];
  const estimatedCashByCcy = computeEstimatedCashByCurrency(
    transfersRes.data || [],
    ordersRes.data || []
  );

  const posAssetIds = positions.map((p: any) => p.asset_id).filter(Boolean);
  const metricsMap = new Map<string, any>();
  if (posAssetIds.length > 0) {
    const { data: liveMetrics } = await ctx.publicSupabase
      .from('v_asset_screener')
      .select('asset_id, latest_price, rsi_14, ema_200, volume_ratio, composite_score, value_band, active_signal_strategy')
      .in('asset_id', posAssetIds);
    (liveMetrics || []).forEach((m: any) => metricsMap.set(String(m.asset_id), m));
  }

  const riskInputs: RiskPositionInput[] = [];
  const priceUnavailableSymbols: string[] = [];
  const compactPositions = positions.map((p: any) => {
    const rawSym = String(p.assets?.symbol || '?');
    const cleanSym = rawSym.replace(/\.IS$/i, '');
    verifiedTickers[cleanSym] = cleanSym;
    const market = String(p.assets?.market || 'BIST').toUpperCase();
    const currency = String(p.assets?.currency || (market === 'US' ? 'USD' : 'TRY')).toUpperCase();
    const m = metricsMap.get(String(p.asset_id));
    const latest = m?.latest_price != null && Number.isFinite(Number(m.latest_price)) && Number(m.latest_price) > 0
      ? Number(m.latest_price)
      : null;
    const ema200 = m?.ema_200 != null ? Number(m.ema_200) : null;
    const avg = Number(p.avg_entry_price) || 0;
    const qty = Number(p.quantity) || 0;
    const stop = p.stop_loss != null && Number(p.stop_loss) > 0 ? Number(p.stop_loss) : null;
    const pnlPct = latest !== null && avg > 0 ? Number((((latest - avg) / avg) * 100).toFixed(1)) : null;

    // Strict risk integrity: NEVER substitute entry price for missing live price
    if (latest !== null) {
      riskInputs.push({
        symbol: rawSym,
        market,
        currency,
        shares: qty,
        entryPrice: avg,
        currentPrice: latest,
        stopLoss: stop,
        bucket: p.bucket || 'swing',
        assetSector: p.assets?.sector || null,
      });
    } else {
      priceUnavailableSymbols.push(cleanSym);
    }

    return {
      symbol: cleanSym,
      market,
      currency,
      bucket: p.bucket || 'swing',
      qty,
      avgEntry: avg,
      livePrice: latest,
      priceUnavailable: latest === null,
      pnlPct,
      trend: latest !== null && ema200 !== null ? (latest >= ema200 ? 'ABOVE_EMA200' : 'BELOW_EMA200') : 'EMA200_NA',
      costAction: latest !== null && avg > 0 ? (latest < avg ? 'DCA_DOWN' : 'AVG_UP_IN_PROFIT') : 'NA',
      rsi: m?.rsi_14 != null ? Number(Number(m.rsi_14).toFixed(1)) : null,
      volRatio: m?.volume_ratio != null ? Number(Number(m.volume_ratio).toFixed(2)) : null,
      score: m?.composite_score != null ? Number(m.composite_score) : null,
      stopLoss: stop,
      breakevenGainNeededPct:
        p.bucket === 'recovery' && latest !== null && avg > latest
          ? Number((((avg - latest) / latest) * 100).toFixed(1))
          : null,
    };
  });

  const usdTryRate = ctx.usdTryRate && ctx.usdTryRate > 0 ? ctx.usdTryRate : 35.0;
  const spendableTry = Math.max(0, estimatedCashByCcy.TRY || 0);
  const spendableUsd = Math.max(0, estimatedCashByCcy.USD || 0);

  const riskSummary = calculatePortfolioRisk({
    positions: riskInputs,
    cashTry: spendableTry,
    cashUsd: spendableUsd,
    usdTryRate,
  });

  return {
    tool: 'get_portfolio_risk_summary',
    ok: true,
    sourceLabel: 'User Portfolio & Risk Desk (RLS)',
    verifiedTickers,
    data: {
      estimatedCashNote: 'Estimated from confirmed transfers & filled orders (negative raw deltas indicate unlogged historical deposits, NOT margin debt).',
      estimatedSpendableCash: {
        TRY: Number(spendableTry.toFixed(2)),
        USD: Number(spendableUsd.toFixed(2)),
      },
      riskDesk: {
        totalEquityTry: Math.round(riskSummary.totalEquityTry),
        totalRiskAtStopsTry: Math.round(riskSummary.totalStopRiskTry),
        totalRiskPct: Number(riskSummary.totalStopRiskPct.toFixed(2)),
        breachedStopsCount: riskSummary.breachedStops.length,
        breachedStops: riskSummary.breachedStops.map((b) => ({
          symbol: b.symbol,
          market: b.market,
          currentPrice: b.currentPrice,
          stopLoss: b.stopLoss,
          pnlFromEntryTry: Math.round(b.pnlFromEntryTry),
        })),
        unprotectedSwingCount: riskSummary.unprotectedSwingCount,
        recoveryNoStopCount: riskSummary.recoveryNoStopCount,
        priceUnavailableCount: priceUnavailableSymbols.length,
        priceUnavailableSymbols,
        riskCoverage: {
          pricedPositions: riskInputs.length,
          unpricedPositions: priceUnavailableSymbols.length,
          isPartial: priceUnavailableSymbols.length > 0,
        },
        warnings: riskSummary.warnings.map((w) => `${w.kind}: ${w.label} (${w.pct.toFixed(1)}% > ${w.threshold}%)`),
      },
      openPositionCount: compactPositions.length,
      positions: compactPositions,
    },
  };
}

async function runActiveTradeSignals(
  args: { market: 'US' | 'BIST' | 'ALL'; max_age_days: number; limit: number },
  ctx: CopilotToolContext
): Promise<CopilotToolExecutionResult> {
  const verifiedTickers: Record<string, string> = {};
  const now = ctx.now || new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const cutoffIso = new Date(now.getTime() - args.max_age_days * 86400000).toISOString().slice(0, 10);

  let q = ctx.publicSupabase
    .from('trade_signals')
    .select('asset_id, strategy, signal_date, entry_price, stop_loss, target_1, confidence_score, assets!inner(symbol, market, currency)')
    .eq('status', 'open')
    .gte('signal_date', cutoffIso)
    .lte('signal_date', todayIso);

  if (args.market === 'US' || args.market === 'BIST') {
    q = q.eq('assets.market', args.market);
  }

  const { data: openSignals, error } = await q
    .order('signal_date', { ascending: false })
    .order('confidence_score', { ascending: false })
    .limit(300);

  if (error) {
    throw new Error(`Trade signals query failed: ${error.message}`);
  }

  const rows = Array.isArray(openSignals) ? openSignals : [];

  // Enforce Pro/Admin gate inside tool executor (never leak symbols/levels to Free)
  if (!ctx.isProUnlocked) {
    return {
      tool: 'get_active_trade_signals',
      ok: true,
      sourceLabel: `Open ${args.market} Trade Signals (Pro-Gated)`,
      verifiedTickers,
      data: {
        proLocked: true,
        market: args.market,
        openSignalCount: rows.length,
        message: 'Live trade signals (symbols, entries, stops, targets) require a Pro or Pro+ subscription.',
      },
    };
  }

  // Fetch user estimated cash (RLS-scoped) for deterministic budget fit
  const [transfersRes, ordersRes] = await Promise.all([
    ctx.userSupabase.from('portfolio_transfers').select('transfer_type, amount, currency').limit(200),
    ctx.userSupabase.from('portfolio_orders').select('side, status, quantity, price, total_amount, currency').limit(500),
  ]);
  const estimatedCashByCcy = computeEstimatedCashByCurrency(transfersRes.data || [], ordersRes.data || []);

  // Dedupe by market:symbol and rank by freshness-weighted confidence
  const nowMs = now.getTime();
  const bestByKey = new Map<string, any>();
  for (const r of rows) {
    const a = Array.isArray(r.assets) ? r.assets[0] : r.assets;
    const market = String(a?.market || '').toUpperCase();
    const symbol = String(a?.symbol || '').replace(/\.IS$/i, '');
    const currency = String(a?.currency || (market === 'BIST' ? 'TRY' : 'USD')).toUpperCase();
    if (!symbol) continue;
    const sigDateStr = String(r.signal_date || '').slice(0, 10);
    const sigMs = /^\d{4}-\d{2}-\d{2}$/.test(sigDateStr) ? new Date(`${sigDateStr}T00:00:00Z`).getTime() : NaN;
    const ageDays = Number.isFinite(sigMs) ? Math.max(0, Math.floor((nowMs - sigMs) / 86400000)) : null;
    const conf = r.confidence_score != null && Number.isFinite(Number(r.confidence_score)) ? Number(r.confidence_score) : 0;
    const rankScore = conf - (ageDays ?? args.max_age_days) * 2;
    const key = `${market}:${symbol}`;
    const existing = bestByKey.get(key);
    if (!existing || rankScore > existing.rankScore) {
      bestByKey.set(key, { raw: r, symbol, market, currency, sigDateStr, ageDays, conf, rankScore });
    }
  }

  const top = Array.from(bestByKey.values())
    .sort((a, b) => (b.rankScore !== a.rankScore ? b.rankScore - a.rankScore : b.sigDateStr.localeCompare(a.sigDateStr)))
    .slice(0, args.limit);

  const assetIds = top.map((t) => t.raw.asset_id).filter(Boolean);
  const metricsMap = new Map<string, any>();
  if (assetIds.length > 0) {
    const { data: metrics } = await ctx.publicSupabase
      .from('v_asset_screener')
      .select('asset_id, latest_price, rsi_14, ema_200, volume_ratio, composite_score')
      .in('asset_id', assetIds);
    (metrics || []).forEach((m: any) => metricsMap.set(String(m.asset_id), m));
  }

  const formatted = top.map((item) => {
    verifiedTickers[item.symbol] = item.symbol;
    const m = metricsMap.get(String(item.raw.asset_id));
    const livePrice = m?.latest_price != null && Number(m.latest_price) > 0 ? Number(m.latest_price) : null;
    const ema200 = m?.ema_200 != null && Number(m.ema_200) > 0 ? Number(m.ema_200) : null;
    const estCash = Math.max(0, estimatedCashByCcy[item.currency] || 0);

    return {
      symbol: item.symbol,
      market: item.market,
      currency: item.currency,
      strategy: item.raw.strategy || 'Signal',
      signalDate: item.sigDateStr,
      ageDays: item.ageDays,
      confidence: item.conf,
      livePrice,
      entryPrice: item.raw.entry_price != null ? Number(item.raw.entry_price) : null,
      stopLoss: item.raw.stop_loss != null ? Number(item.raw.stop_loss) : null,
      target1: item.raw.target_1 != null ? Number(item.raw.target_1) : null,
      trend: livePrice !== null && ema200 !== null ? (livePrice >= ema200 ? 'ABOVE_EMA200' : 'BELOW_EMA200') : 'EMA200_NA',
      ema200,
      rsi: m?.rsi_14 != null ? Number(Number(m.rsi_14).toFixed(1)) : null,
      volRatio: m?.volume_ratio != null ? Number(Number(m.volume_ratio).toFixed(2)) : null,
      score: m?.composite_score != null ? Number(m.composite_score) : null,
      budgetFit:
        livePrice !== null && estCash > 0
          ? {
              estimatedCash: Number(estCash.toFixed(2)),
              currency: item.currency,
              wholeShares: Math.floor(estCash / livePrice),
              fractionalShares: Number((estCash / livePrice).toFixed(2)),
            }
          : null,
    };
  });

  return {
    tool: 'get_active_trade_signals',
    ok: true,
    sourceLabel: `Open ${args.market} Trade Signals`,
    verifiedTickers,
    data: {
      market: args.market,
      maxAgeDays: args.max_age_days,
      uniqueMatchingTickers: bestByKey.size,
      signals: formatted,
    },
  };
}

async function runTickerDeepDive(
  args: { symbols: string[] },
  ctx: CopilotToolContext
): Promise<CopilotToolExecutionResult> {
  const verifiedTickers: Record<string, string> = {};
  const orFilter = args.symbols.flatMap((s) => [`symbol.eq.${s}`, `symbol.eq.${s}.IS`]).join(',');

  const [screenerRes, catalystsRes] = await Promise.all([
    ctx.publicSupabase
      .from('v_asset_screener')
      .select(
        'asset_id, symbol, market, asset_class, currency, latest_price, rsi_14, ema_200, volume_ratio, pe_ratio, rev_growth_pct, operating_margin_pct, debt_to_equity_ratio, dividend_yield_pct, composite_score, value_band, active_signal_strategy'
      )
      .or(orFilter)
      .limit(5),
    ctx.publicSupabase
      .from('market_catalysts')
      .select('symbol, category, title, ai_verdict, ai_takeaway, impact_score, published_at')
      .or(orFilter)
      .order('published_at', { ascending: false })
      .limit(10),
  ]);

  const rows = Array.isArray(screenerRes.data) ? screenerRes.data : [];
  const catalysts = Array.isArray(catalystsRes.data) ? catalystsRes.data : [];

  const tickers = rows.map((r: any) => {
    const cleanSym = String(r.symbol || '').replace(/\.IS$/i, '');
    verifiedTickers[cleanSym] = cleanSym;
    const live = r.latest_price != null ? Number(r.latest_price) : null;
    const ema200 = r.ema_200 != null ? Number(r.ema_200) : null;
    const symCatalysts = catalysts
      .filter((c: any) => String(c.symbol || '').replace(/\.IS$/i, '') === cleanSym)
      .slice(0, 3)
      .map((c: any) => ({
        date: String(c.published_at || '').slice(0, 10),
        category: c.category,
        title: String(c.title || '').slice(0, 140),
        verdict: c.ai_verdict,
        impact: c.impact_score,
      }));

    return {
      symbol: cleanSym,
      market: r.market,
      currency: r.currency,
      livePrice: live,
      trend: live !== null && ema200 !== null ? (live >= ema200 ? 'ABOVE_EMA200' : 'BELOW_EMA200') : 'EMA200_NA',
      ema200,
      rsi: r.rsi_14 != null ? Number(Number(r.rsi_14).toFixed(1)) : null,
      volRatio: r.volume_ratio != null ? Number(Number(r.volume_ratio).toFixed(2)) : null,
      pe: r.pe_ratio != null ? Number(r.pe_ratio) : null,
      revGrowthPct: r.rev_growth_pct != null ? Number(r.rev_growth_pct) : null,
      opMarginPct: r.operating_margin_pct != null ? Number(r.operating_margin_pct) : null,
      debtToEquity: r.debt_to_equity_ratio != null ? Number(r.debt_to_equity_ratio) : null,
      dividendYieldPct: r.dividend_yield_pct != null ? Number(r.dividend_yield_pct) : null,
      score: r.composite_score != null ? Number(r.composite_score) : null,
      valueBand: r.value_band || null,
      activeSignal: ctx.isProUnlocked ? r.active_signal_strategy || null : r.active_signal_strategy ? 'PRO_LOCKED' : null,
      recentCatalysts: symCatalysts,
    };
  });

  return {
    tool: 'get_ticker_deep_dive',
    ok: true,
    sourceLabel: 'Live Asset Screener & KAP/News Catalysts',
    verifiedTickers,
    data: {
      requested: args.symbols,
      foundCount: tickers.length,
      tickers,
    },
  };
}

async function runMarketRegimeBenchmarks(ctx: CopilotToolContext): Promise<CopilotToolExecutionResult> {
  const { data: regimes, error } = await ctx.publicSupabase
    .from('market_regime')
    .select('market, date, regime, index_close')
    .order('date', { ascending: false })
    .limit(6);

  if (error) {
    throw new Error(`Market regime query failed: ${error.message}`);
  }

  const latestByMarket: Record<string, any> = {};
  for (const r of regimes || []) {
    if (!latestByMarket[r.market]) {
      latestByMarket[r.market] = {
        market: r.market,
        date: r.date,
        regime: r.regime,
        indexClose: r.index_close != null ? Number(r.index_close) : null,
      };
    }
  }

  return {
    tool: 'get_market_regime_benchmarks',
    ok: true,
    sourceLabel: 'Dual-Market Regime Engine',
    verifiedTickers: {},
    data: {
      regimes: Object.values(latestByMarket),
    },
  };
}

// Short-lived in-memory TTL cache (5 min) keyed by market so Superinvestor evaluations stay fast inside Copilot's 8s tool budget
const SUPERINVESTOR_CACHE_TTL_MS = 5 * 60 * 1000;
const superinvestorCache = new Map<string, { expiresAt: number; groups: EvaluatedStrategyGroup[] }>();

export function clearSuperinvestorToolCache(): void {
  superinvestorCache.clear();
}

async function runSuperinvestorPicks(
  args: { market: 'US' | 'BIST' | 'ALL'; strategy: StrategyId | 'ALL'; limit: number },
  ctx: CopilotToolContext
): Promise<CopilotToolExecutionResult> {
  const verifiedTickers: Record<string, string> = {};
  const nowMs = (ctx.now || new Date()).getTime();
  const cached = superinvestorCache.get(args.market);
  let evaluatedGroups: EvaluatedStrategyGroup[];

  if (cached && cached.expiresAt > nowMs) {
    evaluatedGroups = cached.groups;
  } else {
    let fundQuery = ctx.publicSupabase
      .from('asset_fundamentals')
      .select('asset_id, data, assets!inner(id, symbol, name, market, currency, sector, is_active)')
      .eq('assets.is_active', true);

    if (args.market === 'US' || args.market === 'BIST') {
      fundQuery = fundQuery.eq('assets.market', args.market);
    } else {
      fundQuery = fundQuery.in('assets.market', ['US', 'BIST']);
    }

    const [fundRes, scrRes] = await Promise.all([
      fundQuery.limit(1000),
      ctx.publicSupabase
        .from('v_asset_screener')
        .select('asset_id, latest_price, composite_score')
        .limit(1000),
    ]);

    if (fundRes.error) {
      throw new Error(`Superinvestor fundamentals query failed: ${fundRes.error.message}`);
    }

    const screenerMap = new Map<string, { latestPrice: number | null; compositeScore: number | null }>();
    for (const s of scrRes.data || []) {
      if (!s?.asset_id) continue;
      screenerMap.set(String(s.asset_id), {
        latestPrice: s.latest_price != null ? Number(s.latest_price) : null,
        compositeScore: s.composite_score != null ? Number(s.composite_score) : null,
      });
    }

    const rawAssets: RawFundamentalAsset[] = [];
    for (const row of fundRes.data || []) {
      const a = Array.isArray((row as any).assets) ? (row as any).assets[0] : (row as any).assets;
      if (!a?.id || !row.data) continue;
      const sc = screenerMap.get(String(a.id));
      rawAssets.push({
        assetId: String(a.id),
        symbol: String(a.symbol || ''),
        name: String(a.name || a.symbol || ''),
        market: String(a.market || 'US'),
        currency: String(a.currency || (a.market === 'BIST' ? 'TRY' : 'USD')),
        sector: a.sector ? String(a.sector) : null,
        compositeScore: sc?.compositeScore ?? null,
        latestPrice: sc?.latestPrice ?? null,
        fundamentalsData: row.data as Record<string, any>,
      });
    }

    evaluatedGroups = evaluateSuperinvestorStrategies(rawAssets, args.market);
    superinvestorCache.set(args.market, {
      expiresAt: nowMs + SUPERINVESTOR_CACHE_TTL_MS,
      groups: evaluatedGroups,
    });
  }

  const targetGroups =
    args.strategy === 'ALL'
      ? evaluatedGroups
      : evaluatedGroups.filter((g) => g.id === args.strategy);

  // Enforce Pro/Admin gate inside executor: Free gets top 5 with compositeScore = null
  const gated = applyStrategyTierGate(targetGroups, ctx.isProUnlocked, 5);

  const compactStrategies = gated.map((g) => {
    const cappedRows = g.rows.slice(0, args.limit).map((r) => {
      verifiedTickers[r.symbol] = r.symbol;
      return {
        symbol: r.symbol,
        market: r.market,
        sector: r.sector,
        passed: `${r.passedCount}/${r.totalCriteria}`,
        compositeScore: g.scoreLocked ? null : r.compositeScore,
        livePrice: r.latestPrice,
        currency: r.currency,
      };
    });
    return {
      id: g.id,
      name: g.name,
      totalMatches: g.totalCount,
      perfectMatches: g.perfectCount,
      scoreLocked: g.scoreLocked,
      lockedRowCount: g.lockedRowCount,
      topPicks: cappedRows,
    };
  });

  return {
    tool: 'get_superinvestor_picks',
    ok: true,
    sourceLabel: `Superinvestor Strategies (${args.market})`,
    verifiedTickers,
    data: {
      market: args.market,
      proUnlocked: ctx.isProUnlocked,
      strategies: compactStrategies,
    },
  };
}

async function runDividendCalendar(
  args: { market: 'US' | 'BIST' | 'ALL'; days_ahead: number; holdings_only: boolean },
  ctx: CopilotToolContext
): Promise<CopilotToolExecutionResult> {
  const verifiedTickers: Record<string, string> = {};
  const now = ctx.now || new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const endIso = new Date(now.getTime() + args.days_ahead * 86400000).toISOString().slice(0, 10);

  const posRes = await ctx.userSupabase
    .from('portfolio_positions')
    .select('asset_id, quantity, bucket, assets(symbol, market, currency)')
    .eq('is_open', true)
    .gt('quantity', 0)
    .limit(100);

  const heldAssetIds = Array.from(
    new Set((posRes.data || []).map((p: any) => p.asset_id).filter(Boolean))
  );

  if (args.holdings_only && heldAssetIds.length === 0) {
    return {
      tool: 'get_dividend_calendar',
      ok: true,
      sourceLabel: 'Dividend Calendar (Supabase asset_dividends)',
      verifiedTickers,
      data: {
        window: { from: todayIso, to: endIso, days_ahead: args.days_ahead },
        market: args.market,
        holdings_only: true,
        eventCount: 0,
        projectedTotalsByCurrency: {},
        events: [],
      },
    };
  }

  let divQuery = ctx.publicSupabase
    .from('asset_dividends')
    .select('asset_id, symbol, ex_date, payment_date, amount, net_amount, currency, yield_pct, is_confirmed, source')
    .gte('ex_date', todayIso)
    .lte('ex_date', endIso)
    .order('ex_date', { ascending: true });

  if (args.holdings_only && heldAssetIds.length > 0) {
    divQuery = divQuery.in('asset_id', heldAssetIds);
  }

  const divRes = await divQuery.limit(200);

  if (divRes.error) {
    throw new Error(`Dividend calendar query failed: ${divRes.error.message}`);
  }

  // Map user's open holdings by clean symbol
  const holdingBySym = new Map<string, { shares: number; bucket: string; market: string; currency: string }>();
  for (const p of posRes.data || []) {
    const a = Array.isArray((p as any).assets) ? (p as any).assets[0] : (p as any).assets;
    const cleanSym = String(a?.symbol || '').replace(/\.IS$/i, '').toUpperCase();
    if (!cleanSym) continue;
    holdingBySym.set(cleanSym, {
      shares: Number(p.quantity) || 0,
      bucket: String(p.bucket || 'swing'),
      market: String(a?.market || 'BIST').toUpperCase(),
      currency: String(a?.currency || (a?.market === 'US' ? 'USD' : 'TRY')).toUpperCase(),
    });
  }

  const projectedTotalsByCurrency: Record<string, number> = {};
  const events: any[] = [];

  for (const d of divRes.data || []) {
    const rawSym = String(d.symbol || '');
    const cleanSym = rawSym.replace(/\.IS$/i, '').toUpperCase();
    if (!cleanSym) continue;
    const isBist = rawSym.toUpperCase().endsWith('.IS') || String(d.currency || '').toUpperCase() === 'TRY';
    const market = isBist ? 'BIST' : 'US';
    if (args.market !== 'ALL' && market !== args.market) continue;

    const holding = holdingBySym.get(cleanSym);
    if (args.holdings_only && !holding) continue;

    const currency = String(d.currency || (isBist ? 'TRY' : 'USD')).toUpperCase();
    const divPerShare =
      d.net_amount != null && Number(d.net_amount) > 0
        ? Number(d.net_amount)
        : d.amount != null && Number(d.amount) > 0
        ? Number(d.amount)
        : null;

    let projectedIncome: number | null = null;
    if (holding && holding.shares > 0 && divPerShare !== null) {
      projectedIncome = Number((holding.shares * divPerShare).toFixed(2));
      projectedTotalsByCurrency[currency] = Number(
        ((projectedTotalsByCurrency[currency] || 0) + projectedIncome).toFixed(2)
      );
    }

    const src = String(d.source || '');
    const isPayDateInferredDeclared =
      !d.is_confirmed &&
      d.net_amount != null &&
      Number(d.net_amount) > 0 &&
      src.includes('PAY_DATE_INFERRED');
    const isConfirmed = Boolean(d.is_confirmed) || isPayDateInferredDeclared;
    const confirmationStatus = d.is_confirmed
      ? 'CONFIRMED'
      : isPayDateInferredDeclared
      ? 'CONFIRMED_PAY_DATE_T2_INFERRED'
      : 'UNCONFIRMED_ESTIMATE';

    verifiedTickers[cleanSym] = cleanSym;
    events.push({
      symbol: cleanSym,
      market,
      exDate: d.ex_date,
      paymentDate: d.payment_date || 'TBD',
      dividendPerShare: divPerShare,
      currency,
      yieldPct: d.yield_pct != null ? Number(Number(d.yield_pct).toFixed(2)) : null,
      isConfirmed,
      confirmationStatus,
      heldShares: holding ? holding.shares : 0,
      holdingBucket: holding ? holding.bucket : null,
      isDividendOrCoreBucket: holding ? holding.bucket === 'dividend' || holding.bucket === 'core' : false,
      estimatedProjectedIncome: projectedIncome,
    });
  }

  return {
    tool: 'get_dividend_calendar',
    ok: true,
    sourceLabel: `Upcoming Dividend Calendar (${args.days_ahead}d)`,
    verifiedTickers,
    data: {
      window: { from: todayIso, to: endIso, market: args.market },
      projectionNote:
        'Projected income (shares x net dividend per share) is an estimate; currencies are kept separate (never add TRY and USD directly). Missing payment dates are marked TBD.',
      estimatedProjectedTotalsByCurrency: projectedTotalsByCurrency,
      eventCount: events.length,
      events: events.slice(0, 25),
    },
  };
}

async function runScreenAssets(
  args: {
    market: string;
    asset_class: string;
    min_dividend_yield_pct: number | null;
    monthly_dividends_only: boolean;
    max_share_price: number | null;
    budget: number | null;
    budget_currency: 'USD' | 'TRY' | null;
    min_score: number | null;
    max_rsi: number | null;
    trend: string;
    sort_by: string;
    limit: number;
  },
  ctx: CopilotToolContext
): Promise<CopilotToolExecutionResult> {
  let query = ctx.publicSupabase
    .from('v_asset_screener')
    .select(
      'symbol, name, asset_class, market, currency, sector, latest_price, ema_200, rsi_14, volume_ratio, pe_ratio, dividend_yield_pct, composite_score'
    )
    .not('latest_price', 'is', null)
    .gt('latest_price', 0);

  if (args.market !== 'ALL') {
    query = query.eq('market', args.market);
  }
  if (args.asset_class !== 'ALL' && !args.monthly_dividends_only) {
    query = query.eq('asset_class', args.asset_class);
  }
  if (args.monthly_dividends_only) {
    query = query.in('symbol', Array.from(KNOWN_US_MONTHLY_DIVIDEND_SYMBOLS));
  }
  if (args.min_dividend_yield_pct !== null) {
    query = query.gte('dividend_yield_pct', args.min_dividend_yield_pct);
  }
  if (args.min_dividend_yield_pct !== null || args.sort_by === 'dividend_yield_pct' || args.monthly_dividends_only) {
    // Guard against bogus foreign-currency ADR dividend yields (e.g. > 25%)
    query = query.lte('dividend_yield_pct', 25);
  }
  if (args.max_share_price !== null) {
    query = query.lte('latest_price', args.max_share_price);
  }
  if (args.min_score !== null) {
    query = query.gte('composite_score', args.min_score);
  }
  if (args.max_rsi !== null) {
    query = query.lte('rsi_14', args.max_rsi);
  }

  const ascending = args.sort_by === 'rsi_14';
  const { data: rows, error } = await query
    .order(args.sort_by, { ascending, nullsFirst: false })
    .limit(60);

  if (error) {
    throw new Error(`Screener query failed: ${error.message}`);
  }

  const verifiedTickers: Record<string, string> = {};
  const matches: any[] = [];

  for (const r of rows || []) {
    const cleanSym = String(r.symbol || '').replace(/\.IS$/i, '').toUpperCase();
    if (!cleanSym) continue;
    const price = r.latest_price != null ? Number(r.latest_price) : null;
    if (price === null || price <= 0) continue;

    const divYield = r.dividend_yield_pct != null ? Number(r.dividend_yield_pct) : null;
    if (
      (args.min_dividend_yield_pct !== null || args.sort_by === 'dividend_yield_pct' || args.monthly_dividends_only) &&
      divYield !== null &&
      divYield > 25
    ) {
      continue;
    }

    const ema200 = r.ema_200 != null ? Number(r.ema_200) : null;
    const trendLabel = ema200 !== null ? (price >= ema200 ? 'ABOVE_EMA200' : 'BELOW_EMA200') : 'UNKNOWN';
    if (args.trend !== 'ALL' && trendLabel !== args.trend) continue;

    const isKnownMonthly = KNOWN_US_MONTHLY_DIVIDEND_SYMBOLS.has(cleanSym);
    if (args.monthly_dividends_only && !isKnownMonthly) continue;

    const assetCurrency = String(r.currency || (r.market === 'US' ? 'USD' : 'TRY')).toUpperCase();
    let budgetFit: Record<string, any> | null = null;
    if (args.budget !== null && args.budget_currency !== null) {
      if (args.budget_currency === assetCurrency) {
        budgetFit = {
          budget: args.budget,
          currency: args.budget_currency,
          wholeShares: Math.floor(args.budget / price),
          fractionalShares: Number((args.budget / price).toFixed(2)),
        };
      } else {
        budgetFit = {
          budget: args.budget,
          currency: args.budget_currency,
          assetCurrency,
          currencyMismatch: true,
          wholeShares: null,
          fractionalShares: null,
          note: `Budget is in ${args.budget_currency} while ${cleanSym} trades in ${assetCurrency}; skipped cross-currency share math.`,
        };
      }
    }

    verifiedTickers[cleanSym] = cleanSym;
    matches.push({
      symbol: cleanSym,
      name: r.name || cleanSym,
      assetClass: r.asset_class || 'stock',
      market: String(r.market || args.market).toUpperCase(),
      currency: assetCurrency,
      sector: r.sector || null,
      livePrice: Number(price.toFixed(2)),
      dividendYieldPct: divYield !== null ? Number(divYield.toFixed(2)) : null,
      payoutFrequency: isKnownMonthly
        ? 'KNOWN_MONTHLY_PAYER'
        : divYield !== null && divYield > 0
        ? 'QUARTERLY_OR_ANNUAL'
        : 'NONE',
      compositeScore: r.composite_score != null ? Number(Number(r.composite_score).toFixed(1)) : null,
      rsi14: r.rsi_14 != null ? Number(Number(r.rsi_14).toFixed(1)) : null,
      volRatio: r.volume_ratio != null ? Number(Number(r.volume_ratio).toFixed(2)) : null,
      peRatio: r.pe_ratio != null ? Number(Number(r.pe_ratio).toFixed(1)) : null,
      trend: trendLabel,
      budgetFit,
    });

    if (matches.length >= args.limit) break;
  }

  return {
    tool: 'screen_assets',
    ok: true,
    sourceLabel: `Market Screener (${args.market}${args.monthly_dividends_only ? ' · Monthly Dividends' : ''})`,
    verifiedTickers,
    data: {
      filters: args,
      matchCount: matches.length,
      matches,
    },
  };
}

async function runMultiYearFinancials(
  args: { symbols: string[] },
  ctx: CopilotToolContext
): Promise<CopilotToolExecutionResult> {
  const candidates: string[] = [];
  for (const raw of args.symbols) {
    const clean = raw.trim().toUpperCase().replace(/\.IS$/i, '');
    candidates.push(clean, `${clean}.IS`);
  }

  const [{ data: stmtRows }, { data: summaryRows }] = await Promise.all([
    ctx.publicSupabase
      .from('financial_statements')
      .select(
        'symbol, period_end, fiscal_period, accounting_basis, currency, revenue, operating_margin_pct, net_income, free_cash_flow, roe_pct, debt_to_equity'
      )
      .in('symbol', candidates)
      .eq('period_type', 'annual')
      .order('period_end', { ascending: false })
      .limit(40),
    ctx.publicSupabase
      .from('v_multi_year_fundamentals')
      .select(
        'symbol, accounting_basis, annual_years, latest_period_end, rev_cagr_5y_pct, fcf_reported_years_5y, fcf_positive_years_5y, roe_reported_years_5y, avg_roe_5y_pct, min_roe_5y_pct, pe_valid_years_5y, pe_median_5y'
      )
      .in('symbol', candidates)
      .limit(10),
  ]);

  const stmtsBySym = new Map<string, any[]>();
  for (const r of stmtRows || []) {
    const k = String(r.symbol || '').toUpperCase();
    const list = stmtsBySym.get(k) || [];
    list.push(r);
    stmtsBySym.set(k, list);
  }
  const summaryBySym = new Map<string, any>();
  for (const s of summaryRows || []) {
    summaryBySym.set(String(s.symbol || '').toUpperCase(), s);
  }

  const verifiedTickers: Record<string, string> = {};
  const results = args.symbols.map((raw) => {
    const clean = raw.trim().toUpperCase().replace(/\.IS$/i, '');
    const canonical = stmtsBySym.has(clean)
      ? clean
      : stmtsBySym.has(`${clean}.IS`)
        ? `${clean}.IS`
        : summaryBySym.has(clean)
          ? clean
          : clean;
    if (stmtsBySym.has(canonical) || summaryBySym.has(canonical)) {
      verifiedTickers[clean] = canonical;
    }
    return buildMultiYearFinancialsSummary(
      canonical,
      stmtsBySym.get(canonical) || [],
      summaryBySym.get(canonical) || null
    );
  });

  return {
    tool: 'get_multi_year_financials',
    ok: true,
    sourceLabel: 'Multi-Year Financial Statements & Fundamentals (SEC EDGAR / İş Yatırım)',
    verifiedTickers,
    data: { tickers: results },
  };
}

export async function executeCopilotTool(
  rawName: string,
  rawArgs: unknown,
  ctx: CopilotToolContext
): Promise<CopilotToolExecutionResult> {
  const validated = validateToolArgs(rawName, rawArgs);
  if (!validated.ok) {
    return {
      tool: (rawName as CopilotToolName) || 'get_market_regime_benchmarks',
      ok: false,
      sourceLabel: rawName,
      verifiedTickers: {},
      data: { error: validated.error },
      error: validated.error,
    };
  }

  const timeoutMs = ctx.toolTimeoutMs ?? 8000;
  try {
    if (validated.tool === 'get_portfolio_risk_summary') {
      return await withTimeout(runPortfolioRiskSummary(ctx), timeoutMs, validated.tool);
    }
    if (validated.tool === 'get_active_trade_signals') {
      return await withTimeout(
        runActiveTradeSignals(validated.args as any, ctx),
        timeoutMs,
        validated.tool
      );
    }
    if (validated.tool === 'get_ticker_deep_dive') {
      return await withTimeout(
        runTickerDeepDive(validated.args as any, ctx),
        timeoutMs,
        validated.tool
      );
    }
    if (validated.tool === 'get_superinvestor_picks') {
      return await withTimeout(
        runSuperinvestorPicks(validated.args as any, ctx),
        timeoutMs,
        validated.tool
      );
    }
    if (validated.tool === 'get_dividend_calendar') {
      return await withTimeout(
        runDividendCalendar(validated.args as any, ctx),
        timeoutMs,
        validated.tool
      );
    }
    if (validated.tool === 'screen_assets') {
      return await withTimeout(
        runScreenAssets(validated.args as any, ctx),
        timeoutMs,
        validated.tool
      );
    }
    if (validated.tool === 'get_multi_year_financials') {
      return await withTimeout(
        runMultiYearFinancials(validated.args as any, ctx),
        timeoutMs,
        validated.tool
      );
    }
    return await withTimeout(runMarketRegimeBenchmarks(ctx), timeoutMs, validated.tool);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Tool execution error';
    return {
      tool: validated.tool,
      ok: false,
      sourceLabel: validated.tool,
      verifiedTickers: {},
      data: { error: `Data temporarily unavailable (${msg}). Do not guess or fabricate values.` },
      error: msg,
    };
  }
}
