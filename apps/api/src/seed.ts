/**
 * Idempotent seed: generate A-Passes for demo wallets + launch 2 A-Tokens.
 * Usage: pnpm --filter @cleanace/api seed
 */
import { createCleanverse, DEMO_WALLETS, SEED_ATOKENS } from '@cleanace/cleanverse';

async function main() {
  const cv = createCleanverse({ mode: 'mock' });
  console.log('Seeding CleanACE demo data (mock)...');

  for (const [label, wallet] of Object.entries(DEMO_WALLETS)) {
    if (label === 'NONE') continue;
    try {
      const r = await cv.generateAPass({
        customerId: `CUSTSEED${label}01`.padEnd(12, '0').slice(0, 16),
        expirationTime: 1893456000,
        wallet: { chain: 'base', address: wallet },
        identityDataList: [
          { idType: 'PASSPORT', fullName: `Demo ${label}`, issuingCountryISO2: 'US' },
        ],
        allowOverride: true,
        override: true,
      });
      console.log(`  A-Pass ${label}: cvRecordId=${r.cvRecordId} tier=${r.tier}`);
    } catch (e) {
      console.log(`  A-Pass ${label}: skip (${(e as Error).message})`);
    }
  }

  for (const t of Object.values(SEED_ATOKENS)) {
    const launched = await cv.launchAToken({
      chain: 'base',
      token_name: t.name,
      token_symbol: t.symbol.replace(/-/g, '').slice(0, 10),
      decimals: 6,
      admin_address: DEMO_WALLETS.ACCR,
      rule: t.rules[0],
      icon: 'https://images.cleanverse.com/app/token_icon/USDC.svg',
    });
    console.log(`  A-Token ${t.symbol}: requestId=${launched.requestId}`);
  }

  console.log('DEMO READY (mock). Flip CLEANVERSE_MODE=live for sandbox seed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
