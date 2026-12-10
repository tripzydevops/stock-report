"""
Batch Fundamentals Sync for MarketPulse.

Populates `public.asset_fundamentals` in Supabase using `fundamental_service.py`
(profile, valuation multiples, quarterly/annual financials, capital structure, analyst targets).

Priority order:
1. Open portfolio_positions
2. Watchlist items
3. Open trade_signals
4. Remaining active BIST & US assets

Skips symbols refreshed within the last `--stale-days` (default: 7) so scheduled runs
rotate cleanly through the universe without hitting rate limits.

Usage:
    python backend/scripts/sync_fundamentals.py --limit 150 --stale-days 7
"""

import argparse
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import List, Set

# Ensure `backend/` is on sys.path so `app.*` imports resolve cleanly
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import get_supabase_client
from app.services.fundamental_service import (
    fetch_stock_fundamentals,
    save_fundamentals_to_supabase,
)


def _collect_priority_symbols(limit: int, stale_days: int) -> List[str]:
    client = get_supabase_client()
    cutoff = (datetime.now(timezone.utc) - timedelta(days=stale_days)).isoformat()

    # Recently updated symbols to skip (paged so PostgREST's 1,000-row cap never causes re-syncs)
    fresh_symbols: Set[str] = set()
    page_size = 1000
    for offset in range(0, 20000, page_size):
        fresh_res = (
            client.table("asset_fundamentals")
            .select("symbol, updated_at")
            .gte("updated_at", cutoff)
            .order("symbol")
            .range(offset, offset + page_size - 1)
            .execute()
        )
        batch = fresh_res.data or []
        for r in batch:
            if r.get("symbol"):
                fresh_symbols.add(str(r["symbol"]).upper().replace(".IS", ""))
        if len(batch) < page_size:
            break

    ordered: List[str] = []
    seen: Set[str] = set()

    def add_sym(raw_sym: str) -> None:
        if not raw_sym:
            return
        sym = str(raw_sym).strip().upper()
        clean = sym.replace(".IS", "")
        if clean in seen or clean in fresh_symbols:
            return
        seen.add(clean)
        ordered.append(sym)

    # 1. Open portfolio positions
    pos_res = (
        client.table("portfolio_positions")
        .select("assets(symbol)")
        .eq("is_open", True)
        .gt("quantity", 0)
        .execute()
    )
    for r in pos_res.data or []:
        asset = r.get("assets") or {}
        add_sym(asset.get("symbol", ""))

    # 2. Watchlist items
    wl_res = client.table("watchlist_items").select("assets(symbol)").execute()
    for r in wl_res.data or []:
        asset = r.get("assets") or {}
        add_sym(asset.get("symbol", ""))

    # 3. Open trade signals
    sig_res = (
        client.table("trade_signals")
        .select("assets(symbol)")
        .eq("status", "open")
        .execute()
    )
    for r in sig_res.data or []:
        asset = r.get("assets") or {}
        add_sym(asset.get("symbol", ""))

    # 4. Remaining active BIST & US equities (page through full universe so later rows aren't cut off)
    if len(ordered) < limit:
        page_size = 1000
        for offset in range(0, 10000, page_size):
            assets_res = (
                client.table("assets")
                .select("symbol")
                .eq("is_active", True)
                .in_("market", ["BIST", "US"])
                .order("id")
                .range(offset, offset + page_size - 1)
                .execute()
            )
            batch = assets_res.data or []
            for r in batch:
                add_sym(r.get("symbol", ""))
                if len(ordered) >= limit:
                    break
            if len(ordered) >= limit or len(batch) < page_size:
                break

    return ordered[:limit]


def main() -> int:
    parser = argparse.ArgumentParser(description="Batch sync company fundamentals to Supabase.")
    parser.add_argument("--limit", type=int, default=150, help="Max symbols to sync per run.")
    parser.add_argument("--stale-days", type=int, default=7, help="Skip symbols updated within N days.")
    parser.add_argument("--delay", type=float, default=0.4, help="Delay in seconds between requests.")
    parser.add_argument(
        "--max-fail-ratio",
        type=float,
        default=0.25,
        help="Exit non-zero if failed / total exceeds this ratio (default 0.25).",
    )
    args = parser.parse_args()

    symbols = _collect_priority_symbols(limit=args.limit, stale_days=args.stale_days)
    print(f"Syncing fundamentals for {len(symbols)} symbols (limit={args.limit}, stale_days={args.stale_days})...")

    ok = 0
    failed = 0
    for idx, sym in enumerate(symbols, start=1):
        try:
            payload = fetch_stock_fundamentals(sym)
            if payload and save_fundamentals_to_supabase(payload):
                ok += 1
            else:
                failed += 1
        except Exception as e:
            failed += 1
            print(f"[{idx}/{len(symbols)}] Error for {sym}: {e}")
        if args.delay > 0:
            time.sleep(args.delay)

    total = len(symbols)
    fail_ratio = (failed / total) if total > 0 else 0.0
    print(f"Done. Synced={ok}, Failed={failed}, Total={total}, FailRatio={fail_ratio:.1%}")
    if total > 0 and (ok == 0 or fail_ratio > args.max_fail_ratio):
        print(f"ERROR: Failure ratio {fail_ratio:.1%} exceeded threshold {args.max_fail_ratio:.1%}.")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
