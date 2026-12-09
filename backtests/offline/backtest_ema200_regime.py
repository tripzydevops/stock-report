"""Backtest: Does filtering breakout signals by Market Regime (200-day EMA / 52w drawdown)
improve performance across US and BIST equities?

Follows the MarketPulse backtesting standard:
- Multi-year daily bars from offline data_cache/
- Realistic frictions: BIST 0.42% RT + 0.15% slippage (0.57%), US 0.153% RT
- BIST limit-down (-9.5%) liquidity guard
- 70% In-Sample / 30% Out-of-Sample split
- Metrics: Trades, Win Rate, Profit Factor, Expectancy, Max DD, Sharpe, MAE, MFE
"""

from __future__ import annotations

import csv
import json
import math
import urllib.request
from pathlib import Path

CACHE_DIR = Path(__file__).resolve().parent / "data_cache"

BIST_FRICTION_RT = 0.0042 + 0.0015  # 0.42% commission+BSMV + 0.15% slippage
US_FRICTION_RT = 0.0000278 + 0.0015  # SEC fee + 0.15% slippage


def fetch_benchmark_regime(symbol: str) -> dict[str, dict]:
    """Fetch 6y daily bars from Yahoo Finance and compute daily EMA200 & 52w drawdown."""
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=1d&range=6y"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    result = data["chart"]["result"][0]
    timestamps = result["timestamp"]
    quote = result["indicators"]["quote"][0]
    raw_closes = quote["close"]
    raw_highs = quote["high"]

    from datetime import datetime, timezone

    dates: list[str] = []
    closes: list[float] = []
    highs: list[float] = []
    for ts, c, h in zip(timestamps, raw_closes, raw_highs):
        if c is not None and c > 0:
            dt = datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%d")
            dates.append(dt)
            closes.append(float(c))
            highs.append(float(max(h, c)) if h is not None and h > 0 else float(c))

    # Compute running 200-day EMA and 252-bar (52-week) high
    k = 2.0 / 201.0
    ema200 = closes[0]
    regime_by_date: dict[str, dict] = {}
    for i, (dt, c) in enumerate(zip(dates, closes)):
        if i == 0:
            ema200 = c
        elif i < 200:
            ema200 = sum(closes[: i + 1]) / (i + 1)
        else:
            ema200 = c * k + ema200 * (1.0 - k)

        window_start = max(0, i - 251)
        high52w = max(highs[window_start : i + 1])
        dd52w = (c - high52w) / high52w
        regime_by_date[dt] = {
            "close": c,
            "ema200": ema200,
            "above_ema200": c >= ema200,
            "dd52w": dd52w,
            "not_in_5pct_dd": dd52w > -0.05,
        }
    return regime_by_date


def load_bars(path: Path) -> list[dict]:
    rows = []
    with path.open("r", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["high"] and r["low"] and r["close"]:
                rows.append(
                    {
                        "date": r["date"][:10],
                        "high": float(r["high"]),
                        "low": float(r["low"]),
                        "close": float(r["close"]),
                    }
                )
    return rows


def compute_atr14(bars: list[dict]) -> list[float | None]:
    atrs: list[float | None] = [None] * len(bars)
    trs: list[float] = []
    for i, b in enumerate(bars):
        if i == 0:
            tr = b["high"] - b["low"]
        else:
            pc = bars[i - 1]["close"]
            tr = max(b["high"] - b["low"], abs(b["high"] - pc), abs(b["low"] - pc))
        trs.append(tr)
        if i >= 13:
            atrs[i] = sum(trs[i - 13 : i + 1]) / 14.0
    return atrs


def simulate_trades(
    bars: list[dict],
    atrs: list[float | None],
    regime_map: dict[str, dict],
    filter_mode: str,
    is_bist: bool,
) -> list[dict]:
    """20-day breakout entry, 2*ATR stop, 3*ATR target, 30-bar max hold."""
    fee_rt = BIST_FRICTION_RT if is_bist else US_FRICTION_RT
    trades: list[dict] = []
    i = 20
    n = len(bars)

    while i < n - 1:
        atr = atrs[i]
        if not atr or atr <= 0:
            i += 1
            continue

        # BIST limit-down (-9.5%) liquidity guard
        if is_bist and i > 0:
            day_ret = (bars[i]["close"] - bars[i - 1]["close"]) / bars[i - 1]["close"]
            if day_ret <= -0.095:
                i += 1
                continue

        prev_high20 = max(b["close"] for b in bars[i - 20 : i])
        if bars[i]["close"] <= prev_high20:
            i += 1
            continue

        reg = regime_map.get(bars[i]["date"])
        if filter_mode == "ema200" and reg is not None and not reg["above_ema200"]:
            i += 1
            continue
        if filter_mode == "dd5pct" and reg is not None and not reg["not_in_5pct_dd"]:
            i += 1
            continue

        entry = bars[i]["close"]
        stop = entry - 2.0 * atr
        target = entry + 3.0 * atr
        exit_price = None
        exit_idx = min(i + 30, n - 1)
        min_low = entry
        max_high = entry

        for j in range(i + 1, exit_idx + 1):
            b = bars[j]
            min_low = min(min_low, b["low"])
            max_high = max(max_high, b["high"])
            if b["low"] <= stop:
                exit_price = stop
                exit_idx = j
                break
            if b["high"] >= target:
                exit_price = target
                exit_idx = j
                break

        if exit_price is None:
            exit_price = bars[exit_idx]["close"]

        ret = (exit_price - entry) / entry - fee_rt
        mae = (min_low - entry) / entry
        mfe = (max_high - entry) / entry
        trades.append(
            {
                "entry_date": bars[i]["date"],
                "exit_date": bars[exit_idx]["date"],
                "ret": ret,
                "mae": mae,
                "mfe": mfe,
            }
        )
        i = exit_idx + 1

    return trades


def summarize(trades: list[dict]) -> dict:
    if not trades:
        return {
            "n": 0,
            "win_rate": 0.0,
            "pf": 0.0,
            "exp_pct": 0.0,
            "mdd_pct": 0.0,
            "sharpe": 0.0,
            "mae_pct": 0.0,
            "mfe_pct": 0.0,
        }

    # Sort chronologically by exit date for equity curve / MDD
    ordered = sorted(trades, key=lambda t: t["exit_date"])
    rets = [t["ret"] for t in ordered]
    wins = [r for r in rets if r > 0]
    losses = [r for r in rets if r <= 0]

    n = len(rets)
    win_rate = (len(wins) / n) * 100.0
    gross_profit = sum(wins)
    gross_loss = abs(sum(losses))
    pf = gross_profit / gross_loss if gross_loss > 0 else float("inf")
    exp_pct = (sum(rets) / n) * 100.0

    # Portfolio equity curve assuming 20% position size per trade (1/5 capital)
    eq = 1.0
    peak = 1.0
    mdd = 0.0
    for r in rets:
        eq *= 1.0 + 0.20 * r
        if eq > peak:
            peak = eq
        dd = (eq - peak) / peak
        if dd < mdd:
            mdd = dd

    mean_r = sum(rets) / n
    var_r = sum((r - mean_r) ** 2 for r in rets) / max(1, n - 1)
    std_r = math.sqrt(var_r)
    sharpe = (mean_r / std_r) * math.sqrt(min(n, 252)) if std_r > 0 else 0.0

    avg_mae = (sum(t["mae"] for t in ordered) / n) * 100.0
    avg_mfe = (sum(t["mfe"] for t in ordered) / n) * 100.0

    return {
        "n": n,
        "win_rate": win_rate,
        "pf": pf,
        "exp_pct": exp_pct,
        "mdd_pct": mdd * 100.0,
        "sharpe": sharpe,
        "mae_pct": avg_mae,
        "mfe_pct": avg_mfe,
    }


def main() -> None:
    print("Fetching benchmark regimes (SPY, XU100.IS)...")
    spy_regime = fetch_benchmark_regime("SPY")
    bist_regime = fetch_benchmark_regime("XU100.IS")

    price_files = sorted(CACHE_DIR.glob("*_prices.csv"))
    bist_files = [p for p in price_files if "_IS_prices.csv" in p.name]
    us_files = [p for p in price_files if "_IS_prices.csv" not in p.name]
    print(f"Loaded {len(bist_files)} BIST tickers and {len(us_files)} US tickers from data_cache/\n")

    for market_label, files, reg_map, is_bist in [
        ("US EQUITIES (Benchmark: SPY)", us_files, spy_regime, False),
        ("BIST EQUITIES (Benchmark: XU100.IS)", bist_files, bist_regime, True),
    ]:
        print(f"=== {market_label} ===")
        for split_label, split_mode in [("IN-SAMPLE (First 70%)", "is"), ("OUT-OF-SAMPLE (Last 30%)", "oos")]:
            print(f"  -- {split_label} --")
            print(f"  {'Mode':<18} {'Trades':>6} {'Win%':>6} {'PF':>6} {'Exp%':>7} {'MDD%':>8} {'Sharpe':>7} {'MAE%':>7} {'MFE%':>7}")
            for mode_label, mode_key in [
                ("Baseline (All)", "none"),
                ("Above EMA-200", "ema200"),
                ("52w DD > -5%", "dd5pct"),
            ]:
                all_trades: list[dict] = []
                for fpath in files:
                    bars = load_bars(fpath)
                    if len(bars) < 60:
                        continue
                    split_idx = int(len(bars) * 0.70)
                    sub_bars = bars[:split_idx] if split_mode == "is" else bars[split_idx:]
                    if len(sub_bars) < 30:
                        continue
                    atrs = compute_atr14(sub_bars)
                    all_trades.extend(simulate_trades(sub_bars, atrs, reg_map, mode_key, is_bist))
                s = summarize(all_trades)
                print(
                    f"  {mode_label:<18} {s['n']:>6d} {s['win_rate']:>5.1f}% {s['pf']:>6.2f} "
                    f"{s['exp_pct']:>+6.2f}% {s['mdd_pct']:>7.1f}% {s['sharpe']:>7.2f} "
                    f"{s['mae_pct']:>6.2f}% {s['mfe_pct']:>+6.2f}%"
                )
        print()


if __name__ == "__main__":
    main()
