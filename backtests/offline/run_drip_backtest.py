"""Offline DRIP + Monthly Cash-Injection Backtest Runner (zero network calls)."""

from __future__ import annotations

import argparse
import csv
import json
import math
from pathlib import Path

CACHE_DIR = Path(__file__).resolve().parent / "data_cache"


def load_csv(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open("r", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def simulate_drip(
    symbol: str,
    prices: list[dict],
    dividends: list[dict],
    initial_capital: float,
    monthly_add: float,
) -> dict:
    is_bist = symbol.endswith(".IS")
    fee_rate = 0.0021 if is_bist else 0.0000  # BIST 0.20% + 5% BSMV
    slippage = 0.0015 if is_bist else 0.0010
    div_tax = 0.15 if is_bist else 0.20  # TR withholding: 15% BIST, 20% US (W-8BEN)

    div_map = {d["ex_date"]: float(d["amount"]) for d in dividends}

    shares = 0.0
    cash = initial_capital
    total_invested = initial_capital
    total_net_divs = 0.0
    last_month = None
    prev_close = None
    split_warnings = 0

    equity_curve: list[float] = []
    daily_returns: list[float] = []

    for row in prices:
        date = row["date"]
        close = float(row["close"])
        month = date[:7]

        if prev_close and prev_close > 0:
            pct = (close - prev_close) / prev_close
            if pct > 0.40 or pct < -0.30:
                split_warnings += 1

        # Monthly cash injection on first trading day of each new month
        if last_month is not None and month != last_month and monthly_add > 0:
            cash += monthly_add
            total_invested += monthly_add
        last_month = month

        # Dividend payout (net of withholding tax)
        if date in div_map and shares > 0:
            net_div = shares * div_map[date] * (1.0 - div_tax)
            cash += net_div
            total_net_divs += net_div

        # Skip buying on BIST limit-down (taban) days
        is_taban = is_bist and prev_close is not None and close <= prev_close * 0.905
        if not is_taban and cash > 0:
            eff_price = close * (1.0 + fee_rate + slippage)
            buy_shares = int(cash // eff_price) if is_bist else (cash / eff_price)
            if buy_shares > 0:
                shares += buy_shares
                cash -= buy_shares * eff_price

        eq = shares * close + cash
        if equity_curve and equity_curve[-1] > 0:
            daily_returns.append(eq / equity_curve[-1] - 1.0)
        equity_curve.append(eq)
        prev_close = close

    final_val = equity_curve[-1] if equity_curve else 0.0
    total_ret_pct = ((final_val / total_invested) - 1.0) * 100.0 if total_invested > 0 else 0.0
    years = max(len(prices) / 252.0, 0.1)
    cagr_pct = (((final_val / total_invested) ** (1.0 / years)) - 1.0) * 100.0 if final_val > 0 else -100.0

    # Max drawdown
    peak = 0.0
    max_dd = 0.0
    for v in equity_curve:
        peak = max(peak, v)
        if peak > 0:
            max_dd = min(max_dd, (v / peak - 1.0) * 100.0)

    # Sharpe (unadjusted for cash-flow timing, directional comparison)
    if len(daily_returns) > 2:
        mean_r = sum(daily_returns) / len(daily_returns)
        var_r = sum((r - mean_r) ** 2 for r in daily_returns) / (len(daily_returns) - 1)
        std_r = math.sqrt(var_r)
        sharpe = (mean_r / std_r) * math.sqrt(252) if std_r > 0 else 0.0
    else:
        sharpe = 0.0

    return {
        "symbol": symbol,
        "bars": len(prices),
        "invested": total_invested,
        "final_val": final_val,
        "ret_pct": total_ret_pct,
        "cagr_pct": cagr_pct,
        "max_dd_pct": max_dd,
        "sharpe": sharpe,
        "net_divs": total_net_divs,
        "shares": shares,
        "split_flags": split_warnings,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run offline DRIP + cash-injection backtest.")
    parser.add_argument("--initial", type=float, default=2000.0, help="Initial capital")
    parser.add_argument("--monthly", type=float, default=1000.0, help="Monthly cash injection")
    args = parser.parse_args()

    manifest_path = CACHE_DIR / "manifest.json"
    if not manifest_path.exists():
        raise SystemExit("No local cache found. Run: python backtests/offline/export_cache.py")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    results: list[dict] = []

    for sym in manifest:
        safe = sym.replace(".", "_")
        prices = load_csv(CACHE_DIR / f"{safe}_prices.csv")
        divs = load_csv(CACHE_DIR / f"{safe}_dividends.csv")
        if len(prices) < 50:
            continue
        results.append(simulate_drip(sym, prices, divs, args.initial, args.monthly))

    results.sort(key=lambda r: r["ret_pct"], reverse=True)
    print(f"Offline DRIP Backtest | Initial: {args.initial:,.0f} | Monthly Add: {args.monthly:,.0f}")
    print("-" * 104)
    print(
        f"{'Symbol':<10} {'Bars':>5} {'Invested':>10} {'Final Val':>11} {'TotRet%':>9} "
        f"{'CAGR%':>7} {'MaxDD%':>8} {'NetDivs':>10} {'Shares':>8} {'Flags':>5}"
    )
    print("-" * 104)
    for r in results:
        print(
            f"{r['symbol']:<10} {r['bars']:>5d} {r['invested']:>10,.0f} {r['final_val']:>11,.0f} "
            f"{r['ret_pct']:>+8.1f}% {r['cagr_pct']:>+6.1f}% {r['max_dd_pct']:>+7.1f}% "
            f"{r['net_divs']:>10,.0f} {r['shares']:>8.1f} {r['split_flags']:>5d}"
        )


if __name__ == "__main__":
    main()
