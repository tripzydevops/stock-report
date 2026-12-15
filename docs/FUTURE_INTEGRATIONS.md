# MarketPulse — Saved Repos, Integrations & Post-Launch Roadmap

> Reference log of external repositories, patterns, and planned upgrades saved for future phases.

---

## 1. Saved GitHub Repositories & Patterns to Revisit

| Repo / Tool | Priority | Target Phase | How MarketPulse Will Use It |
|---|---|---|---|
| **OpenBB** | High | Pre-Launch (Commercial Data) | Provider abstraction layer in Python so we can swap `yfinance` for commercial US EOD feeds (Polygon.io, Tiingo, FMP, EODHD) with minimal code changes. |
| **dailystockanalysis** | High | Launch / Pro Tier | GitHub Actions + LLM daily watchlist/portfolio decision briefing pattern — template for expanding `backend/scripts/send_daily_digest.py` into multi-user Pro/Pro+ Telegram & Email alerts. |
| **Kronos** | Medium | Phase 2 (Pro+ Differentiator) | Open-source candlestick foundation model for short-term price & volatility forecasting (e.g., "AI 5-day volatility cone" on the Insights chart; requires external GPU/HF inference endpoint). |
| **dexter** | Medium | Phase 2 (AI Copilot v3) | "Plan → fetch → self-verify math" agent loop pattern — useful for making AI Copilot double-check cost-basis, DCA tranche, and risk calculations before replying. |

*(Evaluated and intentionally skipped as redundant or desktop-only: `FinceptTerminal`, `go-stock`, `TradingAgents-CN`, `valuecell`, `FinRobot`, `claude-trading-skills`.)*

---

## 2. Planned Product & Infrastructure Upgrades

### Pre-Launch Blockers
- [ ] **GitHub Visibility & Keys:** Switch `tripzydevops/stock-report` from Public to Private and rotate any previously exposed Gemini API keys.
- [ ] **Commercial Data Licensing:**
  - **US:** Commercial EOD feed (Polygon / Tiingo / FMP / EODHD, optionally via **OpenBB**).
  - **BIST:** Commercial BIST EOD feed (e.g., `istfin` commercial / EODHD / Twelve Data) or **BYOK** (users connect their own `istfin` key).
- [ ] **Legal Placeholders:** Fill in `[Legal Entity Name]`, `[Company Address]`, `[Jurisdiction]`, and live `support@` / `privacy@` emails in `/terms`, `/privacy`, and `/refunds`.
- [ ] **Payments & RPC:**
  - Connect **Paddle** or **LemonSqueezy** (Merchant of Record) for global USD + Turkish TRY card payments with automatic VAT/KDV handling.
  - Upgrade Polygon USDC RPC in `/admin` (`crypto_payment_rails`) from public RPC (`polygon-bor-rpc.publicnode.com`) to **Alchemy** or **QuickNode** before heavy traffic.
- [ ] **Domain & Branded Auth Emails:** Custom domain + **Resend** SMTP in Supabase Auth.
- [ ] **Brand-New User ("0 Holdings") QA:** Verify clean empty states + two-user RLS isolation with a fresh test account.

### Post-Launch High-ROI Features (Month 1–2)
- [ ] **Multi-User Daily Telegram / Email Alerts:** Expand `backend/scripts/send_daily_digest.py` (`dailystockanalysis` pattern) for Stop-Hit, Target-Hit, `Recovery/DCA` Breakeven-Hit, and Top `Vol ≥ 1.3x` Signals.
- [ ] **Pro Candlestick Chart (`lightweight-charts`):** OHLC candlesticks, volume bars, EMA 20/50/200, weekly timeframe, and Entry / Stop-Loss / Target horizontal lines drawn directly on the chart.
- [ ] **Broker CSV Import:** Midas & IBKR CSV importer to eliminate manual trade logging.
- [ ] **Creator Affiliate Program:** 25–30% recurring referral tracking for Turkish & global finance creators.
