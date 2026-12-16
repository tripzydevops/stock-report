#!/usr/bin/env python3
"""
MarketPulse - DST-Aware 30-Minute US Intraday Price & Indicator Sync
--------------------------------------------------------------------
Checks America/New_York market hours (09:30–16:20 ET, Mon–Fri) so daylight
saving transitions (EST <-> EDT) never misalign the sync window.
The workflow cron fires at :00 and :30 (last scheduled trigger at 16:00 ET;
the 16:20 ET grace window absorbs GitHub Actions cron jitter, while the daily
post-close cron at 20:15/21:15 UTC captures the settled EOD bar).

Fetches 1y daily OHLCV bars in bounded batches of 50 via fetch_us_prices(),
upserts the latest 2 bars into price_history (preserving Yahoo adj_close and
keeping missing open/high/low as NULL), and refreshes daily_indicators for the
latest bar so v_asset_screener indicators stay current intraday.
"""
import argparse
import math
import sys
import time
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

import pandas as pd
from app.core.database import get_supabase_client
from app.services.data_fetcher import fetch_us_prices

NY_TZ = ZoneInfo("America/New_York")


def is_us_market_window(now_utc: datetime | None = None) -> tuple[bool, str]:
    now_ny = (now_utc or datetime.now(timezone.utc)).astimezone(NY_TZ)
    if now_ny.weekday() >= 5:
        return False, f"Weekend ({now_ny.strftime('%Y-%m-%d %H:%M %Z')})"
    mins = now_ny.hour * 60 + now_ny.minute
    # 09:30 ET (570) through 16:20 ET (980): last :00/:30 cron is 16:00 ET + 20m jitter grace
    if 570 <= mins <= 980:
        return True, now_ny.strftime("%Y-%m-%d %H:%M %Z")
    return False, f"Outside US session ({now_ny.strftime('%Y-%m-%d %H:%M %Z')})"


def _finite_pos(val) -> float | None:
    try:
        f = float(val)
        return round(f, 4) if math.isfinite(f) and f > 0 else None
    except (TypeError, ValueError):
        return None


def _compute_latest_indicators(df: pd.DataFrame) -> dict | None:
    """Compute EMA20/50/200, RSI14, ATR14, volume_ratio, and 52w high/low from daily OHLCV."""
    closes = pd.to_numeric(df["close"], errors="coerce").dropna()
    if closes.empty:
        return None

    last_idx = closes.index[-1]
    date_str = last_idx.strftime("%Y-%m-%d") if hasattr(last_idx, "strftime") else str(last_idx)[:10]

    def _ema(span: int) -> float | None:
        if len(closes) < span:
            return None
        v = float(closes.ewm(span=span, adjust=False).mean().iloc[-1])
        return round(v, 4) if math.isfinite(v) else None

    rsi_val: float | None = None
    if len(closes) >= 15:
        delta = closes.diff()
        gain = delta.clip(lower=0).ewm(alpha=1 / 14, adjust=False).mean()
        loss = (-delta.clip(upper=0)).ewm(alpha=1 / 14, adjust=False).mean()
        last_loss = float(loss.iloc[-1])
        last_gain = float(gain.iloc[-1])
        if last_loss == 0 and last_gain > 0:
            rsi_val = 100.0
        elif last_loss > 0:
            rs = last_gain / last_loss
            v = 100.0 - (100.0 / (1.0 + rs))
            if math.isfinite(v):
                rsi_val = round(v, 2)

    atr_val: float | None = None
    if len(df) >= 15 and {"high", "low", "close"}.issubset(df.columns):
        h = pd.to_numeric(df["high"], errors="coerce")
        l = pd.to_numeric(df["low"], errors="coerce")
        c = pd.to_numeric(df["close"], errors="coerce")
        pc = c.shift(1)
        tr = pd.concat([(h - l), (h - pc).abs(), (l - pc).abs()], axis=1).max(axis=1).dropna()
        if len(tr) >= 14:
            v = float(tr.ewm(alpha=1 / 14, adjust=False).mean().iloc[-1])
            if math.isfinite(v) and v >= 0:
                atr_val = round(v, 4)

    vol_ratio: float | None = None
    if "volume" in df.columns and len(df) >= 2:
        vols = pd.to_numeric(df["volume"], errors="coerce").dropna()
        if len(vols) >= 2:
            prior = vols.iloc[-21:-1]
            prior_pos = prior[prior > 0]
            last_vol = float(vols.iloc[-1])
            if not prior_pos.empty and last_vol > 0:
                avg_vol = float(prior_pos.mean())
                if avg_vol > 0:
                    vol_ratio = round(last_vol / avg_vol, 4)

    highs = pd.to_numeric(df["high"], errors="coerce").dropna() if "high" in df.columns else closes
    lows = pd.to_numeric(df["low"], errors="coerce").dropna() if "low" in df.columns else closes
    high_52w = _finite_pos(highs.max()) if not highs.empty else None
    low_52w = _finite_pos(lows.min()) if not lows.empty else None

    return {
        "date": date_str,
        "ema_20": _ema(20),
        "ema_50": _ema(50),
        "ema_200": _ema(200),
        "rsi_14": rsi_val,
        "atr_14": atr_val,
        "volume_ratio": vol_ratio,
        "high_52w": high_52w,
        "low_52w": low_52w,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="DST-aware US intraday price & indicator sync")
    parser.add_argument("--force", action="store_true", help="Run even outside regular US market hours")
    parser.add_argument("--period", default="1y", help="yfinance lookback period (default: 1y for EMA200/52w)")
    parser.add_argument("--batch-size", type=int, default=50, help="Symbols per yfinance batch (default: 50)")
    parser.add_argument(
        "--min-coverage",
        type=float,
        default=0.99,
        help="Minimum symbol fetch coverage ratio before failing the job (default: 0.99)",
    )
    args = parser.parse_args()

    started_at = time.monotonic()

    in_window, window_label = is_us_market_window()
    if not in_window and not args.force:
        print(f"⏸️ Skipping US intraday sync: {window_label}")
        return 0

    print(f"🚀 Starting US intraday sync ({window_label}, period={args.period}, batch_size={args.batch_size})")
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
    indicator_rows = []
    missing_symbols = []

    for sym in symbols:
        df = frames.get(sym)
        if df is None or df.empty:
            missing_symbols.append(sym)
            continue
        asset_id = id_by_symbol[sym]

        # Upsert latest 2 bars preserving Yahoo adj_close and NULL open/high/low
        recent = df.tail(2)
        for idx, row in recent.iterrows():
            close_val = _finite_pos(row.get("close"))
            if close_val is None:
                continue
            date_str = idx.strftime("%Y-%m-%d") if hasattr(idx, "strftime") else str(idx)[:10]
            adj_close_val = _finite_pos(row.get("adj_close")) or close_val
            raw_vol = row.get("volume")
            vol_val = int(raw_vol) if raw_vol is not None and raw_vol == raw_vol and raw_vol >= 0 else None
            price_rows.append({
                "asset_id": asset_id,
                "date": date_str,
                "open": _finite_pos(row.get("open")),
                "high": _finite_pos(row.get("high")),
                "low": _finite_pos(row.get("low")),
                "close": close_val,
                "adj_close": adj_close_val,
                "volume": vol_val,
                "source": "yahoo",
                "observed_at": now_iso,
            })

        ind = _compute_latest_indicators(df)
        if ind:
            indicator_rows.append({"asset_id": asset_id, **ind})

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
            print(f"❌ price_history upsert error on chunk {i}: {e}")

    for i in range(0, len(indicator_rows), 200):
        chunk = indicator_rows[i:i + 200]
        try:
            client.table("daily_indicators").upsert(chunk, on_conflict="asset_id,date").execute()
        except Exception as e:
            errors += 1
            print(f"❌ daily_indicators upsert error on chunk {i}: {e}")

    elapsed_sec = round(time.monotonic() - started_at, 1)
    coverage = len(frames) / len(symbols) if symbols else 0.0
    print(
        f"✅ US intraday sync finished in {elapsed_sec}s: {len(frames)}/{len(symbols)} symbols "
        f"({coverage * 100:.2f}% coverage, {len(price_rows)} price rows, {len(indicator_rows)} indicator rows, {errors} chunk errors)."
    )
    if missing_symbols:
        print(f"⚠️ Failed/missing US symbols ({len(missing_symbols)}): {', '.join(missing_symbols[:30])}")

    if elapsed_sec > 300:
        print(f"⚠️ Runtime guard warning: sync took {elapsed_sec}s (> 300s threshold). Consider switching to --period 5d + DB history.")

    if coverage < args.min_coverage:
        print(
            f"❌ Coverage guard failed: {coverage * 100:.2f}% < {args.min_coverage * 100:.2f}% minimum "
            f"({len(missing_symbols)} missing symbols)."
        )
        return 1

    return 1 if errors > 0 else 0


if __name__ == "__main__":
    raise SystemExit(main())
