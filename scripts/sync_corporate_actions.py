"""Sync stock splits / bonus issues (bedelsiz) into public.corporate_actions."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import urllib.request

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
    "AGHOL.IS",
    "AEFES.IS",
    "ASELS.IS",
    "PETKM.IS",
    "VAKBN.IS",
    "KRDMD.IS",
    "HALKB.IS",
]


def fetch_splits(symbol: str, range_str: str = "10y") -> list[dict]:
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?range={range_str}&interval=1d&events=split"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        payload = json.loads(resp.read().decode("utf-8"))

    splits_raw = payload["chart"]["result"][0].get("events", {}).get("splits") or {}
    rows: list[dict] = []
    for item in sorted(splits_raw.values(), key=lambda x: x["date"]):
        num = float(item.get("numerator", 1))
        den = float(item.get("denominator", 1)) or 1.0
        ratio = round(num / den, 6)
        eff_date = dt.datetime.fromtimestamp(item["date"], dt.timezone.utc).strftime("%Y-%m-%d")
        rows.append(
            {
                "symbol": symbol,
                "action_type": "SPLIT" if ratio >= 1.0 else "REVERSE_SPLIT",
                "split_ratio": ratio,
                "effective_date": eff_date,
                "notes": f"Yahoo split {item.get('splitRatio', f'{num}:{den}')}",
            }
        )
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch corporate actions (splits/bedelsiz) for BIST holdings.")
    parser.add_argument("--symbols", nargs="+", default=DEFAULT_SYMBOLS)
    parser.add_argument("--range", default="10y")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    all_rows: list[dict] = []
    for sym in args.symbols:
        try:
            splits = fetch_splits(sym, args.range)
            all_rows.extend(splits)
            print(f"[OK] {sym:10s} | {len(splits)} split(s)")
        except Exception as exc:
            print(f"[ERR] {sym:10s} | {exc}")

    print(f"\nTotal corporate actions found: {len(all_rows)}")
    if args.dry_run or not os.getenv("SUPABASE_URL") or not os.getenv("SUPABASE_SERVICE_ROLE_KEY"):
        if not args.dry_run:
            print("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set — printing preview only.")
        for r in all_rows[:15]:
            print(f"  {r['effective_date']} | {r['symbol']:10s} | {r['action_type']:13s} | {r['split_ratio']}x")
        return

    # Live upsert via Supabase REST API (no extra dependencies)
    base_url = os.environ["SUPABASE_URL"].rstrip("/")
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates",
    }

    # Resolve asset_id map
    assets_req = urllib.request.Request(
        f"{base_url}/rest/v1/assets?select=id,symbol", headers=headers
    )
    with urllib.request.urlopen(assets_req, timeout=20) as resp:
        asset_map = {a["symbol"]: a["id"] for a in json.loads(resp.read().decode("utf-8"))}

    payload = []
    for r in all_rows:
        aid = asset_map.get(r["symbol"])
        if aid:
            payload.append({**r, "asset_id": aid})

    if payload:
        req = urllib.request.Request(
            f"{base_url}/rest/v1/corporate_actions",
            data=json.dumps(payload).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            print(f"Synced {len(payload)} corporate actions (HTTP {resp.status}).")


if __name__ == "__main__":
    main()
