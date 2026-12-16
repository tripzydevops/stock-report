-- Ensure DB-level idempotency backstop for auto-credited dividend transfers
-- Prevents duplicate dividend cash-ledger credits even if two sync workers overlap.
CREATE UNIQUE INDEX IF NOT EXISTS portfolio_transfers_user_dividend_tag_idx
ON public.portfolio_transfers USING btree (
  user_id,
  substring(notes FROM '\[DIVIDEND:[^\]]+\]')
)
WHERE (
  transfer_type = 'DIVIDEND'
  AND notes LIKE '%[DIVIDEND:%'
);
