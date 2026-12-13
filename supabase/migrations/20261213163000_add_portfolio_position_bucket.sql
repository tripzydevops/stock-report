-- Migration: Add strategy bucket ('swing', 'core', 'dividend') to portfolio_positions
ALTER TABLE public.portfolio_positions
    ADD COLUMN IF NOT EXISTS bucket VARCHAR(20) NOT NULL DEFAULT 'swing'
    CHECK (bucket IN ('swing', 'core', 'dividend'));
