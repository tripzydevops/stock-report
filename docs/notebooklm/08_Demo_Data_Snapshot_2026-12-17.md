# 08 — Timestamped Live Demo Data Snapshot (`Source_Log` Compliance)

> **Snapshot Timestamp (UTC+3 / Istanbul):** `2026-12-17 10:35 TRT` (`2026-12-17T07:35Z`)
> **Data Source:** Live Supabase Production Database (`market-pulse` / `erzxltcalghadzfevfjx`) + `portfolio.example.json` + `copilotTools.ts`
> **Compliance Note:** Every metric below was queried directly on `2026-12-17`. Re-verify or re-export if filming occurs on a later trading day so on-screen numbers match your `Source_Log`.

---

## 1. Live Asset Universe & Coverage Counts (Video 0.1)

| Segment | Active Count | Notes |
|---|---|---|
| **US Stocks** | **625** | NASDAQ / NYSE equities |
| **BIST Stocks** | **567** | Borsa Istanbul equities (`.IS`) |
| **US ETFs** | **110** | Index, sector, and income ETFs |
| **TEFAS Funds** | **75** | Turkish mutual & money-market funds (incl. `ZBJ`) |
| **Total Active Universe** | **1,377** | `public.assets WHERE is_active = true` |
| **Assets with Fundamental Data** | **1,271** | `public.asset_fundamentals` joined to active assets |
| **BIST Dividend Tickers** | **185** | 704 dividend schedule rows in `public.asset_dividends` |
| **US Dividend Tickers** | **578** | 10,958 dividend schedule rows in `public.asset_dividends` |
| **Forward-Audited Signal Ledger** | **951 total** | `87 open` · `392 target_hit` · `465 stopped_out` · `7 invalidated` *(latest signal: `2026-12-16`)* |

---

## 2. Live Market Regime Snapshot (`public.market_regime`, `2026-12-17`)

| Market | Date | Regime | Index Close | EMA 50 | EMA 200 |
|---|---|---|---|---|---|
| **BIST (`XU100`)** | `2026-12-17` | **Neutral** | `10,810.72` | `11,487.41` | `12,590.56` |
| **US (`SPY`)** | `2026-12-17` | **Bearish** | `688.57` | `737.29` | `734.85` |

---

## 3. Live Screener Sample Snapshot (`public.v_asset_screener`, latest price date `2026-12-16`) (Video 0.2)

### Top 5 US Stocks by Composite Score
| Symbol | Name | Price (USD) | Composite | Growth | Strength | Value | Band | RSI(14) | EMA 200 | Vol Ratio | Div Yield |
|---|---|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|
| `SNDK` | Sandisk | \$92.01 | **10.0** | 10.00 | 9.98 | 9.94 | Undervalued | 44.58 | 141.30 | 0.90x | 0.00% |
| `MU` | Micron Technology | \$801.79 | **9.9** | 10.00 | 9.94 | 9.55 | Undervalued | 55.72 | 762.29 | 1.06x | 0.08% |
| `WDC` | Western Digital | \$347.80 | **9.8** | 10.00 | 9.84 | 9.42 | Undervalued | 58.04 | 376.92 | 1.19x | 0.17% |
| `NVDA` | Nvidia | \$123.28 | **9.7** | 10.00 | 9.76 | 9.01 | Undervalued | 32.98 | 191.63 | 0.93x | 0.40% |
| `TSM` | Taiwan Semiconductor | \$333.40 | **9.5** | 10.00 | 9.75 | 8.23 | Undervalued | 42.31 | 388.20 | 0.81x | 8.23% |

### Top 5 BIST Stocks by Composite Score
| Symbol | Name | Price (TRY) | Composite | Growth | Strength | Value | Band | RSI(14) | EMA 200 | Vol Ratio |
|---|---|---:|---:|---:|---:|---:|---|---:|---:|---:|
| `ESCOM` | Escort Teknoloji | ₺2.96 | **10.0** | 10.00 | 10.00 | 10.00 | Undervalued | 37.49 | 4.30 | 1.03x |
| `ICBCT` | ICBC Turkey Bank | ₺9.28 | **10.0** | 10.00 | 10.00 | 9.84 | Undervalued | 16.96 | 15.64 | 1.30x |
| `METRO` | Metro Holding | ₺7.43 | **10.0** | 10.00 | 10.00 | — | — | — | — | — |
| `KTLEV` | Katılımevim | ₺11.80 | **9.4** | 8.62 | 9.98 | 9.73 | Undervalued | 57.07 | 22.05 | 1.38x |
| `KZBGY` | Kızılbük GYO | ₺1.02 | **8.9** | 10.00 | 6.95 | 9.97 | Undervalued | — | — | — |

### Sample High-Volume US ETFs
| Symbol | Name | Price (USD) | RSI(14) | EMA 200 | Vol Ratio | Div Yield |
|---|---|---:|---:|---:|---:|---:|
| `SPY` | SPDR S&P 500 ETF Trust | \$696.15 | 36.12 | 734.47 | 1.05x | 0.78% |
| `TQQQ` | ProShares UltraPro QQQ (3x Bull) | \$45.45 | 41.69 | 62.75 | 0.70x | 0.96% |
| `SOXL` | Direxion Semiconductor Bull 3X | \$35.96 | 42.66 | 98.93 | 0.92x | 0.23% |

### Sample Open Trade Signals (`public.trade_signals`, `status = 'open'`)
| Symbol | Market | Strategy | Signal Date | Confidence | Entry | Stop-Loss | Target 1 | Target 2 | R:R |
|---|---|---|---|---:|---:|---:|---:|---:|---:|
| `AMT` | US | `momentum_breakout` | `2026-12-16` | 68.0 | \$195.61 | \$189.46 | \$203.30 | \$209.45 | 1.25 |
| `JBL` | US | `momentum_breakout` | `2026-12-16` | 68.0 | \$287.42 | \$266.76 | \$313.25 | \$333.91 | 1.25 |
| `FFIV` | US | `momentum_breakout` | `2026-12-16` | 68.0 | \$436.95 | \$405.31 | \$476.50 | \$508.14 | 1.25 |
| `ILMN` | US | `momentum_breakout` | `2026-12-16` | 68.0 | \$224.83 | \$208.50 | \$245.24 | \$261.57 | 1.25 |

---

## 4. Sample Demo Portfolio Seed (`portfolio.example.json`) (Video 0.3)

Clean, reproducible BIST starter portfolio (safe to show on screen without leaking private holdings):

```json
[
  {
    "symbol": "AKBNK",
    "strategy_type": "DIVIDEND",
    "shares": 35,
    "entry_price": 71.20,
    "entry_date": "2026-09-28",
    "stop_loss": 67.50,
    "target_price": 82.00,
    "currency": "TRY",
    "notes": "Banking compounder holding"
  },
  {
    "symbol": "ISMEN",
    "strategy_type": "DIVIDEND",
    "shares": 215,
    "entry_price": 31.09,
    "entry_date": "2026-09-28",
    "stop_loss": null,
    "target_price": 38.00,
    "currency": "TRY",
    "notes": "Strategy: CORE_DIVIDEND"
  },
  {
    "symbol": "TURSG",
    "strategy_type": "DIVIDEND",
    "shares": 1263,
    "entry_price": 5.85,
    "entry_date": "2026-09-28",
    "stop_loss": null,
    "target_price": 7.00,
    "currency": "TRY",
    "notes": "Insurance dividend cash flow"
  }
]
```

*Tip for Video 0.3:* Add 1 US Swing trade (e.g. `NVDA` or `AMT` with an active stop-loss) and 1 US Monthly Dividend ETF (e.g. `JEPQ` or `O`) into the demo account to showcase **Dual-Currency Cash Ledger (TRY + USD)** and **4-Bucket Discipline (`swing`, `core`, `dividend`, `recovery`)** live on screen.

---

## 5. Live Dividend Calendar Snapshot (`public.asset_dividends`) (Video 0.4)

### Recent & Upcoming BIST Dividends (TRY, T+2 Settlement)
| Symbol | Ex-Date | Payment Date (T+2) | Net Amount (TRY) | Confirmed? |
|---|---|---|---:|---|
| `ARDYZ` | `2026-12-28` | `2026-12-30` | ₺0.0198 | Inferred |
| `AYGAZ` | `2026-12-23` | `2026-12-25` | ₺3.9525 | Inferred |
| `BIMAS` | `2026-12-16` | `2026-12-18` | ₺2.1250 | Inferred |
| `BVSAN` | `2026-12-15` | `2026-12-17` | ₺1.2350 | Inferred |
| `TCELL` | `2026-12-09` | `2026-12-11` | ₺3.4000 | Confirmed |

### Recent US Income / Monthly & Quarterly Dividend Payers (USD)
| Symbol | Ex-Date | Amount (USD) | Confirmed? | Source |
|---|---|---:|---|---|
| `TRIN` | `2026-12-11` | \$0.170 | Confirmed | `YAHOO_LIVE` |
| `SCHD` | `2026-12-09` | \$0.280 | Confirmed | `YAHOO_LIVE` |
| `MAIN` | `2026-12-08` | \$0.265 | Confirmed | `YAHOO_LIVE` |
| `JEPQ` | `2026-12-01` | \$0.640 | Confirmed | `YAHOO_LIVE` |
| `JEPI` | `2026-12-01` | \$0.409 | Confirmed | `YAHOO_LIVE` |
| `O` | `2026-11-30` | \$0.274 | Confirmed | `YAHOO_LIVE` |

---

## 6. AI Copilot v3 — Verified 7 Deterministic Server Tools (`copilotTools.ts`) (Video 0.4)

For on-screen demo & compliance ("Zero LLM Math"):
1. `get_portfolio_risk_summary` — Open positions, live prices, EMA200/RSI/VolRatio, 4 buckets, Portfolio Risk Desk (total risk at stops, breached stops, unprotected swings, sector concentration), and TRY/USD cash.
2. `get_active_trade_signals` — Fresh open algorithmic trade signals ranked by freshness-weighted confidence + share budget fit.
3. `get_ticker_deep_dive` — Detailed technicals, Screener fundamentals, open signal status, and KAP/news catalysts for up to 5 symbols.
4. `get_market_regime_benchmarks` — Live US and BIST market regime + latest index closes.
5. `get_superinvestor_picks` — Evaluates all **11 Superinvestor Checklists** (4 Core + 7 Legendary) with server-enforced Free (Top 5) vs. Pro/Pro+ gating.
6. `get_dividend_calendar` — Upcoming ex-dates, payment dates, yields, confirmation status, and projected TRY/USD dividend income.
7. `screen_assets` — Queries `v_asset_screener` across all 1,377 assets with filters for market, asset class, dividend yield (auto-excluding >25% ADR outliers), monthly US payers, max share price, budget fit, EMA200, RSI, and score.
