#!/usr/bin/env node
/**
 * provision.mjs — one-shot demo seeder for CleanACE judges
 *
 * What it does:
 *   1. Calls POST /apass/generate  → binds DEMO_WALLET A-Pass on Monad
 *   2. Calls POST /atoken/launch   → polls until ISSUED → on-chain mint
 *   3. Calls POST /market/offers   → seeds one open offer for the new token
 *   4. Prints NEXT_PUBLIC_DEMO_ATOKEN=<address>  (paste into .env, rebuild web)
 *
 * Usage:
 *   node scripts/provision.mjs
 *
 * Requires API running at NEXT_PUBLIC_API_URL (default http://localhost:3001)
 */

import { config } from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../.env') });

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const WALLET = process.env.DEMO_WALLET;

if (!WALLET) {
  console.error('DEMO_WALLET not set in .env');
  process.exit(1);
}

async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (json.code !== '0000') throw new Error(`${path} → ${JSON.stringify(json)}`);
  return json.data;
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// 1. Bind A-Pass for demo wallet
console.log(`[1/3] Binding A-Pass for ${WALLET}…`);
await post('/apass/generate', {
  chain: 'monad-testnet',
  wallet: WALLET,
  tier: 50,
  sub_tier: 1,
  countries: ['US', 'SG'],
  expiration_time: 1893456000,
});
console.log('      A-Pass bound ✓');

// 2. Launch A-Token and wait for ISSUED
console.log('[2/3] Launching A-Token…');
const launch = await post('/atoken/launch', {
  chain: 'monad-testnet',
  token_name: 'CleanACE Real Estate',
  token_symbol: 'CADRE',
  decimals: 6,
  admin_address: WALLET,
  rule: {
    allowed_group: '',
    allowed_sub_group: '',
    min_tier: 30,
    min_sub_tier: 0,
    is_black_list: false,
    countries: ['US', 'SG'],
  },
  icon: 'https://images.cleanverse.com/app/token_icon/USDC.svg',
});
const { requestId } = launch;
console.log(`      requestId: ${requestId}`);

let tokenAddress;
for (let i = 0; i < 20; i++) {
  await sleep(2000);
  const res = await fetch(`${BASE}/atoken/apply/${requestId}`).catch(() => null);
  const json = res ? await res.json().catch(() => null) : null;
  const status = json?.data ?? null;
  if (!status) continue;
  if (status.applyStatus === 'ISSUED') {
    tokenAddress = status.atokenAddress ?? status.onchain?.token;
    break;
  }
  process.stdout.write(`      status: ${status.applyStatus}…\r`);
}

if (!tokenAddress) {
  console.error('\n      Timed out waiting for ISSUED. Check API logs.');
  process.exit(1);
}
console.log(`\n      A-Token ISSUED: ${tokenAddress} ✓`);

// 3. Seed an open offer
console.log('[3/3] Seeding market offer…');
await post('/market/offers', {
  tokenAddr: tokenAddress,
  seller: WALLET,
  amount: '1000000000',
  pricePerUnit: '1050000000000000',
  quote: process.env.MOCK_USDC_ADDRESS ?? 'USDC',
});
console.log('      Offer seeded ✓');

console.log('\n─────────────────────────────────────────────');
console.log('Add to .env then rebuild web:');
console.log(`NEXT_PUBLIC_DEMO_ATOKEN=${tokenAddress}`);
console.log('─────────────────────────────────────────────');
console.log('pnpm --filter @cleanace/web build');
