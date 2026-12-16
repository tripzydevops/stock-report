import { processDueDividendsToCashLedger } from '../src/lib/serverlessDividendSync';

async function main() {
  const result = await processDueDividendsToCashLedger();
  console.log('[credit_due_dividends] Complete:', JSON.stringify(result));
}

main().catch((err) => {
  console.error('[credit_due_dividends] Fatal:', err);
  process.exit(1);
});
