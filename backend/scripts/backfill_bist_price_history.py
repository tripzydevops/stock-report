"""
Resumable 5-Year BIST Price History Backfill (`public.price_history`).

Backfills active BIST symbols that currently have fewer than `--min-bars` (default 400)
daily bars in `public.price_history`, using `yfinance` (`auto_adjust=False`) so:
  - `close` = split-adjusted (NOT dividend-adjusted), matching P/E, P/S, and Dividend Yield bands.
  - `adj_close` = dividend + split adjusted.
  - Automatically skips any ticker with unresolved `KAP_UNADJUSTED_OR_MISMATCH` dividend rows
    unless `--include-flagged` is passed.
  - Idempotent upsert on `(asset_id, date)`; naturally resumable because completed symbols
    now have >= 400 bars.

Usage:
    python backend/scripts/backfill_bist_price_history.py --limit 10
    python backend/scripts/backfill_bist_price_history.py --symbols DCTTR.IS,MACKO.IS
"""

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Set

import yfinance as yf

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import get_supabase_client


def _parse_symbols(raw: str) -> List[str]:
    out: List[str] = []
    seen: Set[str] = set()
    for part in (raw or "").split(","):
        s = part.strip().upper()
        if not s:
            continue
        if not s.endswith(".IS"):
            s = f"{s}.IS"
        if s not in seen:
            seen.add(s)
            out.append(s)
    return out


def fetch_5y_bars(symbol: str) -> List[Dict]:
    df = yf.Ticker(symbol).history(period="5y", interval="1d", auto_adjust=False)
    if df is None or df.empty:
        return []
    rows: List[Dict] = []
    for idx, r in df.iterrows():
        close_val = r.get("Close")
        if close_val is None or close_val != close_val or float(close_val) <= 0:
            continue
        adj_val = r.get("Adj Close")
        adj_clean = float(adj_val) if (adj_val is not None and adj_val == adj_val and float(adj_val) > 0) else float(close_val)
        open_val = r.get("Open")
        high_val = r.get("High")
        low_val = r.get("Low")
        vol_val = r.get("Volume")
        rows.append({
            "date": idx.strftime("%Y-%m-%d"),
            "open": round(float(open_val), 6) if (open_val is not None and open_val == open_val) else round(float(close_val), 6),
            "high": round(float(high_val), 6) if (high_val is not None and high_val == high_val) else round(float(close_val), 6),
            "low": round(float(low_val), 6) if (low_val is not None and low_val == low_val) else round(float(close_val), 6),
            "close": round(float(close_val), 6),
            "adj_close": round(adj_clean, 6),
            "volume": int(vol_val) if (vol_val is not None and vol_val == vol_val and float(vol_val) >= 0) else 0,
        })
    return rows


def main() -> int:
    parser = argparse.ArgumentParser(description="Resumable 5Y BIST price_history backfill")
    parser.add_argument("--symbols", type=str, default="", help="Optional comma-separated BIST tickers")
    parser.add_argument("--limit", type=int, default=10, help="Batch size (default: 10)")
    parser.add_argument("--min-bars", type=int, default=400, help="Skip symbols already having >= min-bars")
    parser.add_argument("--include-flagged", action="store_true", help="Include symbols with unresolved dividend flags")
    parser.add_argument("--dry-run-jsonl", type=str, default="", help="Optional path to bist_dry_run_282_v2.jsonl to gate mismatched/flagged symbols")
    parser.add_argument("--dry-run", action="store_true", help="Fetch and report stats without writing")
    args = parser.parse_args()

    client = get_supabase_client()
    explicit = _parse_symbols(args.symbols)

    # Identify tickers with unresolved dividend flags (from DB and/or dry-run JSONL)
    flagged_ids: Set[str] = set()
    flagged_syms: Set[str] = set()
    if not args.include_flagged:
        fl_res = (
            client.table("asset_dividends")
            .select("asset_id")
            .like("resolution_notes", "KAP_UNADJUSTED_OR_MISMATCH%")
            .execute()
        )
        flagged_ids = {r["asset_id"] for r in (fl_res.data or []) if r.get("asset_id")}
        if args.dry_run_jsonl and Path(args.dry_run_jsonl).exists():
            for line in Path(args.dry_run_jsonl).read_text(encoding="utf-8").splitlines():
                if not line.strip():
                    continue
                rec = json.loads(line)
                if (rec.get("mismatch", 0) or 0) > 0 or (rec.get("rights", 0) or 0) > 0:
                    flagged_syms.add(str(rec.get("symbol", "")).upper())

    if explicit:
        res = client.table("assets").select("id, symbol").in_("symbol", explicit).execute()
        targets = [
            a for a in (res.data or [])
            if args.include_flagged or (a["id"] not in flagged_ids and a["symbol"].upper() not in flagged_syms)
        ]
    else:
        res = (
            client.table("assets")
            .select("id, symbol")
            .eq("is_active", True)
            .eq("market", "BIST")
            .order("symbol")
            .execute()
        )
        targets = []
        for a in res.data or []:
            if a["id"] in flagged_ids or a["symbol"].upper() in flagged_syms:
                continue
            cnt_res = (
                client.table("price_history")
                .select("id", count="exact")
                .eq("asset_id", a["id"])
                .limit(1)
                .execute()
            )
            bar_count = cnt_res.count or 0
            if bar_count < args.min_bars:
                targets.append(a)
                if len(targets) >= args.limit:
                    break

    now_iso = datetime.now(timezone.utc).isoformat()
    total_written = 0
    for a in targets:
        sym = a["symbol"]
        aid = a["id"]
        bars = fetch_5y_bars(sym)
        if not bars:
            print(f"[BACKFILL] {sym}: 0 bars from yfinance")
            time.sleep(0.3)
            continue

        zero_vol = sum(1 for b in bars if b["volume"] == 0)
        if not args.dry_run:
            payload = [
                {
                    "asset_id": aid,
                    **b,
                    "source": "yfinance_backfill",
                    "observed_at": now_iso,
                }
                for b in bars
            ]
            for i in range(0, len(payload), 250):
                client.table("price_history").upsert(
                    payload[i : i + 250], on_conflict="asset_id,date"
                ).execute()
            total_written += len(payload)

        mode = "DRY-RUN" if args.dry_run else "WRITTEN"
        print(
            f"[BACKFILL][{mode}] {sym}: {len(bars)} bars "
            f"({bars[0]['date']}..{bars[-1]['date']}, zero_vol={zero_vol})"
        )
        time.sleep(0.3)

    print(f"[BACKFILL] Done. Symbols={len(targets)}, rows_written={total_written}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
