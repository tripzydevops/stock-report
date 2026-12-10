"""
Screener Pillar & Composite Scoring Engine for MarketPulse.

Implements the transparent 0-10 equity scoring model:
    Composite = 0.40 * Growth + 0.35 * Strength + 0.25 * Value

- Stocks only: ETFs and TEFAS funds return None for all scores and value_band.
- Market-aware thresholds: BIST uses wider nominal TRY growth & lower P/E bounds.
- Missing pillars: proportionally re-weights remaining 2 pillars; returns None if < 2.
- Negative P/E: treated as None (never scored as undervalued).
"""

from typing import Any, Dict, Optional

WEIGHT_GROWTH = 0.40
WEIGHT_STRENGTH = 0.35
WEIGHT_VALUE = 0.25


def _clamp_score(val: Optional[float], low: float, high: float, invert: bool = False) -> Optional[float]:
    if val is None or high == low:
        return None
    ratio = (val - low) / (high - low)
    if invert:
        ratio = 1.0 - ratio
    clamped = max(0.0, min(1.0, ratio))
    return round(clamped * 10.0, 2)


def _mean_non_null(*vals: Optional[float]) -> Optional[float]:
    valid = [v for v in vals if v is not None]
    if not valid:
        return None
    return round(sum(valid) / len(valid), 2)


def compute_screener_scores(
    *,
    asset_class: str,
    market: str,
    rev_growth_pct: Optional[float] = None,
    eps_growth_pct: Optional[float] = None,
    operating_margin_pct: Optional[float] = None,
    roe_pct: Optional[float] = None,
    debt_to_equity_ratio: Optional[float] = None,
    pe_ratio: Optional[float] = None,
    analyst_upside_pct: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Compute Growth, Strength, Value, Composite Score (0-10), and Value Band.
    """
    if (asset_class or "").lower() != "stock":
        return {
            "growth_score": None,
            "strength_score": None,
            "value_score": None,
            "composite_score": None,
            "value_band": None,
            "growth_saturated": False,
        }

    is_bist = (market or "").upper() == "BIST"

    # Market-aware bounds (BIST accounts for nominal TRY inflation & lower P/E multiples)
    growth_low, growth_high = (0.0, 120.0) if is_bist else (-20.0, 50.0)
    pe_low, pe_high = (3.0, 25.0) if is_bist else (5.0, 50.0)

    # 1. Growth Pillar
    rev_s = _clamp_score(rev_growth_pct, growth_low, growth_high)
    eps_s = _clamp_score(eps_growth_pct, growth_low, growth_high)
    growth_score = _mean_non_null(rev_s, eps_s)
    growth_saturated = bool(
        (rev_growth_pct is not None and rev_growth_pct > growth_high)
        or (eps_growth_pct is not None and eps_growth_pct > growth_high)
    )

    # 2. Strength Pillar
    margin_s = _clamp_score(operating_margin_pct, 0.0, 40.0)
    roe_s = _clamp_score(roe_pct, 0.0, 30.0)
    de_s = (
        _clamp_score(debt_to_equity_ratio, 0.0, 2.0, invert=True)
        if debt_to_equity_ratio is not None and debt_to_equity_ratio >= 0
        else None
    )
    strength_score = _mean_non_null(margin_s, roe_s, de_s)

    # 3. Value Pillar (negative or zero P/E treated as None)
    valid_pe = pe_ratio if (pe_ratio is not None and pe_ratio > 0) else None
    pe_s = _clamp_score(valid_pe, pe_low, pe_high, invert=True)
    upside_s = _clamp_score(analyst_upside_pct, -15.0, 35.0)
    value_score = _mean_non_null(pe_s, upside_s)

    # Value Band (strictly from Value pillar; None if Value is None)
    if value_score is None:
        value_band = None
    elif value_score >= 7.0:
        value_band = "Undervalued"
    elif value_score >= 4.0:
        value_band = "Fair"
    else:
        value_band = "Pricey"

    # 4. Composite Score (proportional re-weighting when 1 pillar is missing; None if < 2)
    pillars = [
        (growth_score, WEIGHT_GROWTH),
        (strength_score, WEIGHT_STRENGTH),
        (value_score, WEIGHT_VALUE),
    ]
    present = [(score, w) for score, w in pillars if score is not None]
    if len(present) < 2:
        composite_score = None
    else:
        total_w = sum(w for _, w in present)
        composite_score = round(sum(score * (w / total_w) for score, w in present), 1)

    return {
        "growth_score": growth_score,
        "strength_score": strength_score,
        "value_score": value_score,
        "composite_score": composite_score,
        "value_band": value_band,
        "growth_saturated": growth_saturated,
    }
