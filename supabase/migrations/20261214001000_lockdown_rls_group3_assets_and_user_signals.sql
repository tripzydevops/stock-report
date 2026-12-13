-- Migration: Lock down Group 3 (assets & user_signals) — completes full public schema RLS lockdown
-- assets: SELECT-only for anon/authenticated (all writes go through backend/admin API with service role).
-- user_signals: INSERT-only for anon/authenticated telemetry (no public UPDATE/DELETE/SELECT).

-- 1. assets
DROP POLICY IF EXISTS "Allow all" ON public.assets;
CREATE POLICY "Public read assets"
    ON public.assets
    FOR SELECT
    TO anon, authenticated
    USING (TRUE);

-- 2. user_signals
DROP POLICY IF EXISTS "Allow Public Insert User Signals" ON public.user_signals;
CREATE POLICY "Public insert user_signals"
    ON public.user_signals
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (TRUE);
