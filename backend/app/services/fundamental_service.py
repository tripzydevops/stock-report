"""
Fundamental Service for Koyfin-Style Stock Intelligence.
Fetches, normalizes, calculates CAGRs, and caches comprehensive corporate fundamentals,
capital structure, valuation multiples, and analyst consensus targets in Supabase.
"""

import logging
import math
from datetime import datetime, timezone
from typing import Dict, Any, Optional
import yfinance as yf
from app.services.sec_edgar_service import fetch_sec_edgar_financials
from app.services.bist_financials_service import fetch_bist_financials
from app.core.database import get_supabase_client

logger = logging.getLogger(__name__)


def _safe_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
        return None if math.isnan(f) or math.isinf(f) else f
    except (ValueError, TypeError):
        return None


def normalize_debt_to_equity(raw_val: Any) -> Optional[float]:
    """Normalize yfinance debtToEquity (percentage-style, e.g. 35.0) into a ratio (0.35)."""
    val = _safe_float(raw_val)
    if val is None or val < 0:
        return None
    return round(val / 100.0, 4)


def normalize_fraction_to_pct(raw_val: Any) -> Optional[float]:
    """Convert a yfinance decimal fraction (e.g. 0.446) into a percentage (44.6)."""
    val = _safe_float(raw_val)
    if val is None:
        return None
    return round(val * 100.0, 2)


def normalize_expense_ratio(info: Dict[str, Any]) -> Optional[float]:
    """
    Return ETF expense ratio as a percentage (e.g. 0.20 for 0.20%, 0.03 for 0.03%).
    Handles yfinance's netExpenseRatio (already in %) and annualReportExpenseRatio (fraction).
    """
    net = _safe_float(info.get('netExpenseRatio'))
    if net is not None and net >= 0:
        return round(net * 100.0, 4) if net < 0.01 else round(net, 4)

    annual = _safe_float(info.get('annualReportExpenseRatio'))
    if annual is not None and annual >= 0:
        return round(annual * 100.0, 4) if annual < 0.05 else round(annual, 4)

    return None


def normalize_dividend_yield(info: Dict[str, Any]) -> Optional[float]:
    """
    Return dividend/distribution yield as a percentage (e.g. 0.72 for 0.72%, 3.48 for 3.48%).
    Prefers positive trailingAnnualDividendYield (decimal fraction in yfinance),
    falling back to positive dividendYield or ETF `yield` (Yahoo often returns 0.0 for
    trailingAnnualDividendYield on covered-call/income ETFs like JEPI, JEPQ, SCHD).
    Guards against Yahoo ADR currency mismatches (e.g. JPY/DKK dividend divided by USD
    price producing bogus >25% yields on HMC, TM, VALE, NVO, JD).
    """
    quote_cur = str(info.get('currency') or '').strip().upper()
    fin_cur = str(info.get('financialCurrency') or '').strip().upper()
    is_fx_adr = bool(quote_cur == 'USD' and fin_cur and fin_cur != 'USD')

    def _clean(pct: float) -> Optional[float]:
        if is_fx_adr and pct > 25.0:
            return None
        return round(pct, 2)

    trailing = _safe_float(info.get('trailingAnnualDividendYield'))
    if trailing is not None and trailing > 0:
        cleaned = _clean(trailing * 100.0)
        if cleaned is not None:
            return cleaned

    raw_yield = _safe_float(info.get('dividendYield'))
    if raw_yield is not None and raw_yield > 0:
        cleaned = _clean(raw_yield)
        if cleaned is not None:
            return cleaned

    etf_yield = _safe_float(info.get('yield'))
    if etf_yield is not None and etf_yield > 0:
        cleaned = _clean(etf_yield * 100.0 if etf_yield < 0.25 else etf_yield)
        if cleaned is not None:
            return cleaned

    if trailing == 0 or raw_yield == 0 or etf_yield == 0:
        return 0.0

    return None


def normalize_peg_ratio(info: Dict[str, Any]) -> Optional[float]:
    """Return strictly positive PEG ratio, or None when Yahoo returns 0 / negative / missing."""
    for key in ('trailingPegRatio', 'pegRatio'):
        val = _safe_float(info.get(key))
        if val is not None and val > 0:
            return round(val, 2)
    return None


def normalize_fx_sensitive_ratio(raw_val: Any, info: Dict[str, Any]) -> Optional[float]:
    """
    Guard TRY-quoted BIST ratios where Yahoo Finance divides TRY share price by
    USD/EUR book or sales per share without FX conversion (e.g. THYAO P/B 18.6x,
    ENKAI P/B 51.9x). Scoped strictly to TRY quotes so US ADRs (e.g. TSM, ASML)
    retain their Yahoo-provided ratios.
    """
    val = _safe_float(raw_val)
    if val is None or val <= 0:
        return None
    quote_cur = str(info.get('currency') or '').strip().upper()
    fin_cur = str(info.get('financialCurrency') or '').strip().upper()
    if quote_cur == 'TRY' and fin_cur and fin_cur != 'TRY':
        return None
    return round(val, 4)


def _calc_cagr(start_val: Optional[float], end_val: Optional[float], years: float = 4.0) -> Optional[float]:
    if start_val and end_val and start_val > 0 and end_val > 0 and years > 0:
        try:
            return round(((end_val / start_val) ** (1.0 / years) - 1.0) * 100.0, 2)
        except Exception:
            return None
    return None


def _calc_pct_change(prev: Optional[float], curr: Optional[float]) -> Optional[float]:
    if prev is not None and curr is not None and prev != 0:
        try:
            return round(((curr - prev) / abs(prev)) * 100.0, 2)
        except Exception:
            return None
    return None


def _extract_multi_period_financials(df: Any, is_quarterly: bool = False) -> list:
    if df is None or getattr(df, 'empty', True):
        return []

    # Sort columns chronologically (oldest to newest)
    sorted_cols = sorted(list(df.columns))
    results = []

    for col in sorted_cols:
        try:
            if hasattr(col, 'strftime'):
                date_str = col.strftime('%Y-%m-%d')
                year_str = col.strftime('%Y')
                quarter_num = (col.month - 1) // 3 + 1
                period_label = f"{year_str[-2:]}-Q{quarter_num}" if is_quarterly else year_str
                period_display = f"{year_str} Q{quarter_num}" if is_quarterly else year_str
            else:
                date_str = str(col)
                period_label = str(col)[:10]
                period_display = period_label
        except Exception:
            date_str = str(col)
            period_label = str(col)
            period_display = str(col)

        def _get_val(keys):
            for k in keys:
                if k in df.index:
                    v = _safe_float(df.loc[k, col])
                    if v is not None:
                        return v
            return None

        rev = _get_val(['Total Revenue', 'Operating Revenue'])
        ebitda = _get_val(['EBITDA', 'Normalized EBITDA', 'Operating Income', 'EBIT', 'Pretax Income'])
        ebit = _get_val(['EBIT', 'Operating Income'])
        ni = _get_val(['Net Income', 'Net Income Common Stockholders', 'Net Income From Continuing Operation Net Minority Interest'])
        eps = _get_val(['Diluted EPS', 'Basic EPS'])

        if rev is None and ebitda is None and ni is None and eps is None:
            continue

        results.append({
            'period': period_label,
            'periodDisplay': period_display,
            'date': date_str,
            'sales': rev,
            'ebitda': ebitda,
            'ebit': ebit,
            'netIncome': ni,
            'eps': eps,
        })

    for i in range(len(results)):
        if i > 0:
            prev = results[i - 1]
            curr = results[i]
            curr['salesGrowth'] = _calc_pct_change(prev['sales'], curr['sales'])
            curr['ebitdaGrowth'] = _calc_pct_change(prev['ebitda'], curr['ebitda'])
            curr['netIncomeGrowth'] = _calc_pct_change(prev['netIncome'], curr['netIncome'])
            curr['epsGrowth'] = _calc_pct_change(prev['eps'], curr['eps'])
        else:
            curr = results[i]
            curr['salesGrowth'] = None
            curr['ebitdaGrowth'] = None
            curr['netIncomeGrowth'] = None
            curr['epsGrowth'] = None

    return results


def extract_year_founded(summary: str) -> Optional[int]:
    import re
    if not summary:
        return None
    match = re.search(r'\b(founded|incorporated|established)\s+in\s+(\d{4})\b', summary, re.IGNORECASE)
    if match:
        try:
            return int(match.group(2))
        except Exception:
            pass
    # Fallback search for any 4 digit year between 1800 and 2025
    m2 = re.search(r'\bin\s+(18\d\d|19\d\d|20[0-2]\d)\b', summary)
    if m2:
        try:
            return int(m2.group(1))
        except Exception:
            pass
    return None


def fetch_stock_fundamentals(symbol: str) -> Optional[Dict[str, Any]]:
    """
    Fetches and constructs Koyfin-style comprehensive company fundamentals.
    Handles both BIST (.IS) and US equities seamlessly.
    """
    clean_sym = symbol.replace('.IS', '').strip().upper()
    is_bist = symbol.strip().upper().endswith('.IS') or len(clean_sym) == 5 or clean_sym in {
        'TURSG', 'ISMEN', 'AKBNK', 'THYAO', 'FROTO', 'BIMAS', 'ASELS', 'TUPRS',
        'KCHOL', 'EREGL', 'SISE', 'YKBNK', 'SAHOL', 'ENKAI', 'HALKB', 'VAKBN',
        'KRDMD', 'PETKM', 'TCELL', 'AEFES', 'AGHOL', 'CCOLA', 'BRSAN'
    }
    yf_symbol = f"{clean_sym}.IS" if is_bist else clean_sym

    try:
        ticker = yf.Ticker(yf_symbol)
        info = ticker.info or {}
    except Exception as e:
        logger.warning(f"Failed to fetch info for {yf_symbol}: {e}")
        return None

    if not info or ('shortName' not in info and 'longName' not in info and 'marketCap' not in info):
        # Try without .IS or with .IS fallback
        fallback_sym = clean_sym if is_bist else f"{clean_sym}.IS"
        try:
            ticker = yf.Ticker(fallback_sym)
            info = ticker.info or {}
        except Exception:
            pass

    if not info:
        return None

    summary = info.get('longBusinessSummary') or info.get('description') or ''
    year_founded = extract_year_founded(summary)

    # 1. Company Profile
    profile = {
        'symbol': clean_sym,
        'yfSymbol': yf_symbol,
        'companyName': info.get('longName') or info.get('shortName') or clean_sym,
        'description': summary,
        'headquarters': f"{info.get('city', '')}{', ' + info.get('country', '') if info.get('city') and info.get('country') else info.get('country', '')}" or '-',
        'employees': info.get('fullTimeEmployees'),
        'yearFounded': year_founded,
        'website': info.get('website'),
        'sector': info.get('sector') or 'Financial Services',
        'industry': info.get('industry') or 'Insurance',
        'currency': info.get('currency') or ('TRY' if is_bist else 'USD'),
    }

    # 2. Historical financials for 5Y CAGR & multi-period tables
    fin = None
    quarterly_fin = None
    cashflow = None
    try:
        fin = ticker.financials
        quarterly_fin = ticker.quarterly_financials
        cashflow = ticker.cashflow
    except Exception as fe:
        logger.debug(f"Could not load financial statements for {yf_symbol}: {fe}")

    annual_financials = _extract_multi_period_financials(fin, is_quarterly=False)
    quarterly_financials = _extract_multi_period_financials(quarterly_fin, is_quarterly=True)

    sales_start, sales_end = None, _safe_float(info.get('totalRevenue'))
    ebitda_start, ebitda_end = None, _safe_float(info.get('ebitda'))
    ebit_start, ebit_end = None, None
    net_income_start, net_income_end = None, _safe_float(info.get('netIncomeToCommon') or info.get('netIncome'))
    cfo_start, cfo_end = None, _safe_float(info.get('operatingCashflow'))
    eps_start, eps_end = None, _safe_float(info.get('trailingEps'))

    num_years = 4.0
    if fin is not None and not fin.empty and len(fin.columns) >= 2:
        try:
            oldest_col = fin.columns[-1]
            latest_col = fin.columns[0]
            num_years = max(1.0, float(len(fin.columns) - 1))

            if 'Total Revenue' in fin.index:
                sales_start = _safe_float(fin.loc['Total Revenue', oldest_col])
                if not sales_end:
                    sales_end = _safe_float(fin.loc['Total Revenue', latest_col])

            if 'EBIT' in fin.index:
                ebit_start = _safe_float(fin.loc['EBIT', oldest_col])
                ebit_end = _safe_float(fin.loc['EBIT', latest_col])

            if 'Net Income' in fin.index:
                net_income_start = _safe_float(fin.loc['Net Income', oldest_col])
                if not net_income_end:
                    net_income_end = _safe_float(fin.loc['Net Income', latest_col])

            if 'Diluted EPS' in fin.index:
                eps_start = _safe_float(fin.loc['Diluted EPS', oldest_col])
                if not eps_end:
                    eps_end = _safe_float(fin.loc['Diluted EPS', latest_col])
        except Exception as e:
            logger.debug(f"Error extracting fin rows: {e}")

    if cashflow is not None and not cashflow.empty and len(cashflow.columns) >= 2:
        try:
            oldest_col = cashflow.columns[-1]
            latest_col = cashflow.columns[0]
            if 'Operating Cash Flow' in cashflow.index:
                cfo_start = _safe_float(cashflow.loc['Operating Cash Flow', oldest_col])
                if not cfo_end:
                    cfo_end = _safe_float(cashflow.loc['Operating Cash Flow', latest_col])
        except Exception:
            pass

    # Fallback EBIT approximation if not directly reported
    if ebit_end is None and ebitda_end is not None:
        ebit_end = round(ebitda_end * 0.99, 2)

    financials_growth = [
        {
            'metric': 'Sales',
            'labelTr': 'Satış Gelirleri',
            'ltm': sales_end,
            'cagr5y': _calc_cagr(sales_start, sales_end, num_years),
        },
        {
            'metric': 'EBITDA',
            'labelTr': 'FAVÖK (EBITDA)',
            'ltm': ebitda_end,
            'cagr5y': _calc_cagr(ebitda_start, ebitda_end, num_years),
        },
        {
            'metric': 'EBIT',
            'labelTr': 'Faaliyet Kârı (EBIT)',
            'ltm': ebit_end,
            'cagr5y': _calc_cagr(ebit_start, ebit_end, num_years),
        },
        {
            'metric': 'Net Income',
            'labelTr': 'Net Kâr',
            'ltm': net_income_end,
            'cagr5y': _calc_cagr(net_income_start, net_income_end, num_years),
        },
        {
            'metric': 'Cash From Operations',
            'labelTr': 'İşletme Nakit Akışı',
            'ltm': cfo_end,
            'cagr5y': _calc_cagr(cfo_start, cfo_end, num_years),
        },
        {
            'metric': 'Diluted EPS (excl)',
            'labelTr': 'Hisse Başına Kâr (EPS)',
            'ltm': eps_end,
            'cagr5y': _calc_cagr(eps_start, eps_end, num_years),
        },
    ]

    # 3. Capital Structure
    safe_pb = normalize_fx_sensitive_ratio(info.get('priceToBook'), info)
    safe_ps = normalize_fx_sensitive_ratio(info.get('priceToSalesTrailing12Months'), info)
    capital_structure = {
        'marketCap': _safe_float(info.get('marketCap')),
        'totalDebt': _safe_float(info.get('totalDebt')),
        'totalCash': _safe_float(info.get('totalCash')),
        'enterpriseValue': _safe_float(info.get('enterpriseValue')),
        'bookValue': _safe_float(info.get('bookValue')),
        'priceToBook': safe_pb,
        'financialCurrency': info.get('financialCurrency'),
    }

    # 4. Key Trading Stats & Screener Fundamentals (normalized units)
    key_data = {
        'marketCap': _safe_float(info.get('marketCap')),
        'beta5y': _safe_float(info.get('beta')),
        'dividendYield': normalize_dividend_yield(info),
        'shortInterestPct': _safe_float(info.get('shortPercentOfFloat')),
        'sharesOutstanding': _safe_float(info.get('sharesOutstanding')),
        'volume': _safe_float(info.get('volume') or info.get('regularMarketVolume')),
        'averageVolume': _safe_float(info.get('averageVolume') or info.get('averageVolume10days')),
        'high52w': _safe_float(info.get('fiftyTwoWeekHigh')),
        'low52w': _safe_float(info.get('fiftyTwoWeekLow')),
        'trailingPE': _safe_float(info.get('trailingPE')),
        'forwardPE': _safe_float(info.get('forwardPE')),
        'operatingMarginPct': normalize_fraction_to_pct(info.get('operatingMargins')),
        'roePct': normalize_fraction_to_pct(info.get('returnOnEquity')),
        'debtToEquityRatio': normalize_debt_to_equity(info.get('debtToEquity')),
        'revenueGrowthPct': normalize_fraction_to_pct(info.get('revenueGrowth')),
        'earningsGrowthPct': normalize_fraction_to_pct(info.get('earningsGrowth')),
        'freeCashflow': _safe_float(info.get('freeCashflow')),
        'pegRatio': normalize_peg_ratio(info),
        'priceToBook': safe_pb,
        'priceToSales': safe_ps,
        'expenseRatioPct': normalize_expense_ratio(info),
        'aum': _safe_float(info.get('totalAssets')),
    }

    # 5. Price Targets & Consensus
    analysts = {
        'targetMean': _safe_float(info.get('targetMeanPrice')),
        'targetHigh': _safe_float(info.get('targetHighPrice')),
        'targetLow': _safe_float(info.get('targetLowPrice')),
        'numberOfOpinions': info.get('numberOfAnalystOpinions'),
        'recommendationKey': info.get('recommendationKey') or 'none',
        'currentPrice': _safe_float(info.get('currentPrice') or info.get('regularMarketPrice')),
    }

    # 4b. Prefer official SEC EDGAR XBRL financials for US equities, İş Yatırım for BIST (.IS)
    primary_data = None
    financials_source = 'yfinance'
    is_us_equity = not is_bist and str(info.get('quoteType') or '').upper() != 'ETF'

    if is_bist:
        try:
            primary_data = fetch_bist_financials(clean_sym)
            if primary_data:
                financials_source = 'isyatirim'
        except Exception as exc:
            logger.debug(f"İş Yatırım fallback to yfinance for {clean_sym}: {exc}")
    elif is_us_equity:
        try:
            primary_data = fetch_sec_edgar_financials(clean_sym)
            if primary_data:
                financials_source = 'sec_edgar'
        except Exception as exc:
            logger.debug(f"SEC EDGAR fallback to yfinance for {clean_sym}: {exc}")

    if primary_data:
        if primary_data.get('annualFinancials'):
            annual_financials = primary_data['annualFinancials']
        if primary_data.get('quarterlyFinancials'):
            quarterly_financials = primary_data['quarterlyFinancials']
        if primary_data.get('totalDebt') is not None:
            capital_structure['totalDebt'] = primary_data['totalDebt']
        if primary_data.get('totalCash') is not None:
            capital_structure['totalCash'] = primary_data['totalCash']
        if is_bist:
            capital_structure['financialCurrency'] = 'TRY'
        if primary_data.get('freeCashflow') is not None:
            key_data['freeCashflow'] = primary_data['freeCashflow']
        if primary_data.get('operatingMarginPct') is not None:
            key_data['operatingMarginPct'] = primary_data['operatingMarginPct']
        if primary_data.get('roePct') is not None:
            key_data['roePct'] = primary_data['roePct']
        if primary_data.get('debtToEquityRatio') is not None:
            key_data['debtToEquityRatio'] = primary_data['debtToEquityRatio']
        if primary_data.get('revenueGrowthPct') is not None:
            key_data['revenueGrowthPct'] = primary_data['revenueGrowthPct']
        if primary_data.get('earningsGrowthPct') is not None:
            key_data['earningsGrowthPct'] = primary_data['earningsGrowthPct']
        if primary_data.get('sharesOutstanding') is not None:
            key_data['sharesOutstanding'] = primary_data['sharesOutstanding']

    payload = {
        'symbol': clean_sym,
        'financialsSource': financials_source,
        'profile': profile,
        'financialsGrowth': financials_growth,
        'annualFinancials': annual_financials,
        'quarterlyFinancials': quarterly_financials,
        'capitalStructure': capital_structure,
        'keyData': key_data,
        'analysts': analysts,
        'updatedAt': datetime.now(timezone.utc).isoformat()
    }
    if primary_data and primary_data.get('statementRows'):
        payload['_statementRows'] = primary_data['statementRows']

    return payload


def save_fundamentals_to_supabase(payload: Dict[str, Any]) -> bool:
    """Upserts fundamental cache into asset_fundamentals and multi-year history into financial_statements."""
    try:
        supabase = get_supabase_client()
        symbol = payload['symbol']
        fin_source = payload.get('financialsSource')
        statement_rows = payload.get('_statementRows')
        now_iso = datetime.now(timezone.utc).isoformat()
        cache_payload = {k: v for k, v in payload.items() if k != '_statementRows'}
        quote_type = str(payload.get('quoteType') or '').strip().upper()
        # Only stamp statementsCheckedAt on a definitive structured response (or known non-operating ETF/fund),
        # never on a transient timeout fallback to yfinance.
        if fin_source in ('sec_edgar', 'isyatirim') or quote_type in ('ETF', 'MUTUALFUND', 'INDEX'):
            cache_payload['statementsCheckedAt'] = now_iso
            cache_payload['statementsRowCount'] = len(statement_rows) if statement_rows else 0

        # Resolve asset_id deterministically (prefer .IS for BIST/isyatirim, bare symbol for US)
        candidates = [f"{symbol}.IS", symbol] if fin_source == 'isyatirim' else [symbol, f"{symbol}.IS"]
        asset_res = supabase.table('assets').select('id, symbol').in_('symbol', candidates).execute()
        asset_row = None
        if asset_res.data:
            by_sym = {str(r.get('symbol') or '').upper(): r for r in asset_res.data}
            for cand in candidates:
                if cand.upper() in by_sym:
                    asset_row = by_sym[cand.upper()]
                    break
        asset_id = asset_row['id'] if asset_row else None
        resolved_symbol = asset_row['symbol'] if asset_row else symbol

        record = {
            'symbol': symbol,
            'asset_id': asset_id,
            'data': cache_payload,
            'updated_at': datetime.now(timezone.utc).isoformat()
        }

        supabase.table('asset_fundamentals').upsert(record, on_conflict='symbol').execute()
        logger.info(f"Successfully cached fundamentals for {symbol} in Supabase.")

        if asset_id and statement_rows:
            from app.services.financial_statements_store import upsert_financial_statements
            upsert_financial_statements(asset_id, resolved_symbol, statement_rows, client=supabase)

        return True
    except Exception as e:
        logger.error(f"Error saving fundamentals to Supabase for {payload.get('symbol')}: {e}")
        return False
