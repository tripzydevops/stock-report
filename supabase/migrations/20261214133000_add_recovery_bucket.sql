-- Migration: Add 'recovery' (Recovery / DCA) to portfolio_positions.bucket check constraint
DO $$
DECLARE
    con_name text;
BEGIN
    SELECT c.conname INTO con_name
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'portfolio_positions'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%bucket%';

    IF con_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.portfolio_positions DROP CONSTRAINT %I', con_name);
    END IF;
END $$;

ALTER TABLE public.portfolio_positions
    ADD CONSTRAINT portfolio_positions_bucket_check
    CHECK (bucket IN ('swing', 'recovery', 'core', 'dividend'));
