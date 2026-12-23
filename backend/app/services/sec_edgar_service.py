"""
SEC EDGAR Company Facts Service for US Stock Financials (Non-yfinance).

Uses the official, free SEC EDGAR XBRL Company Facts API:
- Ticker -> CIK map: https://www.sec.gov/files/company_tickers.json
- Company Facts:     https://data.sec.gov/api/xbrl/companyfacts/CIK{cik10}.json

Fair-access compliance:
- Declares descriptive User-Agent on every request (sec.gov and data.sec.gov).
- Shared module-level rate limiter (~8 req/s, 0.12s min spacing) across all SEC calls.
- Caches ticker->CIK map (24h) and parsed company facts per CIK (1h).
"""

from __future__ import annotations

import logging
import os
import threading
import time
from datetime import datetime
from typing import Any, Dict, List, NamedTuple, Optional, Set, Tuple
import requests

logger = logging.getLogger(__name__)

SEC_USER_AGENT = os.environ.get(
    "SEC_EDGAR_USER_AGENT",
    "MarketPulse/1.0 (contact@vektorfin.com)",
)
SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json"
SEC_FACTS_URL_TEMPLATE = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik}.json"

# Shared SEC fair-access throttle (~8.3 req/s, safely under SEC's 10 req/s cap)
SEC_MIN_INTERVAL_SEC = 0.12
_RATE_LOCK = threading.Lock()
_LAST_REQUEST_TS = 0.0

# In-memory caches
_CIK_CACHE: Dict[str, str] = {}
_CIK_CACHE_LOADED_AT: float = 0.0
_CIK_CACHE_TTL_SEC = 86400.0  # 24h

_FACTS_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_FACTS_CACHE_TTL_SEC = 3600.0  # 1h
_FACTS_CACHE_MAX_ITEMS = 500

# Strict period-length windows (accommodates 52/53-week fiscal calendars)
ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS = 340, 385
QUARTER_MIN_DAYS, QUARTER_MAX_DAYS = 70, 105
YTD_9M_MIN_DAYS, YTD_9M_MAX_DAYS = 250, 290

# Priority-ordered US-GAAP XBRL concept lists (first matching tag per period wins)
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

DILUTED_SHARES_CONCEPTS = [
    "WeightedAverageNumberOfDilutedSharesOutstanding",
    "WeightedAverageNumberOfSharesOutstandingBasic",
]


def _sec_headers() -> Dict[str, str]:
    return {
        "User-Agent": SEC_USER_AGENT,
        "Accept": "application/json",
    }


def _sec_get(url: str, timeout: float = 12.0) -> requests.Response:
    """Shared throttled HTTP GET for both sec.gov and data.sec.gov."""
    global _LAST_REQUEST_TS
    with _RATE_LOCK:
        now = time.monotonic()
        wait = SEC_MIN_INTERVAL_SEC - (now - _LAST_REQUEST_TS)
        if wait > 0:
            time.sleep(wait)
        _LAST_REQUEST_TS = time.monotonic()
    return requests.get(url, headers=_sec_headers(), timeout=timeout)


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


def _parse_date(date_str: Optional[str]) -> Optional[datetime]:
    if not date_str:
        return None
    try:
        return datetime.strptime(str(date_str)[:10], "%Y-%m-%d")
    except ValueError:
        return None


def _duration_days(start_str: Optional[str], end_str: Optional[str]) -> Optional[int]:
    d1 = _parse_date(start_str)
    d2 = _parse_date(end_str)
    if d1 is None or d2 is None:
        return None
    return (d2 - d1).days


def load_cik_map(force: bool = False) -> Dict[str, str]:
    """Loads and caches the SEC ticker -> 10-digit CIK mapping."""
    global _CIK_CACHE, _CIK_CACHE_LOADED_AT
    now = time.time()
    if not force and _CIK_CACHE and (now - _CIK_CACHE_LOADED_AT) < _CIK_CACHE_TTL_SEC:
        return _CIK_CACHE

    try:
        res = _sec_get(SEC_TICKERS_URL, timeout=10.0)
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
    dashed = clean.replace(".", "-")
    return cik_map.get(dashed)


class DurationFact(NamedTuple):
    start: str
    val: float
    filed: str
    first_filed: str = ""
    fy: Optional[int] = None
    fp: Optional[str] = None


class InstantFact(NamedTuple):
    val: float
    filed: str
    first_filed: str = ""


_VALID_FPS = {"FY", "Q1", "Q2", "Q3", "Q4"}


def _parse_fy(val: Any) -> Optional[int]:
    try:
        yr = int(val)
        return yr if 1990 <= yr <= 2100 else None
    except (ValueError, TypeError):
        return None


def _parse_fp(val: Any) -> Optional[str]:
    if not val:
        return None
    s = str(val).strip().upper()
    return s if s in _VALID_FPS else None


def _snap_end_date_to_month(end_date: str) -> Tuple[int, int]:
    """
    Snaps a 52/53-week fiscal period end date to its logical `(year, month)`.
    If `day <= 7` (e.g., KO `2026-04-03` or `2026-10-02`), shifts back to the prior month-end
    `(2026, 3)` / `(2026, 9)` so calendar-month quarter math doesn't bump the quarter up by 1.
    """
    dt = _parse_date(end_date)
    if dt is None:
        yr = int(end_date[:4]) if len(end_date) >= 4 and end_date[:4].isdigit() else 0
        mo = int(end_date[5:7]) if len(end_date) >= 7 and end_date[5:7].isdigit() else 12
        return yr, mo
    if dt.day <= 7:
        if dt.month == 1:
            return dt.year - 1, 12
        return dt.year, dt.month - 1
    return dt.year, dt.month


def _resolve_annual_fy(end_date: str, facts: List[Optional[DurationFact]]) -> int:
    """
    Annual fiscal year is always derived from the period's own snapped `end_date`,
    never from SEC's `fy` filing metadata (comparative 10-K columns carry the newer filing's `fy`).
    """
    return _snap_end_date_to_month(end_date)[0]


def _infer_fy_end_month(annual_dates: List[str]) -> Optional[int]:
    """Infers the company's fiscal year-end calendar month (1..12) from its latest annual `end_date`."""
    if not annual_dates:
        return None
    return _snap_end_date_to_month(sorted(annual_dates)[-1])[1]


def _resolve_quarter_label(
    end_date: str,
    is_derived: bool,
    facts: List[Optional[DurationFact]],
    annual_facts: List[Optional[DurationFact]],
    fy_end_month: Optional[int] = None,
) -> Tuple[int, int]:
    if is_derived:
        return _resolve_annual_fy(end_date, annual_facts), 4
    yr, mo = _snap_end_date_to_month(end_date)
    if fy_end_month is not None and 1 <= fy_end_month <= 12:
        months_after = (mo - fy_end_month - 1) % 12 + 1
        q_num = (months_after - 1) // 3 + 1
        fy_yr = yr + 1 if mo > fy_end_month else yr
        return fy_yr, q_num
    for f in facts:
        if f is not None and f.fy is not None and f.fp in {"Q1", "Q2", "Q3", "Q4"}:
            return f.fy, int(f.fp[1])
    return yr, (mo - 1) // 3 + 1


def _extract_duration_facts(
    us_gaap: Dict[str, Any],
    concepts: List[str],
    unit: str,
    allowed_forms: Set[str],
    min_days: int,
    max_days: int,
) -> Dict[str, DurationFact]:
    """
    Merges duration facts across priority-ordered `concepts` keyed strictly by `end_date`.
    - Higher-priority concepts take precedence for any `end_date` they populate.
    - Lower-priority concepts backfill earlier/missing periods (handling mid-history tag switches).
    - Within a single concept & `end_date`, the latest `filed` date wins for `val`/`filed`,
      while the earliest `filed` date populates `first_filed`, `fy`, and `fp`.
    - Strict unit filter (`USD`, `USD/shares`, etc.) prevents cross-currency contamination.
    """
    merged: Dict[str, DurationFact] = {}

    for concept in concepts:
        node = us_gaap.get(concept)
        if not node:
            continue
        entries = node.get("units", {}).get(unit)
        if not entries:
            continue

        latest_by_end: Dict[str, Tuple[str, float, str]] = {}
        earliest_by_end: Dict[str, Tuple[str, Optional[int], Optional[str]]] = {}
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
            start_date = str(e.get("start"))[:10]
            end_date = str(e.get("end"))[:10]
            filed = str(e.get("filed") or "")[:10]
            fy = _parse_fy(e.get("fy"))
            fp = _parse_fp(e.get("fp"))

            ex_latest = latest_by_end.get(end_date)
            if ex_latest is None or filed >= ex_latest[2]:
                latest_by_end[end_date] = (start_date, val, filed)

            ex_earliest = earliest_by_end.get(end_date)
            if ex_earliest is None:
                earliest_by_end[end_date] = (filed, fy, fp)
            else:
                prev_filed, prev_fy, prev_fp = ex_earliest
                is_earlier = (bool(filed) and (not prev_filed or filed < prev_filed))
                if is_earlier:
                    earliest_by_end[end_date] = (
                        filed,
                        fy if fy is not None else prev_fy,
                        fp if fp is not None else prev_fp,
                    )
                elif prev_fy is None and fy is not None or prev_fp is None and fp is not None:
                    earliest_by_end[end_date] = (
                        prev_filed,
                        prev_fy if prev_fy is not None else fy,
                        prev_fp if prev_fp is not None else fp,
                    )

        for end_date, (start_date, val, filed) in latest_by_end.items():
            if end_date not in merged:
                first_filed, fy, fp = earliest_by_end.get(end_date, (filed, None, None))
                merged[end_date] = DurationFact(
                    start=start_date,
                    val=val,
                    filed=filed,
                    first_filed=first_filed or filed,
                    fy=fy,
                    fp=fp,
                )

    return merged


def _derive_q4_flow_facts_with_filed(
    annual_map: Dict[str, DurationFact],
    ytd9m_map: Dict[str, DurationFact],
    qtr_map: Dict[str, DurationFact],
) -> Dict[str, Tuple[float, str, str]]:
    """
    Derives Q4 flow values (`{fy_end_date: (q4_val, latest_filed_date, first_filed_date)}`)
    for flow items only.
    1. Prefers `FY - 9M_YTD` where 9M_YTD starts within ±5 days of `fy_start` and ends 70..115 days before `fy_end`.
    2. Fallback: `FY - (Q1 + Q2 + Q3)` ONLY when all 3 distinct discrete quarters exist inside `[fy_start - 5d, fy_end - 65d]`.
    Both `latest_filed_date` and `first_filed_date` use `max(fy_date, constituent_dates)` so derived Q4
    is never timestamped earlier than its 10-K.
    All-or-nothing: omits `fy_end` if required inputs are incomplete.
    """
    derived: Dict[str, Tuple[float, str, str]] = {}

    for fy_end, fy_fact in annual_map.items():
        fy_start, fy_val, fy_filed, fy_first_filed = fy_fact.start, fy_fact.val, fy_fact.filed, fy_fact.first_filed or fy_fact.filed
        if fy_end in qtr_map:
            continue
        d_fy_start = _parse_date(fy_start)
        d_fy_end = _parse_date(fy_end)
        if d_fy_start is None or d_fy_end is None:
            continue

        # 1. Preferred: 9-month YTD subtraction
        matched_ytd: Optional[DurationFact] = None
        for ytd_end, ytd_fact in ytd9m_map.items():
            d_ytd_start = _parse_date(ytd_fact.start)
            d_ytd_end = _parse_date(ytd_end)
            if d_ytd_start is None or d_ytd_end is None:
                continue
            start_diff = abs((d_ytd_start - d_fy_start).days)
            rem_days = (d_fy_end - d_ytd_end).days
            if start_diff <= 5 and 70 <= rem_days <= 115:
                matched_ytd = ytd_fact
                break

        if matched_ytd is not None:
            eff_filed = max([d for d in (fy_filed, matched_ytd.filed) if d], default="")
            eff_first = max([d for d in (fy_first_filed, matched_ytd.first_filed or matched_ytd.filed) if d], default="")
            derived[fy_end] = (round(fy_val - matched_ytd.val, 2), eff_filed, eff_first)
            continue

        # 2. Fallback: exact 3 discrete quarters inside the fiscal year (all-or-nothing)
        fy_quarters: List[Tuple[datetime, datetime, DurationFact]] = []
        for q_end, q_fact in qtr_map.items():
            d_qs = _parse_date(q_fact.start)
            d_qe = _parse_date(q_end)
            if d_qs is None or d_qe is None:
                continue
            if (d_qs - d_fy_start).days >= -5 and (d_fy_end - d_qe).days >= 65:
                fy_quarters.append((d_qs, d_qe, q_fact))

        if len(fy_quarters) == 3:
            fy_quarters.sort(key=lambda x: x[0])
            if fy_quarters[1][0] >= fy_quarters[0][1] and fy_quarters[2][0] >= fy_quarters[1][1]:
                q3_sum = sum(q[2].val for q in fy_quarters)
                eff_filed = max([d for d in [fy_filed] + [q[2].filed for q in fy_quarters] if d], default="")
                eff_first = max([d for d in [fy_first_filed] + [q[2].first_filed or q[2].filed for q in fy_quarters] if d], default="")
                derived[fy_end] = (round(fy_val - q3_sum, 2), eff_filed, eff_first)

    return derived


def _derive_q4_flow_facts(
    annual_map: Dict[str, DurationFact],
    ytd9m_map: Dict[str, DurationFact],
    qtr_map: Dict[str, DurationFact],
) -> Dict[str, float]:
    """Backward-compatible wrapper returning `{fy_end_date: q4_val}`."""
    return {
        k: v[0]
        for k, v in _derive_q4_flow_facts_with_filed(annual_map, ytd9m_map, qtr_map).items()
    }


def _extract_instant_facts(
    namespace: Dict[str, Any],
    concepts: List[str],
    unit: str,
    allowed_forms: Set[str],
) -> Dict[str, InstantFact]:
    """
    Merges point-in-time instant facts across priority-ordered `concepts` keyed by `end_date`.
    Returns `{end_date: InstantFact(val, filed, first_filed)}`. Higher-priority concepts win
    per `end_date`; within a single concept & `end_date`, the latest `filed` date wins for `val`/`filed`,
    and the earliest `filed` date sets `first_filed`.
    """
    merged: Dict[str, InstantFact] = {}
    for concept in concepts:
        node = namespace.get(concept)
        if not node:
            continue
        entries = node.get("units", {}).get(unit)
        if not entries:
            continue
        latest_by_end: Dict[str, Tuple[float, str]] = {}
        earliest_by_end: Dict[str, str] = {}
        for e in entries:
            form = str(e.get("form") or "")
            if form not in allowed_forms:
                continue
            val = _safe_float(e.get("val"))
            end_date = str(e.get("end") or "")[:10]
            filed = str(e.get("filed") or "")[:10]
            if val is None or not end_date:
                continue
            existing = latest_by_end.get(end_date)
            if existing is None or filed >= existing[1]:
                latest_by_end[end_date] = (val, filed)
            prev_first = earliest_by_end.get(end_date)
            if prev_first is None or (filed and (not prev_first or filed < prev_first)):
                earliest_by_end[end_date] = filed
        for end_date, (val, filed) in latest_by_end.items():
            if end_date not in merged:
                merged[end_date] = InstantFact(
                    val=val,
                    filed=filed,
                    first_filed=earliest_by_end.get(end_date) or filed,
                )
    return merged


def _max_filed_date(dates: List[Optional[str]]) -> Optional[str]:
    valid = [str(d)[:10] for d in dates if d]
    return max(valid) if valid else None


def _min_filed_date(dates: List[Optional[str]]) -> Optional[str]:
    valid = [str(d)[:10] for d in dates if d]
    return min(valid) if valid else None


def build_sec_statement_rows(
    facts_json: Dict[str, Any],
    max_annual: int = 10,
    max_quarterly: int = 16,
) -> List[Dict[str, Any]]:
    """
    Extracts normalized multi-year annual (up to 10Y) and quarterly (up to 16Q) rows
    suitable for persistence in `public.financial_statements`.
    - Balance sheet items are per-period instants matching `end_date`.
    - Quarterly cash flows are populated ONLY when a discrete 70–105 day fact exists.
    - ROE is populated ONLY on annual rows when net_income is present and equity > 0.
    - Derived Q4 rows set `derived=True`, `eps=None`, and `filed_at >= 10-K filed date`.
    """
    facts = facts_json.get("facts") or {}
    us_gaap = facts.get("us-gaap") or {}
    dei = facts.get("dei") or {}

    forms_10k = {"10-K", "10-K/A"}
    forms_10q = {"10-Q", "10-Q/A"}
    forms_all = forms_10k | forms_10q

    # Annual flow facts
    ann_rev = _extract_duration_facts(us_gaap, REVENUE_CONCEPTS, "USD", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    ann_ebit = _extract_duration_facts(us_gaap, OPERATING_INCOME_CONCEPTS, "USD", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    ann_da = _extract_duration_facts(us_gaap, DA_CONCEPTS, "USD", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    ann_ni = _extract_duration_facts(us_gaap, NET_INCOME_CONCEPTS, "USD", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    ann_eps = _extract_duration_facts(us_gaap, EPS_CONCEPTS, "USD/shares", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    ann_cfo = _extract_duration_facts(us_gaap, CFO_CONCEPTS, "USD", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    ann_capex = _extract_duration_facts(us_gaap, CAPEX_CONCEPTS, "USD", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)

    # Discrete quarterly flow facts
    q_rev = _extract_duration_facts(us_gaap, REVENUE_CONCEPTS, "USD", forms_10q, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS)
    q_ebit = _extract_duration_facts(us_gaap, OPERATING_INCOME_CONCEPTS, "USD", forms_10q, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS)
    q_da = _extract_duration_facts(us_gaap, DA_CONCEPTS, "USD", forms_10q, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS)
    q_ni = _extract_duration_facts(us_gaap, NET_INCOME_CONCEPTS, "USD", forms_10q, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS)
    q_eps = _extract_duration_facts(us_gaap, EPS_CONCEPTS, "USD/shares", forms_10q, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS)
    q_cfo = _extract_duration_facts(us_gaap, CFO_CONCEPTS, "USD", forms_10q, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS)
    q_capex = _extract_duration_facts(us_gaap, CAPEX_CONCEPTS, "USD", forms_10q, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS)

    # 9M YTD for Q4 flow derivation
    ytd_rev = _extract_duration_facts(us_gaap, REVENUE_CONCEPTS, "USD", forms_10q, YTD_9M_MIN_DAYS, YTD_9M_MAX_DAYS)
    ytd_ebit = _extract_duration_facts(us_gaap, OPERATING_INCOME_CONCEPTS, "USD", forms_10q, YTD_9M_MIN_DAYS, YTD_9M_MAX_DAYS)
    ytd_da = _extract_duration_facts(us_gaap, DA_CONCEPTS, "USD", forms_10q, YTD_9M_MIN_DAYS, YTD_9M_MAX_DAYS)
    ytd_ni = _extract_duration_facts(us_gaap, NET_INCOME_CONCEPTS, "USD", forms_10q, YTD_9M_MIN_DAYS, YTD_9M_MAX_DAYS)

    q4_rev = _derive_q4_flow_facts_with_filed(ann_rev, ytd_rev, q_rev)
    q4_ebit = _derive_q4_flow_facts_with_filed(ann_ebit, ytd_ebit, q_ebit)
    q4_da = _derive_q4_flow_facts_with_filed(ann_da, ytd_da, q_da)
    q4_ni = _derive_q4_flow_facts_with_filed(ann_ni, ytd_ni, q_ni)

    # Per-period balance sheet instants (10-K / 10-Q)
    bs_cash = _extract_instant_facts(us_gaap, CASH_CONCEPTS, "USD", forms_all)
    bs_lt_debt = _extract_instant_facts(us_gaap, LONG_TERM_DEBT_CONCEPTS, "USD", forms_all)
    bs_st_debt = _extract_instant_facts(us_gaap, SHORT_TERM_DEBT_CONCEPTS, "USD", forms_all)
    bs_equity = _extract_instant_facts(us_gaap, EQUITY_CONCEPTS, "USD", forms_all)
    bs_shares = _extract_instant_facts(us_gaap, SHARES_CONCEPTS, "shares", forms_all)
    dei_shares = _extract_instant_facts(dei, ["EntityCommonStockSharesOutstanding"], "shares", forms_all)
    ann_diluted_shares = _extract_duration_facts(us_gaap, DILUTED_SHARES_CONCEPTS, "shares", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    q_diluted_shares = _extract_duration_facts(us_gaap, DILUTED_SHARES_CONCEPTS, "shares", forms_10q, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS)

    def _balance_sheet_for(end_date: str) -> Tuple[Optional[float], Optional[float], Optional[float], Optional[float], List[Optional[str]], List[Optional[str]]]:
        filed_list: List[Optional[str]] = []
        first_list: List[Optional[str]] = []
        cash = bs_cash[end_date].val if end_date in bs_cash else None
        if end_date in bs_cash:
            filed_list.append(bs_cash[end_date].filed)
            first_list.append(bs_cash[end_date].first_filed)
        lt_d = bs_lt_debt[end_date].val if end_date in bs_lt_debt else None
        if end_date in bs_lt_debt:
            filed_list.append(bs_lt_debt[end_date].filed)
            first_list.append(bs_lt_debt[end_date].first_filed)
        st_d = bs_st_debt[end_date].val if end_date in bs_st_debt else None
        if end_date in bs_st_debt:
            filed_list.append(bs_st_debt[end_date].filed)
            first_list.append(bs_st_debt[end_date].first_filed)
        total_debt: Optional[float] = None
        if lt_d is not None or st_d is not None:
            total_debt = (lt_d or 0.0) + (st_d or 0.0)
        eq = bs_equity[end_date].val if end_date in bs_equity else None
        if end_date in bs_equity:
            filed_list.append(bs_equity[end_date].filed)
            first_list.append(bs_equity[end_date].first_filed)
        shares_val: Optional[float] = None
        if end_date in bs_shares:
            shares_val = bs_shares[end_date].val
            filed_list.append(bs_shares[end_date].filed)
            first_list.append(bs_shares[end_date].first_filed)
        elif end_date in dei_shares:
            shares_val = dei_shares[end_date].val
            filed_list.append(dei_shares[end_date].filed)
            first_list.append(dei_shares[end_date].first_filed)
        return cash, total_debt, eq, shares_val, filed_list, first_list

    rows: List[Dict[str, Any]] = []

    # 1. Annual rows
    ann_dates = sorted(set(ann_rev) | set(ann_ebit) | set(ann_ni) | set(ann_eps))[-max_annual:]
    fy_end_month = _infer_fy_end_month(ann_dates)
    for d in ann_dates:
        filed_dates: List[Optional[str]] = []
        first_flow_dates: List[Optional[str]] = []
        rev = ann_rev[d].val if d in ann_rev else None
        if d in ann_rev:
            filed_dates.append(ann_rev[d].filed)
            first_flow_dates.append(ann_rev[d].first_filed)
        ebit = ann_ebit[d].val if d in ann_ebit else None
        if d in ann_ebit:
            filed_dates.append(ann_ebit[d].filed)
            first_flow_dates.append(ann_ebit[d].first_filed)
        da = ann_da[d].val if d in ann_da else None
        if d in ann_da:
            filed_dates.append(ann_da[d].filed)
        ebitda = (ebit + da) if (ebit is not None and da is not None) else ebit
        ni = ann_ni[d].val if d in ann_ni else None
        if d in ann_ni:
            filed_dates.append(ann_ni[d].filed)
            first_flow_dates.append(ann_ni[d].first_filed)
        eps = ann_eps[d].val if d in ann_eps else None
        eps_filed_at = ann_eps[d].filed if d in ann_eps else None
        if d in ann_eps:
            filed_dates.append(ann_eps[d].filed)
            first_flow_dates.append(ann_eps[d].first_filed)
        if rev is None and ebitda is None and ni is None and eps is None:
            continue

        cfo = ann_cfo[d].val if d in ann_cfo else None
        if d in ann_cfo:
            filed_dates.append(ann_cfo[d].filed)
            first_flow_dates.append(ann_cfo[d].first_filed)
        capex_raw = ann_capex[d].val if d in ann_capex else None
        capex = abs(capex_raw) if capex_raw is not None else None
        if d in ann_capex:
            filed_dates.append(ann_capex[d].filed)
        fcf = (cfo - capex) if (cfo is not None and capex is not None) else None

        cash, total_debt, eq, shares_val, bs_filed, bs_first = _balance_sheet_for(d)
        if shares_val is None and d in ann_diluted_shares:
            shares_val = ann_diluted_shares[d].val
            bs_filed.append(ann_diluted_shares[d].filed)
        filed_dates.extend(bs_filed)

        fy_yr = _resolve_annual_fy(d, [ann_rev.get(d), ann_ebit.get(d), ann_ni.get(d), ann_eps.get(d)])
        first_filed_at = _min_filed_date(first_flow_dates) or _min_filed_date(bs_first)
        op_margin = round((ebit / rev) * 100.0, 4) if (ebit is not None and rev and rev > 0) else None
        roe = round((ni / eq) * 100.0, 4) if (ni is not None and eq and eq > 0) else None
        dte = round(total_debt / eq, 4) if (total_debt is not None and eq and eq > 0) else None

        rows.append({
            "period_type": "annual",
            "period_end": d,
            "fiscal_period": f"FY{fy_yr}",
            "source": "sec_edgar",
            "accounting_basis": "US_GAAP",
            "currency": "USD",
            "is_cumulative": False,
            "derived": False,
            "first_filed_at": first_filed_at,
            "filed_at": _max_filed_date(filed_dates),
            "eps_filed_at": eps_filed_at,
            "revenue": rev,
            "operating_income": ebit,
            "ebitda": ebitda,
            "net_income": ni,
            "eps": eps,
            "operating_cash_flow": cfo,
            "capex": capex,
            "free_cash_flow": fcf,
            "total_cash": cash,
            "total_debt": total_debt,
            "stockholders_equity": eq,
            "shares_outstanding": shares_val,
            "operating_margin_pct": op_margin,
            "roe_pct": roe,
            "debt_to_equity": dte,
        })

    # 2. Quarterly rows (discrete 10-Q + derived Q4 flow)
    q_dates = sorted(
        set(q_rev) | set(q_ebit) | set(q_ni) | set(q_eps)
        | set(q4_rev) | set(q4_ebit) | set(q4_ni)
    )[-max_quarterly:]
    for d in q_dates:
        is_derived = (d not in q_rev and d not in q_ebit and d not in q_ni and d not in q_eps)
        filed_dates = []
        first_flow_dates = []

        if is_derived:
            rev = q4_rev[d][0] if d in q4_rev else None
            if d in q4_rev:
                filed_dates.append(q4_rev[d][1])
                first_flow_dates.append(q4_rev[d][2])
            ebit = q4_ebit[d][0] if d in q4_ebit else None
            if d in q4_ebit:
                filed_dates.append(q4_ebit[d][1])
                first_flow_dates.append(q4_ebit[d][2])
            da = q4_da[d][0] if d in q4_da else None
            if d in q4_da:
                filed_dates.append(q4_da[d][1])
            ebitda = (ebit + da) if (ebit is not None and da is not None) else ebit
            ni = q4_ni[d][0] if d in q4_ni else None
            if d in q4_ni:
                filed_dates.append(q4_ni[d][1])
                first_flow_dates.append(q4_ni[d][2])
            eps = None  # Never subtract EPS across quarters
            cfo = None
            capex = None
            fcf = None
        else:
            rev = q_rev[d].val if d in q_rev else None
            if d in q_rev:
                filed_dates.append(q_rev[d].filed)
                first_flow_dates.append(q_rev[d].first_filed)
            ebit = q_ebit[d].val if d in q_ebit else None
            if d in q_ebit:
                filed_dates.append(q_ebit[d].filed)
                first_flow_dates.append(q_ebit[d].first_filed)
            da = q_da[d].val if d in q_da else None
            if d in q_da:
                filed_dates.append(q_da[d].filed)
            ebitda = (ebit + da) if (ebit is not None and da is not None) else ebit
            ni = q_ni[d].val if d in q_ni else None
            if d in q_ni:
                filed_dates.append(q_ni[d].filed)
                first_flow_dates.append(q_ni[d].first_filed)
            eps = q_eps[d].val if d in q_eps else None
            if d in q_eps:
                filed_dates.append(q_eps[d].filed)
                first_flow_dates.append(q_eps[d].first_filed)
            # Only populate quarterly cash flows when a discrete 70–105 day fact exists
            cfo = q_cfo[d].val if d in q_cfo else None
            if d in q_cfo:
                filed_dates.append(q_cfo[d].filed)
            capex_raw = q_capex[d].val if d in q_capex else None
            capex = abs(capex_raw) if capex_raw is not None else None
            if d in q_capex:
                filed_dates.append(q_capex[d].filed)
            fcf = (cfo - capex) if (cfo is not None and capex is not None) else None

        if rev is None and ebitda is None and ni is None and eps is None:
            continue

        cash, total_debt, eq, shares_val, bs_filed, bs_first = _balance_sheet_for(d)
        if shares_val is None:
            fallback_shares = ann_diluted_shares.get(d) if is_derived else q_diluted_shares.get(d)
            if fallback_shares is not None:
                shares_val = fallback_shares.val
                bs_filed.append(fallback_shares.filed)
        filed_dates.extend(bs_filed)

        fy_yr, q_num = _resolve_quarter_label(
            d,
            is_derived,
            [q_rev.get(d), q_ebit.get(d), q_ni.get(d), q_eps.get(d)],
            [ann_rev.get(d), ann_ebit.get(d), ann_ni.get(d), ann_eps.get(d)],
            fy_end_month=fy_end_month,
        )
        if is_derived:
            first_filed_at = _max_filed_date(first_flow_dates) or _min_filed_date(bs_first)
        else:
            first_filed_at = _min_filed_date(first_flow_dates) or _min_filed_date(bs_first)

        op_margin = round((ebit / rev) * 100.0, 4) if (ebit is not None and rev and rev > 0) else None
        eps_filed_at = (ann_eps[d].filed if (is_derived and d in ann_eps) else (q_eps[d].filed if d in q_eps else None))
        dte = round(total_debt / eq, 4) if (total_debt is not None and eq and eq > 0) else None

        rows.append({
            "period_type": "quarterly",
            "period_end": d,
            "fiscal_period": f"{fy_yr}-Q{q_num}",
            "source": "sec_edgar",
            "accounting_basis": "US_GAAP",
            "currency": "USD",
            "is_cumulative": False,
            "derived": is_derived,
            "first_filed_at": first_filed_at,
            "filed_at": _max_filed_date(filed_dates),
            "eps_filed_at": eps_filed_at,
            "revenue": rev,
            "operating_income": ebit,
            "ebitda": ebitda,
            "net_income": ni,
            "eps": eps,
            "operating_cash_flow": cfo,
            "capex": capex,
            "free_cash_flow": fcf,
            "total_cash": cash,
            "total_debt": total_debt,
            "stockholders_equity": eq,
            "shares_outstanding": shares_val,
            "operating_margin_pct": op_margin,
            "roe_pct": None,  # Annualized/point-in-time ROE reserved for annual rows
            "debt_to_equity": dte,
        })

    return rows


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


def _attach_growth(rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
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


def _build_annual_and_quarterly_rows(
    us_gaap: Dict[str, Any],
    max_annual: int = 6,
    max_quarterly: int = 8,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    forms_10k = {"10-K", "10-K/A"}
    forms_10q = {"10-Q", "10-Q/A"}

    # Annual (10-K) facts
    ann_rev = _extract_duration_facts(us_gaap, REVENUE_CONCEPTS, "USD", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    ann_ebit = _extract_duration_facts(us_gaap, OPERATING_INCOME_CONCEPTS, "USD", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    ann_da = _extract_duration_facts(us_gaap, DA_CONCEPTS, "USD", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    ann_ni = _extract_duration_facts(us_gaap, NET_INCOME_CONCEPTS, "USD", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    ann_eps = _extract_duration_facts(us_gaap, EPS_CONCEPTS, "USD/shares", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)

    # Quarterly discrete (10-Q) facts
    q_rev = _extract_duration_facts(us_gaap, REVENUE_CONCEPTS, "USD", forms_10q, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS)
    q_ebit = _extract_duration_facts(us_gaap, OPERATING_INCOME_CONCEPTS, "USD", forms_10q, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS)
    q_da = _extract_duration_facts(us_gaap, DA_CONCEPTS, "USD", forms_10q, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS)
    q_ni = _extract_duration_facts(us_gaap, NET_INCOME_CONCEPTS, "USD", forms_10q, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS)
    q_eps = _extract_duration_facts(us_gaap, EPS_CONCEPTS, "USD/shares", forms_10q, QUARTER_MIN_DAYS, QUARTER_MAX_DAYS)

    # 9-month YTD (10-Q) facts for Q4 flow derivation
    ytd_rev = _extract_duration_facts(us_gaap, REVENUE_CONCEPTS, "USD", forms_10q, YTD_9M_MIN_DAYS, YTD_9M_MAX_DAYS)
    ytd_ebit = _extract_duration_facts(us_gaap, OPERATING_INCOME_CONCEPTS, "USD", forms_10q, YTD_9M_MIN_DAYS, YTD_9M_MAX_DAYS)
    ytd_da = _extract_duration_facts(us_gaap, DA_CONCEPTS, "USD", forms_10q, YTD_9M_MIN_DAYS, YTD_9M_MAX_DAYS)
    ytd_ni = _extract_duration_facts(us_gaap, NET_INCOME_CONCEPTS, "USD", forms_10q, YTD_9M_MIN_DAYS, YTD_9M_MAX_DAYS)

    # Derive Q4 flow items (EPS intentionally excluded -> None)
    q4_rev = _derive_q4_flow_facts(ann_rev, ytd_rev, q_rev)
    q4_ebit = _derive_q4_flow_facts(ann_ebit, ytd_ebit, q_ebit)
    q4_da = _derive_q4_flow_facts(ann_da, ytd_da, q_da)
    q4_ni = _derive_q4_flow_facts(ann_ni, ytd_ni, q_ni)

    # Build annual rows
    ann_dates = sorted(set(ann_rev) | set(ann_ebit) | set(ann_ni) | set(ann_eps))[-max_annual:]
    fy_end_month = _infer_fy_end_month(ann_dates)
    annual_rows: List[Dict[str, Any]] = []
    for d in ann_dates:
        fy_yr = _resolve_annual_fy(d, [ann_rev.get(d), ann_ebit.get(d), ann_ni.get(d), ann_eps.get(d)])
        year_str = str(fy_yr)
        rev = ann_rev[d].val if d in ann_rev else None
        ebit = ann_ebit[d].val if d in ann_ebit else None
        da = ann_da[d].val if d in ann_da else None
        ebitda = (ebit + da) if (ebit is not None and da is not None) else ebit
        ni = ann_ni[d].val if d in ann_ni else None
        eps = ann_eps[d].val if d in ann_eps else None
        if rev is None and ebitda is None and ni is None and eps is None:
            continue
        annual_rows.append({
            "period": year_str,
            "periodDisplay": year_str,
            "date": d,
            "sales": rev,
            "ebitda": ebitda,
            "ebit": ebit,
            "netIncome": ni,
            "eps": eps,
            "derived": False,
        })

    # Build quarterly rows (filed 10-Q + derived Q4)
    q_dates = sorted(
        set(q_rev) | set(q_ebit) | set(q_ni) | set(q_eps)
        | set(q4_rev) | set(q4_ebit) | set(q4_ni)
    )[-max_quarterly:]

    quarterly_rows: List[Dict[str, Any]] = []
    for d in q_dates:
        is_derived = (d not in q_rev and d not in q_ebit and d not in q_ni and d not in q_eps)
        fy_yr, q_num = _resolve_quarter_label(
            d,
            is_derived,
            [q_rev.get(d), q_ebit.get(d), q_ni.get(d), q_eps.get(d)],
            [ann_rev.get(d), ann_ebit.get(d), ann_ni.get(d), ann_eps.get(d)],
            fy_end_month=fy_end_month,
        )
        year_str = str(fy_yr)

        if is_derived:
            rev = q4_rev.get(d)
            ebit = q4_ebit.get(d)
            da = q4_da.get(d)
            ebitda = (ebit + da) if (ebit is not None and da is not None) else ebit
            ni = q4_ni.get(d)
            eps = None  # Never subtract EPS across quarters
        else:
            rev = q_rev[d][1] if d in q_rev else None
            ebit = q_ebit[d][1] if d in q_ebit else None
            da = q_da[d][1] if d in q_da else None
            ebitda = (ebit + da) if (ebit is not None and da is not None) else ebit
            ni = q_ni[d][1] if d in q_ni else None
            eps = q_eps[d][1] if d in q_eps else None

        if rev is None and ebitda is None and ni is None and eps is None:
            continue

        quarterly_rows.append({
            "period": f"{year_str[-2:]}-Q{q_num}",
            "periodDisplay": f"{year_str} Q{q_num}",
            "date": d,
            "sales": rev,
            "ebitda": ebitda,
            "ebit": ebit,
            "netIncome": ni,
            "eps": eps,
            "derived": is_derived,
        })

    return _attach_growth(annual_rows), _attach_growth(quarterly_rows)


def parse_sec_company_facts(facts_json: Dict[str, Any]) -> Dict[str, Any]:
    """
    Pure parser: converts raw SEC EDGAR Company Facts JSON into MarketPulse's
    normalized financials & balance-sheet structure.
    """
    facts = facts_json.get("facts") or {}
    us_gaap = facts.get("us-gaap") or {}
    dei = facts.get("dei") or {}

    annual_financials, quarterly_financials = _build_annual_and_quarterly_rows(us_gaap)

    # Latest annual cash flows (strict USD unit)
    forms_10k = {"10-K", "10-K/A"}
    cfo_map = _extract_duration_facts(us_gaap, CFO_CONCEPTS, "USD", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    capex_map = _extract_duration_facts(us_gaap, CAPEX_CONCEPTS, "USD", forms_10k, ANNUAL_MIN_DAYS, ANNUAL_MAX_DAYS)
    latest_cfo = cfo_map[max(cfo_map)][1] if cfo_map else None
    latest_capex = capex_map[max(capex_map)][1] if capex_map else None
    free_cashflow = (
        (latest_cfo - abs(latest_capex))
        if (latest_cfo is not None and latest_capex is not None)
        else None
    )

    # Balance sheet instants (point-in-time, strict USD / shares units)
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
        "statementRows": build_sec_statement_rows(facts_json),
    }


def fetch_sec_edgar_financials(symbol: str, force_refresh: bool = False) -> Optional[Dict[str, Any]]:
    """Fetches and parses official SEC EDGAR Company Facts for a US ticker (with per-CIK cache)."""
    cik = resolve_cik(symbol)
    if not cik:
        return None

    now = time.time()
    if not force_refresh and cik in _FACTS_CACHE:
        cached_at, cached_val = _FACTS_CACHE[cik]
        if (now - cached_at) < _FACTS_CACHE_TTL_SEC:
            return cached_val

    try:
        url = SEC_FACTS_URL_TEMPLATE.format(cik=cik)
        res = _sec_get(url, timeout=12.0)
        if res.status_code == 404:
            return None
        res.raise_for_status()
        parsed = parse_sec_company_facts(res.json())
        if not parsed["annualFinancials"] and not parsed["quarterlyFinancials"]:
            return None

        if len(_FACTS_CACHE) >= _FACTS_CACHE_MAX_ITEMS:
            _FACTS_CACHE.clear()
        _FACTS_CACHE[cik] = (now, parsed)
        return parsed
    except Exception as exc:
        logger.warning("SEC EDGAR fetch failed for %s (CIK %s): %s", symbol, cik, exc)
        return None
