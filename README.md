# CleanACE

**Real-world assets, born compliant.** CleanACE issues **CVA** (Cleanverse Verified Assets — the Cooperate API **A-Token**), gated by **CVI / A-Pass**, on Monad Testnet.

Compliance is not a one-time onboarding call: **A-Pass and A-Token checks run on every state-changing action** — off-chain via the Cleanverse adapter and on-chain via transfer hooks + attestor/factory bridge.

## Depth of A-Pass · A-Token integration

1. **A-Pass generate + bind** — `POST /generate_apass` → `ATokenRegistry.bindAPass`
2. **Freeze / restore** — `POST /update_status` → `setStatus` on Monad (explorer-linked)
3. **A-Token launch lifecycle** — `POST /atoken/launch` → poll apply → `ISSUED`
4. **On-chain mint / bind** — `ATokenFactory.createFromApply` (mock) or `bindFromApply` (live)
5. **Transfer pre-check** — `POST /verify_apass` on simulate, take, and portfolio transfer
6. **Compliant ERC-20 hook** — `CompliantRWAToken` → `ComplianceEngine` every transfer
7. **Programmable rules** — min_tier (strictly greater), group, countries, blacklist, pause
8. **Secondary market gate** — `POST /market/take` refuses failed A-Pass buyers
9. **Travel Rule export** — `POST /download_travel_rule`
10. **Live activity feed** — audit events + freeze/mint txs in Compliance Console
11. **Mock ↔ live adapter** — 1:1 Cooperate API v5.6; `CLEANVERSE_MODE` + `pnpm smoke`
12. **Monad testnet deploy** — Registry · Engine · Factory · Market · MockUSDC + ABIs

## Monorepo layout

```
CreanACE_/
  apps/
    web/           Next.js 15 — Landing, Issuer, Marketplace, Portfolio, Compliance
    api/           NestJS — REST + WS, Prisma, Cleanverse adapter, chain bridge
  packages/
    cleanverse/    Cooperate API v5.6 adapter (mock | live)
    shared/        Types, ABIs, deployments
    contracts/     Foundry — Registry, Engine, Token, Factory, Market
  docker/          Postgres 16 + Redis 7
  scripts/         smoke-sandbox.mjs
```

## Quickstart

```bash
pnpm install
docker compose -f docker/docker-compose.yml up -d
cp .env.example .env
# Add DEPLOYER_PRIVATE_KEY / ATTESTOR_PRIVATE_KEY for on-chain freeze+mint
pnpm --filter @cleanace/shared build
pnpm --filter @cleanace/cleanverse build
pnpm --filter @cleanace/api exec prisma generate
pnpm --filter @cleanace/api exec prisma migrate dev --name init
pnpm dev   # web :3000 · api :3001
```

### Contracts

```bash
cd packages/contracts
forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.0.2
forge test
# deploy (funded key required)
pnpm deploy:monad   # writes deployments/monad-testnet.json
pnpm abi:export
```

### Live UAT smoke

```bash
# gitignored .env.sandbox with CLEANVERSE_API_ID + CLEANVERSE_API_KEY
pnpm smoke
```

## Pages

| Route | Purpose |
|-------|---------|
| `/` | Landing, 12-point depth list, judge demo path |
| `/issuer` | Launch wizard → ISSUED → on-chain mint + explorer links |
| `/marketplace` | Assets + offers; take gated by `verify_apass` |
| `/portfolio` | Holdings + compliance-gated transfer |
| `/compliance` | Personas, freeze/restore txs, live feed, contracts |

## Deployed Monad Testnet (chainId 10143)

See `packages/contracts/deployments/monad-testnet.json` and `packages/shared/src/deployments/monad-testnet.ts`.

## License

MIT
