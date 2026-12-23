"""
İş Yatırım MaliTablo Service for BIST (Turkish) Stock Financials (Non-yfinance).

Uses İş Yatırım's public JSON endpoint natively in TRY:
  https://www.isyatirim.com.tr/_layouts/15/IsYatirim.Website/Common/Data.aspx/MaliTablo

Supports both:
- `XI_29`: Standard industrial / commercial IFRS statements
- `UFRS`:  Banks & financial institutions (revenue/EBIT kept strictly `None`)

Key correctness rules:
- For `XI_29` (non-bank BIST issuers subject to TMS 29 inflation accounting), each cumulative
  filing (3M, 6M, 9M, 12M) is restated to its own period-end purchasing power. Subtracting
  `6M - 3M`, `9M - 6M`, or `12M - 9M` would mix monetary units, so filed cumulative periods
  are returned directly (`25-3M`, `25-6M`, `25-9M`, `25-12M`, `cumulative: True`,
  `derived: False`) with growth fields left strictly `None`.
- For `UFRS` (banks, exempt from TMS 29 under BDDK), flow items are de-cumulated strictly as
  `Q2 = 6M - 3M`, `Q3 = 9M - 6M`, `Q4 = 12M - 9M` and flagged `derived: True`. Missing prior
  cumulative periods omit the derived quarter (all-or-nothing).
- Balance sheet items are point-in-time instants (never subtracted).
- EPS (`3ZD`) is left strictly `None` (İş Yatırım scales it inconsistently in kuruş/splits).
- Schema-drift guard logs a warning and falls back (`None`) if raw rows contain zero
  recognized item codes.
- Thread-safe rate limiter (`0.15s` min interval) and 1-hour in-memory cache per `(symbol, exchange)`.
"""

from __future__ import annotations

import logging
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
import requests

logger = logging.getLogger(__name__)

ISYATIRIM_MALITABLO_URL = (
    "https://www.isyatirim.com.tr/_layouts/15/IsYatirim.Website/Common/Data.aspx/MaliTablo"
)
ISYATIRIM_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; MarketPulse/1.0; +https://vektorfin.com)",
    "Accept": "application/json",
}

# Shared thread-safe rate limiter (İş Yatırım tarpits rapid bursts to ~10.6s/req)
BIST_MIN_INTERVAL_SEC = 1.2
BIST_SLOW_THRESHOLD_SEC = 4.0
BIST_SLOW_COOLDOWN_SEC = 1.5
_RATE_LOCK = threading.Lock()
_LAST_REQUEST_TS = 0.0

# In-memory cache: (symbol, exchange) -> (cached_at, parsed_payload)
_BIST_CACHE: Dict[Tuple[str, str], Tuple[float, Dict[str, Any]]] = {}
_BIST_CACHE_TTL_SEC = 3600.0  # 1h
_BIST_CACHE_MAX_ITEMS = 500

PeriodKey = Tuple[int, int]  # (year, month_period) where month_period in {3, 6, 9, 12}

_PERIOD_END_DAY = {
    3: "03-31",
    6: "06-30",
    9: "09-30",
    12: "12-31",
}


def _bist_get(params: Dict[str, Any], timeout: float = 25.0) -> requests.Response:
    """Shared throttled HTTP GET for İş Yatırım MaliTablo endpoint.

    Uses a 25s timeout (surviving İş Yatırım's ~10.6s tarpit) and adds an
    adaptive cooldown whenever a response exceeds BIST_SLOW_THRESHOLD_SEC.
    """
    global _LAST_REQUEST_TS
    with _RATE_LOCK:
        now = time.monotonic()
        wait = BIST_MIN_INTERVAL_SEC - (now - _LAST_REQUEST_TS)
        if wait > 0:
            time.sleep(wait)
        t0 = time.monotonic()
        _LAST_REQUEST_TS = t0
    resp = requests.get(
        ISYATIRIM_MALITABLO_URL,
        params=params,
        headers=ISYATIRIM_HEADERS,
        timeout=timeout,
    )
    elapsed = time.monotonic() - t0
    if elapsed >= BIST_SLOW_THRESHOLD_SEC:
        with _RATE_LOCK:
            _LAST_REQUEST_TS = max(_LAST_REQUEST_TS, time.monotonic() + BIST_SLOW_COOLDOWN_SEC)
    return resp


def _safe_float(val: Any) -> Optional[float]:
    if val is None or val == "":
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


def _get_item(items: Dict[str, Optional[float]], codes: List[str]) -> Optional[float]:
    for code in codes:
        val = items.get(code)
        if val is not None:
            return val
    return None


def _clean_bist_code(symbol: str) -> str:
    clean = (symbol or "").strip().upper()
    if clean.endswith(".IS"):
        return clean[:-3]
    return clean


def _fetch_batch(
    company_code: str,
    exchange: str,
    financial_group: str,
    periods: List[PeriodKey],
) -> Dict[PeriodKey, Dict[str, float]]:
    """
    Fetches up to 4 `(year, period)` columns from İş Yatırım MaliTablo and returns
    `{(year, period): {itemCode: float_value}}` keeping only non-null numeric entries.
    """
    out: Dict[PeriodKey, Dict[str, float]] = {}
    if not periods:
        return out

    padded = list(periods[:4])
    params: Dict[str, Any] = {
        "companyCode": company_code,
        "exchange": exchange,
        "financialGroup": financial_group,
    }
    for idx, (yr, per) in enumerate(padded, start=1):
        params[f"year{idx}"] = yr
        params[f"period{idx}"] = per

    res = _bist_get(params, timeout=12.0)
    if not res.ok:
        return out

    payload = res.json()
    if not payload.get("ok"):
        return out

    rows = payload.get("value") or []
    if not rows:
        return out

    for idx, pk in enumerate(padded, start=1):
        val_key = f"value{idx}"
        col_map: Dict[str, float] = {}
        for row in rows:
            code = str(row.get("itemCode") or "").strip()
            if not code:
                continue
            num = _safe_float(row.get(val_key))
            if num is not None:
                col_map[code] = num
        if col_map:
            # Skip columns where every tracked balance-sheet / income-statement code is 0 or missing
            if any(v != 0.0 for v in col_map.values()):
                out[pk] = col_map

    return out


def _has_meaningful_data(
    period_data: Dict[PeriodKey, Dict[str, float]],
    financial_group: str,
) -> bool:
    key_codes = ("3Z", "3CN", "2O") if financial_group == "UFRS" else ("3C", "3Z", "2O", "2N")
    for col in period_data.values():
        for code in key_codes:
            val = col.get(code)
            if val is not None and val != 0.0:
                return True
    return False


def _attach_growth(rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    for i, curr in enumerate(rows):
        if i > 0:
            prev = rows[i - 1]
            curr["salesGrowth"] = _calc_pct_change(prev["sales"], curr["sales"])
            curr["ebitdaGrowth"] = _calc_pct_change(prev["ebitda"], curr["ebitda"])
            curr["netIncomeGrowth"] = _calc_pct_change(prev["netIncome"], curr["netIncome"])
            curr["epsGrowth"] = None
        else:
            curr["salesGrowth"] = None
            curr["ebitdaGrowth"] = None
            curr["netIncomeGrowth"] = None
            curr["epsGrowth"] = None
    return rows


def _extract_flow_values(
    items: Dict[str, float],
    financial_group: str,
) -> Tuple[Optional[float], Optional[float], Optional[float], Optional[float]]:
    """Returns `(sales, ebit, da, net_income)` for a single cumulative period."""
    if financial_group == "UFRS":
        # Banks do not report industrial sales/EBIT; keep strictly None.
        net_inc = _get_item(items, ["3Z", "3CN"])
        return None, None, None, net_inc

    sales = _get_item(items, ["3C"])
    ebit = _get_item(items, ["3DF", "3H"])
    da = _get_item(items, ["4CAB", "4B"])
    net_inc = _get_item(items, ["3Z", "3L"])
    return sales, ebit, da, net_inc


def _decumulate(
    curr_val: Optional[float],
    prev_val: Optional[float],
) -> Optional[float]:
    if curr_val is None or prev_val is None:
        return None
    return round(curr_val - prev_val, 2)


def _extract_balance_sheet(
    items: Dict[str, float],
    financial_group: str,
) -> Tuple[Optional[float], Optional[float], Optional[float]]:
    """Returns `(total_cash, total_debt, equity)` as point-in-time instants."""
    if financial_group == "UFRS":
        cash = _get_item(items, ["1A"])
        equity = _get_item(items, ["2O"])
        # Banks never genuinely have 0.0 cash or 0.0 equity; İş Yatırım uses 0 for unpopulated cells
        if cash == 0.0:
            cash = None
        if equity == 0.0:
            equity = None
        return cash, None, equity

    cash = _get_item(items, ["1AA"])
    st_debt = _get_item(items, ["2AA"])
    lt_debt = _get_item(items, ["2BA"])
    total_debt: Optional[float] = None
    if st_debt is not None or lt_debt is not None:
        total_debt = (st_debt or 0.0) + (lt_debt or 0.0)
    equity = _get_item(items, ["2O", "2N"])
    return cash, total_debt, equity


def _extract_cash_flow(
    items: Dict[str, float],
    financial_group: str,
) -> Tuple[Optional[float], Optional[float], Optional[float]]:
    """Returns `(operating_cash_flow, capex_abs, free_cash_flow)` for XI_29 only."""
    if financial_group == "UFRS":
        return None, None, None
    cfo = _get_item(items, ["4C"])
    fcf = _get_item(items, ["4CB"])
    capex_raw = _get_item(items, ["4CAA", "4B"])
    # Prefer direct capex item only when present; otherwise compute from CFO - FCF if both exist
    capex: Optional[float] = None
    if capex_raw is not None:
        capex = abs(capex_raw)
    elif cfo is not None and fcf is not None:
        capex = max(cfo - fcf, 0.0)
    return cfo, capex, fcf


def build_bist_statement_rows(
    period_data: Dict[PeriodKey, Dict[str, float]],
    financial_group: str = "XI_29",
    currency: str = "TRY",
    max_annual: int = 8,
    max_quarterly: int = 12,
) -> List[Dict[str, Any]]:
    """
    Extracts normalized multi-year annual (up to 8Y) and quarterly/interim rows
    for persistence in `public.financial_statements`.
    - `XI_29` (TMS 29): annual (`12M`) has `is_cumulative=False`; interim (`3M/6M/9M/12M`)
      preserves filed cumulative figures with `is_cumulative=True`, `derived=False`.
    - `UFRS` (banks): `revenue`/`operating_income`/`ebitda`/`operating_margin_pct`/`debt_to_equity`
      stay strictly `None`; discrete quarters are de-cumulated all-or-nothing with `is_cumulative=False`.
    - `eps` and `filed_at` are always `None`.
    """
    group = "UFRS" if str(financial_group).upper() == "UFRS" else "XI_29"
    curr_code = currency.upper()
    rows: List[Dict[str, Any]] = []

    # 1. Annual rows (period == 12)
    annual_keys = sorted(pk for pk in period_data.keys() if pk[1] == 12)[-max_annual:]
    for yr, per in annual_keys:
        items = period_data[(yr, per)]
        sales, ebit, da, net_inc = _extract_flow_values(items, group)
        ebitda = (ebit + abs(da)) if (ebit is not None and da is not None) else ebit
        if sales is None and ebitda is None and net_inc is None:
            continue
        cash, total_debt, eq = _extract_balance_sheet(items, group)
        cfo, capex, fcf = _extract_cash_flow(items, group)
        op_margin = (
            round((ebit / sales) * 100.0, 4)
            if (group == "XI_29" and ebit is not None and sales and sales > 0)
            else None
        )
        roe = round((net_inc / eq) * 100.0, 4) if (net_inc is not None and eq and eq > 0) else None
        dte = (
            round(total_debt / eq, 4)
            if (group == "XI_29" and total_debt is not None and eq and eq > 0)
            else None
        )
        rows.append({
            "period_type": "annual",
            "period_end": f"{yr}-{_PERIOD_END_DAY[per]}",
            "fiscal_period": f"FY{yr}",
            "source": "isyatirim",
            "accounting_basis": group,
            "currency": curr_code,
            "is_cumulative": False,
            "derived": False,
            "first_filed_at": None,
            "filed_at": None,
            "revenue": sales,
            "operating_income": ebit,
            "ebitda": ebitda,
            "net_income": net_inc,
            "eps": None,
            "operating_cash_flow": cfo,
            "capex": capex,
            "free_cash_flow": fcf,
            "total_cash": cash,
            "total_debt": total_debt,
            "stockholders_equity": eq,
            "shares_outstanding": None,
            "operating_margin_pct": op_margin,
            "roe_pct": roe,
            "debt_to_equity": dte,
        })

    # 2. Quarterly / interim rows
    sorted_keys = sorted(period_data.keys())
    q_rows: List[Dict[str, Any]] = []
    if group == "XI_29":
        for yr, per in sorted_keys:
            if per not in (3, 6, 9, 12):
                continue
            items = period_data[(yr, per)]
            sales, ebit, da, net_inc = _extract_flow_values(items, group)
            ebitda = (ebit + abs(da)) if (ebit is not None and da is not None) else ebit
            if sales is None and ebitda is None and net_inc is None:
                continue
            cash, total_debt, eq = _extract_balance_sheet(items, group)
            cfo, capex, fcf = _extract_cash_flow(items, group)
            op_margin = (
                round((ebit / sales) * 100.0, 4)
                if (ebit is not None and sales and sales > 0)
                else None
            )
            dte = round(total_debt / eq, 4) if (total_debt is not None and eq and eq > 0) else None
            q_rows.append({
                "period_type": "quarterly",
                "period_end": f"{yr}-{_PERIOD_END_DAY[per]}",
                "fiscal_period": f"{yr}-{per}M",
                "source": "isyatirim",
                "accounting_basis": group,
                "currency": curr_code,
                "is_cumulative": True,
                "derived": False,
                "first_filed_at": None,
                "filed_at": None,
                "revenue": sales,
                "operating_income": ebit,
                "ebitda": ebitda,
                "net_income": net_inc,
                "eps": None,
                "operating_cash_flow": cfo,
                "capex": capex,
                "free_cash_flow": fcf,
                "total_cash": cash,
                "total_debt": total_debt,
                "stockholders_equity": eq,
                "shares_outstanding": None,
                "operating_margin_pct": op_margin,
                "roe_pct": None,
                "debt_to_equity": dte,
            })
    else:
        for yr, per in sorted_keys:
            if per not in (3, 6, 9, 12):
                continue
            q_num = per // 3
            curr_items = period_data[(yr, per)]
            c_sales, c_ebit, c_da, c_ni = _extract_flow_values(curr_items, group)
            if per == 3:
                is_derived = False
                sales, ebit, da, net_inc = c_sales, c_ebit, c_da, c_ni
            else:
                prev_key = (yr, per - 3)
                if prev_key not in period_data:
                    continue
                prev_items = period_data[prev_key]
                p_sales, p_ebit, p_da, p_ni = _extract_flow_values(prev_items, group)
                is_derived = True
                sales = _decumulate(c_sales, p_sales)
                ebit = _decumulate(c_ebit, p_ebit)
                da = _decumulate(c_da, p_da)
                net_inc = _decumulate(c_ni, p_ni)
            ebitda = (ebit + abs(da)) if (ebit is not None and da is not None) else ebit
            if sales is None and ebitda is None and net_inc is None:
                continue
            cash, _total_debt, eq = _extract_balance_sheet(curr_items, group)
            q_rows.append({
                "period_type": "quarterly",
                "period_end": f"{yr}-{_PERIOD_END_DAY[per]}",
                "fiscal_period": f"{yr}-Q{q_num}",
                "source": "isyatirim",
                "accounting_basis": group,
                "currency": curr_code,
                "is_cumulative": False,
                "derived": is_derived,
                "first_filed_at": None,
                "filed_at": None,
                "revenue": None,
                "operating_income": None,
                "ebitda": None,
                "net_income": net_inc,
                "eps": None,
                "operating_cash_flow": None,
                "capex": None,
                "free_cash_flow": None,
                "total_cash": cash,
                "total_debt": None,
                "stockholders_equity": eq,
                "shares_outstanding": None,
                "operating_margin_pct": None,
                "roe_pct": None,
                "debt_to_equity": None,
            })

    rows.extend(q_rows[-max_quarterly:])
    return rows


def parse_isyatirim_mali_tablo(
    period_data: Dict[PeriodKey, Dict[str, float]],
    financial_group: str = "XI_29",
    currency: str = "TRY",
    max_annual: int = 4,
    max_quarterly: int = 8,
    symbol: str = "",
) -> Dict[str, Any]:
    """
    Pure parser converting `{(year, period): {itemCode: float}}` into MarketPulse's
    normalized financials & balance-sheet structure.
    """
    group = "UFRS" if str(financial_group).upper() == "UFRS" else "XI_29"
    sym_label = symbol or "UNKNOWN"

    # 1. Annual rows (period == 12)
    annual_keys = sorted(pk for pk in period_data.keys() if pk[1] == 12)[-max_annual:]
    annual_rows: List[Dict[str, Any]] = []
    for yr, per in annual_keys:
        items = period_data[(yr, per)]
        sales, ebit, da, net_inc = _extract_flow_values(items, group)
        ebitda = (ebit + abs(da)) if (ebit is not None and da is not None) else ebit
        if sales is None and ebitda is None and net_inc is None:
            continue
        if group == "XI_29":
            missing = []
            if sales is None:
                missing.append("sales")
            if net_inc is None:
                missing.append("netIncome")
            if missing:
                logger.warning(
                    "İş Yatırım partial schema drift for %s (%s %s): missing %s",
                    sym_label,
                    group,
                    str(yr),
                    ", ".join(missing),
                )
        annual_rows.append({
            "period": str(yr),
            "periodDisplay": str(yr),
            "date": f"{yr}-{_PERIOD_END_DAY[per]}",
            "sales": sales,
            "ebitda": ebitda,
            "ebit": ebit,
            "netIncome": net_inc,
            "eps": None,  # 3ZD is kuruş/split-inconsistent -> strictly None
            "derived": False,
            "cumulative": False,
        })
    annual_rows = _attach_growth(annual_rows)

    # 2. Quarterly / interim rows
    # - XI_29 (TMS 29 inflation accounting): return filed cumulative periods directly;
    #   do NOT subtract across different purchasing-power dates. Growth left strictly None.
    # - UFRS (banks, TMS 29 exempt under BDDK): de-cumulate discrete quarters all-or-nothing.
    sorted_keys = sorted(period_data.keys())
    quarterly_rows: List[Dict[str, Any]] = []
    if group == "XI_29":
        for yr, per in sorted_keys:
            if per not in (3, 6, 9, 12):
                continue
            curr_items = period_data[(yr, per)]
            sales, ebit, da, net_inc = _extract_flow_values(curr_items, group)
            ebitda = (ebit + abs(da)) if (ebit is not None and da is not None) else ebit
            if sales is None and ebitda is None and net_inc is None:
                continue
            period_label = f"{str(yr)[-2:]}-{per}M"
            missing = []
            if sales is None:
                missing.append("sales")
            if net_inc is None:
                missing.append("netIncome")
            if missing:
                logger.warning(
                    "İş Yatırım partial schema drift for %s (%s %s): missing %s",
                    sym_label,
                    group,
                    period_label,
                    ", ".join(missing),
                )
            quarterly_rows.append({
                "period": period_label,
                "periodDisplay": f"{yr} {per}M",
                "date": f"{yr}-{_PERIOD_END_DAY[per]}",
                "sales": sales,
                "ebitda": ebitda,
                "ebit": ebit,
                "netIncome": net_inc,
                "eps": None,
                "derived": False,
                "cumulative": True,
                "salesGrowth": None,
                "ebitdaGrowth": None,
                "netIncomeGrowth": None,
                "epsGrowth": None,
            })
        quarterly_rows = quarterly_rows[-max_quarterly:]
    else:
        for yr, per in sorted_keys:
            if per not in (3, 6, 9, 12):
                continue
            q_num = per // 3
            curr_items = period_data[(yr, per)]
            c_sales, c_ebit, c_da, c_ni = _extract_flow_values(curr_items, group)

            if per == 3:
                is_derived = False
                sales, ebit, da, net_inc = c_sales, c_ebit, c_da, c_ni
            else:
                prev_key = (yr, per - 3)
                if prev_key not in period_data:
                    # All-or-nothing: omit derived quarter if prior cumulative period is missing
                    continue
                prev_items = period_data[prev_key]
                p_sales, p_ebit, p_da, p_ni = _extract_flow_values(prev_items, group)
                is_derived = True
                sales = _decumulate(c_sales, p_sales)
                ebit = _decumulate(c_ebit, p_ebit)
                da = _decumulate(c_da, p_da)
                net_inc = _decumulate(c_ni, p_ni)

            ebitda = (ebit + abs(da)) if (ebit is not None and da is not None) else ebit
            if sales is None and ebitda is None and net_inc is None:
                continue

            quarterly_rows.append({
                "period": f"{str(yr)[-2:]}-Q{q_num}",
                "periodDisplay": f"{yr} Q{q_num}",
                "date": f"{yr}-{_PERIOD_END_DAY[per]}",
                "sales": sales,
                "ebitda": ebitda,
                "ebit": ebit,
                "netIncome": net_inc,
                "eps": None,  # Never derive/leak kuruş-scaled EPS
                "derived": is_derived,
                "cumulative": False,
            })
        quarterly_rows = _attach_growth(quarterly_rows[-max_quarterly:])

    # 3. Point-in-time balance sheet from latest populated period
    total_cash: Optional[float] = None
    total_debt: Optional[float] = None
    equity: Optional[float] = None
    for pk in reversed(sorted_keys):
        c, d, eq = _extract_balance_sheet(period_data[pk], group)
        if total_cash is None and c is not None:
            total_cash = c
        if total_debt is None and d is not None:
            total_debt = d
        if equity is None and eq is not None:
            equity = eq
        if total_cash is not None and equity is not None and (group == "UFRS" or total_debt is not None):
            break

    # 4. Cash flows from latest annual (12M) period (XI_29 only)
    latest_cfo: Optional[float] = None
    free_cashflow: Optional[float] = None
    if group == "XI_29":
        for pk in reversed(annual_keys):
            items = period_data[pk]
            if latest_cfo is None:
                latest_cfo = _get_item(items, ["4C"])
            if free_cashflow is None:
                free_cashflow = _get_item(items, ["4CB"])
            if latest_cfo is not None and free_cashflow is not None:
                break

    # 5. Derived annual ratios (latest annual flow + latest balance sheet)
    latest_ann = annual_rows[-1] if annual_rows else None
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
        "source": "isyatirim",
        "financialGroup": group,
        "currency": currency,
        "annualFinancials": annual_rows,
        "quarterlyFinancials": quarterly_rows,
        "latestCfo": latest_cfo,
        "freeCashflow": free_cashflow,
        "totalCash": total_cash,
        "totalDebt": total_debt,
        "stockholdersEquity": equity,
        "operatingMarginPct": operating_margin_pct,
        "roePct": roe_pct,
        "debtToEquityRatio": debt_to_equity_ratio,
        "revenueGrowthPct": revenue_growth_pct,
        "earningsGrowthPct": earnings_growth_pct,
        "statementRows": build_bist_statement_rows(
            period_data,
            financial_group=group,
            currency=currency,
        ),
    }


def _candidate_quarter_periods(now: datetime) -> List[PeriodKey]:
    """
    Generates the last 10 calendar quarters (descending) ending at or before the current
    quarter, ensuring enough prior cumulative periods exist to de-cumulate up to 8 quarters.
    """
    yr = now.year
    q_end_month = ((now.month - 1) // 3 + 1) * 3
    out: List[PeriodKey] = []
    for _ in range(10):
        out.append((yr, q_end_month))
        q_end_month -= 3
        if q_end_month <= 0:
            q_end_month = 12
            yr -= 1
    return out


def _fetch_group_periods(
    company_code: str,
    exchange: str,
    financial_group: str,
    now: datetime,
) -> Dict[PeriodKey, Dict[str, float]]:
    merged: Dict[PeriodKey, Dict[str, float]] = {}

    # 1. Annual batches (up to 8 years in 2 throttled calls of 4 periods each)
    ann_start_year = now.year
    ann_periods_recent: List[PeriodKey] = [(ann_start_year - i, 12) for i in range(4)]
    ann_data = _fetch_batch(company_code, exchange, financial_group, ann_periods_recent)
    if ann_data:
        ann_periods_older: List[PeriodKey] = [(ann_start_year - i, 12) for i in range(4, 8)]
        older_data = _fetch_batch(company_code, exchange, financial_group, ann_periods_older)
        merged.update(older_data)
    else:
        # Fallback if current year has no 12M filing yet and recent batch came back empty
        older_yr = ann_start_year - 4
        older_data = _fetch_batch(company_code, exchange, financial_group, [(older_yr, 12)])
        merged.update(older_data)
    merged.update(ann_data)

    if not _has_meaningful_data(merged, financial_group):
        if merged:
            sample_codes = sorted(next(iter(merged.values())).keys())[:8]
            logger.warning(
                "İş Yatırım schema drift suspected for %s (%s): received %d period(s) with no recognized item codes (sample=%s)",
                company_code,
                financial_group,
                len(merged),
                sample_codes,
            )
        return {}

    # 2. Recent quarterly batches (4 periods per call; up to 3 calls = 12 quarters coverage)
    q_candidates = _candidate_quarter_periods(now)
    for start in range(0, min(len(q_candidates), 12), 4):
        batch = q_candidates[start : start + 4]
        batch_data = _fetch_batch(company_code, exchange, financial_group, batch)
        for pk, col in batch_data.items():
            merged[pk] = col

    return merged


def fetch_bist_financials(
    symbol: str,
    exchange: str = "TRY",
    force_refresh: bool = False,
) -> Optional[Dict[str, Any]]:
    """
    Fetches and parses official İş Yatırım MaliTablo financials for a BIST ticker.
    Tries `XI_29` (industrial/commercial IFRS) first, then `UFRS` (banks/financials).
    """
    clean_sym = (symbol or "").strip().upper()
    if not clean_sym:
        return None
    company_code = _clean_bist_code(clean_sym)
    if not company_code:
        return None

    cache_key = (company_code, exchange.upper())
    now_ts = time.time()
    if not force_refresh and cache_key in _BIST_CACHE:
        cached_at, cached_val = _BIST_CACHE[cache_key]
        if (now_ts - cached_at) < _BIST_CACHE_TTL_SEC:
            return cached_val

    now_dt = datetime.now(timezone.utc)
    for group in ("XI_29", "UFRS"):
        try:
            period_data = _fetch_group_periods(company_code, exchange.upper(), group, now_dt)
            if not period_data or not _has_meaningful_data(period_data, group):
                continue
            parsed = parse_isyatirim_mali_tablo(
                period_data,
                financial_group=group,
                currency=exchange.upper(),
                symbol=company_code,
            )
            if not parsed["annualFinancials"] and not parsed["quarterlyFinancials"]:
                continue

            if len(_BIST_CACHE) >= _BIST_CACHE_MAX_ITEMS:
                _BIST_CACHE.clear()
            _BIST_CACHE[cache_key] = (now_ts, parsed)
            return parsed
        except Exception as exc:
            logger.warning("İş Yatırım %s fetch failed for %s: %s", group, company_code, exc)
            continue

    return None
