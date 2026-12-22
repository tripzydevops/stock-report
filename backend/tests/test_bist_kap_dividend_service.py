import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services.bist_kap_dividend_service import (
    bist_statutory_wht_rate,
    infer_bist_frequency,
    parse_isyatirim_cash_dividends,
)


def test_parse_filters_cash_dividends_and_keeps_payment_date_null_when_absent():
    # 2026-05-12 UTC midnight +3h = 1778533200000 ms
    raw = [
        # Non-dividend stock split (SHHE_TIP_KODU='03') -> must be ignored
        {"SHHE_TIP_KODU": "03", "SHHE_TARIH": 1700000000000, "SHHE_BDLI_ORAN": 200.0},
        # Cash dividend (SHHE_TIP_KODU='04') with official SHHE_NAKIT_TM_ORAN=143.0 (= 1.43 TRY gross) and no payment_date
        {"SHHE_TIP_KODU": "04", "SHHE_TARIH": 1778533200000, "SHHE_NAKIT_TM_ORAN": 143.0, "SHHE_NAKIT_TM_ORAN_NET": 121.55},
    ]
    rows = parse_isyatirim_cash_dividends("CCOLA", raw)
    assert len(rows) == 1
    r = rows[0]
    assert r["symbol"] == "CCOLA.IS"
    assert r["ex_date"] == "2026-05-12"
    assert r["payment_date"] is None  # Never fabricated T+2
    assert r["gross_amount"] == 1.43
    # Post-2024-12-22 statutory 15% WHT: 1.43 * 0.85 = 1.2155
    assert r["net_amount"] == 1.2155
    assert r["is_confirmed"] is True
    assert r["source"] == "ISYATIRIM_KAP"
    assert r["frequency"] is None  # < 3 dates -> None


def test_bist_statutory_wht_rate_boundaries():
    assert bist_statutory_wht_rate("2021-12-21") == 0.15
    assert bist_statutory_wht_rate("2021-12-22") == 0.10
    assert bist_statutory_wht_rate("2024-12-21") == 0.10
    assert bist_statutory_wht_rate("2024-12-22") == 0.15


def test_infer_bist_frequency_annual_vs_semi_annual_vs_sparse():
    assert infer_bist_frequency(["2024-05-27", "2025-05-26", "2026-05-12"]) == "Annual"
    assert infer_bist_frequency(["2024-04-03", "2024-09-27", "2025-03-28", "2025-09-30"]) == "Semi-Annual"
    assert infer_bist_frequency(["2026-05-12"]) is None
