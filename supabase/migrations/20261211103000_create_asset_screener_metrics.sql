-- Migration: Flatten screener fundamental metrics into public.asset_screener_metrics
-- Eliminates TOASTed JSONB decompression on every v_asset_screener query (~2.9s -> ~120ms)
-- while keeping prices, indicators, and open trade signals 100% live.

CREATE TABLE IF NOT EXISTS public.asset_screener_metrics (
    asset_id UUID PRIMARY KEY REFERENCES public.assets(id) ON DELETE CASCADE,
    symbol VARCHAR(20) NOT NULL,
    pe_ratio NUMERIC,
    rev_growth_pct NUMERIC,
    eps_growth_pct NUMERIC,
    operating_margin_pct NUMERIC,
    roe_pct NUMERIC,
    debt_to_equity_ratio NUMERIC,
    dividend_yield_pct NUMERIC,
    expense_ratio_pct NUMERIC,
    aum NUMERIC,
    market_cap NUMERIC,
    target_mean NUMERIC,
    fundamentals_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.asset_screener_metrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read asset_screener_metrics" ON public.asset_screener_metrics;
CREATE POLICY "Public read asset_screener_metrics"
    ON public.asset_screener_metrics
    FOR SELECT
    TO anon, authenticated
    USING (TRUE);

-- Trigger function to keep asset_screener_metrics synced on every asset_fundamentals upsert
CREATE OR REPLACE FUNCTION public.sync_asset_screener_metrics_from_fundamentals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_asset_id UUID;
BEGIN
    v_asset_id := NEW.asset_id;
    IF v_asset_id IS NULL AND NEW.symbol IS NOT NULL THEN
        SELECT id INTO v_asset_id
        FROM public.assets
        WHERE UPPER(REPLACE(symbol, '.IS', '')) = UPPER(REPLACE(NEW.symbol, '.IS', ''))
        LIMIT 1;
    END IF;

    IF v_asset_id IS NULL THEN
        RETURN NEW;
    END IF;

    INSERT INTO public.asset_screener_metrics (
        asset_id, symbol, pe_ratio, rev_growth_pct, eps_growth_pct,
        operating_margin_pct, roe_pct, debt_to_equity_ratio,
        dividend_yield_pct, expense_ratio_pct, aum, market_cap,
        target_mean, fundamentals_updated_at
    )
    VALUES (
        v_asset_id,
        NEW.symbol,
        NULLIF((NEW.data->'keyData'->>'trailingPE')::NUMERIC, 0),
        (NEW.data->'keyData'->>'revenueGrowthPct')::NUMERIC,
        (NEW.data->'keyData'->>'earningsGrowthPct')::NUMERIC,
        (NEW.data->'keyData'->>'operatingMarginPct')::NUMERIC,
        (NEW.data->'keyData'->>'roePct')::NUMERIC,
        (NEW.data->'keyData'->>'debtToEquityRatio')::NUMERIC,
        (NEW.data->'keyData'->>'dividendYield')::NUMERIC,
        (NEW.data->'keyData'->>'expenseRatioPct')::NUMERIC,
        (NEW.data->'keyData'->>'aum')::NUMERIC,
        (NEW.data->'keyData'->>'marketCap')::NUMERIC,
        (NEW.data->'analysts'->>'targetMean')::NUMERIC,
        COALESCE(NEW.updated_at, NOW())
    )
    ON CONFLICT (asset_id) DO UPDATE SET
        symbol = EXCLUDED.symbol,
        pe_ratio = EXCLUDED.pe_ratio,
        rev_growth_pct = EXCLUDED.rev_growth_pct,
        eps_growth_pct = EXCLUDED.eps_growth_pct,
        operating_margin_pct = EXCLUDED.operating_margin_pct,
        roe_pct = EXCLUDED.roe_pct,
        debt_to_equity_ratio = EXCLUDED.debt_to_equity_ratio,
        dividend_yield_pct = EXCLUDED.dividend_yield_pct,
        expense_ratio_pct = EXCLUDED.expense_ratio_pct,
        aum = EXCLUDED.aum,
        market_cap = EXCLUDED.market_cap,
        target_mean = EXCLUDED.target_mean,
        fundamentals_updated_at = EXCLUDED.fundamentals_updated_at;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_asset_screener_metrics ON public.asset_fundamentals;
CREATE TRIGGER trg_sync_asset_screener_metrics
    AFTER INSERT OR UPDATE ON public.asset_fundamentals
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_asset_screener_metrics_from_fundamentals();

-- One-time backfill from existing asset_fundamentals
INSERT INTO public.asset_screener_metrics (
    asset_id, symbol, pe_ratio, rev_growth_pct, eps_growth_pct,
    operating_margin_pct, roe_pct, debt_to_equity_ratio,
    dividend_yield_pct, expense_ratio_pct, aum, market_cap,
    target_mean, fundamentals_updated_at
)
SELECT
    af.asset_id,
    af.symbol,
    NULLIF((af.data->'keyData'->>'trailingPE')::NUMERIC, 0),
    (af.data->'keyData'->>'revenueGrowthPct')::NUMERIC,
    (af.data->'keyData'->>'earningsGrowthPct')::NUMERIC,
    (af.data->'keyData'->>'operatingMarginPct')::NUMERIC,
    (af.data->'keyData'->>'roePct')::NUMERIC,
    (af.data->'keyData'->>'debtToEquityRatio')::NUMERIC,
    (af.data->'keyData'->>'dividendYield')::NUMERIC,
    (af.data->'keyData'->>'expenseRatioPct')::NUMERIC,
    (af.data->'keyData'->>'aum')::NUMERIC,
    (af.data->'keyData'->>'marketCap')::NUMERIC,
    (af.data->'analysts'->>'targetMean')::NUMERIC,
    COALESCE(af.updated_at, NOW())
FROM public.asset_fundamentals af
WHERE af.asset_id IS NOT NULL
ON CONFLICT (asset_id) DO UPDATE SET
    pe_ratio = EXCLUDED.pe_ratio,
    rev_growth_pct = EXCLUDED.rev_growth_pct,
    eps_growth_pct = EXCLUDED.eps_growth_pct,
    operating_margin_pct = EXCLUDED.operating_margin_pct,
    roe_pct = EXCLUDED.roe_pct,
    debt_to_equity_ratio = EXCLUDED.debt_to_equity_ratio,
    dividend_yield_pct = EXCLUDED.dividend_yield_pct,
    expense_ratio_pct = EXCLUDED.expense_ratio_pct,
    aum = EXCLUDED.aum,
    market_cap = EXCLUDED.market_cap,
    target_mean = EXCLUDED.target_mean,
    fundamentals_updated_at = EXCLUDED.fundamentals_updated_at;

-- Point v_asset_screener at flat asset_screener_metrics (zero JSONB decompression)
CREATE OR REPLACE VIEW public.v_asset_screener
WITH (security_invoker = true) AS
WITH base AS (
    SELECT
        lp.asset_id,
        lp.symbol,
        lp.name,
        lp.asset_class,
        lp.market,
        lp.currency,
        lp.sector,
        lp.is_active,
        lp.latest_date,
        lp.latest_price,
        lp.volume,
        lp.ema_20,
        lp.ema_50,
        lp.ema_200,
        lp.rsi_14,
        lp.atr_14,
        lp.volume_ratio,
        lp.high_52w,
        lp.low_52w,
        CASE
            WHEN lp.latest_price IS NOT NULL AND lp.latest_price > 0 AND lp.atr_14 IS NOT NULL
            THEN ROUND((lp.atr_14 / lp.latest_price) * 100.0, 2)
            ELSE NULL
        END AS atr_pct,
        CASE
            WHEN lp.high_52w IS NOT NULL AND lp.high_52w > 0 AND lp.latest_price IS NOT NULL
            THEN ROUND(((lp.latest_price - lp.high_52w) / lp.high_52w) * 100.0, 2)
            ELSE NULL
        END AS high_52w_dist_pct,
        m.pe_ratio,
        m.rev_growth_pct,
        m.eps_growth_pct,
        m.operating_margin_pct,
        m.roe_pct,
        m.debt_to_equity_ratio,
        m.dividend_yield_pct,
        m.expense_ratio_pct,
        m.aum,
        m.market_cap,
        CASE
            WHEN m.target_mean IS NOT NULL AND lp.latest_price IS NOT NULL AND lp.latest_price > 0
            THEN ROUND(((m.target_mean - lp.latest_price) / lp.latest_price) * 100.0, 2)
            ELSE NULL
        END AS analyst_upside_pct,
        m.fundamentals_updated_at,
        sig.strategy AS active_signal_strategy,
        sig.confidence_score AS active_signal_confidence,
        sig.risk_reward_ratio AS active_signal_rr
    FROM public.v_latest_prices lp
    LEFT JOIN public.asset_screener_metrics m
        ON m.asset_id = lp.asset_id
    LEFT JOIN LATERAL (
        SELECT ts.strategy, ts.confidence_score, ts.risk_reward_ratio
        FROM public.trade_signals ts
        WHERE ts.asset_id = lp.asset_id
          AND ts.status = 'open'
        ORDER BY ts.signal_date DESC, ts.created_at DESC
        LIMIT 1
    ) sig ON TRUE
    WHERE lp.is_active = TRUE
),
components AS (
    SELECT
        b.*,
        CASE WHEN b.asset_class = 'stock' AND b.rev_growth_pct IS NOT NULL THEN
            LEAST(10.0, GREATEST(0.0,
                ((b.rev_growth_pct - (CASE WHEN b.market = 'BIST' THEN 0.0 ELSE -20.0 END))
                / (CASE WHEN b.market = 'BIST' THEN 120.0 ELSE 70.0 END)) * 10.0))
        END AS g_rev,
        CASE WHEN b.asset_class = 'stock' AND b.eps_growth_pct IS NOT NULL THEN
            LEAST(10.0, GREATEST(0.0,
                ((b.eps_growth_pct - (CASE WHEN b.market = 'BIST' THEN 0.0 ELSE -20.0 END))
                / (CASE WHEN b.market = 'BIST' THEN 120.0 ELSE 70.0 END)) * 10.0))
        END AS g_eps,
        CASE WHEN b.asset_class = 'stock' AND b.operating_margin_pct IS NOT NULL THEN
            LEAST(10.0, GREATEST(0.0, (b.operating_margin_pct / 40.0) * 10.0))
        END AS s_margin,
        CASE WHEN b.asset_class = 'stock' AND b.roe_pct IS NOT NULL THEN
            LEAST(10.0, GREATEST(0.0, (b.roe_pct / 30.0) * 10.0))
        END AS s_roe,
        CASE WHEN b.asset_class = 'stock' AND b.debt_to_equity_ratio IS NOT NULL AND b.debt_to_equity_ratio >= 0 THEN
            LEAST(10.0, GREATEST(0.0, (1.0 - (b.debt_to_equity_ratio / 2.0)) * 10.0))
        END AS s_de,
        CASE WHEN b.asset_class = 'stock' AND b.pe_ratio IS NOT NULL AND b.pe_ratio > 0 THEN
            LEAST(10.0, GREATEST(0.0,
                (1.0 - ((b.pe_ratio - (CASE WHEN b.market = 'BIST' THEN 3.0 ELSE 5.0 END))
                / (CASE WHEN b.market = 'BIST' THEN 22.0 ELSE 45.0 END))) * 10.0))
        END AS v_pe,
        CASE WHEN b.asset_class = 'stock' AND b.analyst_upside_pct IS NOT NULL THEN
            LEAST(10.0, GREATEST(0.0, ((b.analyst_upside_pct + 15.0) / 50.0) * 10.0))
        END AS v_up
    FROM base b
),
pillars AS (
    SELECT
        c.asset_id, c.symbol, c.name, c.asset_class, c.market, c.currency, c.sector, c.is_active,
        c.latest_date, c.latest_price, c.volume, c.ema_20, c.ema_50, c.ema_200, c.rsi_14, c.atr_14,
        c.volume_ratio, c.high_52w, c.low_52w, c.atr_pct, c.high_52w_dist_pct,
        c.pe_ratio, c.rev_growth_pct, c.eps_growth_pct, c.operating_margin_pct, c.roe_pct,
        c.debt_to_equity_ratio, c.dividend_yield_pct, c.expense_ratio_pct, c.aum, c.market_cap,
        c.analyst_upside_pct, c.fundamentals_updated_at,
        c.active_signal_strategy, c.active_signal_confidence, c.active_signal_rr,
        CASE WHEN (c.g_rev IS NOT NULL OR c.g_eps IS NOT NULL) THEN
            ROUND((COALESCE(c.g_rev, 0) + COALESCE(c.g_eps, 0)) / ((CASE WHEN c.g_rev IS NOT NULL THEN 1 ELSE 0 END) + (CASE WHEN c.g_eps IS NOT NULL THEN 1 ELSE 0 END)), 2)
        END AS growth_score,
        CASE WHEN (c.s_margin IS NOT NULL OR c.s_roe IS NOT NULL OR c.s_de IS NOT NULL) THEN
            ROUND((COALESCE(c.s_margin, 0) + COALESCE(c.s_roe, 0) + COALESCE(c.s_de, 0)) / ((CASE WHEN c.s_margin IS NOT NULL THEN 1 ELSE 0 END) + (CASE WHEN c.s_roe IS NOT NULL THEN 1 ELSE 0 END) + (CASE WHEN c.s_de IS NOT NULL THEN 1 ELSE 0 END)), 2)
        END AS strength_score,
        CASE WHEN (c.v_pe IS NOT NULL OR c.v_up IS NOT NULL) THEN
            ROUND((COALESCE(c.v_pe, 0) + COALESCE(c.v_up, 0)) / ((CASE WHEN c.v_pe IS NOT NULL THEN 1 ELSE 0 END) + (CASE WHEN c.v_up IS NOT NULL THEN 1 ELSE 0 END)), 2)
        END AS value_score
    FROM components c
)
SELECT
    p.*,
    CASE
        WHEN p.value_score IS NULL THEN NULL
        WHEN p.value_score >= 7.0 THEN 'Undervalued'
        WHEN p.value_score >= 4.0 THEN 'Fair'
        ELSE 'Pricey'
    END AS value_band,
    CASE
        WHEN ((CASE WHEN p.growth_score IS NOT NULL THEN 1 ELSE 0 END)
            + (CASE WHEN p.strength_score IS NOT NULL THEN 1 ELSE 0 END)
            + (CASE WHEN p.value_score IS NOT NULL THEN 1 ELSE 0 END)) < 2
        THEN NULL
        ELSE ROUND(
            (
                COALESCE(p.growth_score * 0.40, 0)
                + COALESCE(p.strength_score * 0.35, 0)
                + COALESCE(p.value_score * 0.25, 0)
            ) / (
                (CASE WHEN p.growth_score IS NOT NULL THEN 0.40 ELSE 0 END)
                + (CASE WHEN p.strength_score IS NOT NULL THEN 0.35 ELSE 0 END)
                + (CASE WHEN p.value_score IS NOT NULL THEN 0.25 ELSE 0 END)
            ),
            1
        )
    END AS composite_score
FROM pillars p;
