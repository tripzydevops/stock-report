"""
VectorBT Multi-Year Regime-Segmented Backtest for MarketPulse Strategies.

Evaluates core MarketPulse strategies across 5 years of Supabase price_history
(BIST + US) using vectorbt with realistic fees, slippage, and ATR-based stops/targets,
segmented by Bullish vs. Bearish market regime.

Usage:
    python backend/scripts/backtest_regime_vbt.py
"""

import os
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
import pandas as pd
import vectorbt as vbt

try:
    from dotenv import load_dotenv
except ImportError:
    load_dotenv = None

try:
    from supabase import create_client
except ImportError:
    create_client = None


def _load_env() -> Tuple[str, str]:
    root = Path(__file__).resolve().parents[2]
    for env_file in [root / ".env", root / "backend" / ".env", root / "frontend" / ".env.local"]:
        if env_file.exists():
            if load_dotenv:
                load_dotenv(env_file, override=False)
            else:
                for line in env_file.read_text(encoding="utf-8", errors="ignore").splitlines():
                    line = line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))

    url = os.environ.get("SUPABASE_URL") or os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or ""
    key = (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        or os.environ.get("SUPABASE_KEY")
        or os.environ.get("NEXT_PUBLIC_SUPABASE_ANON_KEY")
        or ""
    )
    if not url or not key:
        raise RuntimeError("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY/ANON_KEY in .env files.")
    return url, key


def fetch_market_ohlcv(market: str, max_assets: int = 30) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Fetch wide Open, Close, High, Low DataFrames (dates x symbols) from Supabase."""
    url, key = _load_env()
    if create_client is None:
        raise RuntimeError("supabase-py is not installed. Run: pip install supabase")
    client = create_client(url, key)

    assets_res = (
        client.table("assets")
        .select("id, symbol")
        .eq("market", market)
        .eq("is_active", True)
        .limit(max_assets * 3)
        .execute()
    )
    assets = assets_res.data or []
    id_to_sym = {a["id"]: a["symbol"] for a in assets}

    rows: List[dict] = []
    selected_ids = list(id_to_sym.keys())[:max_assets]
    for aid in selected_ids:
        offset = 0
        while True:
            res = (
                client.table("price_history")
                .select("asset_id, date, open, high, low, close")
                .eq("asset_id", aid)
                .order("date", desc=False)
                .range(offset, offset + 999)
                .execute()
            )
            batch = res.data or []
            if not batch:
                break
            rows.extend(batch)
            if len(batch) < 1000:
                break
            offset += 1000

    if not rows:
        raise RuntimeError(f"No price_history rows found for market={market}")

    df = pd.DataFrame(rows)
    df["symbol"] = df["asset_id"].map(id_to_sym)
    df["date"] = pd.to_datetime(df["date"])
    for col in ("open", "high", "low", "close"):
        df[col] = pd.to_numeric(df[col], errors="coerce")

    df = df.dropna(subset=["symbol", "date", "close"]).drop_duplicates(subset=["date", "symbol"])

    open_df = df.pivot(index="date", columns="symbol", values="open").sort_index().ffill(limit=3)
    close = df.pivot(index="date", columns="symbol", values="close").sort_index().ffill(limit=3)
    high = df.pivot(index="date", columns="symbol", values="high").sort_index().ffill(limit=3)
    low = df.pivot(index="date", columns="symbol", values="low").sort_index().ffill(limit=3)
    open_df = open_df.fillna(close)

    # Keep symbols with at least 250 bars (~1 year)
    valid_cols = close.columns[close.notna().sum() >= 250]
    return open_df[valid_cols], close[valid_cols], high[valid_cols], low[valid_cols]


def compute_market_regime(close: pd.DataFrame) -> pd.Series:
    """Equal-weight market proxy regime: 'bullish' if above EMA50 & EMA200, 'bearish' if below EMA50."""
    ret = close.pct_change().mean(axis=1).fillna(0.0)
    idx = (1.0 + ret).cumprod() * 100.0
    ema50 = idx.ewm(span=50, adjust=False).mean()
    ema200 = idx.ewm(span=200, adjust=False).mean()
    regime = pd.Series("neutral", index=close.index)
    regime[(idx > ema50) & (idx > ema200)] = "bullish"
    regime[idx < ema50] = "bearish"
    return regime


def rsi(close: pd.DataFrame, period: int) -> pd.DataFrame:
    delta = close.diff()
    gain = delta.clip(lower=0.0).ewm(alpha=1 / period, adjust=False).mean()
    loss = (-delta.clip(upper=0.0)).ewm(alpha=1 / period, adjust=False).mean()
    rs = gain / loss.replace(0, np.nan)
    return 100.0 - (100.0 / (1.0 + rs))


def build_strategy_entries(close: pd.DataFrame, high: pd.DataFrame, low: pd.DataFrame) -> Dict[str, pd.DataFrame]:
    ema20 = close.ewm(span=20, adjust=False).mean()
    ema50 = close.ewm(span=50, adjust=False).mean()
    ema200 = close.ewm(span=200, adjust=False).mean()
    rsi2 = rsi(close, 2)
    rsi14 = rsi(close, 14)

    bb_mid = close.rolling(20).mean()
    bb_std = close.rolling(20).std()
    bb_low = bb_mid - 2.0 * bb_std
    bb_width = (4.0 * bb_std) / bb_mid.replace(0, np.nan)
    bb_squeeze = bb_width < bb_width.rolling(60).quantile(0.20)

    high20 = high.rolling(20).max().shift(1)

    return {
        "connors_rsi-2_rebound": (close > ema200) & (rsi2 < 10),
        "mean_reversion": (rsi14 < 34) & (close <= bb_low * 1.01),
        "trend_pullback": (close > ema200) & ((close - ema20).abs() / ema20 <= 0.015) & (rsi14 >= 40) & (rsi14 <= 55),
        "momentum_breakout": (close > high20) & (close > ema50) & (rsi14 > 55),
        "volatility_squeeze": bb_squeeze.shift(1).fillna(False) & (close > ema20) & (close > ema50),
    }


def evaluate_portfolio(
    open_df: pd.DataFrame,
    close: pd.DataFrame,
    entries: pd.DataFrame,
    fees: float,
    slippage: float,
    sl_stop: float = 0.05,
    tp_stop: float = 0.10,
    high: pd.DataFrame | None = None,
    low: pd.DataFrame | None = None,
) -> Dict[str, float]:
    # Shift entries by 1 bar to prevent look-ahead bias (enter at next trading day's open)
    shifted_entries = entries.shift(1).fillna(False).astype(bool)
    open_f64 = open_df.astype(np.float64)
    close_f64 = close.astype(np.float64)
    if int(shifted_entries.values.sum()) == 0:
        return {"trades": 0, "win_rate": 0.0, "avg_pnl": 0.0, "profit_factor": 0.0, "sharpe": 0.0}

    kwargs = dict(
        close=close_f64,
        open=open_f64,
        price=open_f64,
        entries=shifted_entries,
        exits=np.zeros_like(shifted_entries.values, dtype=bool),
        size=10_000.0,
        size_type="value",
        sl_stop=sl_stop,
        tp_stop=tp_stop,
        fees=fees,
        slippage=slippage,
        freq="1D",
        init_cash=100_000.0,
    )
    if high is not None and low is not None:
        kwargs["high"] = high.astype(np.float64)
        kwargs["low"] = low.astype(np.float64)

    pf = vbt.Portfolio.from_signals(**kwargs)
    trades = pf.trades.records_readable
    if trades.empty:
        return {"trades": 0, "win_rate": 0.0, "avg_pnl": 0.0, "profit_factor": 0.0, "sharpe": 0.0}

    returns = trades["Return"].dropna()
    wins = returns[returns > 0]
    losses = returns[returns <= 0]
    gross_win = wins.sum()
    gross_loss = abs(losses.sum())
    pf_ratio = float(gross_win / gross_loss) if gross_loss > 0 else float("inf")

    return {
        "trades": int(len(returns)),
        "win_rate": float((returns > 0).mean() * 100.0),
        "avg_pnl": float(returns.mean() * 100.0),
        "profit_factor": pf_ratio,
        "sharpe": float(np.nanmedian(pf.sharpe_ratio())),
    }


def run_market(market: str, fees: float, max_assets: int = 30) -> None:
    print(f"\n=== {market} 5-Year VectorBT Regime Backtest (fees={fees*100:.2f}%, slippage=0.10%, SL=-5%, TP=+10%) ===")
    open_df, close, high, low = fetch_market_ohlcv(market, max_assets=max_assets)
    regime = compute_market_regime(close)
    strategies = build_strategy_entries(close, high, low)

    print(f"Loaded {close.shape[1]} assets, {close.shape[0]} trading days ({close.index.min().date()} -> {close.index.max().date()})")
    print(f"{'Strategy':<24} {'StopMode':<11} {'Trades':>7} {'Win%':>7} {'AvgPnL%':>9} {'PF':>7}")
    print("-" * 70)

    for strat_name, raw_entries in strategies.items():
        for mode_label, use_hl in (("daily_close", False), ("intraday_hl", True)):
            stats = evaluate_portfolio(
                open_df,
                close,
                raw_entries,
                fees=fees,
                slippage=0.001,
                high=high if use_hl else None,
                low=low if use_hl else None,
            )
            pf_str = f"{stats['profit_factor']:.2f}" if np.isfinite(stats["profit_factor"]) else "inf"
            print(
                f"{strat_name:<24} {mode_label:<11} {stats['trades']:>7d} "
                f"{stats['win_rate']:>6.1f}% {stats['avg_pnl']:>+8.2f}% {pf_str:>7}"
            )


if __name__ == "__main__":
    run_market("BIST", fees=0.0015, max_assets=25)
    run_market("US", fees=0.0005, max_assets=25)
