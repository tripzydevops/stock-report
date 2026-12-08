"""Apples-to-apples 5-year ATR stop-loss mode comparison using offline data_cache/."""

from __future__ import annotations

import csv
import json
from pathlib import Path

CACHE_DIR = Path(__file__).resolve().parent / "data_cache"


def load_bars(path: Path) -> list[dict]:
    rows = []
    with path.open("r", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["high"] and r["low"] and r["close"]:
                rows.append(
                    {
                        "date": r["date"],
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


def run_mode(bars: list[dict], atrs: list[float | None], mode: str, fee_rt: float) -> list[float]:
    """Simple 20-day breakout entry, 2*ATR stop, 3*ATR target, 30-bar max hold."""
    pnls: list[float] = []
    i = 20
    n = len(bars)
    while i < n - 1:
        atr = atrs[i]
        if not atr or atr <= 0:
            i += 1
            continue
        prev_high20 = max(b["close"] for b in bars[i - 20 : i])
        if bars[i]["close"] <= prev_high20:
            i += 1
            continue

        entry = bars[i]["close"]
        stop = entry - 2.0 * atr
        target = entry + 3.0 * atr
        exit_price = None
        exit_idx = min(i + 30, n - 1)

        for j in range(i + 1, exit_idx + 1):
            b = bars[j]
            if mode == "intraday_hl":
                if b["low"] <= stop:
                    exit_price = stop
                    exit_idx = j
                    break
                if b["high"] >= target:
                    exit_price = target
                    exit_idx = j
                    break
            elif mode == "close_both":
                if b["close"] <= stop:
                    exit_price = b["close"]
                    exit_idx = j
                    break
                if b["close"] >= target:
                    exit_price = b["close"]
                    exit_idx = j
                    break
            elif mode == "live_hybrid":
                if b["close"] <= stop:
                    exit_price = b["close"]
                    exit_idx = j
                    break
                if b["high"] >= target:
                    exit_price = target
                    exit_idx = j
                    break

        if exit_price is None:
            exit_price = bars[exit_idx]["close"]

        pnl = (exit_price / entry - 1.0 - fee_rt) * 100.0
        pnls.append(pnl)
        i = exit_idx + 1
    return pnls


def main() -> None:
    manifest = json.loads((CACHE_DIR / "manifest.json").read_text(encoding="utf-8"))
    modes = ["intraday_hl", "close_both", "live_hybrid"]
    agg = {m: [] for m in modes}

    for sym in manifest:
        if not sym.endswith(".IS"):
            continue
        bars = load_bars(CACHE_DIR / f"{sym.replace('.', '_')}_prices.csv")
        if len(bars) < 60:
            continue
        atrs = compute_atr14(bars)
        for m in modes:
            agg[m].extend(run_mode(bars, atrs, m, fee_rt=0.0042))

    print("5-Year BIST ATR Stop-Loss Mode Comparison (2xATR stop, 3xATR target, 0.42% RT fee)")
    print("-" * 76)
    print(f"{'Mode':<16} {'Trades':>7} {'WinRate%':>9} {'AvgPnL%':>9} {'ProfitFac':>10} {'WorstTrd%':>10}")
    print("-" * 76)
    for m in modes:
        p = agg[m]
        wins = [x for x in p if x > 0]
        losses = [x for x in p if x <= 0]
        wr = (len(wins) / len(p) * 100.0) if p else 0.0
        avg = (sum(p) / len(p)) if p else 0.0
        pf = (sum(wins) / abs(sum(losses))) if losses and sum(losses) != 0 else 0.0
        worst = min(p) if p else 0.0
        print(f"{m:<16} {len(p):>7d} {wr:>8.1f}% {avg:>+8.2f}% {pf:>10.2f} {worst:>+9.1f}%")


if __name__ == "__main__":
    main()
