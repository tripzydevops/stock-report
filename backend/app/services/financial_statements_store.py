"""
Point-in-time persistence store for `public.financial_statements` and
`public.financial_statement_revisions`.

Design rules:
- Existing rows are skipped completely when unchanged (no spurious rewrites or revisions).
- When a filing changes (amendment/restatement or newly populated field), the previous
  row is archived verbatim into `financial_statement_revisions` before updating the
  current row and incrementing `revision_number`.
- All bulk upserts are batch-chunked (100 rows max) with explicit `on_conflict` keys.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.database import get_supabase_client

logger = logging.getLogger(__name__)

_NUMERIC_FIELDS = (
    "revenue",
    "operating_income",
    "ebitda",
    "net_income",
    "eps",
    "operating_cash_flow",
    "capex",
    "free_cash_flow",
    "total_cash",
    "total_debt",
    "stockholders_equity",
    "shares_outstanding",
    "operating_margin_pct",
    "roe_pct",
    "debt_to_equity",
)

_META_FIELDS = (
    "fiscal_period",
    "accounting_basis",
    "currency",
    "is_cumulative",
    "derived",
    "filed_at",
)

_CHUNK_SIZE = 100


def _norm_str(val: Any) -> Optional[str]:
    if val is None or val == "":
        return None
    s = str(val).strip()
    return s if s else None


def _norm_date(val: Any) -> Optional[str]:
    s = _norm_str(val)
    return s[:10] if s else None


def _numbers_equal(a: Any, b: Any, tol: float) -> bool:
    if a is None and b is None:
        return True
    if a is None or b is None:
        return False
    try:
        return abs(float(a) - float(b)) <= tol
    except (ValueError, TypeError):
        return str(a) == str(b)


def has_statement_changed(
    existing: Dict[str, Any],
    incoming: Dict[str, Any],
    tol: float = 1e-4,
) -> bool:
    """Returns True if any metadata or numeric column meaningfully differs."""
    for field in _META_FIELDS:
        ev = existing.get(field)
        iv = incoming.get(field)
        if field == "filed_at":
            if _norm_date(ev) != _norm_date(iv):
                return True
        elif field in ("is_cumulative", "derived"):
            if bool(ev) != bool(iv):
                return True
        else:
            if _norm_str(ev) != _norm_str(iv):
                return True

    for field in _NUMERIC_FIELDS:
        if not _numbers_equal(existing.get(field), incoming.get(field), tol):
            return True

    return False


def _build_snapshot(row: Dict[str, Any]) -> Dict[str, Any]:
    snap: Dict[str, Any] = {
        "period_type": row.get("period_type"),
        "period_end": _norm_date(row.get("period_end")),
        "source": row.get("source"),
    }
    for field in _META_FIELDS:
        val = row.get(field)
        snap[field] = _norm_date(val) if field == "filed_at" else val
    snap["first_filed_at"] = _norm_date(row.get("first_filed_at"))
    for field in _NUMERIC_FIELDS:
        val = row.get(field)
        snap[field] = float(val) if val is not None else None
    return snap


def _chunked(items: List[Dict[str, Any]], size: int = _CHUNK_SIZE):
    for i in range(0, len(items), size):
        yield items[i : i + size]


def upsert_financial_statements(
    asset_id: str,
    symbol: str,
    rows: List[Dict[str, Any]],
    client=None,
) -> Dict[str, int]:
    """
    Idempotently persists normalized statement rows with revision tracking.
    Returns `{"inserted": n, "revised": n, "unchanged": n}`.
    """
    counts = {"inserted": 0, "revised": 0, "unchanged": 0}
    if not asset_id or not rows:
        return counts

    if client is None:
        client = get_supabase_client()

    # Deduplicate incoming rows by unique key (period_type, period_end, source)
    deduped: Dict[Tuple[str, str, str], Dict[str, Any]] = {}
    sources = set()
    for raw in rows:
        ptype = _norm_str(raw.get("period_type"))
        pend = _norm_date(raw.get("period_end"))
        src = _norm_str(raw.get("source"))
        if not ptype or not pend or not src:
            continue
        key = (ptype, pend, src)
        deduped[key] = raw
        sources.add(src)

    if not deduped:
        return counts

    # Load existing rows for this asset across the incoming sources
    existing_map: Dict[Tuple[str, str, str], Dict[str, Any]] = {}
    existing_res = (
        client.table("financial_statements")
        .select("*")
        .eq("asset_id", asset_id)
        .in_("source", sorted(sources))
        .execute()
    )
    for ex in existing_res.data or []:
        ptype = _norm_str(ex.get("period_type"))
        pend = _norm_date(ex.get("period_end"))
        src = _norm_str(ex.get("source"))
        if ptype and pend and src:
            existing_map[(ptype, pend, src)] = ex

    now_iso = datetime.now(timezone.utc).isoformat()
    to_insert: List[Dict[str, Any]] = []
    to_revise_archive: List[Dict[str, Any]] = []
    to_revise_update: List[Dict[str, Any]] = []
    to_backfill_first_filed: List[Tuple[str, str]] = []

    for key, incoming in deduped.items():
        ptype, pend, src = key
        incoming_first_filed = _norm_date(incoming.get("first_filed_at")) or _norm_date(incoming.get("filed_at"))
        record: Dict[str, Any] = {
            "asset_id": asset_id,
            "symbol": symbol,
            "period_type": ptype,
            "period_end": pend,
            "fiscal_period": incoming.get("fiscal_period") or pend,
            "source": src,
            "accounting_basis": incoming.get("accounting_basis"),
            "currency": str(incoming.get("currency") or "USD").upper(),
            "is_cumulative": bool(incoming.get("is_cumulative", False)),
            "derived": bool(incoming.get("derived", False)),
            "filed_at": _norm_date(incoming.get("filed_at")),
            "eps_filed_at": _norm_date(incoming.get("eps_filed_at")),
            "fetched_at": now_iso,
            "updated_at": now_iso,
        }
        for field in _NUMERIC_FIELDS:
            record[field] = incoming.get(field)

        existing = existing_map.get(key)
        if existing is None:
            record["first_filed_at"] = incoming_first_filed
            record["revision_number"] = 1
            to_insert.append(record)
            continue

        existing_first_filed = _norm_date(existing.get("first_filed_at"))
        existing_eps_filed = _norm_date(existing.get("eps_filed_at"))
        incoming_eps_filed = _norm_date(incoming.get("eps_filed_at"))
        if not has_statement_changed(existing, record):
            patch: Dict[str, Any] = {}
            if existing_first_filed is None and incoming_first_filed is not None:
                patch["first_filed_at"] = incoming_first_filed
            if existing_eps_filed is None and incoming_eps_filed is not None:
                patch["eps_filed_at"] = incoming_eps_filed
            if patch:
                to_backfill_first_filed.append((existing["id"], patch))
            counts["unchanged"] += 1
            continue

        # Never overwrite an already-recorded first_filed_at during a revision
        record["first_filed_at"] = existing_first_filed or incoming_first_filed
        old_rev = int(existing.get("revision_number") or 1)
        to_revise_archive.append({
            "statement_id": existing["id"],
            "asset_id": asset_id,
            "symbol": existing.get("symbol") or symbol,
            "period_type": ptype,
            "period_end": pend,
            "source": src,
            "revision_number": old_rev,
            "filed_at": _norm_date(existing.get("filed_at")),
            "superseded_at": now_iso,
            "snapshot": _build_snapshot(existing),
        })
        record["revision_number"] = old_rev + 1
        to_revise_update.append(record)

    # 1. Insert brand-new periods
    for chunk in _chunked(to_insert):
        client.table("financial_statements").upsert(
            chunk,
            on_conflict="asset_id,period_type,period_end,source",
        ).execute()
    counts["inserted"] = len(to_insert)

    # 2. Backfill missing first_filed_at / eps_filed_at in-place on unchanged rows (no revision bump)
    for stmt_id, patch in to_backfill_first_filed:
        client.table("financial_statements").update(patch).eq("id", stmt_id).execute()

    # 2. Archive superseded revisions BEFORE overwriting current rows
    if to_revise_archive:
        for chunk in _chunked(to_revise_archive):
            client.table("financial_statement_revisions").upsert(
                chunk,
                on_conflict="statement_id,revision_number",
            ).execute()
        for chunk in _chunked(to_revise_update):
            client.table("financial_statements").upsert(
                chunk,
                on_conflict="asset_id,period_type,period_end,source",
            ).execute()
        counts["revised"] = len(to_revise_update)

    logger.info(
        "financial_statements sync for %s: inserted=%d revised=%d unchanged=%d",
        symbol,
        counts["inserted"],
        counts["revised"],
        counts["unchanged"],
    )
    return counts
