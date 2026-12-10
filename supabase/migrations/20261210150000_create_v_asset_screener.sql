-- Migration: Create v_asset_screener unified view for MarketPulse Screener & Compare tab
-- Combines v_latest_prices, asset_fundamentals, and open trade_signals with 0-10 equity pillar scores.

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
        -- Normalized fundamental fields from JSONB
        NULLIF((af.data->'keyData'->>'trailingPE')::NUMERIC, 0) AS pe_ratio,
        (af.data->'keyData'->>'revenueGrowthPct')::NUMERIC AS rev_growth_pct,
        (af.data->'keyData'->>'earningsGrowthPct')::NUMERIC AS eps_growth_pct,
        (af.data->'keyData'->>'operatingMarginPct')::NUMERIC AS operating_margin_pct,
        (af.data->'keyData'->>'roePct')::NUMERIC AS roe_pct,
        (af.data->'keyData'->>'debtToEquityRatio')::NUMERIC AS debt_to_equity_ratio,
        (af.data->'keyData'->>'dividendYield')::NUMERIC AS dividend_yield_pct,
        (af.data->'keyData'->>'expenseRatioPct')::NUMERIC AS expense_ratio_pct,
        (af.data->'keyData'->>'aum')::NUMERIC AS aum,
        (af.data->'keyData'->>'marketCap')::NUMERIC AS market_cap,
        CASE
            WHEN (af.data->'analysts'->>'targetMean')::NUMERIC IS NOT NULL
             AND lp.latest_price IS NOT NULL AND lp.latest_price > 0
            THEN ROUND((((af.data->'analysts'->>'targetMean')::NUMERIC - lp.latest_price) / lp.latest_price) * 100.0, 2)
            ELSE NULL
        END AS analyst_upside_pct,
        af.updated_at AS fundamentals_updated_at,
        sig.strategy AS active_signal_strategy,
        sig.confidence_score AS active_signal_confidence,
        sig.risk_reward_ratio AS active_signal_rr
    FROM public.v_latest_prices lp
    LEFT JOIN public.asset_fundamentals af
        ON af.asset_id = lp.asset_id
        OR UPPER(af.symbol) = UPPER(REPLACE(lp.symbol, '.IS', ''))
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
pillars AS (
    SELECT
        b.*,
        -- Growth Pillar (stocks only; BIST 0..120%, US -20..50%)
        CASE WHEN b.asset_class = 'stock' THEN
            (
                SELECT ROUND(AVG(val), 2)
                FROM (VALUES
                    (CASE WHEN b.rev_growth_pct IS NOT NULL THEN
                        LEAST(10.0, GREATEST(0.0,
                            ((b.rev_growth_pct - (CASE WHEN b.market = 'BIST' THEN 0.0 ELSE -20.0 END))
                            / (CASE WHEN b.market = 'BIST' THEN 120.0 ELSE 70.0 END)) * 10.0))
                     END),
                    (CASE WHEN b.eps_growth_pct IS NOT NULL THEN
                        LEAST(10.0, GREATEST(0.0,
                            ((b.eps_growth_pct - (CASE WHEN b.market = 'BIST' THEN 0.0 ELSE -20.0 END))
                            / (CASE WHEN b.market = 'BIST' THEN 120.0 ELSE 70.0 END)) * 10.0))
                     END)
                ) AS g(val)
                WHERE val IS NOT NULL
            )
        ELSE NULL END AS growth_score,
        -- Strength Pillar (stocks only: Margin 0..40%, ROE 0..30%, D/E 0..2 inverted)
        CASE WHEN b.asset_class = 'stock' THEN
            (
                SELECT ROUND(AVG(val), 2)
                FROM (VALUES
                    (CASE WHEN b.operating_margin_pct IS NOT NULL THEN
                        LEAST(10.0, GREATEST(0.0, (b.operating_margin_pct / 40.0) * 10.0))
                     END),
                    (CASE WHEN b.roe_pct IS NOT NULL THEN
                        LEAST(10.0, GREATEST(0.0, (b.roe_pct / 30.0) * 10.0))
                     END),
                    (CASE WHEN b.debt_to_equity_ratio IS NOT NULL AND b.debt_to_equity_ratio >= 0 THEN
                        LEAST(10.0, GREATEST(0.0, (1.0 - (b.debt_to_equity_ratio / 2.0)) * 10.0))
                     END)
                ) AS s(val)
                WHERE val IS NOT NULL
            )
        ELSE NULL END AS strength_score,
        -- Value Pillar (stocks only: positive P/E inverted, Analyst Upside -15..35%)
        CASE WHEN b.asset_class = 'stock' THEN
            (
                SELECT ROUND(AVG(val), 2)
                FROM (VALUES
                    (CASE WHEN b.pe_ratio IS NOT NULL AND b.pe_ratio > 0 THEN
                        LEAST(10.0, GREATEST(0.0,
                            (1.0 - ((b.pe_ratio - (CASE WHEN b.market = 'BIST' THEN 3.0 ELSE 5.0 END))
                            / (CASE WHEN b.market = 'BIST' THEN 22.0 ELSE 45.0 END))) * 10.0))
                     END),
                    (CASE WHEN b.analyst_upside_pct IS NOT NULL THEN
                        LEAST(10.0, GREATEST(0.0, ((b.analyst_upside_pct + 15.0) / 50.0) * 10.0))
                     END)
                ) AS v(val)
                WHERE val IS NOT NULL
            )
        ELSE NULL END AS value_score
    FROM base b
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
