"""
MarketPulse Daily Digest Alert Script (Telegram / Stdout).

Checks Supabase once per day (after EOD sync) for:
1. Open 'swing' positions currently trading below their stop_loss.
2. Watchlist assets with an open trade_signal or Oversold > 200 EMA setup.
3. Upcoming ex-dividend dates in the next 3 days.

Environment variables:
    SUPABASE_URL, SUPABASE_SERVICE_KEY (or SUPABASE_SERVICE_ROLE_KEY)
    TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (optional; prints to stdout if unset)

TODO (Multi-User SaaS Roadmap):
    Currently single-user (one TELEGRAM_CHAT_ID) for initial testing.
    Next step: add `user_notification_settings` (user_id, telegram_chat_id, alerts_enabled, RLS on auth.uid())
    + bot deep-link onboarding, and loop per user_id so portfolio/watchlist alerts are sent privately per user.
"""

import os
import sys
import urllib.request
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import get_supabase_client


def build_digest_message() -> str:
    client = get_supabase_client()
    today = datetime.now(timezone.utc).date()
    in_3_days = (today + timedelta(days=3)).isoformat()
    today_iso = today.isoformat()

    lines = [f"📊 *MarketPulse Daily Digest* ({today_iso})"]

    # 1. Swing positions below stop-loss
    pos_res = (
        client.table("portfolio_positions")
        .select("asset_id, avg_entry_price, stop_loss, bucket, assets(symbol)")
        .eq("is_open", True)
        .gt("quantity", 0)
        .execute()
    )
    positions = pos_res.data or []
    asset_ids = [p["asset_id"] for p in positions if p.get("asset_id")]
    price_map = {}
    if asset_ids:
        lp_res = (
            client.table("v_latest_prices")
            .select("asset_id, latest_price")
            .in_("asset_id", asset_ids)
            .execute()
        )
        for r in lp_res.data or []:
            price_map[r["asset_id"]] = r.get("latest_price")

    stop_alerts = []
    for p in positions:
        if (p.get("bucket") or "swing") != "swing":
            continue
        sl = p.get("stop_loss")
        lp = price_map.get(p.get("asset_id"))
        if sl is not None and lp is not None and float(lp) < float(sl):
            sym = (p.get("assets") or {}).get("symbol", "?")
            stop_alerts.append(f"• `{sym}`: {float(lp):.2f} < stop {float(sl):.2f}")

    if stop_alerts:
        lines.append("\n🛑 *Swing Positions Below Stop-Loss:*")
        lines.extend(stop_alerts)

    # 2. Watchlist active signals / oversold above 200 EMA
    wl_res = client.table("watchlist_items").select("asset_id").execute()
    wl_ids = list({r["asset_id"] for r in (wl_res.data or []) if r.get("asset_id")})
    wl_alerts = []
    if wl_ids:
        sc_res = (
            client.table("v_asset_screener")
            .select("symbol, latest_price, rsi_14, ema_200, active_signal_strategy")
            .in_("asset_id", wl_ids)
            .execute()
        )
        for s in sc_res.data or []:
            sig = s.get("active_signal_strategy")
            rsi = s.get("rsi_14")
            lp = s.get("latest_price")
            ema = s.get("ema_200")
            if sig:
                wl_alerts.append(f"• `{s['symbol']}`: active signal *{sig}*")
            elif rsi is not None and lp is not None and ema is not None and float(rsi) < 35 and float(lp) > float(ema):
                wl_alerts.append(f"• `{s['symbol']}`: Oversold (RSI {float(rsi):.0f}) above 200 EMA")

    if wl_alerts:
        lines.append("\n⚡ *Watchlist Setups:*")
        lines.extend(wl_alerts[:10])

    # 3. Ex-dividends in next 3 days
    div_res = (
        client.table("asset_dividends")
        .select("symbol, ex_date, amount, currency")
        .gte("ex_date", today_iso)
        .lte("ex_date", in_3_days)
        .order("ex_date")
        .limit(10)
        .execute()
    )
    divs = div_res.data or []
    if divs:
        lines.append("\n💰 *Ex-Dividends (Next 3 Days):*")
        for d in divs:
            lines.append(f"• `{d['symbol']}`: ex {d['ex_date']} ({d.get('amount')} {d.get('currency', '')})")

    if len(lines) == 1:
        lines.append("\n✅ No stop-loss breaches, new watchlist setups, or ex-dividends in the next 3 days.")

    return "\n".join(lines)


def send_telegram(text: str) -> bool:
    token = os.getenv("TELEGRAM_BOT_TOKEN")
    chat_id = os.getenv("TELEGRAM_CHAT_ID")
    if not token or not chat_id:
        print("[DRY RUN - TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID not set]\n" + text)
        return False

    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload = json.dumps({"chat_id": chat_id, "text": text, "parse_mode": "Markdown"}).encode("utf-8")
    req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        return resp.status == 200


if __name__ == "__main__":
    msg = build_digest_message()
    sent = send_telegram(msg)
    if sent:
        print("Daily digest sent to Telegram successfully.")
