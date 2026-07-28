/**
 * Provision script — seeds real on-chain data for the demo wallet.
 *
 * What it does:
 *  1. Binds A-Pass for the demo wallet (tier 50, active)
 *  2. Mints MockUSDC to the demo wallet (buyer needs quote token)
 *  3. Mints an A-Token via ATokenFactory.createFromApply
 *  4. Mints A-Token supply to the deployer (initial holder), then transfers
 *     a portion to the demo wallet so portfolio shows a real balance
 *  5. Deployer approves SecondaryMarket + creates a real on-chain offer
 *
 * Usage:
 *   node scripts/provision.mjs
 *
 * Requires: .env (DEPLOYER_PRIVATE_KEY, MONAD_RPC_URL) and .env.deploy
 */

import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..', '..', '..');

// Load env files
function loadEnv(file) {
  try {
    const lines = readFileSync(resolve(root, file), 'utf8').split('\n');
    for (const line of lines) {
      const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
    }
  } catch { /* optional */ }
}
loadEnv('.env');
loadEnv('.env.deploy');

import {
  createPublicClient,
  createWalletClient,
  http,
  getAddress,
  keccak256,
  toBytes,
  toHex,
  stringToBytes,
  parseUnits,
  defineChain,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  ATokenRegistryAbi,
  ATokenFactoryAbi,
  SecondaryMarketAbi,
  MockUSDCAbi,
  CompliantRWATokenAbi,
} from '../../../packages/shared/dist/abis/index.js';

// ── Deployments ──────────────────────────────────────────────────────────────
const ADDRESSES = {
  ATokenRegistry: '0x2A577CADac360b0276Eb6b5c60823D85863Ca588',
  ATokenFactory:  '0xA90ECF67983FFcC9b9a444dbEb4e7332b1dB7F3F',
  SecondaryMarket:'0x76cD8D8B56231F01A311e87bF16E51fD19C4C782',
  MockUSDC:       '0x589fb1235d593bEC80921739E7d6C2442fCaA88D',
};

const DEMO_WALLET = getAddress(
  process.env.DEMO_WALLET || '0x4BEE15169fc3acC6408A0189E425D2cb45DD1f09',
);

const monadTestnet = defineChain({
  id: 10143,
  name: 'Monad Testnet',
  nativeCurrency: { name: 'MON', symbol: 'MON', decimals: 18 },
  rpcUrls: { default: { http: [process.env.MONAD_RPC_URL || 'https://testnet-rpc.monad.xyz'] } },
});

const pk = process.env.DEPLOYER_PRIVATE_KEY || process.env.ATTESTOR_PRIVATE_KEY;
if (!pk || pk.includes('<')) {
  console.error('DEPLOYER_PRIVATE_KEY not set in .env / .env.deploy');
  process.exit(1);
}
const account = privateKeyToAccount(pk.startsWith('0x') ? pk : `0x${pk}`);
const transport = http(process.env.MONAD_RPC_URL || 'https://testnet-rpc.monad.xyz');
const pub = createPublicClient({ chain: monadTestnet, transport });
const wal = createWalletClient({ account, chain: monadTestnet, transport });

console.log(`Deployer: ${account.address}`);
console.log(`Demo wallet: ${DEMO_WALLET}`);

// ── Helpers ───────────────────────────────────────────────────────────────────
function padBytes2(s) {
  const raw = (s || '').slice(0, 2);
  if (!raw) return '0x0000';
  const bytes = toBytes(raw);
  const out = new Uint8Array(2);
  out.set(bytes.slice(0, 2));
  return toHex(out);
}

function encodeCountries(arr) {
  const joined = arr.map(c => c.toUpperCase().slice(0, 2)).join('');
  return toHex(stringToBytes(joined));
}

async function send(label, hash) {
  console.log(`  ${label} → tx ${hash}`);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  console.log(`  ${label} confirmed block ${receipt.blockNumber}`);
  return receipt;
}

// ── Step 1: Bind A-Pass for demo wallet ───────────────────────────────────────
console.log('\n[1] Binding A-Pass for demo wallet...');
const rec = {
  cvRecordId: keccak256(toBytes(`CV_DEMO_${DEMO_WALLET}`)),
  tier: 50,
  subTier: 1,
  group: padBytes2('AC'),
  subGroup: padBytes2(''),
  expirationTime: 1893456000n,
  boundAt: 0n,
  status: 1,
  countries: encodeCountries(['US', 'SG']),
};
const bindHash = await wal.writeContract({
  address: ADDRESSES.ATokenRegistry,
  abi: ATokenRegistryAbi,
  functionName: 'bindAPass',
  args: [DEMO_WALLET, rec],
  account,
  chain: monadTestnet,
});
await send('bindAPass(demoWallet)', bindHash);

// ── Step 2: Ensure deployer A-Pass (issuer eligibility) ───────────────────────
console.log('\n[2] Ensuring deployer A-Pass (issuer eligibility)...');
const deployerRec = await pub.readContract({
  address: ADDRESSES.ATokenRegistry,
  abi: ATokenRegistryAbi,
  functionName: 'getRecord',
  args: [account.address],
});
if (Number(deployerRec.tier) < 1) {
  const h = await wal.writeContract({
    address: ADDRESSES.ATokenRegistry,
    abi: ATokenRegistryAbi,
    functionName: 'bindAPass',
    args: [account.address, {
      cvRecordId: keccak256(toBytes('CV_ISSUER_CLEANACE')),
      tier: 99, subTier: 99,
      group: padBytes2('IS'), subGroup: padBytes2(''),
      expirationTime: 1893456000n, boundAt: 0n, status: 1,
      countries: encodeCountries(['US', 'SG', 'DE']),
    }],
    account, chain: monadTestnet,
  });
  await send('bindAPass(deployer)', h);
} else {
  console.log('  deployer already eligible, skipping');
}

// ── Step 3: Mint MockUSDC to demo wallet ──────────────────────────────────────
console.log('\n[3] Minting MockUSDC to demo wallet...');
const usdcAmount = parseUnits('10000', 6); // 10,000 USDC
const mintHash = await wal.writeContract({
  address: ADDRESSES.MockUSDC,
  abi: MockUSDCAbi,
  functionName: 'mint',
  args: [DEMO_WALLET, usdcAmount],
  account, chain: monadTestnet,
});
await send('mint(MockUSDC → demoWallet)', mintHash);

// ── Step 4: Create A-Token via factory ───────────────────────────────────────
console.log('\n[4] Creating A-Token via ATokenFactory...');

// Ensure deployer has ISSUER_ROLE on the factory
const issuerRole = await pub.readContract({
  address: ADDRESSES.ATokenFactory,
  abi: ATokenFactoryAbi,
  functionName: 'ISSUER_ROLE',
});
const hasIssuer = await pub.readContract({
  address: ADDRESSES.ATokenFactory,
  abi: ATokenFactoryAbi,
  functionName: 'hasRole',
  args: [issuerRole, account.address],
});
if (!hasIssuer) {
  console.log('  Granting ISSUER_ROLE to deployer...');
  const grantHash = await wal.writeContract({
    address: ADDRESSES.ATokenFactory,
    abi: ATokenFactoryAbi,
    functionName: 'grantRole',
    args: [issuerRole, account.address],
    account, chain: monadTestnet,
  });
  await send('grantRole(ISSUER_ROLE)', grantHash);
} else {
  console.log('  Deployer already has ISSUER_ROLE');
}
const REQUEST_ID = `PROVISION_DEMO_${Date.now()}`;
const requestId32 = keccak256(toBytes(REQUEST_ID));
const SUPPLY = 1_000_000n * 10n ** 6n; // 1M tokens, 6 decimals
const rule = {
  minTier: 30, minSubTier: 0,
  allowedGroup: padBytes2(''),
  allowedSubGroup: padBytes2(''),
  lockupUntil: 0n,
  maxHolders: 0,
  travelRuleRequired: false,
  isBlackList: false,
  countries: encodeCountries(['US', 'SG']),
};

// Check if already exists
const existing = await pub.readContract({
  address: ADDRESSES.ATokenFactory,
  abi: ATokenFactoryAbi,
  functionName: 'tokenByRequestId',
  args: [requestId32],
});
let tokenAddr;
if (existing && existing !== '0x0000000000000000000000000000000000000000') {
  tokenAddr = getAddress(existing);
  console.log(`  A-Token already exists: ${tokenAddr}`);
} else {
  const { request: createReq } = await pub.simulateContract({
    address: ADDRESSES.ATokenFactory,
    abi: ATokenFactoryAbi,
    functionName: 'createFromApply',
    args: [requestId32, 'CleanACE RWA Token', 'CVA', SUPPLY, rule, `cleanace://apply/${REQUEST_ID}`],
    account,
  });
  const createHash = await wal.writeContract(createReq);
  await send('createFromApply', createHash);
  tokenAddr = getAddress(await pub.readContract({
    address: ADDRESSES.ATokenFactory,
    abi: ATokenFactoryAbi,
    functionName: 'tokenByRequestId',
    args: [requestId32],
  }));
  console.log(`  A-Token deployed: ${tokenAddr}`);
}

// ── Step 5: Transfer A-Token portion to demo wallet ──────────────────────────
console.log('\n[5] Transferring A-Token to demo wallet...');
const DEMO_AMOUNT = 250_000n * 10n ** 6n; // 250k tokens
const transferHash = await wal.writeContract({
  address: tokenAddr,
  abi: CompliantRWATokenAbi,
  functionName: 'transfer',
  args: [DEMO_WALLET, DEMO_AMOUNT],
  account, chain: monadTestnet,
});
await send('transfer(CVA → demoWallet)', transferHash);

// ── Step 6: Create on-chain offer ─────────────────────────────────────────────
console.log('\n[6] Creating on-chain offer in SecondaryMarket...');

// SecondaryMarket contract receives tokens as escrow — it needs an A-Pass
// so the compliance hook (TO eligibility check) doesn't block the transfer.
const marketRec = await pub.readContract({
  address: ADDRESSES.ATokenRegistry,
  abi: ATokenRegistryAbi,
  functionName: 'getRecord',
  args: [ADDRESSES.SecondaryMarket],
});
if (Number(marketRec.tier) < 1) {
  console.log('  Binding A-Pass for SecondaryMarket contract (escrow eligibility)...');
  const mh = await wal.writeContract({
    address: ADDRESSES.ATokenRegistry,
    abi: ATokenRegistryAbi,
    functionName: 'bindAPass',
    args: [ADDRESSES.SecondaryMarket, {
      cvRecordId: keccak256(toBytes('CV_SECONDARY_MARKET_ESCROW')),
      tier: 99, subTier: 99,
      group: padBytes2(''), subGroup: padBytes2(''),
      expirationTime: 1893456000n, boundAt: 0n, status: 1,
      countries: encodeCountries(['US', 'SG', 'DE', 'GB', 'JP']),
    }],
    account, chain: monadTestnet,
  });
  await send('bindAPass(SecondaryMarket)', mh);
} else {
  console.log('  SecondaryMarket already has A-Pass, skipping');
}
const OFFER_AMOUNT = 100_000n * 10n ** 6n;       // 100k tokens for sale
const PRICE_PER_UNIT = 1_050_000_000_000_000n;   // 1.05 USDC per token (scaled 1e18)

// Deployer approves SecondaryMarket to pull A-Tokens
const approveHash = await wal.writeContract({
  address: tokenAddr,
  abi: CompliantRWATokenAbi,
  functionName: 'approve',
  args: [ADDRESSES.SecondaryMarket, OFFER_AMOUNT],
  account, chain: monadTestnet,
});
await send('approve(CVA → SecondaryMarket)', approveHash);

const offerHash = await wal.writeContract({
  address: ADDRESSES.SecondaryMarket,
  abi: SecondaryMarketAbi,
  functionName: 'createOffer',
  args: [tokenAddr, OFFER_AMOUNT, PRICE_PER_UNIT, ADDRESSES.MockUSDC],
  account, chain: monadTestnet,
});
await send('createOffer', offerHash);

const nextId = await pub.readContract({
  address: ADDRESSES.SecondaryMarket,
  abi: SecondaryMarketAbi,
  functionName: 'nextOfferId',
});
console.log(`  Offer created, offerId = ${Number(nextId) - 1}`);

// ── Summary ───────────────────────────────────────────────────────────────────
console.log('\n✅ Provisioning complete');
console.log(`   A-Token:     ${tokenAddr}`);
console.log(`   Demo wallet: ${DEMO_WALLET}`);
console.log(`   MockUSDC:    ${ADDRESSES.MockUSDC}`);
console.log(`   Market:      ${ADDRESSES.SecondaryMarket}`);
console.log(`   Offer ID:    ${Number(nextId) - 1}`);
console.log('\nAdd to .env if not already set:');
console.log(`   DEMO_WALLET=${DEMO_WALLET}`);
