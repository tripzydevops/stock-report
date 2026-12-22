"""
Official BIST Cash Dividend Declarations Service (KAP / MKK via İş Yatırım).

Fetches corporate action declarations from İş Yatırım's `GetSermayeArttirimlari`
JSON endpoint (which aggregates official KAP / MKK filings), filters strictly to
cash dividends (`SHHE_TIP_KODU == '04'`), and normalizes broker-agnostic rows for
`public.asset_dividends`.

Design rules:
- `ex_date` is derived in Europe/Istanbul calendar time from `SHHE_TARIH`.
- `payment_date` is kept strictly `None` when the feed does not supply an explicit
  distribution date (never fabricated with a T+2 broker assumption).
- `gross_amount` is the official TRY gross dividend per 1 TL nominal share
  (`SHHE_NAKIT_TEM_ORAN / 100` or `SHHE_BRUT_TEMETTU`).
- `net_amount` uses the feed's explicit net value when present; otherwise estimates
  using Turkey's statutory individual withholding tax:
    * 15% prior to 2021-12-22
    * 10% from 2021-12-22 through 2024-12-21 (Decree No. 4936)
    * 15% from 2024-12-22 onward (Decree No. 9286)
- `frequency` is inferred dynamically from the median gap of the most recent 8
  declared ex-dates (returns `None` when < 3 dates exist so callers preserve stored cadence).
"""

import json
import logging
import threading
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

ISYATIRIM_CORP_ACTIONS_URL = (
    "https://www.isyatirim.com.tr/_layouts/15/IsYatirim.Website/"
    "StockInfo/CompanyInfoAjax.aspx/GetSermayeArttirimlari"
)
REQUEST_TIMEOUT_SEC = 20
MIN_INTERVAL_SEC = 0.30
ISTANBUL_TZ = timezone(timedelta(hours=3))

_rate_lock = threading.Lock()
_last_req_ts = 0.0


def _throttled_post_json(url: str, payload: Dict[str, Any], retries: int = 1) -> Optional[Any]:
    global _last_req_ts
    body = json.dumps(payload).encode("utf-8")
    headers = {
        "Content-Type": "application/json; charset=UTF-8",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) MarketPulse/1.0",
        "X-Requested-With": "XMLHttpRequest",
    }

    for attempt in range(retries + 1):
        with _rate_lock:
            now = time.monotonic()
            wait = MIN_INTERVAL_SEC - (now - _last_req_ts)
            if wait > 0:
                time.sleep(wait)
            _last_req_ts = time.monotonic()

        req = urllib.request.Request(url, data=body, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT_SEC) as resp:
                raw = json.loads(resp.read().decode("utf-8"))
                inner = raw.get("d")
                if isinstance(inner, str):
                    return json.loads(inner)
                return inner if isinstance(inner, list) else []
        except Exception as exc:
            if attempt < retries:
                time.sleep(1.0)
                continue
            logger.warning("İş Yatırım corporate actions fetch failed for %s: %s", payload.get("hisseKodu"), exc)
            return None
    return None


def _safe_float(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        f = float(val)
        return f if (f == f and abs(f) != float("inf")) else None
    except (TypeError, ValueError):
        return None


def _ms_to_istanbul_date(ms: Any) -> Optional[str]:
    f = _safe_float(ms)
    if f is None or f <= 0:
        return None
    try:
        dt = datetime.fromtimestamp(f / 1000.0, tz=ISTANBUL_TZ)
        return dt.strftime("%Y-%m-%d")
    except (OverflowError, OSError, ValueError):
        return None


def bist_statutory_wht_rate(date_str: str) -> float:
    """Statutory Turkish individual dividend withholding tax rate."""
    d = str(date_str or "")[:10]
    if "2021-12-22" <= d < "2024-12-22":
        return 0.10
    return 0.15


def infer_bist_frequency(ex_dates: List[str]) -> Optional[str]:
    """
    Infers payout frequency from the most recent 8 unique ex-dates.
    Returns None when fewer than 3 dates (< 2 gaps >= 10 days) exist.
    """
    parsed = sorted({str(d)[:10] for d in ex_dates if d and len(str(d)) >= 10})
    if len(parsed) < 3:
        return None
    recent = parsed[-8:]
    gaps: List[int] = []
    for i in range(1, len(recent)):
        try:
            d0 = datetime.strptime(recent[i - 1], "%Y-%m-%d")
            d1 = datetime.strptime(recent[i], "%Y-%m-%d")
            delta = (d1 - d0).days
            if delta >= 10:
                gaps.append(delta)
        except ValueError:
            continue
    if len(gaps) < 2:
        return None
    gaps.sort()
    median_gap = gaps[len(gaps) // 2]
    if median_gap <= 45:
        return "Monthly"
    if median_gap <= 120:
        return "Quarterly"
    if median_gap <= 230:
        return "Semi-Annual"
    return "Annual"


def parse_isyatirim_cash_dividends(
    symbol: str,
    raw_rows: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """
    Parses İş Yatırım `GetSermayeArttirimlari` rows into normalized, broker-agnostic
    cash dividend records ready for `public.asset_dividends`.
    - Split-adjusts historical rows via `row_capital / latest_capital` ONLY when no
      paid-in rights issue (`SHHE_TIP_KODU` in `{'01', '03'}`) occurred after `ex_date`.
    - Flags rows with subsequent rights issues as `needs_rights_reconciliation=True`
      without applying a share-count ratio.
    """
    clean_sym = str(symbol or "").strip().upper().replace(".IS", "")
    ticker_sym = f"{clean_sym}.IS"

    # Determine latest share capital and dates of any non-bonus corporate actions
    # Strict whitelist: only pure bonus issues ('02') and cash dividends ('04') are safe
    # for capital-ratio split adjustment; any other action (e.g. '01', '03', '07', unknown)
    # occurring after a dividend's ex_date blocks auto-adjustment.
    latest_capital: Optional[float] = None
    latest_cap_ms: float = -1.0
    non_bonus_action_dates: List[str] = []

    for row in raw_rows or []:
        ms = _safe_float(row.get("SHHE_TARIH")) or 0.0
        cap = _safe_float(row.get("HSP_BOLUNME_SONRASI_SERMAYE"))
        if cap is not None and cap > 0 and ms >= latest_cap_ms:
            latest_cap_ms = ms
            latest_capital = cap
        tip = str(row.get("SHHE_TIP_KODU") or "").strip()
        if tip and tip not in {"02", "04", "99"}:
            rd = _ms_to_istanbul_date(ms)
            if rd:
                non_bonus_action_dates.append(rd)

    parsed_by_ex: Dict[str, Dict[str, Any]] = {}
    for row in raw_rows or []:
        # Strictly cash dividends only (SHHE_TIP_KODU == '04'); ignore stock splits / bonus issues
        tip = str(row.get("SHHE_TIP_KODU") or "").strip()
        if tip != "04":
            continue

        ex_date = _ms_to_istanbul_date(row.get("SHHE_TARIH"))
        if not ex_date:
            continue

        # Gross DPS per 1 TL nominal share: prefer explicit TL field, else rate % / 100
        gross_tl = _safe_float(row.get("SHHE_BRUT_TEMETTU"))
        if gross_tl is None or gross_tl <= 0:
            rate_pct = _safe_float(
                row.get("SHHE_NAKIT_TM_ORAN")
                if row.get("SHHE_NAKIT_TM_ORAN") is not None
                else row.get("SHHE_NAKIT_TEM_ORAN")
            )
            if rate_pct is not None and rate_pct > 0:
                gross_tl = round(rate_pct / 100.0, 6)

        if gross_tl is None or gross_tl <= 0:
            continue

        # Optional explicit payment date (kept strictly None if not supplied)
        pay_date = _ms_to_istanbul_date(row.get("SHHE_ODEME_TARIHI")) if row.get("SHHE_ODEME_TARIHI") else None

        # Explicit net if provided (SHHE_NAKIT_TM_ORAN_NET % / 100 or SHHE_NET_TEMETTU);
        # otherwise statutory individual WHT estimate
        net_tl = _safe_float(row.get("SHHE_NET_TEMETTU"))
        if net_tl is None or net_tl <= 0:
            net_rate_pct = _safe_float(row.get("SHHE_NAKIT_TM_ORAN_NET"))
            if net_rate_pct is not None and net_rate_pct > 0:
                net_tl = round(net_rate_pct / 100.0, 6)
        if net_tl is None or net_tl <= 0:
            wht = bist_statutory_wht_rate(pay_date or ex_date)
            net_tl = round(gross_tl * (1.0 - wht), 6)

        # Bonus-issue split adjustment via capital ratio (blocked if any non-bonus action occurred later)
        row_cap = _safe_float(row.get("HSP_BOLUNME_SONRASI_SERMAYE"))
        has_later_non_bonus = any(rd > ex_date for rd in non_bonus_action_dates)
        needs_rights_reconciliation = False
        at_latest_capital = True
        if row_cap and latest_capital and row_cap < latest_capital * 0.999:
            at_latest_capital = False
            if has_later_non_bonus:
                needs_rights_reconciliation = True
            else:
                factor = row_cap / latest_capital
                gross_tl = round(gross_tl * factor, 6)
                net_tl = round(net_tl * factor, 6)

        parsed_by_ex[ex_date] = {
            "symbol": ticker_sym,
            "ex_date": ex_date,
            "payment_date": pay_date,
            "amount": round(gross_tl, 6),
            "gross_amount": round(gross_tl, 6),
            "net_amount": round(net_tl, 6),
            "currency": "TRY",
            "is_confirmed": True,
            "source": "ISYATIRIM_KAP",
            "needs_rights_reconciliation": needs_rights_reconciliation,
            "at_latest_capital": at_latest_capital,
        }

    ex_dates = sorted(parsed_by_ex.keys())
    inferred_freq = infer_bist_frequency(ex_dates)

    result: List[Dict[str, Any]] = []
    for d in ex_dates:
        rec = parsed_by_ex[d]
        rec["frequency"] = inferred_freq
        result.append(rec)
    return result


def fetch_bist_kap_dividends(symbol: str) -> List[Dict[str, Any]]:
    """Fetches and normalizes official KAP/MKK cash dividends for a BIST ticker via İş Yatırım."""
    clean_sym = str(symbol or "").strip().upper().replace(".IS", "")
    if not clean_sym:
        return []
    payload = {
        "hisseKodu": clean_sym,
        "hisseTanimKodu": "",
        "yil": 0,
        "zaman": "HEPSI",
        "endeksKodu": "09",
        "sektorKodu": "",
    }
    raw_rows = _throttled_post_json(ISYATIRIM_CORP_ACTIONS_URL, payload, retries=1)
    if not raw_rows:
        return []
    return parse_isyatirim_cash_dividends(clean_sym, raw_rows)


def upsert_bist_kap_dividends(
    asset_id: str,
    records: List[Dict[str, Any]],
    client=None,
    dry_run: bool = False,
) -> Dict[str, int]:
    """
    Idempotently upserts KAP/MKK cash dividend rows into `public.asset_dividends`
    keyed on `(asset_id, ex_date)` with a ±3-day match guard.
    - When `dry_run=True`, performs zero writes and returns reconciliation counts.
    - Preserves stored `payment_date`, `frequency`, and existing confirmed `source`
      if already confirmed by the scheduled KAP job.
    """
    stats = {
        "written": 0,
        "matched_within_1pct": 0,
        "mismatched_over_1pct": 0,
        "rights_flagged": 0,
        "no_existing_counterpart": 0,
    }
    if not asset_id or not records:
        return stats
    if client is None:
        from app.core.database import get_supabase_client
        client = get_supabase_client()

    existing_res = (
        client.table("asset_dividends")
        .select("id, ex_date, amount, frequency, payment_date, is_confirmed, source")
        .eq("asset_id", asset_id)
        .execute()
    )
    existing_rows = [r for r in (existing_res.data or []) if r.get("ex_date")]
    stored_freq = next(
        (r.get("frequency") for r in existing_rows if r.get("frequency")),
        None,
    )

    def _find_matching_existing(target_ex: str) -> Optional[Dict[str, Any]]:
        try:
            t_dt = datetime.strptime(target_ex, "%Y-%m-%d")
        except ValueError:
            return None
        best_row = None
        best_diff = 4  # strictly <= 3 days
        for r in existing_rows:
            ex_s = str(r["ex_date"])[:10]
            try:
                r_dt = datetime.strptime(ex_s, "%Y-%m-%d")
            except ValueError:
                continue
            diff = abs((t_dt - r_dt).days)
            if diff < best_diff:
                best_diff = diff
                best_row = r
        return best_row

    now_iso = datetime.now(timezone.utc).isoformat()

    for rec in records:
        ex_date = rec["ex_date"]
        existing = _find_matching_existing(ex_date)
        eff_freq = rec.get("frequency") or stored_freq or "Annual"
        eff_pay_date = rec.get("payment_date") or (existing.get("payment_date") if existing else None)
        eff_source = (
            existing.get("source")
            if (existing and existing.get("is_confirmed") and existing.get("source"))
            else "ISYATIRIM_KAP"
        )

        eff_amount = rec["amount"]
        eff_gross = rec["gross_amount"]
        eff_net = rec["net_amount"]
        res_notes = None

        if rec.get("needs_rights_reconciliation"):
            stats["rights_flagged"] += 1

        if existing:
            prev_amt = _safe_float(existing.get("amount"))
            if prev_amt and prev_amt > 0:
                ratio = eff_gross / prev_amt
                inv_ratio = prev_amt / eff_gross if eff_gross > 0 else 0.0
                wht_rate = bist_statutory_wht_rate(eff_pay_date or ex_date)
                gross_from_net_ratio = 1.0 / (1.0 - wht_rate)
                is_yahoo_duplicate = (
                    rec.get("at_latest_capital", True)
                    and not rec.get("needs_rights_reconciliation")
                    and any(abs(inv_ratio - k) <= 0.01 for k in (2, 3, 4))
                )
                is_net_in_amount = (
                    not rec.get("needs_rights_reconciliation")
                    and abs(ratio - gross_from_net_ratio) <= 0.015
                )

                if is_yahoo_duplicate:
                    stats["matched_within_1pct"] += 1
                    res_notes = f"YAHOO_DUPLICATE_REPLACED: prev={prev_amt}, official_gross={eff_gross}"
                elif is_net_in_amount:
                    stats["matched_within_1pct"] += 1
                    res_notes = f"NET_IN_AMOUNT_UPGRADED_TO_GROSS: prev_net={prev_amt}, official_gross={eff_gross}"
                elif rec.get("needs_rights_reconciliation") or abs(ratio - 1.0) > 0.01:
                    stats["mismatched_over_1pct"] += 1
                    logger.warning(
                        "Dividend reconciliation mismatch for %s %s: kap_gross=%.6f vs existing=%.6f (ratio=%.4f)",
                        rec["symbol"], ex_date, eff_gross, prev_amt, ratio,
                    )
                    res_notes = f"KAP_UNADJUSTED_OR_MISMATCH: official_gross={eff_gross}, official_net={eff_net}"
                    eff_amount = prev_amt
                    eff_gross = prev_amt
                    eff_net = round(prev_amt * (1.0 - wht_rate), 6)
                else:
                    stats["matched_within_1pct"] += 1
            else:
                stats["matched_within_1pct"] += 1
        else:
            stats["no_existing_counterpart"] += 1

        if dry_run:
            continue

        row_payload = {
            "asset_id": asset_id,
            "symbol": rec["symbol"],
            "ex_date": ex_date,
            "payment_date": eff_pay_date,
            "amount": eff_amount,
            "gross_amount": eff_gross,
            "net_amount": eff_net,
            "currency": "TRY",
            "frequency": eff_freq,
            "is_confirmed": True,
            "source": eff_source,
            "resolution_notes": res_notes,
            "updated_at": now_iso,
        }

        if existing:
            client.table("asset_dividends").update(row_payload).eq("id", existing["id"]).execute()
        else:
            client.table("asset_dividends").insert(row_payload).execute()
        stats["written"] += 1

    return stats
