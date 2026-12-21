import logging
import sys
from pathlib import Path

backend_dir = str(Path(__file__).resolve().parent.parent)
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from app.services.bist_financials_service import parse_isyatirim_mali_tablo


def _sample_xi29_periods():
    return {
        # Prior fiscal year 2024 annual (for YoY growth)
        (2024, 12): {
            "3C": 1000.0,
            "3DF": 200.0,
            "4CAB": 50.0,
            "3Z": 100.0,
            "4C": 150.0,
            "4CB": 60.0,
            "1AA": 300.0,
            "2AA": 100.0,
            "2BA": 50.0,
            "2O": 800.0,
        },
        # 2025 cumulative periods: 3M, 6M, 9M, 12M (each restated under TMS 29 at its own index)
        (2025, 3): {
            "3C": 250.0,
            "3DF": 50.0,
            "4CAB": 10.0,
            "3Z": 30.0,
            "3ZD": 65.0,  # kuruş-scaled EPS must NEVER be leaked
            "1AA": 310.0,
            "2AA": 120.0,
            "2BA": 60.0,
            "2O": 850.0,
        },
        (2025, 6): {
            "3C": 550.0,
            "3DF": 120.0,
            "4CAB": 25.0,
            "3Z": 70.0,
            "1AA": 340.0,
            "2AA": 130.0,
            "2BA": 70.0,
            "2O": 900.0,
        },
        (2025, 9): {
            "3C": 900.0,
            "3DF": 200.0,
            "4CAB": 40.0,
            "3Z": 115.0,
            "1AA": 360.0,
            "2AA": 150.0,
            "2BA": 80.0,
            "2O": 950.0,
        },
        (2025, 12): {
            "3C": 1200.0,  # FY YoY = +20.0%
            "3DF": 300.0,  # opMargin = 25.0%
            "4CAB": 60.0,  # FY EBITDA = 360
            "3Z": 150.0,   # FY YoY = +50.0%
            "3ZD": 325.0,
            "4C": 210.0,
            "4CB": 90.0,
            "1AA": 400.0,
            "2AA": 200.0,  # totalDebt = 200 + 100 = 300
            "2BA": 100.0,
            "2O": 1000.0,  # ROE = 15.0%, D/E = 0.3
        },
    }


def test_parse_xi29_returns_filed_cumulative_periods_without_tms29_subtraction():
    parsed = parse_isyatirim_mali_tablo(_sample_xi29_periods(), financial_group="XI_29")
    assert parsed["source"] == "isyatirim"
    assert parsed["financialGroup"] == "XI_29"
    assert parsed["currency"] == "TRY"

    # Annual
    ann = parsed["annualFinancials"]
    assert len(ann) == 2
    assert ann[0]["period"] == "2024"
    assert ann[0]["cumulative"] is False
    assert ann[1]["period"] == "2025"
    assert ann[1]["sales"] == 1200.0
    assert ann[1]["ebit"] == 300.0
    assert ann[1]["ebitda"] == 360.0
    assert ann[1]["netIncome"] == 150.0
    assert ann[1]["salesGrowth"] == 20.0
    assert ann[1]["netIncomeGrowth"] == 50.0
    assert ann[1]["eps"] is None

    # Interim rows must be filed cumulative values (NO mixed-unit TMS 29 subtraction)
    qtrs = parsed["quarterlyFinancials"]
    assert [q["period"] for q in qtrs] == ["24-12M", "25-3M", "25-6M", "25-9M", "25-12M"]
    assert all(q["cumulative"] is True for q in qtrs)
    assert all(q["derived"] is False for q in qtrs)
    assert [q["sales"] for q in qtrs] == [1000.0, 250.0, 550.0, 900.0, 1200.0]
    assert [q["ebitda"] for q in qtrs] == [250.0, 60.0, 145.0, 240.0, 360.0]
    assert [q["netIncome"] for q in qtrs] == [100.0, 30.0, 70.0, 115.0, 150.0]
    # Growth fields must stay strictly None on cumulative rows
    assert all(q["salesGrowth"] is None for q in qtrs)
    assert all(q["ebitdaGrowth"] is None for q in qtrs)
    assert all(q["netIncomeGrowth"] is None for q in qtrs)
    # EPS must always be strictly None (never kuruş-scaled 3ZD)
    assert all(q["eps"] is None for q in qtrs)

    # Balance sheet, cash flow & ratios
    assert parsed["totalCash"] == 400.0
    assert parsed["totalDebt"] == 300.0
    assert parsed["stockholdersEquity"] == 1000.0
    assert parsed["latestCfo"] == 210.0
    assert parsed["freeCashflow"] == 90.0
    assert parsed["operatingMarginPct"] == 25.0
    assert parsed["roePct"] == 15.0
    assert parsed["debtToEquityRatio"] == 0.3


def test_parse_ufrs_bank_decumulates_all_or_nothing_and_keeps_sales_none():
    data = {
        (2024, 12): {"3Z": 80000.0, "2O": 350000.0, "1A": 500000.0},
        # 2025 missing (2025, 3) -> Q2 must be omitted; Q3 derived from 9M - 6M; Q4 from 12M - 9M
        (2025, 6): {"3Z": 50000.0, "2O": 380000.0, "1A": 550000.0},
        (2025, 9): {"3Z": 82000.0, "2O": 410000.0, "1A": 590000.0},
        (2025, 12): {"3Z": 110000.0, "2O": 440000.0, "1A": 632000.0},
    }
    parsed = parse_isyatirim_mali_tablo(data, financial_group="UFRS")
    assert parsed["financialGroup"] == "UFRS"
    ann = parsed["annualFinancials"]
    assert len(ann) == 2
    assert ann[1]["sales"] is None
    assert ann[1]["ebit"] is None
    assert ann[1]["ebitda"] is None
    assert ann[1]["netIncome"] == 110000.0
    assert ann[1]["eps"] is None

    qtrs = parsed["quarterlyFinancials"]
    assert [q["period"] for q in qtrs] == ["25-Q3", "25-Q4"]
    assert all(q["cumulative"] is False for q in qtrs)
    assert all(q["derived"] is True for q in qtrs)
    assert qtrs[0]["netIncome"] == 32000.0
    assert qtrs[1]["netIncome"] == 28000.0
    assert qtrs[0]["sales"] is None

    assert parsed["totalCash"] == 632000.0
    assert parsed["totalDebt"] is None
    assert parsed["stockholdersEquity"] == 440000.0
    assert parsed["roePct"] == 25.0
    assert parsed["operatingMarginPct"] is None


def test_parse_schema_drift_with_unrecognized_item_codes_returns_empty():
    data = {
        (2025, 12): {"9ZZ": 12345.0, "8XX": 67890.0},
        (2025, 9): {"9ZZ": 9000.0},
    }
    parsed = parse_isyatirim_mali_tablo(data, financial_group="XI_29")
    assert parsed["annualFinancials"] == []
    assert parsed["quarterlyFinancials"] == []
    assert parsed["totalCash"] is None
    assert parsed["totalDebt"] is None
    assert parsed["stockholdersEquity"] is None


def test_partial_schema_drift_warns_for_xi29_only_not_ufrs_banks(caplog):
    with caplog.at_level(logging.WARNING, logger="app.services.bist_financials_service"):
        parse_isyatirim_mali_tablo(
            {(2025, 12): {"3C": 1000.0, "3DF": 200.0}},
            financial_group="XI_29",
            symbol="ASELS",
        )
    warnings_xi29 = [r.message for r in caplog.records if r.levelno == logging.WARNING]
    assert any("ASELS" in m and "2025" in m and "netIncome" in m for m in warnings_xi29)

    caplog.clear()
    with caplog.at_level(logging.WARNING, logger="app.services.bist_financials_service"):
        parse_isyatirim_mali_tablo(
            {(2025, 12): {"3Z": 110000.0, "2O": 440000.0}},
            financial_group="UFRS",
            symbol="GARAN",
        )
    warnings_ufrs = [r.message for r in caplog.records if r.levelno == logging.WARNING]
    assert warnings_ufrs == []


def test_bist_statement_rows_basis_flags_and_null_strictness():
    xi29_parsed = parse_isyatirim_mali_tablo(_sample_xi29_periods(), financial_group="XI_29")
    rows = xi29_parsed["statementRows"]
    ann = [r for r in rows if r["period_type"] == "annual"]
    interim = [r for r in rows if r["period_type"] == "quarterly"]

    assert [r["fiscal_period"] for r in ann] == ["FY2024", "FY2025"]
    assert all(r["accounting_basis"] == "XI_29" for r in rows)
    assert all(r["currency"] == "TRY" for r in rows)
    assert all(r["eps"] is None for r in rows)
    assert all(r["filed_at"] is None for r in rows)
    assert all(r["is_cumulative"] is False for r in ann)
    assert all(r["is_cumulative"] is True for r in interim)
    assert ann[0]["total_debt"] == 150.0
    assert ann[1]["total_debt"] == 300.0
    assert ann[1]["free_cash_flow"] == 90.0
    assert ann[1]["roe_pct"] == 15.0
    assert ann[1]["debt_to_equity"] == 0.3

    bank_data = {
        (2025, 3): {"3Z": 25000.0, "2O": 360000.0, "1A": 520000.0},
        (2025, 6): {"3Z": 52000.0, "2O": 380000.0, "1A": 550000.0},
    }
    bank_parsed = parse_isyatirim_mali_tablo(bank_data, financial_group="UFRS")
    bank_rows = bank_parsed["statementRows"]
    assert [r["fiscal_period"] for r in bank_rows] == ["2025-Q1", "2025-Q2"]
    assert all(r["accounting_basis"] == "UFRS" for r in bank_rows)
    assert all(r["is_cumulative"] is False for r in bank_rows)
    assert all(r["revenue"] is None for r in bank_rows)
    assert all(r["operating_income"] is None for r in bank_rows)
    assert all(r["debt_to_equity"] is None for r in bank_rows)
    assert all(r["eps"] is None for r in bank_rows)
    assert bank_rows[0]["derived"] is False
    assert bank_rows[1]["derived"] is True
    assert bank_rows[1]["net_income"] == 27000.0


def test_ufrs_bank_zero_cash_and_equity_become_null_while_xi29_zero_debt_survives():
    bank_data = {
        (2025, 3): {"3Z": 25000.0, "2O": 360000.0, "1A": 520000.0},
        (2025, 6): {"3Z": 52000.0, "2O": 380000.0, "1A": 550000.0},
        (2025, 9): {"3Z": 82432.0, "2O": 0.0, "1A": 0.0},  # unpopulated bank quarter zeros
    }
    bank_parsed = parse_isyatirim_mali_tablo(bank_data, financial_group="UFRS")
    q3 = [r for r in bank_parsed["statementRows"] if r["fiscal_period"] == "2025-Q3"][0]
    assert q3["total_cash"] is None
    assert q3["stockholders_equity"] is None
    assert q3["first_filed_at"] is None

    xi29_zero_debt = {
        (2025, 12): {"3C": 1000.0, "3DF": 200.0, "3Z": 100.0, "1AA": 300.0, "2AA": 0.0, "2BA": 0.0, "2O": 800.0}
    }
    xi_parsed = parse_isyatirim_mali_tablo(xi29_zero_debt, financial_group="XI_29")
    fy25 = [r for r in xi_parsed["statementRows"] if r["period_type"] == "annual"][0]
    assert fy25["total_debt"] == 0.0
    assert fy25["debt_to_equity"] == 0.0
