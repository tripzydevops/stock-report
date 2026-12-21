"""Unit tests for fundamentals sync oldest-first rotation and tiered staleness."""

from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
from types import SimpleNamespace

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from scripts.sync_fundamentals import _collect_priority_symbols, _parse_explicit_symbols


class _FakeQuery:
    def __init__(self, rows):
        self._rows = list(rows)
        self._range = None

    def select(self, *_args, **_kwargs):
        return self

    def eq(self, *_args, **_kwargs):
        return self

    def gt(self, *_args, **_kwargs):
        return self

    def in_(self, *_args, **_kwargs):
        return self

    def order(self, *_args, **_kwargs):
        return self

    def range(self, start, end):
        self._range = (start, end)
        return self

    def execute(self):
        if self._range is None:
            return SimpleNamespace(data=self._rows)
        start, end = self._range
        return SimpleNamespace(data=self._rows[start : end + 1])


class _FakeClient:
    def __init__(self, tables):
        self._tables = tables

    def table(self, name):
        return _FakeQuery(self._tables.get(name, []))


def test_never_synced_and_oldest_first_prevents_starvation():
    now = datetime(2026, 12, 21, 6, 0, 0, tzinfo=timezone.utc)
    fake_client = _FakeClient(
        {
            "asset_fundamentals": [
                {"symbol": "AAA", "updated_at": (now - timedelta(days=35)).isoformat()},
                {"symbol": "BBB", "updated_at": (now - timedelta(days=90)).isoformat()},
                {"symbol": "CCC", "updated_at": (now - timedelta(days=10)).isoformat()},  # fresh (<30d)
                {"symbol": "DDD", "updated_at": (now - timedelta(days=60)).isoformat()},
            ],
            "portfolio_positions": [],
            "watchlist_items": [],
            "trade_signals": [],
            "financial_statements": [
                {"symbol": "CCC"},
                {"symbol": "GEN_10D"},
                {"symbol": "HOLD_FRESH"},
            ],
            "assets": [
                {"id": "1", "symbol": "AAA"},
                {"id": "2", "symbol": "BBB"},
                {"id": "3", "symbol": "CCC"},
                {"id": "4", "symbol": "DDD"},
                {"id": "5", "symbol": "EEE"},  # never synced
                {"id": "6", "symbol": "FFF.IS"},  # never synced
            ],
        }
    )

    # Order must be: never-synced (EEE, FFF.IS), then oldest stale (BBB 90d, DDD 60d, AAA 35d). CCC skipped.
    selected = _collect_priority_symbols(
        limit=10,
        stale_days=30,
        priority_stale_days=7,
        client=fake_client,
        now=now,
    )
    assert selected == ["EEE", "FFF.IS", "BBB", "DDD", "AAA"]


def test_tiered_staleness_respects_priority_and_general_windows():
    now = datetime(2026, 12, 21, 6, 0, 0, tzinfo=timezone.utc)
    fake_client = _FakeClient(
        {
            "asset_fundamentals": [
                {"symbol": "HOLD_STALE", "updated_at": (now - timedelta(days=10)).isoformat()},
                {"symbol": "HOLD_FRESH", "updated_at": (now - timedelta(days=3)).isoformat()},
                {"symbol": "WATCH_STALE", "updated_at": (now - timedelta(days=8)).isoformat()},
                {"symbol": "SIG_FRESH", "updated_at": (now - timedelta(days=5)).isoformat()},
                {"symbol": "GEN_10D", "updated_at": (now - timedelta(days=10)).isoformat()},
                {"symbol": "GEN_45D", "updated_at": (now - timedelta(days=45)).isoformat()},
            ],
            "portfolio_positions": [
                {"assets": {"symbol": "HOLD_STALE"}},
                {"assets": {"symbol": "HOLD_FRESH"}},
            ],
            "watchlist_items": [
                {"assets": {"symbol": "WATCH_STALE"}},
            ],
            "trade_signals": [
                {"assets": {"symbol": "SIG_FRESH"}},
            ],
            "financial_statements": [
                {"symbol": "CCC"},
                {"symbol": "GEN_10D"},
                {"symbol": "HOLD_FRESH"},
            ],
            "assets": [
                {"id": "1", "symbol": "GEN_10D"},
                {"id": "2", "symbol": "GEN_45D"},
                {"id": "3", "symbol": "HOLD_STALE"},
                {"id": "4", "symbol": "HOLD_FRESH"},
            ],
        }
    )

    selected = _collect_priority_symbols(
        limit=10,
        stale_days=30,
        priority_stale_days=7,
        client=fake_client,
        now=now,
    )
    assert selected == ["HOLD_STALE", "WATCH_STALE", "GEN_45D"]


def test_parse_explicit_symbols_normalizes_and_deduplicates():
    assert _parse_explicit_symbols("ko, ASELS.IS , KO, , brk.b") == ["KO", "ASELS.IS", "BRK.B"]
    assert _parse_explicit_symbols("") == []
    assert _parse_explicit_symbols("   ") == []


def test_backfills_missing_statements_and_skips_etfs_or_recently_checked():
    now = datetime(2026, 12, 21, 6, 0, 0, tzinfo=timezone.utc)
    recent_ts = (now - timedelta(days=2)).isoformat()
    fake_client = _FakeClient(
        {
            "asset_fundamentals": [
                {"symbol": "NEEDS_BF", "updated_at": recent_ts},
                {"symbol": "HAS_STMT", "updated_at": recent_ts},
                {"symbol": "CHECKED_NONE", "updated_at": recent_ts, "statements_checked_at": recent_ts},
                {"symbol": "SCHD", "updated_at": recent_ts, "quote_type": "ETF"},
            ],
            "financial_statements": [
                {"symbol": "HAS_STMT"},
            ],
            "portfolio_positions": [],
            "watchlist_items": [],
            "trade_signals": [],
            "assets": [
                {"id": "1", "symbol": "NEEDS_BF"},
                {"id": "2", "symbol": "HAS_STMT"},
                {"id": "3", "symbol": "CHECKED_NONE"},
                {"id": "4", "symbol": "SCHD"},
            ],
        }
    )

    selected = _collect_priority_symbols(
        limit=10,
        stale_days=30,
        priority_stale_days=7,
        client=fake_client,
        now=now,
    )
    assert selected == ["NEEDS_BF"]
