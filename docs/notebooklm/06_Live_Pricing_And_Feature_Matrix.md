# 06 — Live Production Pricing, Tier Limits & Feature Matrix

> **Verified Against:** Live Supabase (`public.plans`, `public.system_settings`, `public.crypto_payment_rails`) + Frontend/API Codebase (`saasControls.mjs`, `cryptoBilling.mjs`, `superinvestorStrategies.ts`, `copilotTools.ts`, `LandingPage.tsx`).
> **Verification Date:** `2026-12-17`

---

## 1. Live Production Tier & Quota Matrix (`public.plans`)

| Attribute | Free (`FREE`) | Pro (`PRO`) *(Most Popular)* | Premium / Pro+ (`PRO_PLUS`) |
|---|---|---|---|
| **Monthly Price (USD)** | **\$0** | **\$19 / mo** | **\$39 / mo** |
| **Annual Price (USD)** | **\$0** | **\$190 / yr** *(Save ~16% / 2 months free)* | **\$390 / yr** *(Save ~16% / 2 months free)* |
| **TRY Pricing** | None | **Not configured in codebase** *(USD-denominated only)* | **Not configured in codebase** *(USD-denominated only)* |
| **Open Portfolio Positions** | **5** | **50** | **Unlimited** (`null`) |
| **Watchlist Symbols** | **10** | **100** | **Unlimited** (`null`) |
| **AI Copilot Monthly Quota** | **10 queries / month** | **300 queries / month** | **1,000 queries / month** |
| **AI Copilot Daily Safety Cap** | 15 / day *(monthly cap of 10 binds first)* | 150 / day | 500 / day |
| **Data Refresh Cadence** | Daily | Hourly | Near-real-time |
| **Support Tier** | Community | Email | Priority |
| **Superinvestor Checklists (11 Strategies)** | **Top 5 passing stocks** per strategy *(composite scores hidden)* | **Full list & composite scores unlocked** | **Full list & composite scores unlocked** |
| **Dividend Ops & Yield Strategy v1.1** | Basic Calendar & Forecast | **Full Dividend Ops & Yield Strategy v1.1** | **Full Dividend Ops & Yield Strategy v1.1** |
| **Pairs Stat-Arb (`Quant & Intel`)** | Marked `PRO` in navigation | Unlocked | Unlocked |

### Shared AI Quota Scope (`prepareAiRouteQuota`)
All four AI endpoints draw from the **same** monthly/daily AI quota pool:
1. `/api/assistant/chat` — **AI Copilot v3** (7 deterministic server tools)
2. `/api/assistant/multi-agent-analyze` — Bull vs. Bear Debate + Risk Manager Veto
3. `/api/assistant/playbook` — Trade Playbook generator
4. `/api/advisor/chat` — Dividend Advisor chat

### Server-Enforced Paywalls (Verified in API Routes)
- `/api/portfolio/positions` → enforces `portfolio_limit` (`5` / `50` / `Unlimited`)
- `/api/watchlist` → enforces `watchlist_limit` (`10` / `100` / `Unlimited`)
- `/api/strategies/superinvestor` & Copilot `get_superinvestor_picks` → enforces `applyStrategyTierGate` (Top 5 preview on Free; full unlocked on Pro/Pro+/Admin)
- `/api/billing/config` & `/api/billing/invoices` → **Direct On-Chain Crypto Checkout** (zero processor markup). Currently active live rail in Supabase: **Polygon USDC (Primary)** with `AUTO_EVM_RPC` verification. Codebase presets also support Polygon USDT, Base USDC, Arbitrum USDC/USDT, Ethereum USDC/USDT, BNB Chain (BEP20) USDT, Solana, and Tron.

---

## 2. Live Feature Inventory (What Actually Exists in Production)

| Feature | Exists in Live App? | Implementation Location | Notes for Scripting |
|---|---|---|---|
| **AI Copilot v3** (7 deterministic server tools, zero LLM math, clickable ticker chips) | **YES** | `frontend/src/lib/copilotTools.ts`, `copilotV3Runner.ts` | Replaces legacy v2; all math computed deterministically on server |
| **11 Superinvestor Checklists** (4 Core + 7 Legendary, US Standard + BIST IAS 29 calibration) | **YES** | `frontend/src/lib/superinvestorStrategies.ts`, `SuperinvestorStrategiesView.tsx` | Accessible inside Screener; Free sees Top 5 per strategy |
| **4-Asset Compare Modal** (Normalized 1M–YTD chart + metric winner badges) | **YES** | `frontend/src/components/ScreenerCompareModal.tsx` | Supports up to 4 assets side-by-side (`LINE_COLORS` length 4) |
| **2-Column Asset Insights Drawer & 5Y Fair-Value Estimator** (sliders + Bull/Bear Debate + Risk Veto) | **YES** | `frontend/src/components/ScreenerAssetDrawer.tsx`, `HelpCenterView.tsx` | Includes 3-Zone Valuation Gauge (`Discounted ≥ 7.0`, `Fair Value 4.0–6.9`, `Stretched < 4.0`) |
| **Portfolio Risk Desk** (Capital at risk, breached stops, unprotected swings, vs. `XU100`, `SPY`, `ZBJ`) | **YES** | `frontend/src/components/PortfolioRiskDesk.tsx`, `portfolioRisk.ts` | Available to all users (core Free lead magnet) |
| **4-Bucket Portfolio Discipline** (`swing`, `core`, `dividend`, `recovery`) | **YES** | `PortfolioView.tsx`, `portfolioRisk.ts`, `copilotTools.ts` | Integrated with Dual-Currency Cash Ledger (TRY & USD separated) |
| **Dividend Raindrop Calendar & Snowball DRIP Simulator** | **YES** | `DividendView.tsx`, `DividendForecastView.tsx`, `DividendRaindropCalendar.tsx` | 185 BIST + 578 US dividend tickers in live DB |
| **CSV / Broker Portfolio Import** | **NO** | N/A | Manual entry via `+ Add Holding` modal (with alias autocomplete for BIST/US tickers) |
| **Fiat Card / TRY Checkout (Stripe/Iyzico)** | **NO (Live is Crypto Only)** | `BillingCheckoutView.tsx`, `cryptoBilling.mjs` | Direct on-chain USDC/USDT checkout is live; Stripe/Paddle listed only as future provider enums |

---

## 3. Doc Drift Resolution Table (`MARKETING_PLAN.md` vs. Live Production)

Use the **Live Production Truth** column in all Foundation Series scripts:

| Item | Old `MARKETING_PLAN.md` Claim | **Live Production Truth (Use This)** |
|---|---|---|
| **Free Portfolio Limit** | 10 holdings | **5 open portfolio positions** |
| **Free Watchlist Limit** | Not specified | **10 watchlist symbols** |
| **Free AI Copilot Quota** | 5 AI queries / day | **10 AI Copilot queries / month** *(shared across Chat, Multi-Agent Debate, Playbook, Advisor)* |
| **Paid Tier Pricing** | Mentions `$9 / $19` ARPU | **Pro: \$19/mo (\$190/yr)** · **Premium (Pro+): \$39/mo (\$390/yr)** |
| **Paid AI Copilot Quota** | "Unlimited AI Copilot v2" | **Pro: 300/mo** · **Pro+: 1,000/mo** on **AI Copilot v3** |
| **4-Asset Compare & 5Y Fair-Value** | Listed as Pro/paid | Both **exist in live Screener** (`ScreenerCompareModal.tsx` & `ScreenerAssetDrawer.tsx`); Superinvestor full lists & higher quotas are the primary server-enforced gates |
| **Payment Method** | Not specified | **Direct On-Chain Crypto Checkout** (Polygon USDC active live) |
