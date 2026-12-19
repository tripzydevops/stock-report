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
        # 2025 cumulative periods: 3M, 6M, 9M, 12M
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
            "3C": 550.0,   # Q2 = 300
            "3DF": 120.0,  # Q2 = 70
            "4CAB": 25.0,  # Q2 = 15 -> EBITDA = 85
            "3Z": 70.0,    # Q2 = 40
            "1AA": 340.0,
            "2AA": 130.0,
            "2BA": 70.0,
            "2O": 900.0,
        },
        (2025, 9): {
            "3C": 900.0,   # Q3 = 350
            "3DF": 200.0,  # Q3 = 80
            "4CAB": 40.0,  # Q3 = 15 -> EBITDA = 95
            "3Z": 115.0,   # Q3 = 45
            "1AA": 360.0,
            "2AA": 150.0,
            "2BA": 80.0,
            "2O": 950.0,
        },
        (2025, 12): {
            "3C": 1200.0,  # Q4 = 300, FY YoY = +20.0%
            "3DF": 300.0,  # Q4 = 100, opMargin = 25.0%
            "4CAB": 60.0,  # Q4 = 20 -> Q4 EBITDA = 120, FY EBITDA = 360
            "3Z": 150.0,   # Q4 = 35, FY YoY = +50.0%
            "3ZD": 325.0,
            "4C": 210.0,
            "4CB": 90.0,
            "1AA": 400.0,
            "2AA": 200.0,  # totalDebt = 200 + 100 = 300
            "2BA": 100.0,
            "2O": 1000.0,  # ROE = 15.0%, D/E = 0.3
        },
    }


def test_parse_xi29_annual_and_decumulated_quarters():
    parsed = parse_isyatirim_mali_tablo(_sample_xi29_periods(), financial_group="XI_29")
    assert parsed["source"] == "isyatirim"
    assert parsed["financialGroup"] == "XI_29"
    assert parsed["currency"] == "TRY"

    # Annual
    ann = parsed["annualFinancials"]
    assert len(ann) == 2
    assert ann[0]["period"] == "2024"
    assert ann[1]["period"] == "2025"
    assert ann[1]["sales"] == 1200.0
    assert ann[1]["ebit"] == 300.0
    assert ann[1]["ebitda"] == 360.0
    assert ann[1]["netIncome"] == 150.0
    assert ann[1]["salesGrowth"] == 20.0
    assert ann[1]["netIncomeGrowth"] == 50.0
    assert ann[1]["eps"] is None

    # Discrete quarterly de-cumulation
    qtrs = parsed["quarterlyFinancials"]
    assert [q["period"] for q in qtrs] == ["25-Q1", "25-Q2", "25-Q3", "25-Q4"]
    assert qtrs[0]["derived"] is False
    assert qtrs[0]["sales"] == 250.0
    assert qtrs[1]["derived"] is True
    assert qtrs[1]["sales"] == 300.0
    assert qtrs[1]["ebitda"] == 85.0
    assert qtrs[2]["sales"] == 350.0
    assert qtrs[3]["derived"] is True
    assert qtrs[3]["sales"] == 300.0
    assert qtrs[3]["ebitda"] == 120.0
    assert qtrs[3]["netIncome"] == 35.0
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


def test_parse_xi29_omits_derived_quarter_when_prior_cumulative_missing():
    data = {
        (2025, 6): {"3C": 550.0, "3Z": 70.0, "2O": 900.0},
        (2025, 9): {"3C": 900.0, "3Z": 115.0, "2O": 950.0},
    }
    parsed = parse_isyatirim_mali_tablo(data, financial_group="XI_29")
    # 25-Q2 omitted because (2025, 3) is missing; 25-Q3 computed from 9M - 6M
    qtrs = parsed["quarterlyFinancials"]
    assert [q["period"] for q in qtrs] == ["25-Q3"]
    assert qtrs[0]["sales"] == 350.0
    assert qtrs[0]["derived"] is True


def test_parse_ufrs_bank_keeps_sales_and_ebit_strictly_none():
    data = {
        (2024, 12): {"3Z": 80000.0, "2O": 350000.0, "1A": 500000.0},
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
    assert parsed["totalCash"] == 632000.0
    assert parsed["totalDebt"] is None
    assert parsed["stockholdersEquity"] == 440000.0
    assert parsed["roePct"] == 25.0
    assert parsed["operatingMarginPct"] is None
