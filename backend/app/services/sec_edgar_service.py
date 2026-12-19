"""
SEC EDGAR Company Facts Service for US Stock Financials (Non-yfinance).

Uses the official, free SEC EDGAR XBRL Company Facts API:
- Ticker -> CIK map: https://www.sec.gov/files/company_tickers.json
- Company Facts:     https://data.sec.gov/api/xbrl/companyfacts/CIK{cik10}.json

Requires a descriptive User-Agent per SEC fair-access policy (no API key needed).
"""

from __future__ import annotations

import logging
import os
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple
import requests

logger = logging.getLogger(__name__)

SEC_USER_AGENT = os.environ.get(
    "SEC_EDGAR_USER_AGENT",
    "MarketPulse/1.0 (contact@vektorfin.com)",
)
SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json"
SEC_FACTS_URL_TEMPLATE = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik}.json"

# In-memory cache for ticker -> 10-digit zero-padded CIK
_CIK_CACHE: Dict[str, str] = {}
_CIK_CACHE_LOADED_AT: float = 0.0
_CIK_CACHE_TTL_SEC = 86400.0  # 24h

# Priority-ordered US-GAAP XBRL concept lists
REVENUE_CONCEPTS = [
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "Revenues",
    "SalesRevenueNet",
    "RevenueFromContractWithCustomerIncludingAssessedTax",
    "SalesRevenueGoodsNet",
]
OPERATING_INCOME_CONCEPTS = [
    "OperatingIncomeLoss",
]
DA_CONCEPTS = [
    "DepreciationDepletionAndAmortization",
    "DepreciationAndAmortization",
    "Depreciation",
]
NET_INCOME_CONCEPTS = [
    "NetIncomeLoss",
    "ProfitLoss",
]
EPS_CONCEPTS = [
    "EarningsPerShareDiluted",
    "EarningsPerShareBasic",
]
CFO_CONCEPTS = [
    "NetCashProvidedByUsedInOperatingActivities",
]
CAPEX_CONCEPTS = [
    "PaymentsToAcquirePropertyPlantAndEquipment",
    "PaymentsToAcquireProductiveAssets",
]
CASH_CONCEPTS = [
    "CashAndCashEquivalentsAtCarryingValue",
    "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
]
LONG_TERM_DEBT_CONCEPTS = [
    "LongTermDebtNoncurrent",
    "LongTermDebt",
    "LongTermDebtAndCapitalLeaseObligations",
]
SHORT_TERM_DEBT_CONCEPTS = [
    "ShortTermBorrowings",
    "DebtCurrent",
    "LongTermDebtCurrent",
]
EQUITY_CONCEPTS = [
    "StockholdersEquity",
    "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
]
SHARES_CONCEPTS = [
    "CommonStockSharesOutstanding",
]


def _sec_headers() -> Dict[str, str]:
    return {
        "User-Agent": SEC_USER_AGENT,
        "Accept": "application/json",
    }


def _safe_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
        return f if f == f else None  # NaN check
    except (ValueError, TypeError):
        return None


def _calc_pct_change(prev: Optional[float], curr: Optional[float]) -> Optional[float]:
    if prev is None or curr is None or prev == 0:
        return None
    return round(((curr - prev) / abs(prev)) * 100.0, 2)


def _duration_days(start_str: Optional[str], end_str: Optional[str]) -> Optional[int]:
    if not start_str or not end_str:
        return None
    try:
        d1 = datetime.strptime(start_str[:10], "%Y-%m-%d")
        d2 = datetime.strptime(end_str[:10], "%Y-%m-%d")
        return (d2 - d1).days
    except ValueError:
        return None


def load_cik_map(force: bool = False) -> Dict[str, str]:
    """Loads and caches the SEC ticker -> 10-digit CIK mapping."""
    global _CIK_CACHE, _CIK_CACHE_LOADED_AT
    now = time.time()
    if not force and _CIK_CACHE and (now - _CIK_CACHE_LOADED_AT) < _CIK_CACHE_TTL_SEC:
        return _CIK_CACHE

    try:
        res = requests.get(SEC_TICKERS_URL, headers=_sec_headers(), timeout=10)
        res.raise_for_status()
        raw = res.json()
        mapping: Dict[str, str] = {}
        for item in raw.values():
            ticker = str(item.get("ticker") or "").strip().upper()
            cik_num = item.get("cik_str")
            if ticker and cik_num is not None:
                mapping[ticker] = str(int(cik_num)).zfill(10)
        if mapping:
            _CIK_CACHE = mapping
            _CIK_CACHE_LOADED_AT = now
    except Exception as exc:
        logger.warning("Failed to load SEC EDGAR ticker->CIK map: %s", exc)

    return _CIK_CACHE


def resolve_cik(symbol: str) -> Optional[str]:
    """Resolves a US ticker (e.g. AAPL, BRK.B -> BRK-B) to a 10-digit CIK."""
    clean = (symbol or "").strip().upper()
    if not clean or clean.endswith(".IS"):
        return None
    cik_map = load_cik_map()
    if clean in cik_map:
        return cik_map[clean]
    # SEC uses dashes for share classes (e.g. BRK-B)
    dashed = clean.replace(".", "-")
    return cik_map.get(dashed)


def _extract_duration_series(
    us_gaap: Dict[str, Any],
    concepts: List[str],
    unit: str,
    is_quarterly: bool,
) -> Dict[str, Tuple[float, str]]:
    """
    Extracts a dict of {end_date: (value, filed_date)} for either annual (10-K, ~330-380d)
    or single-quarter (10-Q, ~70-110d) duration facts, preferring the latest filing date
    when restated/amended.
    """
    allowed_forms = {"10-Q", "10-Q/A"} if is_quarterly else {"10-K", "10-K/A"}
    min_days, max_days = (70, 110) if is_quarterly else (330, 385)

    for concept in concepts:
        node = us_gaap.get(concept)
        if not node:
            continue
        units = node.get("units", {})
        entries = units.get(unit)
        if not entries:
            continue

        by_end: Dict[str, Tuple[float, str]] = {}
        for e in entries:
            form = str(e.get("form") or "")
            if form not in allowed_forms:
                continue
            val = _safe_float(e.get("val"))
            if val is None:
                continue
            days = _duration_days(e.get("start"), e.get("end"))
            if days is None or not (min_days <= days <= max_days):
                continue
            end_date = str(e.get("end"))[:10]
            filed = str(e.get("filed") or "")
            existing = by_end.get(end_date)
            if existing is None or filed >= existing[1]:
                by_end[end_date] = (val, filed)

        if by_end:
            return by_end

    return {}


def _extract_latest_instant(
    namespace: Dict[str, Any],
    concepts: List[str],
    unit: str,
) -> Optional[float]:
    """Extracts the most recent instant (balance-sheet) value across 10-K/10-Q filings."""
    for concept in concepts:
        node = namespace.get(concept)
        if not node:
            continue
        entries = node.get("units", {}).get(unit)
        if not entries:
            continue
        best: Optional[Tuple[str, str, float]] = None  # (end_date, filed, val)
        for e in entries:
            if str(e.get("form") or "") not in {"10-K", "10-K/A", "10-Q", "10-Q/A"}:
                continue
            val = _safe_float(e.get("val"))
            end_date = str(e.get("end") or "")[:10]
            filed = str(e.get("filed") or "")
            if val is None or not end_date:
                continue
            cand = (end_date, filed, val)
            if best is None or cand[:2] > best[:2]:
                best = cand
        if best is not None:
            return best[2]
    return None


def _build_period_rows(
    us_gaap: Dict[str, Any],
    is_quarterly: bool,
    max_periods: int,
) -> List[Dict[str, Any]]:
    rev_map = _extract_duration_series(us_gaap, REVENUE_CONCEPTS, "USD", is_quarterly)
    ebit_map = _extract_duration_series(us_gaap, OPERATING_INCOME_CONCEPTS, "USD", is_quarterly)
    da_map = _extract_duration_series(us_gaap, DA_CONCEPTS, "USD", is_quarterly)
    ni_map = _extract_duration_series(us_gaap, NET_INCOME_CONCEPTS, "USD", is_quarterly)
    eps_map = _extract_duration_series(us_gaap, EPS_CONCEPTS, "USD/shares", is_quarterly)

    all_dates = sorted(set(rev_map) | set(ebit_map) | set(ni_map) | set(eps_map))
    if not all_dates:
        return []

    recent_dates = all_dates[-max_periods:]
    rows: List[Dict[str, Any]] = []

    for d in recent_dates:
        year_str = d[:4]
        month_num = int(d[5:7]) if len(d) >= 7 and d[5:7].isdigit() else 12
        q_num = (month_num - 1) // 3 + 1
        period_label = f"{year_str[-2:]}-Q{q_num}" if is_quarterly else year_str
        period_display = f"{year_str} Q{q_num}" if is_quarterly else year_str

        rev = rev_map[d][0] if d in rev_map else None
        ebit = ebit_map[d][0] if d in ebit_map else None
        da = da_map[d][0] if d in da_map else None
        ebitda = (ebit + da) if (ebit is not None and da is not None) else ebit
        ni = ni_map[d][0] if d in ni_map else None
        eps = eps_map[d][0] if d in eps_map else None

        if rev is None and ebitda is None and ni is None and eps is None:
            continue

        rows.append({
            "period": period_label,
            "periodDisplay": period_display,
            "date": d,
            "sales": rev,
            "ebitda": ebitda,
            "ebit": ebit,
            "netIncome": ni,
            "eps": eps,
        })

    for i, curr in enumerate(rows):
        if i > 0:
            prev = rows[i - 1]
            curr["salesGrowth"] = _calc_pct_change(prev["sales"], curr["sales"])
            curr["ebitdaGrowth"] = _calc_pct_change(prev["ebitda"], curr["ebitda"])
            curr["netIncomeGrowth"] = _calc_pct_change(prev["netIncome"], curr["netIncome"])
            curr["epsGrowth"] = _calc_pct_change(prev["eps"], curr["eps"])
        else:
            curr["salesGrowth"] = None
            curr["ebitdaGrowth"] = None
            curr["netIncomeGrowth"] = None
            curr["epsGrowth"] = None

    return rows


def parse_sec_company_facts(facts_json: Dict[str, Any]) -> Dict[str, Any]:
    """
    Pure parser: converts raw SEC EDGAR Company Facts JSON into MarketPulse's
    normalized financials & balance-sheet structure.
    """
    facts = facts_json.get("facts") or {}
    us_gaap = facts.get("us-gaap") or {}
    dei = facts.get("dei") or {}

    annual_financials = _build_period_rows(us_gaap, is_quarterly=False, max_periods=6)
    quarterly_financials = _build_period_rows(us_gaap, is_quarterly=True, max_periods=8)

    # Latest annual cash flows
    cfo_map = _extract_duration_series(us_gaap, CFO_CONCEPTS, "USD", is_quarterly=False)
    capex_map = _extract_duration_series(us_gaap, CAPEX_CONCEPTS, "USD", is_quarterly=False)
    latest_cfo = cfo_map[max(cfo_map)][0] if cfo_map else None
    latest_capex = capex_map[max(capex_map)][0] if capex_map else None
    free_cashflow = (
        (latest_cfo - abs(latest_capex))
        if (latest_cfo is not None and latest_capex is not None)
        else None
    )

    # Balance sheet instants
    total_cash = _extract_latest_instant(us_gaap, CASH_CONCEPTS, "USD")
    lt_debt = _extract_latest_instant(us_gaap, LONG_TERM_DEBT_CONCEPTS, "USD")
    st_debt = _extract_latest_instant(us_gaap, SHORT_TERM_DEBT_CONCEPTS, "USD")
    total_debt: Optional[float] = None
    if lt_debt is not None or st_debt is not None:
        total_debt = (lt_debt or 0.0) + (st_debt or 0.0)

    equity = _extract_latest_instant(us_gaap, EQUITY_CONCEPTS, "USD")
    shares = (
        _extract_latest_instant(dei, ["EntityCommonStockSharesOutstanding"], "shares")
        or _extract_latest_instant(us_gaap, SHARES_CONCEPTS, "shares")
    )

    # Derived fundamental ratios from latest annual statement
    latest_ann = annual_financials[-1] if annual_financials else None
    operating_margin_pct: Optional[float] = None
    roe_pct: Optional[float] = None
    debt_to_equity_ratio: Optional[float] = None
    revenue_growth_pct: Optional[float] = None
    earnings_growth_pct: Optional[float] = None

    if latest_ann:
        if latest_ann.get("ebit") is not None and latest_ann.get("sales") and latest_ann["sales"] > 0:
            operating_margin_pct = round((latest_ann["ebit"] / latest_ann["sales"]) * 100.0, 2)
        if latest_ann.get("netIncome") is not None and equity and equity > 0:
            roe_pct = round((latest_ann["netIncome"] / equity) * 100.0, 2)
        revenue_growth_pct = latest_ann.get("salesGrowth")
        earnings_growth_pct = latest_ann.get("netIncomeGrowth")

    if total_debt is not None and equity and equity > 0:
        debt_to_equity_ratio = round(total_debt / equity, 4)

    return {
        "source": "sec_edgar",
        "entityName": facts_json.get("entityName"),
        "annualFinancials": annual_financials,
        "quarterlyFinancials": quarterly_financials,
        "latestCfo": latest_cfo,
        "freeCashflow": free_cashflow,
        "totalCash": total_cash,
        "totalDebt": total_debt,
        "stockholdersEquity": equity,
        "sharesOutstanding": shares,
        "operatingMarginPct": operating_margin_pct,
        "roePct": roe_pct,
        "debtToEquityRatio": debt_to_equity_ratio,
        "revenueGrowthPct": revenue_growth_pct,
        "earningsGrowthPct": earnings_growth_pct,
    }


def fetch_sec_edgar_financials(symbol: str) -> Optional[Dict[str, Any]]:
    """Fetches and parses official SEC EDGAR Company Facts for a US ticker."""
    cik = resolve_cik(symbol)
    if not cik:
        return None
    try:
        url = SEC_FACTS_URL_TEMPLATE.format(cik=cik)
        res = requests.get(url, headers=_sec_headers(), timeout=12)
        if res.status_code == 404:
            return None
        res.raise_for_status()
        parsed = parse_sec_company_facts(res.json())
        if not parsed["annualFinancials"] and not parsed["quarterlyFinancials"]:
            return None
        return parsed
    except Exception as exc:
        logger.warning("SEC EDGAR fetch failed for %s (CIK %s): %s", symbol, cik, exc)
        return None
