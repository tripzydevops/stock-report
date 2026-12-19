import sys
from pathlib import Path

backend_dir = str(Path(__file__).resolve().parent.parent)
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from app.services import sec_edgar_service
from app.services.sec_edgar_service import parse_sec_company_facts, resolve_cik


def _sample_sec_facts():
    return {
        "entityName": "Coca-Cola Co",
        "facts": {
            "dei": {
                "EntityCommonStockSharesOutstanding": {
                    "units": {
                        "shares": [
                            {"form": "10-K", "end": "2025-12-31", "filed": "2026-02-20", "val": 4300000000}
                        ]
                    }
                }
            },
            "us-gaap": {
                "RevenueFromContractWithCustomerExcludingAssessedTax": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2024-01-01", "end": "2024-12-31", "filed": "2025-02-20", "val": 45000000000},
                            # Amended 10-K/A with newer filed date should win
                            {"form": "10-K/A", "start": "2024-01-01", "end": "2024-12-31", "filed": "2025-03-10", "val": 46000000000},
                            {"form": "10-K", "start": "2025-01-01", "end": "2025-12-31", "filed": "2026-02-20", "val": 50600000000},
                            {"form": "10-Q", "start": "2025-01-01", "end": "2025-03-31", "filed": "2025-05-01", "val": 11500000000},
                            {"form": "10-Q", "start": "2025-04-01", "end": "2025-06-30", "filed": "2025-08-01", "val": 12650000000},
                            {"form": "10-Q", "start": "2025-07-01", "end": "2025-09-30", "filed": "2025-11-01", "val": 13000000000},
                            # 9-month YTD figure used for Q4 derivation: 50.6B - 37.15B = 13.45B
                            {"form": "10-Q", "start": "2025-01-01", "end": "2025-09-30", "filed": "2025-11-01", "val": 37150000000},
                        ]
                    }
                },
                "OperatingIncomeLoss": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2024-01-01", "end": "2024-12-31", "filed": "2025-02-20", "val": 11000000000},
                            {"form": "10-K", "start": "2025-01-01", "end": "2025-12-31", "filed": "2026-02-20", "val": 12650000000},
                        ]
                    }
                },
                "DepreciationDepletionAndAmortization": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2025-01-01", "end": "2025-12-31", "filed": "2026-02-20", "val": 1200000000},
                        ]
                    }
                },
                "NetIncomeLoss": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2024-01-01", "end": "2024-12-31", "filed": "2025-02-20", "val": 10000000000},
                            {"form": "10-K", "start": "2025-01-01", "end": "2025-12-31", "filed": "2026-02-20", "val": 11500000000},
                        ]
                    }
                },
                "EarningsPerShareDiluted": {
                    "units": {
                        "USD/shares": [
                            {"form": "10-K", "start": "2024-01-01", "end": "2024-12-31", "filed": "2025-02-20", "val": 2.30},
                            {"form": "10-K", "start": "2025-01-01", "end": "2025-12-31", "filed": "2026-02-20", "val": 2.67},
                            {"form": "10-Q", "start": "2025-01-01", "end": "2025-03-31", "filed": "2025-05-01", "val": 0.65},
                            {"form": "10-Q", "start": "2025-04-01", "end": "2025-06-30", "filed": "2025-08-01", "val": 0.70},
                            {"form": "10-Q", "start": "2025-07-01", "end": "2025-09-30", "filed": "2025-11-01", "val": 0.68},
                        ]
                    }
                },
                "NetCashProvidedByUsedInOperatingActivities": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2025-01-01", "end": "2025-12-31", "filed": "2026-02-20", "val": 12000000000},
                        ]
                    }
                },
                "PaymentsToAcquirePropertyPlantAndEquipment": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2025-01-01", "end": "2025-12-31", "filed": "2026-02-20", "val": 2000000000},
                        ]
                    }
                },
                "CashAndCashEquivalentsAtCarryingValue": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "end": "2025-12-31", "filed": "2026-02-20", "val": 9500000000},
                        ]
                    }
                },
                "LongTermDebtNoncurrent": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "end": "2025-12-31", "filed": "2026-02-20", "val": 35000000000},
                        ]
                    }
                },
                "ShortTermBorrowings": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "end": "2025-12-31", "filed": "2026-02-20", "val": 5000000000},
                        ]
                    }
                },
                "StockholdersEquity": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "end": "2025-12-31", "filed": "2026-02-20", "val": 25000000000},
                        ]
                    }
                },
            },
        },
    }


def test_parse_sec_company_facts_extracts_statements_q4_and_ratios():
    parsed = parse_sec_company_facts(_sample_sec_facts())
    assert parsed["source"] == "sec_edgar"
    assert len(parsed["annualFinancials"]) == 2
    assert parsed["annualFinancials"][0]["sales"] == 46000000000
    assert parsed["annualFinancials"][1]["sales"] == 50600000000
    assert parsed["annualFinancials"][1]["salesGrowth"] == 10.0
    assert parsed["annualFinancials"][1]["ebitda"] == 13850000000

    # Quarterly includes filed Q1, Q2, Q3 + derived Q4 (from 9M YTD)
    qtrs = parsed["quarterlyFinancials"]
    assert len(qtrs) == 4
    q4 = qtrs[-1]
    assert q4["date"] == "2025-12-31"
    assert q4["derived"] is True
    assert q4["sales"] == 13450000000.0  # 50.6B - 37.15B
    # EPS must NEVER be subtracted across quarters -> None on derived Q4
    assert q4["eps"] is None
    assert qtrs[0]["derived"] is False

    # Balance sheet & derived ratios
    assert parsed["totalDebt"] == 40000000000
    assert parsed["totalCash"] == 9500000000
    assert parsed["freeCashflow"] == 10000000000
    assert parsed["operatingMarginPct"] == 25.0
    assert parsed["roePct"] == 46.0
    assert parsed["debtToEquityRatio"] == 1.6
    assert parsed["sharesOutstanding"] == 4300000000


def test_q4_left_empty_when_q2_is_missing_and_no_ytd():
    """All-or-nothing: if Q2 is missing and no 9M YTD exists, Q4 must NOT be fabricated."""
    facts = {
        "entityName": "Partial Quarter Corp",
        "facts": {
            "us-gaap": {
                "Revenues": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2025-01-01", "end": "2025-12-31", "filed": "2026-02-15", "val": 400},
                            {"form": "10-Q", "start": "2025-01-01", "end": "2025-03-31", "filed": "2025-05-01", "val": 100},
                            # Q2 intentionally missing; Q3 present
                            {"form": "10-Q", "start": "2025-07-01", "end": "2025-09-30", "filed": "2025-11-01", "val": 105},
                        ]
                    }
                }
            }
        },
    }
    parsed = parse_sec_company_facts(facts)
    q_dates = [q["date"] for q in parsed["quarterlyFinancials"]]
    assert "2025-12-31" not in q_dates
    assert q_dates == ["2025-03-31", "2025-09-30"]


def test_53_week_fiscal_year_and_mid_history_tag_switch():
    """Accepts 53-week fiscal years (~370 days) and merges mid-history XBRL tag switches by end_date."""
    facts = {
        "entityName": "Apple-Style 53W Corp",
        "facts": {
            "us-gaap": {
                # Older fiscal year reported under legacy SalesRevenueNet (53-week year: 370 days)
                "SalesRevenueNet": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2022-09-25", "end": "2023-09-30", "filed": "2023-11-03", "val": 383000},
                            # Also present for 2024 with a different value -> higher-priority tag should win
                            {"form": "10-K", "start": "2023-10-01", "end": "2024-09-28", "filed": "2024-11-01", "val": 999999},
                        ]
                    }
                },
                # Newer fiscal year switched to ASC 606 tag
                "RevenueFromContractWithCustomerExcludingAssessedTax": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2023-10-01", "end": "2024-09-28", "filed": "2024-11-01", "val": 391000},
                        ]
                    }
                },
            }
        },
    }
    parsed = parse_sec_company_facts(facts)
    ann = parsed["annualFinancials"]
    assert len(ann) == 2
    assert ann[0]["date"] == "2023-09-30"
    assert ann[0]["sales"] == 383000
    assert ann[1]["date"] == "2024-09-28"
    # Higher-priority tag won for 2024
    assert ann[1]["sales"] == 391000


def test_resolve_cik_handles_share_classes_and_ignores_bist(monkeypatch):
    monkeypatch.setattr(
        sec_edgar_service,
        "load_cik_map",
        lambda force=False: {"KO": "0000021344", "BRK-B": "0001067983"},
    )
    assert resolve_cik("KO") == "0000021344"
    assert resolve_cik("BRK.B") == "0001067983"
    assert resolve_cik("THYAO.IS") is None
