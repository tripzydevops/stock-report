"""
Batch Fundamentals Sync for MarketPulse.

Populates `public.asset_fundamentals` in Supabase using `fundamental_service.py`
(profile, valuation multiples, quarterly/annual financials, capital structure, analyst targets).

Priority order:
1. Open portfolio_positions
2. Watchlist items
3. Open trade_signals
4. Remaining active BIST & US assets

Skips symbols refreshed within `--stale-days` (default: 30) for the general universe
and `--priority-stale-days` (default: 7) for portfolio/watchlist/open signals, rotating
remaining active symbols oldest-first (never-synced first) so no stock is starved.

Usage:
    python backend/scripts/sync_fundamentals.py --limit 200 --stale-days 30 --priority-stale-days 7
"""

import argparse
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

# Ensure `backend/` is on sys.path so `app.*` imports resolve cleanly
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import get_supabase_client
from app.services.fundamental_service import (
    fetch_stock_fundamentals,
    save_fundamentals_to_supabase,
)


def _collect_priority_symbols(
    limit: int,
    stale_days: int = 30,
    priority_stale_days: int = 7,
    client=None,
    now: Optional[datetime] = None,
) -> List[str]:
    if client is None:
        client = get_supabase_client()
    now_dt = now or datetime.now(timezone.utc)
    priority_cutoff = (now_dt - timedelta(days=priority_stale_days)).isoformat()
    general_cutoff = (now_dt - timedelta(days=stale_days)).isoformat()

    # Load updated_at for cached symbols (paged so PostgREST's 1,000-row cap never hides rows)
    updated_map: Dict[str, str] = {}
    page_size = 1000
    for offset in range(0, 20000, page_size):
        res = (
            client.table("asset_fundamentals")
            .select("symbol, updated_at")
            .order("symbol")
            .range(offset, offset + page_size - 1)
            .execute()
        )
        batch = res.data or []
        for r in batch:
            raw_sym = r.get("symbol")
            ts = r.get("updated_at")
            if raw_sym and ts:
                clean = str(raw_sym).strip().upper().replace(".IS", "")
                ts_str = str(ts)
                if clean not in updated_map or ts_str > updated_map[clean]:
                    updated_map[clean] = ts_str
        if len(batch) < page_size:
            break

    def is_fresh(clean: str, cutoff: str) -> bool:
        return clean in updated_map and updated_map[clean] >= cutoff

    ordered: List[str] = []
    seen: Set[str] = set()

    def add_sym(raw_sym: str, cutoff: str) -> None:
        if not raw_sym:
            return
        sym = str(raw_sym).strip().upper()
        clean = sym.replace(".IS", "")
        if clean in seen or is_fresh(clean, cutoff):
            return
        seen.add(clean)
        ordered.append(sym)

    # 1. Open portfolio positions (priority staleness window)
    pos_res = (
        client.table("portfolio_positions")
        .select("assets(symbol)")
        .eq("is_open", True)
        .gt("quantity", 0)
        .execute()
    )
    for r in pos_res.data or []:
        asset = r.get("assets") or {}
        add_sym(asset.get("symbol", ""), priority_cutoff)

    # 2. Watchlist items (priority staleness window)
    wl_res = client.table("watchlist_items").select("assets(symbol)").execute()
    for r in wl_res.data or []:
        asset = r.get("assets") or {}
        add_sym(asset.get("symbol", ""), priority_cutoff)

    # 3. Open trade signals (priority staleness window)
    sig_res = (
        client.table("trade_signals")
        .select("assets(symbol)")
        .eq("status", "open")
        .execute()
    )
    for r in sig_res.data or []:
        asset = r.get("assets") or {}
        add_sym(asset.get("symbol", ""), priority_cutoff)

    # 4. Remaining active BIST & US equities — page ALL rows first, then sort oldest-first
    if len(ordered) < limit:
        candidates: List[Tuple[bool, str, str, str]] = []
        cand_seen: Set[str] = set()
        for offset in range(0, 10000, page_size):
            assets_res = (
                client.table("assets")
                .select("id, symbol")
                .eq("is_active", True)
                .in_("market", ["BIST", "US"])
                .order("id")
                .range(offset, offset + page_size - 1)
                .execute()
            )
            batch = assets_res.data or []
            for r in batch:
                raw_sym = r.get("symbol", "")
                if not raw_sym:
                    continue
                sym = str(raw_sym).strip().upper()
                clean = sym.replace(".IS", "")
                if clean in seen or clean in cand_seen or is_fresh(clean, general_cutoff):
                    continue
                cand_seen.add(clean)
                is_synced = clean in updated_map
                candidates.append((is_synced, updated_map.get(clean, ""), str(r.get("id", "")), sym))
            if len(batch) < page_size:
                break

        # Never-synced (False) first, then oldest updated_at ascending, then asset id tie-breaker
        candidates.sort(key=lambda item: (item[0], item[1], item[2]))
        for _, _, _, sym in candidates:
            seen.add(sym.replace(".IS", ""))
            ordered.append(sym)
            if len(ordered) >= limit:
                break

    return ordered[:limit]


def _parse_explicit_symbols(raw: str) -> List[str]:
    if not raw:
        return []
    out: List[str] = []
    seen: Set[str] = set()
    for part in raw.split(","):
        sym = part.strip().upper()
        if sym and sym not in seen:
            seen.add(sym)
            out.append(sym)
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description="Batch sync company fundamentals to Supabase.")
    parser.add_argument("--limit", type=int, default=150, help="Max symbols to sync per run.")
    parser.add_argument("--stale-days", type=int, default=30, help="Skip general universe symbols updated within N days.")
    parser.add_argument("--priority-stale-days", type=int, default=7, help="Skip priority symbols updated within N days.")
    parser.add_argument(
        "--symbols",
        type=str,
        default="",
        help="Optional comma-separated symbols to force re-sync (bypasses staleness), e.g. KO,ASELS.IS",
    )
    parser.add_argument("--delay", type=float, default=0.4, help="Delay in seconds between requests.")
    parser.add_argument(
        "--max-fail-ratio",
        type=float,
        default=0.25,
        help="Exit non-zero if failed / total exceeds this ratio (default 0.25).",
    )
    args = parser.parse_args()

    explicit = _parse_explicit_symbols(args.symbols)
    if explicit:
        symbols = explicit
        print(f"Force re-syncing fundamentals for {len(symbols)} explicit symbol(s): {', '.join(symbols)}")
    else:
        symbols = _collect_priority_symbols(
            limit=args.limit,
            stale_days=args.stale_days,
            priority_stale_days=args.priority_stale_days,
        )
        print(
            f"Syncing fundamentals for {len(symbols)} symbols "
            f"(limit={args.limit}, stale_days={args.stale_days}, priority_stale_days={args.priority_stale_days})..."
        )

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
