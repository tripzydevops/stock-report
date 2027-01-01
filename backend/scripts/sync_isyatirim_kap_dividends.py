"""
Sync official BIST cash dividend declarations (KAP/MKK via İş Yatırım) into `public.asset_dividends`.

Usage:
    python backend/scripts/sync_bist_kap_dividends.py --symbols CCOLA,TUPRS,BIMAS,ISMEN,ASELS
    python backend/scripts/sync_bist_kap_dividends.py --limit 100
"""

import argparse
import sys
from pathlib import Path
from typing import List

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import get_supabase_client
from app.services.bist_kap_dividend_service import (
    fetch_bist_kap_dividends,
    upsert_bist_kap_dividends,
)


def _parse_symbols(raw: str) -> List[str]:
    out: List[str] = []
    seen = set()
    for part in (raw or "").split(","):
        s = part.strip().upper().replace(".IS", "")
        if s and s not in seen:
            seen.add(s)
            out.append(s)
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync official BIST KAP/MKK cash dividends (manual CLI; separate from root scripts/sync_bist_kap_dividends.py)")
    parser.add_argument("--symbols", type=str, default="", help="Comma-separated BIST tickers (e.g. CCOLA,TUPRS)")
    parser.add_argument("--limit", type=int, default=100, help="Max BIST tickers when --symbols is omitted")
    parser.add_argument("--dry-run", action="store_true", help="Reconcile against existing rows without writing to Supabase")
    args = parser.parse_args()

    client = get_supabase_client()
    explicit = _parse_symbols(args.symbols)

    if explicit:
        candidates = [f"{s}.IS" for s in explicit]
        res = client.table("assets").select("id, symbol").in_("symbol", candidates).execute()
        assets = res.data or []
    else:
        res = (
            client.table("assets")
            .select("id, symbol")
            .eq("is_active", True)
            .eq("market", "BIST")
            .order("symbol")
            .limit(args.limit)
            .execute()
        )
        assets = res.data or []

    totals = {
        "written": 0,
        "matched_within_1pct": 0,
        "mismatched_over_1pct": 0,
        "rights_flagged": 0,
        "no_existing_counterpart": 0,
    }
    failed_symbols: list[str] = []
    for idx, asset in enumerate(assets, start=1):
        sym = asset["symbol"]
        asset_id = asset["id"]
        try:
            records = fetch_bist_kap_dividends(sym)
            if not records:
                print(f"[KAP-DIV] {sym}: 0 cash dividends found", flush=True)
                continue
            stats = upsert_bist_kap_dividends(asset_id, records, client=client, dry_run=args.dry_run)
            for k in totals:
                totals[k] += stats[k]
            latest = records[-1]
            mode = "DRY-RUN" if args.dry_run else "SYNCED"
            print(
                f"[KAP-DIV][{mode}] {sym}: matched={stats['matched_within_1pct']} "
                f"mismatch={stats['mismatched_over_1pct']} rights={stats['rights_flagged']} "
                f"new={stats['no_existing_counterpart']} written={stats['written']} "
                f"(latest {latest['ex_date']} gross={latest['gross_amount']} net={latest['net_amount']} freq={latest['frequency']})",
                flush=True,
            )
        except Exception as exc:
            failed_symbols.append(sym)
            print(f"[KAP-DIV][ERROR] {sym}: {exc}", flush=True)
        if idx % 25 == 0:
            print(
                f"[KAP-DIV][PROGRESS] {idx}/{len(assets)} processed | totals={totals} | failed={len(failed_symbols)}",
                flush=True,
            )

    print(f"[KAP-DIV] Summary ({'DRY-RUN' if args.dry_run else 'LIVE'}): {totals} failed={len(failed_symbols)}")
    if failed_symbols:
        print(f"[KAP-DIV] Failed symbols: {', '.join(failed_symbols)}")
    # Exit non-zero only on systemic failure (>=10% of universe or all symbols failed)
    if assets and (len(failed_symbols) == len(assets) or len(failed_symbols) / len(assets) >= 0.10):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
