-- Migration: Lock down Group 1 shared market data tables to read-only for anon/authenticated
-- Tables: price_history, daily_indicators, trade_signals, fx_rates, market_regime
-- Backend sync jobs use SUPABASE_SERVICE_KEY (bypasses RLS), so scheduled syncs are unaffected.

-- 1. price_history
DROP POLICY IF EXISTS "Allow all" ON public.price_history;
DROP POLICY IF EXISTS "Price history select policy" ON public.price_history;
CREATE POLICY "Public read price_history"
    ON public.price_history
    FOR SELECT
    TO anon, authenticated
    USING (TRUE);

-- 2. daily_indicators
DROP POLICY IF EXISTS "Allow all" ON public.daily_indicators;
CREATE POLICY "Public read daily_indicators"
    ON public.daily_indicators
    FOR SELECT
    TO anon, authenticated
    USING (TRUE);

-- 3. trade_signals
DROP POLICY IF EXISTS "Allow all" ON public.trade_signals;
CREATE POLICY "Public read trade_signals"
    ON public.trade_signals
    FOR SELECT
    TO anon, authenticated
    USING (TRUE);

-- 4. fx_rates
DROP POLICY IF EXISTS "Allow all" ON public.fx_rates;
CREATE POLICY "Public read fx_rates"
    ON public.fx_rates
    FOR SELECT
    TO anon, authenticated
    USING (TRUE);

-- 5. market_regime
DROP POLICY IF EXISTS "Allow all" ON public.market_regime;
CREATE POLICY "Public read market_regime"
    ON public.market_regime
    FOR SELECT
    TO anon, authenticated
    USING (TRUE);
