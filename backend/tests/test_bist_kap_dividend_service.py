import sys
from pathlib import Path
from types import SimpleNamespace

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services.bist_kap_dividend_service import (
    bist_statutory_wht_rate,
    infer_bist_frequency,
    parse_isyatirim_cash_dividends,
    upsert_bist_kap_dividends,
)


def test_parse_filters_cash_dividends_and_keeps_payment_date_null_when_absent():
    raw = [
        # Non-dividend stock split (SHHE_TIP_KODU='02') -> must be ignored
        {"SHHE_TIP_KODU": "02", "SHHE_TARIH": 1700000000000, "SHHE_BDLI_ORAN": 200.0},
        # Cash dividend (SHHE_TIP_KODU='04') with official net & no payment_date
        {"SHHE_TIP_KODU": "04", "SHHE_TARIH": 1778533200000, "SHHE_NAKIT_TM_ORAN": 143.0, "SHHE_NAKIT_TM_ORAN_NET": 121.55},
    ]
    rows = parse_isyatirim_cash_dividends("CCOLA", raw)
    assert len(rows) == 1
    r = rows[0]
    assert r["symbol"] == "CCOLA.IS"
    assert r["ex_date"] == "2026-05-12"
    assert r["payment_date"] is None
    assert r["gross_amount"] == 1.43
    assert r["net_amount"] == 1.2155
    assert r["is_confirmed"] is True
    assert r["source"] == "ISYATIRIM_KAP"
    assert r["frequency"] is None


def test_bonus_issue_capital_ratio_adjusts_ccola_2024_and_keeps_latest_1_to_1():
    # CCOLA 2024-05-27 (pre-11:1 bonus issue): capital 254,370,782 -> 2,798,078,602
    raw = [
        {
            "SHHE_TIP_KODU": "04",
            "SHHE_TARIH": 1716768000000,  # 2024-05-27
            "SHHE_NAKIT_TM_ORAN": 786.26,
            "SHHE_NAKIT_TM_ORAN_NET": 707.634,
            "HSP_BOLUNME_SONRASI_SERMAYE": 254370782.0,
        },
        {
            "SHHE_TIP_KODU": "02",  # Bonus issue (bedelsiz)
            "SHHE_TARIH": 1723593600000,  # 2024-08-14
            "HSP_BOLUNME_SONRASI_SERMAYE": 2798078602.0,
        },
        {
            "SHHE_TIP_KODU": "04",
            "SHHE_TARIH": 1778544000000,  # 2026-05-12 (at latest capital)
            "SHHE_NAKIT_TM_ORAN": 143.0,
            "SHHE_NAKIT_TM_ORAN_NET": 121.55,
            "HSP_BOLUNME_SONRASI_SERMAYE": 2798078602.0,
        },
    ]
    rows = parse_isyatirim_cash_dividends("CCOLA", raw)
    assert len(rows) == 2
    r2024, r2026 = rows
    assert r2024["gross_amount"] == 0.714782
    assert r2024["needs_rights_reconciliation"] is False
    assert r2026["gross_amount"] == 1.43
    assert r2026["net_amount"] == 1.2155


def test_rights_issue_after_dividend_is_flagged_and_not_auto_adjusted():
    for tip_code in ("01", "07", "08"):  # rights issue, restrictive rights, and unknown code
        raw = [
            {
                "SHHE_TIP_KODU": "04",
                "SHHE_TARIH": 1716768000000,  # 2024-05-27
                "SHHE_NAKIT_TM_ORAN": 200.0,
                "HSP_BOLUNME_SONRASI_SERMAYE": 100000000.0,
            },
            {
                "SHHE_TIP_KODU": tip_code,
                "SHHE_TARIH": 1723593600000,  # 2024-08-14
                "HSP_BOLUNME_SONRASI_SERMAYE": 200000000.0,
            },
        ]
        rows = parse_isyatirim_cash_dividends("XYZ", raw)
        assert len(rows) == 1
        assert rows[0]["needs_rights_reconciliation"] is True
        # Must NOT be divided by 2 blindly
        assert rows[0]["gross_amount"] == 2.0


def test_upsert_matches_within_3_days_and_preserves_yahoo_amount_on_mismatch():
    class _FakeTable:
        def __init__(self, rows):
            self.rows = rows
            self.updated = []
            self.inserted = []
            self._mode = None
            self._payload = None

        def select(self, *_):
            self._mode = "select"
            return self

        def eq(self, *_):
            return self

        def update(self, payload):
            self._mode = "update"
            self._payload = payload
            return self

        def insert(self, payload):
            self._mode = "insert"
            self._payload = payload
            return self

        def execute(self):
            if self._mode == "select":
                return SimpleNamespace(data=self.rows)
            if self._mode == "update":
                self.updated.append(self._payload)
            elif self._mode == "insert":
                self.inserted.append(self._payload)
            return SimpleNamespace(data=[])

    table = _FakeTable([
        {"id": "row-1", "ex_date": "2024-05-26", "amount": 0.714782, "frequency": "Annual", "payment_date": None},
    ])
    fake_client = SimpleNamespace(table=lambda name: table)

    # 1 day off (2024-05-27 vs 2024-05-26) AND mismatched unadjusted amount (7.8626 vs 0.714782)
    stats = upsert_bist_kap_dividends(
        "asset-1",
        [{
            "symbol": "CCOLA.IS",
            "ex_date": "2024-05-27",
            "payment_date": None,
            "amount": 7.8626,
            "gross_amount": 7.8626,
            "net_amount": 7.07634,
            "frequency": None,
            "needs_rights_reconciliation": True,
        }],
        client=fake_client,
    )
    assert stats["written"] == 1
    assert stats["mismatched_over_1pct"] == 1
    assert stats["rights_flagged"] == 1
    assert len(table.inserted) == 0
    assert len(table.updated) == 1
    # Preserved existing Yahoo amount and stored official figure in resolution_notes
    assert table.updated[0]["amount"] == 0.714782
    assert "KAP_UNADJUSTED_OR_MISMATCH" in table.updated[0]["resolution_notes"]
    # Preserved stored frequency when inferred was None
    assert table.updated[0]["frequency"] == "Annual"

    # Dry-run must perform zero writes while returning the same reconciliation counts
    dry_stats = upsert_bist_kap_dividends(
        "asset-1",
        [{
            "symbol": "CCOLA.IS",
            "ex_date": "2024-05-27",
            "payment_date": None,
            "amount": 7.8626,
            "gross_amount": 7.8626,
            "net_amount": 7.07634,
            "frequency": None,
            "needs_rights_reconciliation": True,
        }],
        client=fake_client,
        dry_run=True,
    )
    assert dry_stats["written"] == 0
    assert dry_stats["mismatched_over_1pct"] == 1
    assert len(table.updated) == 1  # unchanged


def test_bist_statutory_wht_rate_boundaries():
    assert bist_statutory_wht_rate("2021-12-21") == 0.15
    assert bist_statutory_wht_rate("2021-12-22") == 0.10
    assert bist_statutory_wht_rate("2024-12-21") == 0.10
    assert bist_statutory_wht_rate("2024-12-22") == 0.15


def test_infer_bist_frequency_annual_vs_semi_annual_vs_sparse():
    assert infer_bist_frequency(["2024-05-27", "2025-05-26", "2026-05-12"]) == "Annual"
    assert infer_bist_frequency(["2024-04-03", "2024-09-27", "2025-03-28", "2025-09-30"]) == "Semi-Annual"
    assert infer_bist_frequency(["2026-05-12"]) is None


def test_upsert_replaces_yahoo_2x_duplicate_and_upgrades_net_in_amount():
    class _FakeTable:
        def __init__(self, rows):
            self.rows = rows
            self.updated = []
            self._mode = None
            self._payload = None

        def select(self, *_):
            self._mode = "select"
            return self

        def eq(self, *_):
            return self

        def update(self, payload):
            self._mode = "update"
            self._payload = payload
            return self

        def execute(self):
            if self._mode == "select":
                return SimpleNamespace(data=self.rows)
            if self._mode == "update":
                self.updated.append(self._payload)
            return SimpleNamespace(data=[])

    # 1. TUPRS 2023-09-29: Yahoo stored 2x duplicate (15.050896 vs official 7.525448)
    # 2. FROTO 2026-11-26: DB stored net in amount (2.6095 vs official gross 3.07)
    table = _FakeTable([
        {"id": "tuprs-1", "ex_date": "2023-09-29", "amount": 15.050896, "frequency": "Semi-Annual", "payment_date": None},
        {"id": "froto-1", "ex_date": "2026-11-26", "amount": 2.6095, "frequency": "Semi-Annual", "payment_date": None},
    ])
    fake_client = SimpleNamespace(table=lambda name: table)

    stats = upsert_bist_kap_dividends(
        "asset-1",
        [
            {
                "symbol": "TUPRS.IS",
                "ex_date": "2023-09-29",
                "payment_date": None,
                "amount": 7.525448,
                "gross_amount": 7.525448,
                "net_amount": 6.772903,
                "frequency": "Semi-Annual",
                "needs_rights_reconciliation": False,
            },
            {
                "symbol": "FROTO.IS",
                "ex_date": "2026-11-26",
                "payment_date": None,
                "amount": 3.07,
                "gross_amount": 3.07,
                "net_amount": 2.6095,
                "frequency": "Semi-Annual",
                "needs_rights_reconciliation": False,
            },
        ],
        client=fake_client,
    )
    assert stats["written"] == 2
    assert stats["mismatched_over_1pct"] == 0
    assert table.updated[0]["amount"] == 7.525448
    assert "YAHOO_DUPLICATE_REPLACED" in table.updated[0]["resolution_notes"]
    assert table.updated[1]["amount"] == 3.07
    assert "NET_IN_AMOUNT_UPGRADED_TO_GROSS" in table.updated[1]["resolution_notes"]


def test_upsert_does_not_replace_2x_multiple_when_intervening_bonus_issue_exists():
    class _FakeTable:
        def __init__(self, rows):
            self.rows = rows
            self.updated = []
            self._mode = None
            self._payload = None

        def select(self, *_):
            self._mode = "select"
            return self

        def eq(self, *_):
            return self

        def update(self, payload):
            self._mode = "update"
            self._payload = payload
            return self

        def execute(self):
            if self._mode == "select":
                return SimpleNamespace(data=self.rows)
            if self._mode == "update":
                self.updated.append(self._payload)
            return SimpleNamespace(data=[])

    # Pre-split row (at_latest_capital=False) with 2x ratio -> missed Yahoo split, NOT a duplicate
    table = _FakeTable([
        {"id": "ozsub-1", "ex_date": "2023-07-03", "amount": 2.0, "frequency": "Quarterly", "payment_date": None},
    ])
    fake_client = SimpleNamespace(table=lambda name: table)

    stats = upsert_bist_kap_dividends(
        "asset-1",
        [{
            "symbol": "OZSUB.IS",
            "ex_date": "2023-07-03",
            "payment_date": None,
            "amount": 1.0,
            "gross_amount": 1.0,
            "net_amount": 0.9,
            "frequency": "Quarterly",
            "needs_rights_reconciliation": False,
            "at_latest_capital": False,
        }],
        client=fake_client,
    )
    assert stats["mismatched_over_1pct"] == 1
    assert table.updated[0]["amount"] == 2.0  # Preserved, NOT replaced as duplicate
    assert "KAP_UNADJUSTED_OR_MISMATCH" in table.updated[0]["resolution_notes"]
