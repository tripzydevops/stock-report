#!/usr/bin/env python3
"""
MarketPulse - DST-Aware 30-Minute US Intraday Price Sync
--------------------------------------------------------
Checks America/New_York market hours (09:30–16:15 ET, Mon–Fri) so daylight
saving transitions (EST <-> EDT) never misalign the sync window.
Fetches recent daily OHLCV bars in bounded batches of 50 via fetch_us_prices()
and upserts today's bars into Supabase price_history.
"""
import argparse
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

backend_dir = Path(__file__).resolve().parent.parent
root_dir = backend_dir.parent
for p in (str(backend_dir), str(root_dir)):
    if p not in sys.path:
        sys.path.insert(0, p)

env_path = backend_dir / ".env"
if env_path.exists():
    from dotenv import load_dotenv
    load_dotenv(env_path)

from app.core.database import get_supabase_client
from app.services.data_fetcher import fetch_us_prices

NY_TZ = ZoneInfo("America/New_York")


def is_us_market_window(now_utc: datetime | None = None) -> tuple[bool, str]:
    now_ny = (now_utc or datetime.now(timezone.utc)).astimezone(NY_TZ)
    if now_ny.weekday() >= 5:
        return False, f"Weekend ({now_ny.strftime('%Y-%m-%d %H:%M %Z')})"
    mins = now_ny.hour * 60 + now_ny.minute
    # 09:30 ET (570) through 16:20 ET (980) — allows final post-close bar capture
    if 570 <= mins <= 980:
        return True, now_ny.strftime("%Y-%m-%d %H:%M %Z")
    return False, f"Outside US session ({now_ny.strftime('%Y-%m-%d %H:%M %Z')})"


def main() -> int:
    parser = argparse.ArgumentParser(description="DST-aware US intraday price sync")
    parser.add_argument("--force", action="store_true", help="Run even outside regular US market hours")
    parser.add_argument("--period", default="5d", help="yfinance lookback period (default: 5d)")
    parser.add_argument("--batch-size", type=int, default=50, help="Symbols per yfinance batch (default: 50)")
    args = parser.parse_args()

    in_window, window_label = is_us_market_window()
    if not in_window and not args.force:
        print(f"⏸️ Skipping US intraday sync: {window_label}")
        return 0

    print(f"🚀 Starting US intraday price sync ({window_label}, period={args.period}, batch_size={args.batch_size})")
    client = get_supabase_client()

    # Fetch all active US assets (paginated to avoid PostgREST 1,000-row cap)
    assets = []
    offset = 0
    while True:
        res = (
            client.table("assets")
            .select("id, symbol")
            .eq("market", "US")
            .eq("is_active", True)
            .range(offset, offset + 999)
            .execute()
        )
        rows = res.data or []
        assets.extend(rows)
        if len(rows) < 1000:
            break
        offset += 1000

    if not assets:
        print("⚠️ No active US assets found in Supabase.")
        return 1

    id_by_symbol = {str(a["symbol"]).strip().upper(): a["id"] for a in assets if a.get("symbol")}
    symbols = list(id_by_symbol.keys())
    print(f"📡 Fetching {len(symbols)} active US symbols in batches of {args.batch_size}...")

    frames = fetch_us_prices(symbols, period=args.period, batch_size=args.batch_size)
    now_iso = datetime.now(timezone.utc).isoformat()
    price_rows = []
    missing_symbols = []

    for sym in symbols:
        df = frames.get(sym)
        if df is None or df.empty:
            missing_symbols.append(sym)
            continue
        asset_id = id_by_symbol[sym]
        # Upsert the latest 2 bars to ensure both current session and prior close are accurate
        recent = df.tail(2)
        for idx, row in recent.iterrows():
            close_val = row.get("close")
            if close_val is None or close_val <= 0:
                continue
            date_str = idx.strftime("%Y-%m-%d") if hasattr(idx, "strftime") else str(idx)[:10]
            open_val = row.get("open") if row.get("open") and row.get("open") > 0 else close_val
            high_val = row.get("high") if row.get("high") and row.get("high") > 0 else close_val
            low_val = row.get("low") if row.get("low") and row.get("low") > 0 else close_val
            vol_val = int(row.get("volume") or 0) if row.get("volume") == row.get("volume") else 0
            price_rows.append({
                "asset_id": asset_id,
                "date": date_str,
                "open": round(float(open_val), 4),
                "high": round(float(high_val), 4),
                "low": round(float(low_val), 4),
                "close": round(float(close_val), 4),
                "adj_close": round(float(close_val), 4),
                "volume": max(0, vol_val),
                "source": "yahoo",
                "observed_at": now_iso,
            })

    if not price_rows:
        print("❌ US intraday sync fetched 0 valid price rows.")
        return 1

    errors = 0
    for i in range(0, len(price_rows), 200):
        chunk = price_rows[i:i + 200]
        try:
            client.table("price_history").upsert(chunk, on_conflict="asset_id,date").execute()
        except Exception as e:
            errors += 1
            print(f"❌ Upsert error on chunk {i}: {e}")

    print(
        f"✅ US intraday sync finished: {len(frames)}/{len(symbols)} symbols updated "
        f"({len(price_rows)} rows upserted, {errors} chunk errors)."
    )
    if missing_symbols:
        print(f"⚠️ Failed/missing US symbols ({len(missing_symbols)}): {', '.join(missing_symbols[:30])}")

    return 1 if errors > 0 else 0


if __name__ == "__main__":
    raise SystemExit(main())
