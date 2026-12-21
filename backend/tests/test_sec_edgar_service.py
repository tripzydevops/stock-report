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


def test_build_sec_statement_rows_10y_depth_filed_at_and_quarterly_cf_null():
    revs = []
    for yr in range(2015, 2026):
        revs.append({"form": "10-K", "start": f"{yr}-01-01", "end": f"{yr}-12-31", "filed": f"{yr+1}-02-20", "val": yr * 1000})
    # Add 2025 Q1 discrete + 9M YTD (no discrete Q1 CFO -> quarterly CFO must stay None)
    revs.append({"form": "10-Q", "start": "2025-01-01", "end": "2025-03-31", "filed": "2025-05-01", "val": 500000})
    revs.append({"form": "10-Q", "start": "2025-01-01", "end": "2025-09-30", "filed": "2025-11-01", "val": 1500000})

    facts = {
        "entityName": "Ten Year Corp",
        "facts": {
            "us-gaap": {
                "Revenues": {"units": {"USD": revs}},
                "NetIncomeLoss": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2025-01-01", "end": "2025-12-31", "filed": "2026-02-20", "val": 200000},
                        ]
                    }
                },
                "NetCashProvidedByUsedInOperatingActivities": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2025-01-01", "end": "2025-12-31", "filed": "2026-02-20", "val": 300000},
                            # Cumulative 9M CFO must NOT populate a discrete Q3 cash flow
                            {"form": "10-Q", "start": "2025-01-01", "end": "2025-09-30", "filed": "2025-11-01", "val": 220000},
                        ]
                    }
                },
                "PaymentsToAcquirePropertyPlantAndEquipment": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2025-01-01", "end": "2025-12-31", "filed": "2026-02-20", "val": -50000},
                        ]
                    }
                },
                "StockholdersEquity": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "end": "2025-12-31", "filed": "2026-02-20", "val": 1000000},
                            {"form": "10-Q", "end": "2025-03-31", "filed": "2025-05-01", "val": 950000},
                        ]
                    }
                },
                "LongTermDebtNoncurrent": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "end": "2025-12-31", "filed": "2026-02-20", "val": 400000},
                        ]
                    }
                },
            }
        },
    }

    parsed = parse_sec_company_facts(facts)
    stmt_rows = parsed["statementRows"]
    ann_rows = [r for r in stmt_rows if r["period_type"] == "annual"]
    q_rows = [r for r in stmt_rows if r["period_type"] == "quarterly"]

    # Up to 10 annual years preserved in statementRows (2016..2025)
    assert len(ann_rows) == 10
    assert ann_rows[0]["fiscal_period"] == "FY2016"
    assert ann_rows[-1]["fiscal_period"] == "FY2025"
    assert ann_rows[-1]["accounting_basis"] == "US_GAAP"
    assert ann_rows[-1]["currency"] == "USD"
    assert ann_rows[-1]["filed_at"] == "2026-02-20"
    assert ann_rows[-1]["capex"] == 50000.0
    assert ann_rows[-1]["free_cash_flow"] == 250000.0
    assert ann_rows[-1]["total_debt"] == 400000.0
    assert ann_rows[-1]["roe_pct"] == 20.0
    assert ann_rows[-1]["debt_to_equity"] == 0.4

    # Quarterly rows: Q1 filed + Q4 derived from FY - 9M YTD
    assert [r["fiscal_period"] for r in q_rows] == ["2025-Q1", "2025-Q4"]
    q1, q4 = q_rows
    assert q1["operating_cash_flow"] is None
    assert q1["free_cash_flow"] is None
    assert q1["stockholders_equity"] == 950000.0
    assert q1["roe_pct"] is None
    assert q4["derived"] is True
    assert q4["eps"] is None
    assert q4["filed_at"] == "2026-02-20"
    assert q4["operating_cash_flow"] is None


def test_52_53_week_quarter_labels_with_and_without_fy_fp():
    # Case 1: With explicit SEC fy/fp metadata (KO 2026-04-03 -> Q1, 2026-10-02 -> Q3)
    facts_with_meta = {
        "entityName": "KO-Style 52W",
        "facts": {
            "us-gaap": {
                "Revenues": {
                    "units": {
                        "USD": [
                            {"form": "10-Q", "start": "2026-01-01", "end": "2026-04-03", "filed": "2026-04-30", "fy": 2026, "fp": "Q1", "val": 12472},
                            {"form": "10-Q", "start": "2026-07-04", "end": "2026-10-02", "filed": "2026-10-28", "fy": 2026, "fp": "Q3", "val": 13380},
                        ]
                    }
                }
            }
        },
    }
    rows_meta = [r for r in parse_sec_company_facts(facts_with_meta)["statementRows"] if r["period_type"] == "quarterly"]
    assert [(r["period_end"], r["fiscal_period"]) for r in rows_meta] == [
        ("2026-04-03", "2026-Q1"),
        ("2026-10-02", "2026-Q3"),
    ]

    # Case 2: Fallback without fy/fp (day <= 7 snaps to prior month-end) + AAPL derived Q4
    facts_fallback = {
        "entityName": "NoMeta 52W",
        "facts": {
            "us-gaap": {
                "Revenues": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2022-09-25", "end": "2023-09-30", "filed": "2023-11-03", "fy": 2023, "fp": "FY", "val": 383285},
                            {"form": "10-Q", "start": "2022-09-25", "end": "2023-07-01", "filed": "2023-08-04", "val": 293787},
                            {"form": "10-Q", "start": "2026-01-01", "end": "2026-04-03", "filed": "2026-04-30", "val": 12472},
                            {"form": "10-Q", "start": "2026-07-04", "end": "2026-10-02", "filed": "2026-10-28", "val": 13380},
                        ]
                    }
                }
            }
        },
    }
    parsed_fb = parse_sec_company_facts(facts_fallback)
    q_fb = [r for r in parsed_fb["statementRows"] if r["period_type"] == "quarterly"]
    assert [(r["period_end"], r["fiscal_period"], r["derived"]) for r in q_fb] == [
        ("2023-09-30", "2023-Q4", True),
        ("2026-04-03", "2026-Q2", False),
        ("2026-10-02", "2026-Q4", False),
    ]
    # Also verify UI quarterlyFinancials uses the corrected label
    assert [q["period"] for q in parsed_fb["quarterlyFinancials"]] == ["23-Q4", "26-Q2", "26-Q4"]


def test_first_filed_at_tracks_original_while_filed_at_tracks_latest():
    facts = {
        "entityName": "Restated Corp",
        "facts": {
            "us-gaap": {
                "Revenues": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2025-01-01", "end": "2025-12-31", "filed": "2026-02-20", "fy": 2025, "fp": "FY", "val": 1000},
                            {"form": "10-K/A", "start": "2025-01-01", "end": "2025-12-31", "filed": "2026-10-28", "fy": 2025, "fp": "FY", "val": 1020},
                        ]
                    }
                }
            }
        },
    }
    ann = [r for r in parse_sec_company_facts(facts)["statementRows"] if r["period_type"] == "annual"]
    assert len(ann) == 1
    assert ann[0]["revenue"] == 1020.0
    assert ann[0]["first_filed_at"] == "2026-02-20"
    assert ann[0]["filed_at"] == "2026-10-28"


def test_comparative_10k_fy_does_not_mislabel_prior_annual_years():
    """ASC 606 comparative columns carry the newer 10-K's `fy`; annual label must use period_end."""
    facts = {
        "entityName": "ASC606 Corp",
        "facts": {
            "us-gaap": {
                "RevenueFromContractWithCustomerExcludingAssessedTax": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2016-01-01", "end": "2016-12-31", "filed": "2019-02-21", "fy": 2018, "fp": "FY", "val": 41863},
                            {"form": "10-K", "start": "2017-01-01", "end": "2017-12-31", "filed": "2019-02-21", "fy": 2018, "fp": "FY", "val": 36212},
                            {"form": "10-K", "start": "2018-01-01", "end": "2018-12-31", "filed": "2019-02-21", "fy": 2018, "fp": "FY", "val": 34300},
                        ]
                    }
                }
            }
        },
    }
    ann = [r for r in parse_sec_company_facts(facts)["statementRows"] if r["period_type"] == "annual"]
    assert [(r["period_end"], r["fiscal_period"]) for r in ann] == [
        ("2016-12-31", "FY2016"),
        ("2017-12-31", "FY2017"),
        ("2018-12-31", "FY2018"),
    ]


def test_quarter_labels_ignore_comparative_10q_fy_and_respect_fiscal_calendars():
    """
    Quarter labels must derive from period_end + company fy_end_month:
    - TSLA 2023-03-31 -> 2023-Q1 (even when comparative 10-Q carries fy=2024)
    - MSFT (June FY-end) 2026-09-30 -> 2027-Q1
    - AAPL (Sept FY-end) 2023-09-30 derived Q4 -> 2023-Q4
    - KO (52/53-week Dec FY-end) 2026-04-03 -> 2026-Q1
    """
    from app.services.sec_edgar_service import _resolve_quarter_label, DurationFact

    # TSLA: comparative 10-Q carries fy=2024 on 2023-03-31
    comp_fact = DurationFact(val=23329, start="2023-01-01", filed="2024-04-24", first_filed="2024-04-24", fy=2024, fp="Q1")
    assert _resolve_quarter_label("2023-03-31", False, [comp_fact], [], fy_end_month=12) == (2023, 1)

    # MSFT: June fiscal year-end
    assert _resolve_quarter_label("2026-09-30", False, [], [], fy_end_month=6) == (2027, 1)

    # AAPL: Sept fiscal year-end, derived Q4
    assert _resolve_quarter_label("2023-09-30", True, [], [], fy_end_month=9) == (2023, 4)

    # KO: 52/53-week Dec fiscal year-end
    assert _resolve_quarter_label("2026-04-03", False, [], [], fy_end_month=12) == (2026, 1)


def test_diluted_shares_fallback_populates_quarterly_shares_when_instant_missing():
    """When CommonStockSharesOutstanding is absent on 10-Q (e.g. NVDA), fall back to diluted weighted shares."""
    facts = {
        "entityName": "NVDA-Like Corp",
        "facts": {
            "us-gaap": {
                "Revenues": {
                    "units": {
                        "USD": [
                            {"form": "10-K", "start": "2023-01-30", "end": "2024-01-28", "filed": "2024-02-21", "val": 60922},
                            {"form": "10-Q", "start": "2023-01-30", "end": "2023-04-30", "filed": "2023-05-26", "val": 7192},
                        ]
                    }
                },
                "EarningsPerShareDiluted": {
                    "units": {
                        "USD/shares": [
                            {"form": "10-Q", "start": "2023-01-30", "end": "2023-04-30", "filed": "2023-05-26", "val": 0.82},
                        ]
                    }
                },
                "WeightedAverageNumberOfDilutedSharesOutstanding": {
                    "units": {
                        "shares": [
                            {"form": "10-Q", "start": "2023-01-30", "end": "2023-04-30", "filed": "2023-05-26", "val": 2490000000},
                        ]
                    }
                },
            }
        },
    }
    q_rows = [r for r in parse_sec_company_facts(facts)["statementRows"] if r["period_type"] == "quarterly"]
    assert len(q_rows) == 1
    assert q_rows[0]["fiscal_period"] == "2024-Q1"
    assert q_rows[0]["shares_outstanding"] == 2490000000.0
    assert q_rows[0]["eps"] == 0.82
