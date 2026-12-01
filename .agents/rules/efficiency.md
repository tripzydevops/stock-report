---
trigger: always_on
---

# Token & Quota Efficiency

- Keep replies concise; do not recap unchanged code or repeat tool output.
- For large files (`page.tsx`, `PortfolioView.tsx`), search for line numbers first and read only the needed line ranges.
- Pipe or tail noisy terminal commands (tests, logs, git diffs) so only failures or summaries enter context.
- Avoid re-reading files already in context unless they were modified externally.
- Batch independent read-only tool calls in parallel.
