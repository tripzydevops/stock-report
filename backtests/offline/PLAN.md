# MarketPulse Offline Backtest Plan

## Objective
Run fast, reproducible, **zero-network** backtests on locally cached OHLCV and dividend data (`data_cache/`) to evaluate DRIP snowball and systematic strategies across held BIST and US assets.

## Rules & Execution Mechanics
1. **Offline Only:** Backtest scripts MUST only read from `data_cache/` — no live HTTP/API calls during simulation.
2. **Split & Corporate-Action Guard:** Use split-adjusted `adj_close` / verified `close` series; flag any single-day price jump > 40% or drop < -30% without a matching dividend/split record.
3. **BIST Market Frictions:**
   - Brokerage commission: `0.20%` per side + `5%` BSMV = `0.21%` per side.
   - Execution slippage: `0.15%` on market orders.
   - Limit-down (*taban*) guard: skip fills on days where `close <= prev_close * 0.905`.
4. **US Market Frictions:**
   - Commission: `$0.00` (or flat fee), slippage `0.10%`, dividend withholding tax `20%` (W-8BEN for TR residents).
5. **Required Metrics:**
   - Total Invested, Final Value, Total Return %, CAGR %, Max Drawdown %, Sharpe Ratio, Total Net Dividends Collected, Final Share Count.
   - Out-of-sample split: report full-period and recent-regime (last 30% of bars) separately.

## Usage
```powershell
# 1. Populate local cache (one-time or weekly refresh)
python backtests/offline/export_cache.py

# 2. Run completely offline DRIP + cash-injection backtest
python backtests/offline/run_drip_backtest.py --initial 2000 --monthly 1000
```
