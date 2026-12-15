import pandas as pd

from sync_to_supabase import select_price_rows_for_sync


def _make_bars(symbol: str, n: int) -> pd.DataFrame:
    dates = pd.date_range("2026-01-01", periods=n, freq="B")
    return pd.DataFrame(
        {
            "Symbol": symbol,
            "Date": dates,
            "Open": 10.0,
            "High": 11.0,
            "Low": 9.5,
            "Close": 10.5,
            "Volume": 100000,
        }
    )


def test_underfilled_asset_gets_full_history_and_existing_gets_tail_30():
    df = pd.concat([_make_bars("AAPL", 250), _make_bars("AGNC", 250)], ignore_index=True)
    symbol_to_id = {"AAPL": "id-aapl", "AGNC": "id-agnc"}
    existing_counts = {"id-aapl": 250, "id-agnc": 1}

    selected, backfilled = select_price_rows_for_sync(df, symbol_to_id, existing_counts)

    assert backfilled == ["AGNC"]
    assert len(selected[selected["Symbol"] == "AAPL"]) == 30
    assert len(selected[selected["Symbol"] == "AGNC"]) == 250


def test_brand_new_asset_with_zero_bars_gets_full_history():
    df = pd.concat([_make_bars("MSFT", 250), _make_bars("NEWCO", 240)], ignore_index=True)
    symbol_to_id = {"MSFT": "id-msft", "NEWCO": "id-newco"}
    existing_counts = {"id-msft": 250}  # NEWCO absent -> 0 bars

    selected, backfilled = select_price_rows_for_sync(df, symbol_to_id, existing_counts)

    assert backfilled == ["NEWCO"]
    assert len(selected[selected["Symbol"] == "MSFT"]) == 30
    assert len(selected[selected["Symbol"] == "NEWCO"]) == 240


def test_rpc_unavailable_falls_back_to_tail_30():
    df = pd.concat([_make_bars("AAPL", 250), _make_bars("AGNC", 250)], ignore_index=True)
    symbol_to_id = {"AAPL": "id-aapl", "AGNC": "id-agnc"}

    selected, backfilled = select_price_rows_for_sync(df, symbol_to_id, existing_bar_counts=None)

    assert backfilled == []
    assert len(selected[selected["Symbol"] == "AAPL"]) == 30
    assert len(selected[selected["Symbol"] == "AGNC"]) == 30
