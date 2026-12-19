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


def test_parse_sec_company_facts_extracts_statements_and_ratios():
    parsed = parse_sec_company_facts(_sample_sec_facts())
    assert parsed["source"] == "sec_edgar"
    assert len(parsed["annualFinancials"]) == 2
    # 2024 uses amended 10-K/A (46B, not 45B)
    assert parsed["annualFinancials"][0]["sales"] == 46000000000
    assert parsed["annualFinancials"][1]["sales"] == 50600000000
    # YoY sales growth = (50.6 - 46) / 46 = +10.0%
    assert parsed["annualFinancials"][1]["salesGrowth"] == 10.0
    # EBITDA = EBIT (12.65B) + D&A (1.2B) = 13.85B
    assert parsed["annualFinancials"][1]["ebitda"] == 13850000000
    # Quarterly
    assert len(parsed["quarterlyFinancials"]) == 2
    assert parsed["quarterlyFinancials"][1]["salesGrowth"] == 10.0
    # Balance sheet & derived ratios
    assert parsed["totalDebt"] == 40000000000
    assert parsed["totalCash"] == 9500000000
    assert parsed["freeCashflow"] == 10000000000
    assert parsed["operatingMarginPct"] == 25.0
    assert parsed["roePct"] == 46.0
    assert parsed["debtToEquityRatio"] == 1.6
    assert parsed["sharesOutstanding"] == 4300000000


def test_resolve_cik_handles_share_classes_and_ignores_bist(monkeypatch):
    monkeypatch.setattr(
        sec_edgar_service,
        "load_cik_map",
        lambda force=False: {"KO": "0000021344", "BRK-B": "0001067983"},
    )
    assert resolve_cik("KO") == "0000021344"
    assert resolve_cik("BRK.B") == "0001067983"
    assert resolve_cik("THYAO.IS") is None
