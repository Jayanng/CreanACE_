#!/usr/bin/env node
/**
 * e2e-smoke.mjs — API-level end-to-end smoke test covering the full judge demo path.
 *
 * Steps:
 *   [1] GET  /healthz                  — API + chain + indexer alive
 *   [2] POST /apass/generate           — bind A-Pass for DEMO_WALLET
 *   [3] GET  /apass/monad-testnet/:w   — query bound A-Pass record
 *   [4] POST /atoken/launch            — launch A-Token
 *   [5] GET  /atoken/apply/:requestId  — poll until ISSUED (or timeout)
 *   [6] POST /market/simulate          — verify_apass code check (expect 4)
 *   [7] POST /market/take              — pre-trade eligibility gate (expect eligible)
 *   [8] GET  /market/offers            — list active offers
 *   [9] POST /market/simulate          — under-tier wallet (expect code ≠ 4)
 *
 * Usage:
 *   node scripts/e2e-smoke.mjs
 *
 * Requires API running at NEXT_PUBLIC_API_URL (default http://localhost:3001).
 * Loads .env from repo root.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

function loadEnv(file) {
  const p = path.join(repoRoot, file);
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith('#')) continue;
    const i = s.indexOf('=');
    if (i === -1) continue;
    const k = s.slice(0, i).trim();
    const v = s.slice(i + 1).trim();
    if (!(k in process.env)) process.env[k] = v;
  }
}
loadEnv('.env');

const BASE = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
const DEMO_WALLET = process.env.DEMO_WALLET;
const DEMO_ATOKEN = process.env.NEXT_PUBLIC_DEMO_ATOKEN;

if (!DEMO_WALLET) {
  console.error('DEMO_WALLET not set in .env');
  process.exit(2);
}

// Under-tier persona: deterministic address unlikely to have a real A-Pass
const UNDER_TIER_WALLET = '0x000000000000000000000000000000000000dEaD';

const summary = [];
let allPass = true;

async function api(method, pathname, body) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(`${BASE}${pathname}`, opts);
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

function ok(json) {
  return json?.code === '0000';
}

function record(label, pass, detail = '') {
  const line = `${label}: ${pass ? 'PASS' : 'FAIL'}${detail ? '  ' + detail : ''}`;
  summary.push(line);
  if (!pass) allPass = false;
  console.log(`  ${pass ? '✓' : '✗'} ${line}`);
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// [1] healthz
console.log('\n[1] GET /healthz');
{
  const { json } = await api('GET', '/healthz');
  const pass = ok(json) && json?.data?.ok === true;
  const mode = json?.data?.cleanverseMode ?? '?';
  const bridge = json?.data?.chainBridge ?? false;
  const block = json?.data?.block ?? 0;
  record('[1] healthz', pass, `mode=${mode} chainBridge=${bridge} block=${block}`);
}

// [2] POST /apass/generate
console.log('\n[2] POST /apass/generate');
{
  const { json } = await api('POST', '/apass/generate', {
    chain: 'monad-testnet',
    wallet: DEMO_WALLET,
    tier: 50,
    sub_tier: 1,
    countries: ['US', 'SG'],
    expiration_time: 1893456000,
  });
  const pass = ok(json);
  record('[2] apass/generate', pass, `code=${json?.code}`);
}

// [3] GET /apass/monad-testnet/:wallet
console.log('\n[3] GET /apass/monad-testnet/:wallet');
{
  const { json } = await api('GET', `/apass/monad-testnet/${DEMO_WALLET}`);
  const tier = json?.data?.tier;
  const pass = ok(json);
  record('[3] apass query', pass, `tier=${tier}`);
}

// [4] POST /atoken/launch
console.log('\n[4] POST /atoken/launch');
let requestId;
{
  const { json } = await api('POST', '/atoken/launch', {
    chain: 'monad-testnet',
    token_name: 'E2E Smoke Token',
    token_symbol: 'E2EST',
    decimals: 6,
    admin_address: DEMO_WALLET,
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
  requestId = json?.data?.requestId;
  const pass = ok(json) && !!requestId;
  record('[4] atoken/launch', pass, `requestId=${requestId}`);
}

// [5] Poll GET /atoken/apply/:requestId until ISSUED
console.log('\n[5] GET /atoken/apply/:requestId (polling)');
let tokenAddress = DEMO_ATOKEN;
if (requestId) {
  let lastStatus = 'UNKNOWN';
  for (let i = 0; i < 15; i++) {
    await sleep(2000);
    const { json } = await api('GET', `/atoken/apply/${requestId}`);
    lastStatus = json?.data?.applyStatus ?? lastStatus;
    tokenAddress = json?.data?.atokenAddress ?? json?.data?.onchain?.token ?? tokenAddress;
    process.stdout.write(`  polling ${i + 1}: ${lastStatus}\r`);
    if (['ISSUED', 'REJECTED', 'ISSUE_FAILED'].includes(lastStatus)) break;
  }
  process.stdout.write('\n');
  const pass = ['ISSUED', 'PENDING', 'APPROVED', 'ISSUING'].includes(lastStatus);
  record('[5] atoken poll', pass, `status=${lastStatus} token=${tokenAddress ?? '—'}`);
}

// [6] POST /market/simulate — eligible wallet (expect code 4)
console.log('\n[6] POST /market/simulate (eligible wallet)');
if (tokenAddress) {
  const { json } = await api('POST', '/market/simulate', {
    chain: 'monad-testnet',
    atoken: tokenAddress,
    address: DEMO_WALLET,
  });
  const code = json?.data?.code;
  const pass = ok(json) && code === 4;
  record('[6] simulate eligible', pass, `verify_apass code=${code}`);
} else {
  record('[6] simulate eligible', false, 'no tokenAddress — skipped');
}

// [7] POST /market/take — pre-trade gate (expect eligible=true)
console.log('\n[7] POST /market/take (pre-trade gate)');
if (tokenAddress) {
  const { json } = await api('POST', '/market/take', {
    chain: 'monad-testnet',
    tokenAddr: tokenAddress,
    buyer: DEMO_WALLET,
    amount: '100',
  });
  const eligible = json?.data?.eligible;
  // code 0000 = eligible; code 0002 = blocked — both are valid API responses
  const pass = json?.code === '0000' && eligible === true;
  record('[7] market/take gate', pass, `eligible=${eligible} code=${json?.code}`);
} else {
  record('[7] market/take gate', false, 'no tokenAddress — skipped');
}

// [8] GET /market/offers
console.log('\n[8] GET /market/offers');
{
  const { json } = await api('GET', '/market/offers');
  const count = Array.isArray(json?.data) ? json.data.length : 0;
  const pass = ok(json);
  record('[8] market/offers', pass, `${count} active offer(s)`);
}

// [9] POST /market/simulate — under-tier wallet (expect code ≠ 4)
console.log('\n[9] POST /market/simulate (under-tier wallet)');
if (tokenAddress) {
  const { json } = await api('POST', '/market/simulate', {
    chain: 'monad-testnet',
    atoken: tokenAddress,
    address: UNDER_TIER_WALLET,
  });
  const code = json?.data?.code;
  const pass = ok(json) && code !== 4;
  record('[9] simulate under-tier', pass, `verify_apass code=${code} (expected ≠ 4)`);
} else {
  record('[9] simulate under-tier', false, 'no tokenAddress — skipped');
}

// Summary
console.log('\n══════════════════════════════════════════════');
for (const l of summary) console.log(l);
console.log('══════════════════════════════════════════════');
console.log(allPass ? '✓ All steps passed' : '✗ Some steps failed');
process.exit(allPass ? 0 : 1);
