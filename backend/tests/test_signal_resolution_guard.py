import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sync_to_supabase import evaluate_signal_resolution


ETILR_SIGNAL = {
    "id": "72f2d453-b7bc-45ee-98a0-b3436fbf19c8",
    "strategy": "trend_pullback",
    "signal_date": "2026-12-08",
    "entry_price": 5.62,
    "stop_loss": 5.21,
    "target_1": 6.13,
}


def test_stale_pre_signal_bar_never_stops_out_signal():
    # Dec 7 bar (5.11 < 5.21 stop) must NEVER stop out a Dec 8 signal
    stale_bar = {"date": "2026-12-07", "open": 5.09, "high": 5.29, "low": 5.06, "close": 5.11}
    assert evaluate_signal_resolution(ETILR_SIGNAL, stale_bar) is None


def test_missing_quote_date_never_falls_back_to_today():
    missing_date_bar = {"date": None, "high": 5.20, "low": 5.00, "close": 5.11}
    assert evaluate_signal_resolution(ETILR_SIGNAL, missing_date_bar) is None


def test_same_day_bar_does_not_resolve_signal():
    same_day_bar = {"date": "2026-12-08", "high": 5.62, "low": 5.12, "close": 5.10}
    assert evaluate_signal_resolution(ETILR_SIGNAL, same_day_bar) is None


def test_valid_post_signal_bar_stays_open_above_stop():
    dec9_bar = {"date": "2026-12-09", "open": 5.86, "high": 6.05, "low": 5.70, "close": 5.95}
    assert evaluate_signal_resolution(ETILR_SIGNAL, dec9_bar) is None


def test_valid_post_signal_target_stamps_bar_date_as_closed_at():
    dec10_bar = {"date": "2026-12-10", "open": 5.95, "high": 6.54, "low": 5.67, "close": 6.54}
    res = evaluate_signal_resolution(ETILR_SIGNAL, dec10_bar)
    assert res is not None
    assert res["status"] == "target_hit"
    assert res["closed_at"] == "2026-12-10T18:00:00Z"
    assert res["closed_date"] == "2026-12-10"
