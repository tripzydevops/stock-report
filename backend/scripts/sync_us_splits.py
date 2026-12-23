"""Sync US stock split history from yfinance into `public.asset_splits`.

Used by `public.v_multi_year_fundamentals` to adjust filed annual EPS by the
exact cumulative split factor for splits occurring after each filing date.
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from typing import Dict, List

import yfinance as yf

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from app.core.database import get_supabase_client  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync US stock splits into public.asset_splits")
    parser.add_argument("--symbols", type=str, default="", help="Comma-separated symbols (default: all US_GAAP in v_multi_year_fundamentals)")
    parser.add_argument("--since", type=str, default="2018-01-01", help="Earliest split ex-date to store")
    parser.add_argument("--dry-run", action="store_true", help="Fetch and print without writing")
    args = parser.parse_args()

    client = get_supabase_client()
    if args.symbols.strip():
        symbols = [s.strip().upper() for s in args.symbols.split(",") if s.strip()]
    else:
        rows = (
            client.table("v_multi_year_fundamentals")
            .select("symbol")
            .eq("accounting_basis", "US_GAAP")
            .order("symbol")
            .limit(1000)
            .execute()
            .data
            or []
        )
        symbols = [r["symbol"] for r in rows]

    print(f"Checking splits since {args.since} for {len(symbols)} US symbols (dry_run={args.dry_run})...")
    all_splits: List[Dict[str, object]] = []
    errors = 0

    for idx, sym in enumerate(symbols, 1):
        try:
            s = yf.Ticker(sym).splits
            if s is not None and not s.empty:
                for dt, ratio in s.items():
                    ex_date = dt.strftime("%Y-%m-%d")
                    val = float(ratio)
                    if ex_date >= args.since and val > 0 and abs(val - 1.0) > 1e-6:
                        all_splits.append(
                            {
                                "symbol": sym,
                                "ex_date": ex_date,
                                "split_ratio": round(val, 6),
                                "source": "yfinance",
                            }
                        )
        except Exception as exc:
            errors += 1
            print(f"  WARN {sym}: {exc}")
        if idx % 50 == 0:
            print(f"  progress: {idx}/{len(symbols)} symbols, {len(all_splits)} splits found")
        time.sleep(0.05)

    print(f"Found {len(all_splits)} splits across {len({r['symbol'] for r in all_splits})} symbols (errors={errors}).")
    if not args.dry_run and all_splits:
        for i in range(0, len(all_splits), 200):
            batch = all_splits[i : i + 200]
            client.table("asset_splits").upsert(batch, on_conflict="symbol,ex_date").execute()
        print(f"Upserted {len(all_splits)} rows into public.asset_splits.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
