-- Migration: Add immutable first_filed_at column to financial_statements for point-in-time analysis
ALTER TABLE public.financial_statements
    ADD COLUMN IF NOT EXISTS first_filed_at DATE;

CREATE INDEX IF NOT EXISTS idx_financial_statements_pit
    ON public.financial_statements (asset_id, period_type, first_filed_at);

/*
Rollback instructions:
    DROP INDEX IF EXISTS public.idx_financial_statements_pit;
    ALTER TABLE public.financial_statements DROP COLUMN IF EXISTS first_filed_at;
*/
