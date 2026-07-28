# CleanACE

**Real-world assets, born compliant.** CleanACE issues **CVA** (Cleanverse Verified Assets — the Cooperate API **A-Token**), gated by **CVI / A-Pass**, on Monad Testnet.

Compliance is not a one-time onboarding call: **A-Pass and A-Token checks run on every state-changing action** — off-chain via the Cleanverse adapter and on-chain via transfer hooks + attestor/factory bridge.

---

## The problem

Tokenized RWAs fail in production when **any wallet can receive the asset**. Institutions need:

| Who | Pain today | CleanACE value |
|-----|------------|----------------|
| **Issuer** | Custom compliance stacks per product | Launch A-Token with rules at issuance (`/atoken/launch`) |
| **Investor** | Silent reverts, no eligibility preview | Live `verify_apass` codes (1–4) before trade |
| **Compliance** | Freeze & audit trail after the fact | Freeze → on-chain `setStatus` + live feed + Travel Rule |

Without **CVI / A-Pass** gates and **CVA / A-Token** rules, secondary markets create regulatory and settlement risk. CleanACE makes eligibility the default path—not an afterthought.

---

## 90-day pilot shape (institutions)

1. **One issuer** issues **one A-Token** with `min_tier`, countries, blacklist mode.
2. **A-Pass** investors on Cleanverse; wallets bound on Monad via attestor.
3. **Secondary transfers** only when `POST /verify_apass` returns **code 4**.
4. **Compliance officer** freezes a wallet → `POST /update_status` + on-chain status + explorer proof.
5. **Auditor** exports Travel Rule metadata for a settlement hash.

Success metric: every take/transfer either settles with code **4** or fails with an exact nested verification code (**2** no pass, **3** frozen/under-tier).

---

## Depth of A-Pass · A-Token integration

1. **A-Pass generate + bind** — `POST /generate_apass` → `ATokenRegistry.bindAPass`
2. **Freeze / restore** — `POST /update_status` → `setStatus` on Monad (explorer-linked)
3. **A-Token launch lifecycle** — `POST /atoken/launch` → poll apply → `ISSUED`
4. **On-chain mint / bind** — `ATokenFactory.createFromApply` (mock) or `bindFromApply` (live)
5. **Transfer pre-check** — `POST /verify_apass` on simulate, take, and portfolio transfer (from + to)
6. **Compliant ERC-20 hook** — `CompliantRWAToken` → `ComplianceEngine` every transfer
7. **Programmable rules** — min_tier (**strictly greater**), group, countries, blacklist, pause
8. **Secondary market gate** — `POST /market/take` refuses failed A-Pass buyers
9. **Travel Rule export** — `POST /download_travel_rule`
10. **Live activity feed** — API audit events + chain indexer in Compliance Console
11. **Mock ↔ live adapter** — 1:1 Cooperate API v5.6; `CLEANVERSE_MODE` + `pnpm smoke`
12. **Monad testnet deploy** — Registry · Engine · Factory · Market · MockUSDC + ABIs

---

## 5-minute judge demo path

Connect MetaMask to Monad Testnet (chainId 10143) before starting.

| # | Where | What to show |
|---|--------|--------------|
| 1 | `/compliance` | Pick **Under-Tier** persona → Simulate → code **3**. Pick **Frozen/REVO** → Freeze A-Pass → MonadVision tx link appears. |
| 2 | `/issuer` | Connect wallet → Issue New A-Token → watch `requestId` → **ISSUED** → on-chain mint tx + token address link. |
| 3 | `/marketplace` | Select issued A-Token → Execute trade → `verify_apass` code **4** → MetaMask signs `approve` (step 1/2) then `takeOffer` (step 2/2). |
| 4 | `/portfolio` | Holdings load from live `balanceOf`. Enter under-tier address → Send → FAIL (code 2/3). Enter eligible address → MetaMask signs ERC-20 transfer. |

---

## Monorepo layout

```
CreanACE_/
  apps/
    web/           Next.js 15 — Landing, Issuer, Marketplace, Portfolio, Compliance
    api/           NestJS — REST + WS, Prisma, Cleanverse, chain bridge, indexer
  packages/
    cleanverse/    Cooperate API v5.6 adapter (mock | live)
    shared/        Types, ABIs, deployments
    contracts/     Foundry — Registry, Engine, Token, Factory, Market
  docker/          Optional local Postgres + Redis (not required)
  scripts/         smoke-sandbox.mjs
```

---

## Database (no Docker required)

The API uses **PostgreSQL via Prisma**. Preferred setup for this team:

### Neon (recommended)

1. Create a free project at [neon.tech](https://neon.tech) (Auth can stay **off** — you only need Postgres).
2. Copy **two** connection strings from **Connect**:

| Env var | Which Neon string | Used for |
|---------|-------------------|----------|
| `DATABASE_URL` | **Pooled** host (`…-pooler…`) | App / Prisma Client queries |
| `DIRECT_URL` | **Direct** host (no `-pooler`) | `prisma migrate` / introspect |

3. Query params that work with Node/Prisma:

```env
# Pooled — serverless-friendly PgBouncer
DATABASE_URL=postgresql://USER:PASSWORD@ep-xxx-pooler.REGION.aws.neon.tech/neondb?sslmode=require&pgbouncer=true&connect_timeout=15

# Direct — migrations
DIRECT_URL=postgresql://USER:PASSWORD@ep-xxx.REGION.aws.neon.tech/neondb?sslmode=require&connect_timeout=15
```

**Do not** use `channel_binding=require` in these URLs — it breaks many Node/Prisma clients.

Prisma schema (`apps/api/prisma/schema.prisma`):

```prisma
datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")
  directUrl = env("DIRECT_URL")
}
```

Put the same vars in **repo root** `.env` and (for Prisma CLI cwd) `apps/api/.env`. Both are gitignored. Nest loads env early via `apps/api/src/load-env.ts`.

### Optional: Docker / local Postgres

If you prefer local infra instead of Neon:

```bash
docker compose -f docker/docker-compose.yml up -d   # Postgres 16 (+ Redis unused)
# DATABASE_URL=postgresql://postgres:postgres@localhost:5432/cleanace
# DIRECT_URL can equal DATABASE_URL for a single local instance
```

Redis is in compose for future use only — **not required** by the app today.

---

## Quickstart

```bash
pnpm install
cp .env.example .env
# Edit .env: DATABASE_URL + DIRECT_URL (Neon)
# Required: NEXT_PUBLIC_DEMO_ATOKEN=<CVA address from provision.mjs>
# Optional: .env.deploy with ATTESTOR/DEPLOYER keys for on-chain freeze+mint
# Optional: .env.sandbox for Cleanverse live smoke

pnpm --filter @cleanace/shared build
pnpm --filter @cleanace/cleanverse build
pnpm --filter @cleanace/api exec prisma generate
# run migrate from apps/api so local .env is picked up:
cd apps/api && pnpm exec prisma migrate dev --name init && cd ../..

pnpm dev   # web :3000 · api :3001
```

| Service | URL |
|---------|-----|
| Web | http://localhost:3000 |
| API health | http://localhost:3001/healthz |

Healthz reports: `cleanverseMode`, `chainBridge`, `indexer` (last block), deployed contract addresses.

### Env files (all gitignored except `.env.example`)

| File | Purpose |
|------|---------|
| `.env` | App defaults: DB, Cleanverse mode, chain IDs, public URLs, `NEXT_PUBLIC_DEMO_ATOKEN` |
| `apps/api/.env` | Same DB URLs for Prisma CLI (cwd = `apps/api`) |
| `.env.deploy` | Monad `DEPLOYER_*` / `ATTESTOR_*` keys for chain bridge |
| `.env.sandbox` | Cleanverse UAT keys for `pnpm smoke`: `CLEANVERSE_API_ID`, `CLEANVERSE_API_KEY`, `CLEANVERSE_BASE_URL`, `DEMO_WALLET` (`CLEANVERSE_MODE=live`) |

Key env vars:

```env
CLEANVERSE_MODE=mock                  # or live
NEXT_PUBLIC_API_URL=http://localhost:3001
NEXT_PUBLIC_CHAIN_ID=10143
NEXT_PUBLIC_MONAD_RPC=https://testnet-rpc.monad.xyz
NEXT_PUBLIC_DEMO_ATOKEN=0xE4ce4A50b21f03A80f9c23fC658E2038E220D1e2  # CVA from provision.mjs
MONAD_RPC_URL=https://testnet-rpc.monad.xyz
DEPLOYER_PRIVATE_KEY=0x...            # funded Monad key
ATTESTOR_PRIVATE_KEY=0x...            # can equal DEPLOYER_PRIVATE_KEY
DEPLOYER_ADDRESS=0x1752cF1A7321bCbD66Ace5eF00AC237C84F3Fe53
ATTESTOR_ADDRESS=0x1752cF1A7321bCbD66Ace5eF00AC237C84F3Fe53
DEMO_WALLET=0x4BEE15169fc3acC6408A0189E425D2cb45DD1f09
```

> `NEXT_PUBLIC_DEMO_ATOKEN` is baked in at build time. Re-run `pnpm --filter @cleanace/web build` after changing it.

### Contracts

```bash
cd packages/contracts
# if libs missing: forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.0.2 --no-commit
forge test -vvv          # 27 tests
pnpm deploy:monad        # needs funded key in .env.deploy
pnpm abi:export          # → packages/shared/src/abis
```

### Live UAT smoke

```bash
# .env.sandbox: CLEANVERSE_API_ID, CLEANVERSE_API_KEY, DEMO_WALLET, BASE URL
pnpm smoke
```

### Demo provisioning

Run once before a judge demo to seed a live A-Token, A-Pass, and market offer:

```bash
# API must be running (pnpm dev)
node scripts/provision.mjs
# Prints: NEXT_PUBLIC_DEMO_ATOKEN=0x...
# Paste into .env, then:
pnpm --filter @cleanace/web build
```

What it does: binds `DEMO_WALLET` A-Pass on Monad → launches A-Token → polls until ISSUED → on-chain mint → seeds one open offer on SecondaryMarket.

### Tests

```bash
pnpm --filter @cleanace/cleanverse test   # 10/10 adapter tests ✓
pnpm --filter @cleanace/api exec tsc --noEmit  # 0 errors ✓
pnpm --filter @cleanace/web build         # next build clean ✓
pnpm --filter @cleanace/contracts test    # forge suite
```

### Dependency notes

- **`@wagmi/core` pinned to `2.22.1`** in `apps/web/package.json` — `wagmi@2.19.5` bundles `@wagmi/core@2.22.1` internally; the default `^3.6.4` range pulls a mismatched version that breaks the `CreateConnectorFn` type and causes `injected()` connector errors. The pin keeps both in sync.

---

## Pages

| Route | Purpose |
|-------|---------|
| `/` | Problem, pilot, 12-point depth, demo path |
| `/issuer` | Wallet-gated launch → ISSUED → on-chain mint + explorer links |
| `/marketplace` | Assets + live offers; take gated by `verify_apass` → MetaMask signs `approve` + `takeOffer` |
| `/portfolio` | Live `balanceOf` holdings; compliance-gated ERC-20 transfer via MetaMask |
| `/compliance` | Persona simulation, freeze/restore with Monad txs, live audit feed, indexer status, contracts |

---

## Deployed Monad Testnet (chainId 10143)

| Contract | Address |
|----------|---------|
| ATokenRegistry | [`0x2A577CADac360b0276Eb6b5c60823D85863Ca588`](https://testnet.monadvision.com/address/0x2A577CADac360b0276Eb6b5c60823D85863Ca588) |
| AuditEmitter | [`0x106e95101339b5FC9b607977C669b95049eaeAe9`](https://testnet.monadvision.com/address/0x106e95101339b5FC9b607977C669b95049eaeAe9) |
| ComplianceEngine | [`0xa4C6134ef77A4762efC08E8DC51a2aBE3F6763BE`](https://testnet.monadvision.com/address/0xa4C6134ef77A4762efC08E8DC51a2aBE3F6763BE) |
| ATokenFactory | [`0xA90ECF67983FFcC9b9a444dbEb4e7332b1dB7F3F`](https://testnet.monadvision.com/address/0xA90ECF67983FFcC9b9a444dbEb4e7332b1dB7F3F) |
| SecondaryMarket | [`0x76cD8D8B56231F01A311e87bF16E51fD19C4C782`](https://testnet.monadvision.com/address/0x76cD8D8B56231F01A311e87bF16E51fD19C4C782) |
| MockUSDC | [`0x589fb1235d593bEC80921739E7d6C2442fCaA88D`](https://testnet.monadvision.com/address/0x589fb1235d593bEC80921739E7d6C2442fCaA88D) |
| Deployer / Attestor | `0x1752cF1A7321bCbD66Ace5eF00AC237C84F3Fe53` |

Source: `packages/shared/src/deployments/monad-testnet.ts` · [MonadVision](https://testnet.monadvision.com)

---

## Architecture

```
Web (Next :3000) ──REST/WS──► API (Nest :3001)
                                 │
                    ┌────────────┼────────────────┐
                    ▼            ▼                ▼
               Cleanverse    Prisma          Chain (viem)
               mock | live   Postgres        Registry / Factory
                             Neon pooler         │
                    ▲        (+ DIRECT migrate)  │
                    └──────── Indexer ◄──────────┘
                         (≤100 block batches — Monad RPC limit)
```

- **Adapter** 1:1 Cooperate API v5.6 — flip `CLEANVERSE_MODE=live` without route changes.
- **`requestId`** joins Cleanverse issuance and on-chain token (create vs bind).
- **Indexer** resumes `IndexerState.lastProcessedBlock`; set `INDEXER_DISABLED=1` to turn off.
- **Chain bridge** needs `ATTESTOR_PRIVATE_KEY` or `DEPLOYER_PRIVATE_KEY` (from `.env` / `.env.deploy`).

### Roadmap (post-hackathon)

1. Production Cleanverse credentials + IP allowlist + webhook HTTPS
2. Multi-issuer org model + role-gated routes
3. Hardened indexer (reorgs, alerts)
4. SOC2-oriented audit export packs

### Scalability notes

- **Webhook over polling** — the webhook endpoint (`POST /webhooks/atoken-apply`) is already wired and HMAC-verified. In production, replace the frontend poll loop with a Cleanverse webhook push to eliminate the 12-iteration status loop entirely.
- **Horizontal API scaling** — the NestJS API is stateless except for the in-memory `launchMeta` / `minted` maps in `ChainService`. Moving these to a Redis or Postgres-backed store (one row per `requestId`) makes the API horizontally scalable behind a load balancer with no sticky sessions.
- **Indexer sharding** — the chain indexer runs as a singleton (`INDEXER_DISABLED=1` to turn off). For multi-chain or high-throughput deployments, extract it to a separate worker process and fan out by contract address range.
- **Offer reads** — `activeOffers()` now fetches all offer slots in parallel (`Promise.all`). For markets with hundreds of offers, replace with a subgraph or event-log cache keyed by `OfferCreated` / `OfferTaken` events (already indexed by the indexer).
- **DB connection** — Neon pooler (`pgbouncer=true`) handles serverless bursts. For sustained load, switch `DATABASE_URL` to a dedicated Postgres instance and remove the `pgbouncer` param.

---

## License

MIT
