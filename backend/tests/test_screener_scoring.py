"""Unit tests for MarketPulse Screener scoring formula and unit normalizers."""

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services.fundamental_service import (
    normalize_debt_to_equity,
    normalize_dividend_yield,
    normalize_expense_ratio,
    normalize_fraction_to_pct,
)
from app.services.screener_scoring import compute_screener_scores


def test_msft_and_nvda_scores_match_formula():
    msft = compute_screener_scores(
        asset_class="stock",
        market="US",
        rev_growth_pct=15.8,
        eps_growth_pct=16.2,
        operating_margin_pct=44.6,
        roe_pct=35.0,
        debt_to_equity_ratio=0.35,
        pe_ratio=31.4,
        analyst_upside_pct=12.0,
    )
    assert msft["composite_score"] == 6.5
    assert msft["value_band"] == "Fair"
    assert msft["growth_saturated"] is False

    nvda = compute_screener_scores(
        asset_class="stock",
        market="US",
        rev_growth_pct=94.2,
        eps_growth_pct=100.0,
        operating_margin_pct=62.1,
        roe_pct=85.0,
        debt_to_equity_ratio=0.41,
        pe_ratio=46.1,
        analyst_upside_pct=8.0,
    )
    assert nvda["composite_score"] == 7.9
    assert nvda["value_band"] == "Pricey"
    assert nvda["growth_saturated"] is True


def test_bist_uses_inflation_adjusted_growth_and_pe_bounds():
    bist_stock = compute_screener_scores(
        asset_class="stock",
        market="BIST",
        rev_growth_pct=60.0,  # 50% of BIST 0..120% range -> 5.0 (not saturated at 10!)
        eps_growth_pct=60.0,
        operating_margin_pct=20.0,
        roe_pct=24.0,
        debt_to_equity_ratio=0.5,
        pe_ratio=5.0,
        analyst_upside_pct=30.0,
    )
    assert bist_stock["growth_score"] == 5.0
    assert bist_stock["growth_saturated"] is False
    assert bist_stock["value_band"] == "Undervalued"


def test_missing_value_pillar_reweights_and_sets_band_none():
    res = compute_screener_scores(
        asset_class="stock",
        market="US",
        rev_growth_pct=50.0,
        operating_margin_pct=40.0,
        roe_pct=30.0,
        debt_to_equity_ratio=0.0,
        pe_ratio=None,
        analyst_upside_pct=None,
    )
    assert res["growth_score"] == 10.0
    assert res["strength_score"] == 10.0
    assert res["value_score"] is None
    assert res["value_band"] is None
    assert res["composite_score"] == 10.0


def test_fewer_than_two_pillars_returns_none_composite():
    res = compute_screener_scores(
        asset_class="stock",
        market="US",
        rev_growth_pct=25.0,
    )
    assert res["growth_score"] is not None
    assert res["composite_score"] is None


def test_negative_pe_is_never_scored_as_undervalued():
    res = compute_screener_scores(
        asset_class="stock",
        market="US",
        rev_growth_pct=20.0,
        operating_margin_pct=10.0,
        pe_ratio=-12.5,
        analyst_upside_pct=None,
    )
    assert res["value_score"] is None
    assert res["value_band"] is None


def test_etf_and_tefas_return_none_scores():
    for cls, mkt in [("etf", "US"), ("fund", "TEFAS")]:
        res = compute_screener_scores(
            asset_class=cls,
            market=mkt,
            rev_growth_pct=30.0,
            pe_ratio=20.0,
        )
        assert res["composite_score"] is None
        assert res["value_band"] is None
        assert res["growth_score"] is None


def test_yfinance_unit_normalizers():
    assert normalize_debt_to_equity(35.0) == 0.35
    assert normalize_debt_to_equity(142.5) == 1.425
    assert normalize_debt_to_equity(-5.0) is None
    assert normalize_fraction_to_pct(0.446) == 44.6

    # QQQ & VOO expense ratio formats
    assert normalize_expense_ratio({"netExpenseRatio": 0.20}) == 0.20
    assert normalize_expense_ratio({"annualReportExpenseRatio": 0.0020}) == 0.20
    assert normalize_expense_ratio({"netExpenseRatio": 0.03}) == 0.03
    assert normalize_expense_ratio({"annualReportExpenseRatio": 0.0003}) == 0.03

    # Dividend yield formats
    assert normalize_dividend_yield({"trailingAnnualDividendYield": 0.0072}) == 0.72
    assert normalize_dividend_yield({"dividendYield": 3.48}) == 3.48
    assert normalize_dividend_yield({"yield": 0.0058}) == 0.58
