-- Migration: Lock down Group 2 shared intelligence & snapshot tables to read-only for anon/authenticated
-- Tables: asset_fundamentals, asset_dividends, market_catalysts, price_snapshots,
--         report_files, stock_movements, opening_direction, signal_recovery_events, signal_recovery_tracking
-- Backend sync jobs use SUPABASE_SERVICE_KEY (bypasses RLS), so scheduled syncs are unaffected.

-- 1. asset_fundamentals
DROP POLICY IF EXISTS "Allow Public Upsert Asset Fundamentals" ON public.asset_fundamentals;
DROP POLICY IF EXISTS "Allow Public Read Asset Fundamentals" ON public.asset_fundamentals;
CREATE POLICY "Public read asset_fundamentals"
    ON public.asset_fundamentals FOR SELECT TO anon, authenticated USING (TRUE);

-- 2. asset_dividends
DROP POLICY IF EXISTS "Allow all" ON public.asset_dividends;
CREATE POLICY "Public read asset_dividends"
    ON public.asset_dividends FOR SELECT TO anon, authenticated USING (TRUE);

-- 3. market_catalysts
DROP POLICY IF EXISTS "Allow insert/update on market_catalysts" ON public.market_catalysts;
CREATE POLICY "Public read market_catalysts"
    ON public.market_catalysts FOR SELECT TO anon, authenticated USING (TRUE);

-- 4. price_snapshots
DROP POLICY IF EXISTS "Allow anon all on price_snapshots" ON public.price_snapshots;
DROP POLICY IF EXISTS "Allow all on price_snapshots for service_role" ON public.price_snapshots;
CREATE POLICY "Public read price_snapshots"
    ON public.price_snapshots FOR SELECT TO anon, authenticated USING (TRUE);

-- 5. report_files
DROP POLICY IF EXISTS "Allow anon all on report_files" ON public.report_files;
DROP POLICY IF EXISTS "Allow all on report_files for service_role" ON public.report_files;
CREATE POLICY "Public read report_files"
    ON public.report_files FOR SELECT TO anon, authenticated USING (TRUE);

-- 6. stock_movements
DROP POLICY IF EXISTS "Allow anon all on stock_movements" ON public.stock_movements;
DROP POLICY IF EXISTS "Allow all on stock_movements for service_role" ON public.stock_movements;
CREATE POLICY "Public read stock_movements"
    ON public.stock_movements FOR SELECT TO anon, authenticated USING (TRUE);

-- 7. opening_direction
DROP POLICY IF EXISTS "Allow service role all opening_direction" ON public.opening_direction;
CREATE POLICY "Public read opening_direction"
    ON public.opening_direction FOR SELECT TO anon, authenticated USING (TRUE);

-- 8. signal_recovery_events
DROP POLICY IF EXISTS "Allow service write on signal_recovery_events" ON public.signal_recovery_events;
CREATE POLICY "Public read signal_recovery_events"
    ON public.signal_recovery_events FOR SELECT TO anon, authenticated USING (TRUE);

-- 9. signal_recovery_tracking
DROP POLICY IF EXISTS "Allow service write on signal_recovery_tracking" ON public.signal_recovery_tracking;
CREATE POLICY "Public read signal_recovery_tracking"
    ON public.signal_recovery_tracking FOR SELECT TO anon, authenticated USING (TRUE);
