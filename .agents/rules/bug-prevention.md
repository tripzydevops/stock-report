# Bug Prevention Guardrails

- **Filter in SQL before `.limit(...)`:** Push user/holding/entity filters (`.in(...)`, `.eq(...)`) into SQL so `.limit(N)` never truncates relevant rows.
- **Single Source of Truth for UI Counts:** Header badges and rendered lists must read from the exact same derived array.
- **Adversarial Fixtures:** Include expired rows, `null`s, and `> limit` noise in tests—never only happy-path mocks.
- **Stratify BIST vs. US & Preserve `null`:** Never pool BIST and US metrics together, and never coerce `null` financial/dividend fields to `0`.
- **Verify Live Output:** Confirm actual live output (`net._http_response`, SQL query, or live check) for any new cron, SQL view, or Co-Pilot tool before calling it done.
