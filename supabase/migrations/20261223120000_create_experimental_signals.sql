-- Persist experimental strategy signals (e.g., Variant D) separately from production `trade_signals`
-- so completed and active test-signal track records can be queried and audited directly in SQL.

CREATE TABLE IF NOT EXISTS public.experimental_signals (
  id BIGSERIAL PRIMARY KEY,
  strategy_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  name TEXT,
  market TEXT NOT NULL CHECK (market IN ('BIST', 'US')),
  currency TEXT NOT NULL DEFAULT 'USD',
  entry_date DATE NOT NULL,
  exit_date DATE,
  entry_price DOUBLE PRECISION NOT NULL,
  exit_price DOUBLE PRECISION,
  initial_stop DOUBLE PRECISION,
  trail_stop DOUBLE PRECISION,
  return_pct DOUBLE PRECISION,
  r_multiple DOUBLE PRECISION,
  hold_bars INTEGER,
  status TEXT NOT NULL, -- 'FRESH' | 'ACTIVE' | 'BREADTH_GATED' | 'COMPLETED'
  outcome TEXT,         -- 'SUCCESS' | 'FAILURE' | NULL (when open)
  exit_reason TEXT,     -- 'TRAIL_EXIT' | 'STOP_LOSS' | NULL (when open)
  market_breadth_pct DOUBLE PRECISION,
  breadth_passed BOOLEAN NOT NULL DEFAULT false,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (strategy_id, symbol, entry_date)
);

CREATE INDEX IF NOT EXISTS idx_experimental_signals_strategy_status
  ON public.experimental_signals (strategy_id, status, entry_date DESC);

ALTER TABLE public.experimental_signals ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'experimental_signals' AND policyname = 'experimental_signals_authenticated_read'
  ) THEN
    CREATE POLICY experimental_signals_authenticated_read
      ON public.experimental_signals
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END
$$;

GRANT SELECT ON public.experimental_signals TO authenticated;
