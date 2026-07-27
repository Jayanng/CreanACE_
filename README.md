# CleanACE

**Real-world assets, born compliant.** CleanACE issues **CVA** (Cleanverse Verified Assets — the Cooperate API **A-Token**), gated by **CVI / A-Pass**, on Monad Testnet.

## Monorepo layout

```
CreanACE_/
  apps/
    web/           Next.js 15 — Landing, Issuer, Marketplace, Portfolio, Compliance
    api/           NestJS — REST + WS, Prisma, Cleanverse adapter
  packages/
    cleanverse/    Cooperate API v5.6 adapter (mock | live)  ✅ tested
    shared/        Shared TS types
    contracts/     Foundry — Registry, Engine, Token, Factory, Market
  docker/          Postgres 16 + Redis 7
  scripts/         smoke-sandbox.mjs
```

## Quickstart

```bash
# 1. Install
pnpm install

# 2. Infra
docker compose -f docker/docker-compose.yml up -d

# 3. Env
cp .env.example .env

# 4. DB (optional for mock-only UI work)
pnpm --filter @cleanace/api exec prisma generate
pnpm --filter @cleanace/api exec prisma migrate dev --name init

# 5. Dev — web :3000, api :3001
pnpm dev
```

### Contracts (Foundry)

```bash
cd packages/contracts
forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.0.2 --no-commit
forge test -vvv
```

### Cleanverse adapter tests

```bash
pnpm --filter @cleanace/cleanverse test
```

### Sandbox smoke (live UAT)

Put keys in gitignored `.env.sandbox`, then:

```bash
pnpm smoke
```

## Pages

| Route | Purpose |
|-------|---------|
| `/` | Landing + A-Pass / A-Token pitch |
| `/issuer` | Launch A-Token wizard → `POST /atoken/launch` |
| `/marketplace` | Asset grid + eligibility via `POST /market/simulate` |
| `/portfolio` | Holdings (stub) |
| `/compliance` | Judge simulation panel (personas, freeze, travel rule) |
| `/kitchen-sink` | Badge states |

## License

MIT
