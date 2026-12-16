import { processDueDividendsToCashLedger } from '../src/lib/serverlessDividendSync';

async function main() {
  const result = await processDueDividendsToCashLedger();
  console.log('[credit_due_dividends] Complete:', JSON.stringify(result));
  if (result.errors && result.errors.length > 0) {
    console.error('[credit_due_dividends] Completed with errors:', result.errors);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[credit_due_dividends] Fatal:', err);
  process.exit(1);
});
