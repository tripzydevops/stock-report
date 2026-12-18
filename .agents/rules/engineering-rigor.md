# Engineering Rigor & Financial Data Guardrails

## 1. Verify Contracts & Schemas Before Coding
- Read the defining source file before consuming any internal helper, API route, or hook return shape (e.g., `handleUserEntitlementsRequest` returns `body.plan.tier` and `body.plan.isAdmin`, not top-level `planTier`).
- Verify live Supabase columns, check constraints, and RPC arguments before writing queries or migrations; never assume a migration in `supabase/migrations/` is already applied to production.

## 2. Test Both Ends of Every Window & Boundary
- For rolling/lookback indicators and multi-year metrics (e.g., `EMA200`, 20-day `volume_ratio`, 3Y growth), enforce the true minimum sample size (`>= 200`, `>= 20`, `>= 4` annuals) and anchor from the end (`arr[arr.length - N]`, never `arr[0]`).
- Unit-test `< N`, `== N`, and `> N` inputs so both underfilled and over-supplied histories behave identically.

## 3. Financial, Currency & Time-Series Integrity
- Never add or hide mixed currencies (`TRY` + `USD`): normalize via FX rate for totals, store the FX rate used alongside normalized values for auditability, and display both native balances on mobile and desktop summary bars.
- Never clamp signed P&L to zero on breached stops; preserve signed profit/loss so profitable trailing-stop breaches are reported accurately.
- Never resolve historical signals or charts using wall-clock `today` — always enforce `bar_date > signal_date` and stamp `closed_at` from the bar's actual date.
- Treat generic BIST sector placeholders (`BIST Pay Piyasası`, `BIST 100`, case-insensitive) as unmapped rather than real sectors.

## 4. Safe Optimistic Updates & Rollback
- Compute target values and rollback snapshots synchronously from current state *before* calling `setState` (never inside a React state updater).
- On failed server writes, roll back both React state and any mirrored `localStorage` caches together.

## 5. Sibling-Bug Sweep Before Finishing Any Fix
- Whenever you fix a bug caused by a reusable pattern (e.g., case/diacritic search normalization, missing mandatory criteria, currency/date formatting, pagination limits), immediately grep the codebase for all sibling components, hooks, routes, or strategy definitions using the same pattern and fix or report every occurrence in the same pass.
- Do not stop at the first file that matches the user's symptom; verify whether parallel tabs/views (e.g., Screener vs. Trade Scanner vs. Watchlist vs. Command Palette) share the same logic.
