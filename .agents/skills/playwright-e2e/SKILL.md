---
name: playwright-e2e
description: Standard procedure for running and authoring Playwright E2E tests in MarketPulse on Windows. Covers dev server port isolation, service worker blocking, Supabase REST mocking, and hydration readiness checks.
---

# Playwright E2E Testing Standard (MarketPulse)

1. **Windows Shell Shims**: Always use `npx.cmd` and `npm.cmd` in PowerShell.
2. **Dev Server Port Isolation**: Never reuse port `3001` (used by another workspace). Start the dev server on port `3009`:
   `cd frontend; npx.cmd next dev -p 3009`
   Run tests with `$env:BASE_URL='http://localhost:3009'`.
3. **Block PWA Service Workers**: Always create contexts with `browser.newContext({ serviceWorkers: 'block' })` so the service worker cannot bypass `page.route` on `GET` requests.
4. **Mock Slow & External Boundaries**:
   - Mock `**/api/market/regime` and `/\/rest\/v1\/v_latest_prices/` with `headers: { 'access-control-allow-origin': '*' }`.
   - Use regex route matchers (e.g. `/\/api\/portfolio\/positions/`) when intercepting URLs with query parameters like `?positionId=...`.
   - Never hardcode credentials; load from gitignored `frontend/.env.e2e.local` or env vars and fail fast if missing.
5. **Wait for Hydration Before Interacting**:
   - Seed `localStorage.setItem('market_pulse_active_tab', 'portfolio')` and `sb-*-auth-token` in `addInitScript`.
   - Wait for `spendable-cash` to match the mocked seed balance before clicking trade/delete buttons so demo/cached rows are replaced by server-mocked rows carrying `positionId`.
