"""Export OHLCV + dividend history to backtests/offline/data_cache/ for offline backtesting."""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import urllib.request
from pathlib import Path

CACHE_DIR = Path(__file__).resolve().parent / "data_cache"

DEFAULT_SYMBOLS = [
    "TCELL.IS",
    "ISMEN.IS",
    "TUPRS.IS",
    "TURSG.IS",
    "TRGYO.IS",
    "AKSA.IS",
    "ENJSA.IS",
    "AKBNK.IS",
    "BIMAS.IS",
    "KCHOL.IS",
    "AGNC",
    "O",
    "JEPQ",
    "MAIN",
]


def fetch_yahoo_chart(symbol: str, range_str: str = "5y") -> tuple[list[dict], list[dict]]:
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?range={range_str}&interval=1d&events=div,split"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        payload = json.loads(resp.read().decode("utf-8"))

    result = payload["chart"]["result"][0]
    timestamps = result.get("timestamp") or []
    quote = result["indicators"]["quote"][0]
    adj = (result["indicators"].get("adjclose") or [{}])[0].get("adjclose") or []

    prices: list[dict] = []
    for i, ts in enumerate(timestamps):
        c = quote["close"][i]
        if c is None:
            continue
        date_str = dt.datetime.fromtimestamp(ts, dt.timezone.utc).strftime("%Y-%m-%d")
        prices.append(
            {
                "date": date_str,
                "open": quote["open"][i],
                "high": quote["high"][i],
                "low": quote["low"][i],
                "close": c,
                "adj_close": adj[i] if i < len(adj) and adj[i] is not None else c,
                "volume": quote["volume"][i] or 0,
            }
        )

    divs_raw = result.get("events", {}).get("dividends") or {}
    dividends = [
        {
            "ex_date": dt.datetime.fromtimestamp(v["date"], dt.timezone.utc).strftime("%Y-%m-%d"),
            "amount": v["amount"],
        }
        for v in sorted(divs_raw.values(), key=lambda x: x["date"])
    ]
    return prices, dividends


def save_csv(path: Path, rows: list[dict], fieldnames: list[str]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description="Export OHLCV + dividends to local offline cache.")
    parser.add_argument("--symbols", nargs="+", default=DEFAULT_SYMBOLS)
    parser.add_argument("--range", default="5y", help="History window (e.g. 5y, 10y)")
    args = parser.parse_args()

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    manifest: dict[str, dict] = {}

    for sym in args.symbols:
        try:
            prices, divs = fetch_yahoo_chart(sym, args.range)
            safe = sym.replace(".", "_")
            save_csv(
                CACHE_DIR / f"{safe}_prices.csv",
                prices,
                ["date", "open", "high", "low", "close", "adj_close", "volume"],
            )
            save_csv(CACHE_DIR / f"{safe}_dividends.csv", divs, ["ex_date", "amount"])
            manifest[sym] = {
                "rows": len(prices),
                "dividends": len(divs),
                "start": prices[0]["date"] if prices else None,
                "end": prices[-1]["date"] if prices else None,
            }
            print(f"[OK] {sym:10s} | {len(prices):4d} bars | {len(divs):2d} divs")
        except Exception as exc:
            print(f"[ERR] {sym:10s} | {exc}")

    (CACHE_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"\nCache written to: {CACHE_DIR}")


if __name__ == "__main__":
    main()
