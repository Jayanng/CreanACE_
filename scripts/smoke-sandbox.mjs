// scripts/smoke-sandbox.mjs
// Standalone Cleanverse Cooperate API (UAT) connectivity proof.
// Node 20+ only (built-in crypto + global fetch). No external deps.
// Loads gitignored .env.sandbox. Never hardcode credentials here.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

// ---- tiny .env loader (KEY=VALUE, ignores # comments) ----
function loadEnv(file) {
  const p = path.join(repoRoot, file);
  if (!fs.existsSync(p)) throw new Error(`Missing ${file} at repo root`);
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
loadEnv('.env.sandbox');

const BASE = (process.env.CLEANVERSE_BASE_URL || '').replace(/\/+$/, '');
const API_ID = process.env.CLEANVERSE_API_ID;
const API_KEY = process.env.CLEANVERSE_API_KEY;
if (!BASE || !API_ID || !API_KEY) {
  console.error('Missing CLEANVERSE_BASE_URL / CLEANVERSE_API_ID / CLEANVERSE_API_KEY');
  process.exit(2);
}

// ---- AES/CBC/PKCS5(=PKCS7) with fixed 16 zero-byte IV, key = Base64-decode(api-key) ----
const KEY = Buffer.from(API_KEY, 'base64');
const IV = Buffer.alloc(16, 0);
const AES = KEY.length === 16 ? 'aes-128-cbc' : KEY.length === 24 ? 'aes-192-cbc' : 'aes-256-cbc';

function encrypt(obj) {
  const c = crypto.createCipheriv(AES, KEY, IV);
  const buf = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return buf.toString('base64');
}

async function call(pathname, { method = 'POST', encrypted = false, body } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'api-id': API_ID,
    'X-Request-ID': crypto.randomUUID(),
  };
  let payload;
  if (method !== 'GET') {
    payload = encrypted ? JSON.stringify({ data: encrypt(body) }) : JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${pathname}`, { method, headers, body: payload });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  return { httpStatus: res.status, text, json };
}

const rand = (n) => crypto.randomBytes(32).toString('hex').replace(/[^a-z0-9]/gi, '').slice(0, n);
const DEMO_WALLET = process.env.DEMO_WALLET || '0x28dA8fE27ba7F2fF0e9b3A8Aef4b0f0f73F00F73';
const summary = [];

function ok(code) { return String(code) === '0000'; }

// ---------- [1] verify_apass (PLAIN) ----------
async function step1() {
  const r = await call('/verify_apass', {
    encrypted: false,
    body: {
      chain: 'base',
      atoken: '0x0000000000000000000000000000000000000000',
      address: '0x000000000000000000000000000000000000dEaD',
    },
  });
  const outer = r.json?.code;
  const dataCode = r.json?.data?.code;
  const pass = ok(outer); // dummy token -> data.code likely 1; connectivity is what matters
  console.log(`\n[1] verify_apass  http=${r.httpStatus} outer=${outer} data.code=${dataCode}`);
  if (!r.json) console.log('    raw:', r.text.slice(0, 300));
  summary.push(`[1] verify_apass   : ${pass ? 'PASS' : 'FAIL'} (outer=${outer}, data.code=${dataCode})`);
  return pass;
}

// ---------- [2] generate_apass (ENCRYPTED) ----------
async function step2() {
  const mk = (override) => ({
    customerId: 'CUSTCLEANACE' + rand(6).toUpperCase(),
    expirationTime: 1893456000, // 2030-01-01
    override,
    wallet: { address: DEMO_WALLET, chain: 'base' },
    identityDataList: [{ idType: 'PASSPORT', fullName: 'CleanACE Demo', issuingCountryISO2: 'US' }],
  });
  let r = await call('/generate_apass', { encrypted: true, body: mk(false) });
  if (String(r.json?.code) === '1000') {
    console.log('    code 1000 (group exists) -> retrying with override:true');
    r = await call('/generate_apass', { encrypted: true, body: mk(true) });
  }
  const code = r.json?.code;
  const cvRecordId = r.json?.data?.cvRecordId;
  const tier = r.json?.data?.tier;
  const pass = ok(code);
  console.log(`\n[2] generate_apass http=${r.httpStatus} code=${code} cvRecordId=${cvRecordId} tier=${tier} (${typeof tier})`);
  if (!pass) console.log('    resp:', (r.text || '').slice(0, 400));
  summary.push(`[2] generate_apass : ${pass ? 'PASS' : 'FAIL'} (cvRecordId=${cvRecordId}, tier=${tier})`);
  return pass;
}

// ---------- [3] atoken/launch (ENCRYPTED) + poll ----------
async function step3() {
  const r = await call('/atoken/launch', {
    encrypted: true,
    body: {
      chain: 'base',
      token_name: 'CleanACE Demo RE',
      token_symbol: 'CADRE' + rand(4).replace(/\D/g, '0').slice(0, 4),
      decimals: 6,
      admin_address: DEMO_WALLET,
      rule: { allowed_group: '', allowed_sub_group: '', min_tier: 30, min_sub_tier: 0, is_black_list: false, countries: ['US', 'SG'] },
      icon: 'https://images.cleanverse.com/app/token_icon/USDC.svg',
    },
  });
  const code = r.json?.code;
  const requestId = r.json?.data?.requestId;
  console.log(`\n[3] atoken/launch  http=${r.httpStatus} code=${code} requestId=${requestId}`);
  if (!ok(code) || !requestId) {
    console.log('    resp:', (r.text || '').slice(0, 400));
    summary.push(`[3] atoken/launch  : FAIL (code=${code})`);
    return false;
  }
  let last = 'UNKNOWN';
  for (let i = 0; i < 20; i++) {
    const q = await call(`/atoken/query_apply_status/${requestId}`, { method: 'GET' });
    let d = q.json?.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = {}; } } // data can be "{}"
    last = d?.applyStatus || q.json?.data?.applyStatus || last;
    console.log(`    poll ${i + 1}: applyStatus=${last}`);
    if (['ISSUED', 'REJECTED', 'ISSUE_FAILED'].includes(last)) break;
    await new Promise((s) => setTimeout(s, 3000));
  }
  const pass = ['PENDING', 'APPROVED', 'ISSUING', 'ISSUED'].includes(last);
  summary.push(`[3] atoken/launch  : ${pass ? 'PASS' : 'FAIL'} (requestId=${requestId}, lastStatus=${last})`);
  return pass;
}

// ---------- run ----------
console.log(`Cleanverse UAT smoke test -> ${BASE}`);
let allPass = true;
try { allPass = (await step1()) && allPass; } catch (e) { console.error('[1] threw', e.message); allPass = false; }
try { allPass = (await step2()) && allPass; } catch (e) { console.error('[2] threw', e.message); allPass = false; }
try { allPass = (await step3()) && allPass; } catch (e) { console.error('[3] threw', e.message); allPass = false; }

console.log('\n==================== SUMMARY ====================');
for (const l of summary) console.log(l);
console.log('================================================');
process.exit(allPass ? 0 : 1);
