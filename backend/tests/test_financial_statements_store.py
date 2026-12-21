"""Unit tests for revision-aware financial_statements persistence store."""

from pathlib import Path
import sys
from types import SimpleNamespace
import uuid

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services.financial_statements_store import (
    has_statement_changed,
    upsert_financial_statements,
)


class _FakeTableQuery:
    def __init__(self, store, table_name):
        self._store = store
        self._table = table_name
        self._filters = []
        self._op = None
        self._payload = None
        self._on_conflict = None

    def select(self, *_args):
        self._op = "select"
        return self

    def eq(self, col, val):
        self._filters.append(("eq", col, val))
        return self

    def in_(self, col, vals):
        self._filters.append(("in", col, set(vals)))
        return self

    def upsert(self, payload, on_conflict=None):
        self._op = "upsert"
        self._payload = payload if isinstance(payload, list) else [payload]
        self._on_conflict = on_conflict
        return self

    def update(self, payload):
        self._op = "update"
        self._payload = payload
        return self

    def execute(self):
        rows = self._store.tables.setdefault(self._table, [])
        if self._op == "select":
            matched = []
            for r in rows:
                ok = True
                for kind, col, val in self._filters:
                    if kind == "eq" and r.get(col) != val:
                        ok = False
                    elif kind == "in" and r.get(col) not in val:
                        ok = False
                if ok:
                    matched.append(dict(r))
            return SimpleNamespace(data=matched)

        if self._op == "upsert":
            self._store.write_counts[self._table] = self._store.write_counts.get(self._table, 0) + len(self._payload)
            key_cols = [c.strip() for c in (self._on_conflict or "").split(",") if c.strip()]
            out = []
            for rec in self._payload:
                existing_idx = None
                if key_cols:
                    key_tuple = tuple(rec.get(c) for c in key_cols)
                    for idx, ex in enumerate(rows):
                        if tuple(ex.get(c) for c in key_cols) == key_tuple:
                            existing_idx = idx
                            break
                if existing_idx is not None:
                    merged = dict(rows[existing_idx])
                    merged.update(rec)
                    rows[existing_idx] = merged
                    out.append(merged)
                else:
                    new_rec = dict(rec)
                    new_rec.setdefault("id", str(uuid.uuid4()))
                    rows.append(new_rec)
                    out.append(new_rec)
            return SimpleNamespace(data=out)

        if self._op == "update":
            self._store.write_counts[self._table] = self._store.write_counts.get(self._table, 0) + 1
            for r in rows:
                ok = True
                for kind, col, val in self._filters:
                    if kind == "eq" and r.get(col) != val:
                        ok = False
                if ok:
                    r.update(self._payload)
            return SimpleNamespace(data=[])

        return SimpleNamespace(data=[])


class _FakeClient:
    def __init__(self):
        self.tables = {"financial_statements": [], "financial_statement_revisions": []}
        self.write_counts = {}

    def table(self, name):
        return _FakeTableQuery(self, name)


def _sample_row(**overrides):
    base = {
        "period_type": "annual",
        "period_end": "2025-12-31",
        "fiscal_period": "FY2025",
        "source": "sec_edgar",
        "accounting_basis": "US_GAAP",
        "currency": "USD",
        "is_cumulative": False,
        "derived": False,
        "filed_at": "2026-02-20",
        "revenue": 1000.0,
        "operating_income": 250.0,
        "ebitda": 300.0,
        "net_income": 200.0,
        "eps": 2.0,
        "operating_cash_flow": 260.0,
        "capex": 40.0,
        "free_cash_flow": 220.0,
        "total_cash": 500.0,
        "total_debt": 300.0,
        "stockholders_equity": 800.0,
        "shares_outstanding": 100.0,
        "operating_margin_pct": 25.0,
        "roe_pct": 25.0,
        "debt_to_equity": 0.375,
    }
    base.update(overrides)
    return base


def test_insert_skip_unchanged_and_archive_restatement():
    client = _FakeClient()
    asset_id = "asset-ko-uuid"

    # 1. Initial insert -> revision_number=1, no revisions archived
    res1 = upsert_financial_statements(asset_id, "KO", [_sample_row()], client=client)
    assert res1 == {"inserted": 1, "revised": 0, "unchanged": 0}
    assert client.tables["financial_statements"][0]["revision_number"] == 1
    assert client.tables["financial_statement_revisions"] == []

    # 2. Identical re-sync -> skipped completely, zero extra writes
    client.write_counts.clear()
    res2 = upsert_financial_statements(asset_id, "KO", [_sample_row()], client=client)
    assert res2 == {"inserted": 0, "revised": 0, "unchanged": 1}
    assert client.write_counts == {}

    # 3. Amended 10-K/A restatement -> archives rev 1 snapshot, updates current to rev 2
    amended = _sample_row(revenue=1050.0, filed_at="2026-03-15")
    res3 = upsert_financial_statements(asset_id, "KO", [amended], client=client)
    assert res3 == {"inserted": 0, "revised": 1, "unchanged": 0}

    curr = client.tables["financial_statements"][0]
    assert curr["revision_number"] == 2
    assert curr["revenue"] == 1050.0
    assert curr["filed_at"] == "2026-03-15"
    # first_filed_at must stay immutable at the original filing date
    assert curr["first_filed_at"] == "2026-02-20"

    revs = client.tables["financial_statement_revisions"]
    assert len(revs) == 1
    assert revs[0]["statement_id"] == curr["id"]
    assert revs[0]["revision_number"] == 1
    assert revs[0]["filed_at"] == "2026-02-20"
    assert revs[0]["snapshot"]["revenue"] == 1000.0
    assert revs[0]["snapshot"]["first_filed_at"] == "2026-02-20"


def test_backfill_first_filed_at_in_place_without_revision_bump():
    client = _FakeClient()
    row = _sample_row()
    # Pre-seed an existing row with NULL first_filed_at (pre-migration row)
    seeded = dict(row, id="stmt-1", asset_id="asset-ko-uuid", symbol="KO", revision_number=1, first_filed_at=None)
    client.tables["financial_statements"].append(seeded)

    res = upsert_financial_statements("asset-ko-uuid", "KO", [_sample_row(first_filed_at="2026-02-10")], client=client)
    assert res == {"inserted": 0, "revised": 0, "unchanged": 1}
    assert client.tables["financial_statements"][0]["first_filed_at"] == "2026-02-10"
    assert client.tables["financial_statements"][0]["revision_number"] == 1
    assert client.tables["financial_statement_revisions"] == []


def test_has_statement_changed_detects_null_and_tolerance():
    base = _sample_row()
    assert has_statement_changed(base, _sample_row()) is False
    assert has_statement_changed(base, _sample_row(revenue=1000.00001)) is False
    assert has_statement_changed(base, _sample_row(revenue=None)) is True
    assert has_statement_changed(base, _sample_row(derived=True)) is True
