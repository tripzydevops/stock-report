# 07 — Step-by-Step Onboarding & Bilingual UI Navigation Map (EN + TR)

> **Verified Against:** `frontend/src/config/navigation.ts`, `AuthModal.tsx`, `OnboardingWizardModal.tsx`, `AddHoldingModal.tsx`, `AddAssetModal.tsx`, `ScreenerView.tsx`, `PortfolioRiskDesk.tsx`, `MobileBottomNav.tsx`.
> **Verification Date:** `2026-12-17`

---

## 1. Application Route Map (Next.js App Router)

| Route | Purpose | Auth Required? |
|---|---|---|
| `/` | Landing Page (unauthenticated) → Full MarketPulse Workspace (authenticated or Guest / Model Portfolio mode) | Public / Optional |
| `/billing` | Plans & Direct Crypto Billing Checkout (`BillingCheckoutView.tsx`) | Recommended (shows active plan & invoices when signed in) |
| `/admin` | Admin Workspace (Users, Plans, System Settings, Billing Rails, Dividend Ops, Backtests) | Admin Role Only |
| `/privacy` | Privacy Policy | Public |
| `/terms` | Terms of Service | Public |
| `/refunds` | Refund Policy | Public |

---

## 2. Click-by-Click Onboarding Flow (First-Time User)

### Step A — Landing & Account Creation (`LandingPage.tsx` → `AuthModal.tsx`)
1. Visitor lands on `/` (`LandingPage.tsx`) and clicks **Start Free / Ücretsiz Başla** (or Sign In).
2. **`AuthModal`** opens with three paths:
   - **Sign In / Giriş Yap** — Email + Password (`Forgot password? / Şifremi Unuttum` available).
   - **Sign Up / Kayıt Ol** — Email + Password (min 6 chars) → *"Account created! Check your email confirmation or sign in directly."*
   - **Guest Mode Button** — `👀 Continue as Guest / Model Portfolio Mode` / `👀 Misafir / Model Portföy Modu İle Devam Et` (lets viewers explore immediately without registering).

### Step B — 4-Step Investor Onboarding Wizard (`OnboardingWizardModal.tsx`)
Triggered for new/cold-start users (can also be reopened anytime via **Investor Identity / Yatırımcı Kimliği**):
- **Step 1 / 3 — Experience Level** (`Welcome. How experienced are you with investing?` / `Hoş geldiniz. Yatırım deneyiminiz nedir?`):
  - `I'm just starting` / `Yeni başlıyorum` → sets `capital_preserver` + `conservative`
  - `I have some experience` / `Biraz deneyimim var` → sets `balanced_compounder` + `moderate`
  - `I'm experienced` / `Deneyimliyim` → sets `momentum_growth` + `aggressive`
- **Step 2 / 3 — Asset Types & Markets** (`What would you like to follow?` / `Neleri takip etmek istersiniz?`):
  - Asset types: `Stocks / Hisse Senetleri`, `TEFAS Mutual Funds / TEFAS Yatırım Fonları`, `Dividends & Income / Temettü & Pasif Gelir`
  - Markets: `🇹🇷 Borsa Istanbul / Borsa İstanbul`, `🇺🇸 US Stocks / ABD Borsası`
- **Step 3 / 3 — Preferences** (`Let's set up your preferences` / `Tercihlerinizi ayarlayalım`):
  - Risk tolerance: `Low / Düşük`, `Medium / Orta`, `High / Yüksek`
  - Portfolio scale presets (for sizing): `₺100K`, `₺300K`, `₺1M`, `₺3M+`
  - Daily market summary toggles: `Borsa Istanbul report`, `US stocks report`
  - CTA: `Save and finish` / `Kaydet ve Bitir`
- **Step 4 — Confirmation (`You're all set.` / `Hazırsınız.`)**:
  - Auto-seeds a 5-ticker starter watchlist based on archetype (e.g., `FROTO, TUPRS, ISMEN, TURSG, TTRAK` for passive cashflow; `THYAO, ASELS, BIMAS, AAPL, NVDA` for momentum growth; `KCHOL, SISE, ENKAI, AKBNK, MSFT` for capital preserver).
  - CTA: `Start exploring MarketPulse` / `MarketPulse'ı Keşfet`.

### Step C — Adding Your First Holding (`PortfolioView.tsx` → `AddHoldingModal.tsx`)
- Navigate to **Portfolio & Wealth / Portföy & Varlık** → **Holdings & Ledger / Varlıklarım & Kasa**.
- Click the add-holding button to open **`AddHoldingModal`**:
  - Search ticker or Turkish alias (supports smart aliases like `THY` → `THYAO`, `TUPRAS` → `TUPRS`, `GARANTI` → `GARAN`, `KOC` → `KCHOL`, `ASELSAN` → `ASELS`).
  - Select Market (`BIST` or `US`), enter **Shares**, **Entry Price**, **Entry Date**, optional **Stop-Loss**, and toggle **Dividend** status (if applicable).
  - Assign strategy bucket (`swing`, `core`, `dividend`, `recovery`) and record TRY/USD deposits or withdrawals separately in the **Dual-Currency Cash Ledger** (`DEPOSIT`, `WITHDRAWAL`, `DIVIDEND`).
  - *Note:* **CSV / broker statement import is not yet available** — positions are added manually via `AddHoldingModal` (or from Screener/Signal prefill buttons).

### Step D — Adding a Missing Ticker to the Universe (`ScreenerView.tsx` → `AddAssetModal.tsx`)
- Inside **Trade & Radar → Screener & Compare**, click **`+ Add Stock`** (`AddAssetModal`).
- Enter **Symbol / Ticker**, **Name**, **Asset Class** (`Stock`, `ETF`, `Fund`), and **Market** (`US`, `BIST`, `TEFAS`).
- Submitting triggers automatic 1-year OHLCV backfill via `/api/assets` and adds the symbol to your watchlist.

---

## 3. Exact Bilingual Navigation Map (`frontend/src/config/navigation.ts`)

The workspace is organized into **4 Core Hubs** + the pinned **AI Copilot** utility:

| Hub Key | English Hub Label (`Short`) | Turkish Hub Label (`Short`) | Sub-Tab ID | English Sub-Tab Label | Turkish Sub-Tab Label | Badge / Gate |
|---|---|---|---|---|---|---|
| `trade` | **Trade & Radar** (`Trade`) | **Al-Sat & Radar** (`Al-Sat`) | `signals` | Setups | Sinyaller | — |
| `trade` | | | `screener` | Screener & Compare | Tarayıcı & Karşılaştır | — |
| `trade` | | | `orb` | 15m ORB | 15m Açılış (ORB) | — |
| `trade` | | | `watchlist` | Watchlist | Takip & Radar | — |
| `portfolio` | **Portfolio & Wealth** (`Portfolio`) | **Portföy & Varlık** (`Portföy`) | `portfolio` | Holdings & Ledger | Varlıklarım & Kasa | — |
| `dividend` | **Dividends & Income** (`Dividends`) | **Temettü & Gelir** (`Temettü`) | `dividend` | Raindrop Calendar | Yağmur Takvimi | — |
| `dividend` | | | `forecast` | Snowball DRIP | Kartopu DRIP | `DRIP` |
| `quant` | **Quant & Intel** (`Quant`) | **Quant & Araştırma** (`Quant`) | `catalysts` | KAP Filings | KAP Akışı | — |
| `quant` | | | `quant` | Pairs Arbitrage | Pairs Stat-Arb | `PRO` |
| `quant` | | | `scorecard` | Scorecard | Karne (1,173) | — |
| `quant` | | | `help` | Guide | Rehber | — |
| *(pinned)* | **AI Copilot** | **AI Copilot** | `assistant` | AI Copilot | AI Copilot | `AI` |

---

## 4. Key In-Screen Controls for Foundation Series Demos

### Video 0.2 — Screener & Compare (`ScreenerView.tsx`)
- **Asset Universe Tabs:** `All` · `US Stocks` · `BIST` · `ETFs` · `REITs & BDCs` · `TEFAS`
- **Quick Filter Presets:**
  - `Lower-Risk` *(Strength ≥ 7.5, Fair/Undervalued, low ATR%)*
  - `High Growth` *(Rev & EPS > 15% US / > 50% BIST)*
  - `Oversold` *(RSI < 35 & Price > 200 EMA)*
  - `Active Signals` *(Open trade signal)*
  - `Low-Cost ETFs` *(Expense Ratio < 0.25%)*
- **View Mode Toggle:** `Score | Raw` (switches between 0–10 pillar scores and raw P/E, ROE, Margin, D/E ratios)
- **Top Actions:** `+ Add Stock`, **Compare** (select 2–4 rows → opens `ScreenerCompareModal`), **Superinvestor Checklists** toggle (opens `SuperinvestorStrategiesView` with 4 Core + 7 Legendary strategies)
- **Clicking Any Row:** Opens the 2-column **Asset Insights Drawer** (`ScreenerAssetDrawer`) with 1M–YTD chart + 200 EMA, 3-Zone Valuation Gauge, Automated Risk Flags, 5Y Fair-Value Estimator sliders, and Bull vs. Bear Debate + Risk Veto.

### Video 0.3 — Portfolio Risk Desk (`PortfolioRiskDesk.tsx`)
- **Sub-tabs inside Risk Desk:** `Risk Desk / Risk Masası` · `Trading Journal`
- **Benchmark Selector Windows:** `30D` (default), plus multi-window comparison against **`XU100`**, **`SPY`**, and **`ZBJ`** (Turkish money-market benchmark) with USD/TRY FX normalization.
- **Key Risk Readouts:** Total capital at risk to stops, breached stop-loss alerts, unprotected swing trades, sector concentration warnings, and 4-Bucket status chips (`swing`, `core`, `dividend`, `recovery`).
