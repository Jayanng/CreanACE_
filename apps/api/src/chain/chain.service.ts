import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  keccak256,
  parseUnits,
  stringToBytes,
  toBytes,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
  type Account,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { defineChain } from 'viem';
import {
  ATokenFactoryAbi,
  ATokenRegistryAbi,
  ComplianceEngineAbi,
  CompliantRWATokenAbi,
  SecondaryMarketAbi,
  monadTestnetDeployments,
} from '@cleanace/shared';
import type { ComplianceRule } from '@cleanace/cleanverse';
import { PrismaService } from '../prisma/prisma.service';
import {
  InvalidBoundaryInputError,
  parseExpirationSec,
  parseOnChainRule,
  parseUint8,
} from './validators';

/**
 * Demo fixtures use mnemonic-like labels (0xACCR…, 0xREVO…) that are not valid hex.
 * Map any non-hex / unchecksummable address to a deterministic EVM address for on-chain ops.
 */
export function toChainAddress(addr: string): Address {
  const raw = addr.trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(raw)) {
    try {
      return getAddress(raw);
    } catch {
      /* fall through to hash */
    }
  }
  const digest = keccak256(toBytes(raw.toLowerCase()));
  return getAddress(`0x${digest.slice(-40)}`);
}

export type OnChainRules = {
  minTier: number;
  minSubTier: number;
  allowedGroup: Hex;
  allowedSubGroup: Hex;
  lockupUntil: bigint;
  maxHolders: number;
  travelRuleRequired: boolean;
  isBlackList: boolean;
  countries: Hex;
};

export type LaunchMintMeta = {
  requestId: string;
  tokenName: string;
  tokenSymbol: string;
  adminAddress: Address;
  rule: ComplianceRule;
  chain: string;
  flowType: string;
  initialSupply?: bigint;
  custodyURI?: string;
  /** Human USDC price per whole token (6dp A-Token), e.g. "1.05" → pricePerUnit 1.05e18 */
  listPriceUsdc?: string;
  /** Human whole-token amount to list, e.g. "100000" */
  listAmount?: string;
  /** Default true — post SecondaryMarket.createOffer after mint when we hold balance */
  autoList?: boolean;
};

export type MarketListingResult = {
  action: 'listed' | 'skip';
  offerId?: number;
  amount?: string;
  pricePerUnit?: string;
  txHash?: Hex;
  reason?: string;
};

export type MintResult = {
  action: 'create' | 'bind' | 'skip';
  token?: Address;
  txHash?: Hex;
  reason?: string;
  listing?: MarketListingResult;
};

const ERC20_APPROVE_ABI = [
  {
    type: 'function',
    name: 'approve',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;

export type MintInput = {
  requestId: string;
  atokenAddress?: string | null;
  tokenName?: string;
  tokenSymbol?: string;
  mode?: 'mock' | 'live';
  rule?: ComplianceRule;
};

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as const;

const monadTestnet = defineChain({
  id: monadTestnetDeployments.chainId,
  name: 'Monad Testnet',
  nativeCurrency: { name: 'MON', symbol: 'MON', decimals: 18 },
  rpcUrls: {
    default: {
      http: [process.env.MONAD_RPC_URL ?? monadTestnetDeployments.rpcUrl],
    },
  },
});

function padBytes2(s: string | undefined): Hex {
  const raw = (s ?? '').slice(0, 2);
  if (!raw) return '0x0000';
  const bytes = toBytes(raw);
  const out = new Uint8Array(2);
  out.set(bytes.slice(0, 2));
  return toHex(out);
}

function encodeCountries(countries: string[] | undefined): Hex {
  if (!countries?.length) return '0x';
  const joined = countries
    .map((c) => c.toUpperCase().slice(0, 2))
    .filter((c) => c.length === 2)
    .join('');
  return toHex(stringToBytes(joined));
}

function toRequestIdBytes32(requestId: string): Hex {
  return keccak256(toBytes(requestId));
}

function ruleToOnChain(rule: ComplianceRule): OnChainRules {
  return {
    minTier: rule.min_tier,
    minSubTier: rule.min_sub_tier,
    allowedGroup: padBytes2(rule.allowed_group),
    allowedSubGroup: padBytes2(rule.allowed_sub_group),
    lockupUntil: 0n,
    maxHolders: 0,
    travelRuleRequired: false,
    isBlackList: Boolean(rule.is_black_list),
    countries: encodeCountries(rule.countries),
  };
}

function defaultRule(): ComplianceRule {
  return {
    allowed_group: '',
    allowed_sub_group: '',
    min_tier: 30,
    min_sub_tier: 0,
    is_black_list: false,
    countries: ['US', 'SG'],
  };
}

@Injectable()
export class ChainService implements OnModuleInit {
  private readonly log = new Logger(ChainService.name);
  private publicClient: PublicClient | null = null;
  private walletClient: WalletClient | null = null;
  private account: Account | null = null;
  private enabled = false;

  /** requestId → launch params for mint */
  private readonly launchMeta = new Map<string, LaunchMintMeta>();
  /** requestIds already minted on-chain (best-effort in-memory cache) */
  private readonly minted = new Map<string, Address>();
  /**
   * requestIds with an in-flight mint promise (C1).
   * Concurrent calls for the same requestId share the same promise; once the
   * first call settles, the map entry is removed in `.finally()`. Future calls
   * short-circuit via the `minted` cache (or run again if the previous attempt
   * returned skip-without-token).
   */
  private readonly inflightMint = new Map<string, Promise<MintResult>>();

  readonly addresses = monadTestnetDeployments;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    const pk =
      process.env.ATTESTOR_PRIVATE_KEY ||
      process.env.DEPLOYER_PRIVATE_KEY ||
      '';
    if (!pk || pk.includes('<') || pk.length < 10) {
      this.log.warn(
        'No ATTESTOR/DEPLOYER private key — on-chain freeze/mint disabled (set in .env or .env.deploy)',
      );
      return;
    }
    try {
      const key = (pk.startsWith('0x') ? pk : `0x${pk}`) as Hex;
      this.account = privateKeyToAccount(key);
      this.publicClient = createPublicClient({
        chain: monadTestnet,
        transport: http(process.env.MONAD_RPC_URL ?? monadTestnetDeployments.rpcUrl),
      });
      this.walletClient = createWalletClient({
        account: this.account,
        chain: monadTestnet,
        transport: http(process.env.MONAD_RPC_URL ?? monadTestnetDeployments.rpcUrl),
      });
      this.enabled = true;
      this.log.log(
        `Chain bridge ready · signer=${this.account.address} · registry=${this.addresses.ATokenRegistry}`,
      );
    } catch (e) {
      this.log.error(`Chain bridge init failed: ${(e as Error).message}`);
    }
  }

  get isEnabled() {
    return this.enabled;
  }

  get signerAddress(): Address | null {
    return this.account?.address ?? null;
  }

  // ── On-chain reads (no signer required, only publicClient) ──────────────

  /** ERC-20 metadata for a CompliantRWAToken / MockUSDC. Null if unreadable. */
  async tokenMeta(
    token: string,
  ): Promise<{ name: string; symbol: string; decimals: number } | null> {
    if (!this.publicClient) return null;
    if (!/^0x[0-9a-fA-F]{40}$/.test(token)) return null;
    const address = getAddress(token);
    try {
      const [name, symbol, decimals] = await Promise.all([
        this.publicClient.readContract({
          address,
          abi: CompliantRWATokenAbi,
          functionName: 'name',
        }) as Promise<string>,
        this.publicClient.readContract({
          address,
          abi: CompliantRWATokenAbi,
          functionName: 'symbol',
        }) as Promise<string>,
        this.publicClient.readContract({
          address,
          abi: CompliantRWATokenAbi,
          functionName: 'decimals',
        }) as Promise<number>,
      ]);
      return { name, symbol, decimals: Number(decimals) };
    } catch (e) {
      this.log.warn(`tokenMeta(${token}) failed: ${(e as Error).message}`);
      return null;
    }
  }

  /** Raw ERC-20 balance (base units) for a holder. 0n if unreadable. */
  async balanceOf(token: string, holder: string): Promise<bigint> {
    if (!this.publicClient) return 0n;
    if (!/^0x[0-9a-fA-F]{40}$/.test(token)) return 0n;
    const chainHolder = toChainAddress(holder);
    try {
      const bal = await this.publicClient.readContract({
        address: getAddress(token),
        abi: CompliantRWATokenAbi,
        functionName: 'balanceOf',
        args: [chainHolder],
      });
      return bal as bigint;
    } catch (e) {
      this.log.warn(`balanceOf(${token}, ${holder}) failed: ${(e as Error).message}`);
      return 0n;
    }
  }

  /** Current chain tip block number. 0 if chain unreachable. */
  async currentBlock(): Promise<number> {
    if (!this.publicClient) return 0;
    try {
      return Number(await this.publicClient.getBlockNumber());
    } catch {
      return 0;
    }
  }

  /** Read every active offer from SecondaryMarket (ids 1..nextOfferId-1) in parallel. */
  async activeOffers(): Promise<
    Array<{
      offerId: number;
      seller: Address;
      token: Address;
      amount: string;
      pricePerUnit: string;
      quote: Address;
      active: boolean;
    }>
  > {
    if (!this.publicClient) return [];
    try {
      const next = (await this.publicClient.readContract({
        address: this.addresses.SecondaryMarket as Address,
        abi: SecondaryMarketAbi,
        functionName: 'nextOfferId',
      })) as bigint;

      const ids = Array.from({ length: Number(next) - 1 }, (_, i) => BigInt(i + 1));
      if (ids.length === 0) return [];

      const results = await Promise.all(
        ids.map((i) =>
          (this.publicClient!.readContract({
            address: this.addresses.SecondaryMarket as Address,
            abi: SecondaryMarketAbi,
            functionName: 'offers',
            args: [i],
          }) as Promise<readonly [Address, Address, bigint, bigint, Address, boolean]>).then(
            (o) => ({ id: i, o }),
          ),
        ),
      );

      return results
        .filter(({ o }) => o[5])
        .map(({ id, o }) => {
          const [seller, token, amount, pricePerUnit, quote, active] = o;
          return {
            offerId: Number(id),
            seller,
            token,
            amount: amount.toString(),
            pricePerUnit: pricePerUnit.toString(),
            quote,
            active,
          };
        });
    } catch (e) {
      this.log.warn(`activeOffers read failed: ${(e as Error).message}`);
      return [];
    }
  }

  /**
   * Authoritative on-chain eligibility preview for a prospective trade.
   * Simulates `ComplianceEngine.checkTransfer(token, from→to, amount)` — the
   * SAME gate `CompliantRWAToken._update` enforces when the buyer signs
   * `takeOffer`. Used as a fallback when Cleanverse `verify_apass` returns
   * code 1 ("atoken not exist") for a bridge-minted A-Token that was created
   * via ATokenFactory (real on-chain token, but never registered with
   * Cleanverse). `from` defaults to the SecondaryMarket escrow (the actual
   * sender on a fill). Returns null if the chain is unreachable so callers can
   * fall back to the Cleanverse verdict.
   */
  async previewTransfer(
    token: string,
    to: string,
    amount: bigint,
    from?: string,
  ): Promise<{ ok: boolean; reason: string } | null> {
    if (!this.publicClient) return null;
    if (!/^0x[0-9a-fA-F]{40}$/.test(token)) return null;
    const fromAddr = from
      ? toChainAddress(from)
      : (this.addresses.SecondaryMarket as Address);
    try {
      const { result } = await this.publicClient.simulateContract({
        address: this.addresses.ComplianceEngine as Address,
        abi: ComplianceEngineAbi,
        functionName: 'checkTransfer',
        args: [getAddress(token), fromAddr, toChainAddress(to), amount],
        account: fromAddr,
      });
      const [ok, reasonHex] = result as readonly [boolean, Hex];
      // bytes32 → trimmed ASCII (e.g. "OK", "TO_INELIGIBLE", "LOCKUP").
      let reason = 'OK';
      try {
        const decoded = Buffer.from(reasonHex.slice(2), 'hex')
          .toString('utf8')
          .replace(/\0+$/, '');
        if (decoded) reason = decoded;
      } catch {
        reason = reasonHex;
      }
      return { ok, reason };
    } catch (e) {
      this.log.warn(`previewTransfer(${token}) failed: ${(e as Error).message}`);
      return null;
    }
  }

  rememberLaunch(meta: LaunchMintMeta) {
    // Validate the rule at the api→viem boundary so a later runMintOrBind
    // reads a canonical shape (audit D1–D3). Throws on invalid input.
    const validated: LaunchMintMeta = {
      ...meta,
      rule: parseOnChainRule(meta.rule),
    };
    this.launchMeta.set(validated.requestId, validated);
    // Write-through to Postgres so the rule + listing params survive an API
    // restart between launch and issuance. Fire-and-forget: the in-memory
    // cache covers the same-process happy path; DB is the restart-safety net.
    void this.persistLaunchMeta(validated);
  }

  /** Upsert launch meta to Postgres (best-effort — DB optional during scaffold). */
  private async persistLaunchMeta(meta: LaunchMintMeta): Promise<void> {
    try {
      const data = {
        flowType: meta.flowType,
        chain: meta.chain,
        tokenName: meta.tokenName,
        tokenSymbol: meta.tokenSymbol,
        adminAddress: meta.adminAddress,
        rule: meta.rule as unknown as object,
        initialSupply: meta.initialSupply?.toString() ?? null,
        custodyURI: meta.custodyURI ?? null,
        listPriceUsdc: meta.listPriceUsdc ?? null,
        listAmount: meta.listAmount ?? null,
        autoList: meta.autoList !== false,
      };
      await this.prisma.launchMeta.upsert({
        where: { requestId: meta.requestId },
        create: { requestId: meta.requestId, ...data },
        update: data,
      });
    } catch (e) {
      this.log.warn(
        `persistLaunchMeta failed for ${meta.requestId}: ${(e as Error).message}`,
      );
    }
  }

  /**
   * Resolve launch meta for a requestId: in-memory cache first, then rehydrate
   * from Postgres after a restart. Returns undefined if never persisted.
   */
  private async loadLaunchMeta(requestId: string): Promise<LaunchMintMeta | undefined> {
    const cached = this.launchMeta.get(requestId);
    if (cached) return cached;
    try {
      const row = await this.prisma.launchMeta.findUnique({ where: { requestId } });
      if (!row) return undefined;
      const hydrated: LaunchMintMeta = {
        requestId: row.requestId,
        tokenName: row.tokenName,
        tokenSymbol: row.tokenSymbol,
        adminAddress: row.adminAddress as Address,
        // Re-validate on the way out of the DB (LOW-2): a stored blob could be
        // stale/malformed; parseOnChainRule is idempotent on canonical data.
        rule: parseOnChainRule(row.rule as unknown as ComplianceRule),
        chain: row.chain,
        flowType: row.flowType,
        initialSupply: row.initialSupply ? BigInt(row.initialSupply) : undefined,
        custodyURI: row.custodyURI ?? undefined,
        listPriceUsdc: row.listPriceUsdc ?? undefined,
        listAmount: row.listAmount ?? undefined,
        autoList: row.autoList,
      };
      this.launchMeta.set(requestId, hydrated);
      return hydrated;
    } catch (e) {
      this.log.warn(
        `loadLaunchMeta failed for ${requestId}: ${(e as Error).message}`,
      );
      return undefined;
    }
  }

  getMinted(requestId: string): Address | undefined {
    return this.minted.get(requestId);
  }

  /**
   * Bind full A-Pass cache for a wallet (attestor).
   * Required before createFromApply issuer eligibility and for freeze demos.
   */
  async bindAPass(input: {
    wallet: string;
    cvRecordId: string;
    tier: number;
    subTier?: number;
    group?: string;
    subGroup?: string;
    expirationTime: number;
    status?: number;
    countries?: string[];
  }): Promise<
    | { txHash: Hex; chainWallet: Address }
    | { skipped: true; reason: string; chainWallet?: Address }
  > {
    if (!this.enabled || !this.walletClient || !this.account || !this.publicClient) {
      return { skipped: true, reason: 'chain_disabled' };
    }
    const wallet = toChainAddress(input.wallet);
    // Boundary: validate every numeric that crosses to viem (see audit D1–D3).
    const safeTier = parseUint8(input.tier, 'tier');
    const safeSubTier =
      input.subTier === undefined ? 0 : parseUint8(input.subTier, 'subTier');
    const safeExpirationTime = parseExpirationSec(input.expirationTime);
    const safeStatus = parseUint8(input.status ?? 1, 'status');
    if (safeStatus !== 1 && safeStatus !== 2) {
      throw new InvalidBoundaryInputError(
        'status',
        'must be 1 (Active) or 2 (Frozen)',
        input.status,
      );
    }
    const rec = {
      cvRecordId: keccak256(toBytes(input.cvRecordId)),
      tier: safeTier,
      subTier: safeSubTier,
      group: padBytes2(input.group),
      subGroup: padBytes2(input.subGroup),
      expirationTime: BigInt(safeExpirationTime),
      boundAt: 0n,
      status: safeStatus,
      countries: encodeCountries(input.countries ?? ['US']),
    };

    try {
      const hash = await this.walletClient.writeContract({
        address: this.addresses.ATokenRegistry as Address,
        abi: ATokenRegistryAbi,
        functionName: 'bindAPass',
        args: [wallet, rec],
        account: this.account,
        chain: monadTestnet,
      });
      await this.publicClient.waitForTransactionReceipt({ hash });
      this.log.log(`bindAPass ${input.wallet} → ${wallet} tx=${hash}`);
      return { txHash: hash, chainWallet: wallet };
    } catch (e) {
      this.log.warn(`bindAPass failed: ${(e as Error).message}`);
      return { skipped: true, reason: (e as Error).message, chainWallet: wallet };
    }
  }

  /**
   * Freeze (2) or restore (1) on-chain A-Pass status.
   * Binds a demo record first if none exists so freeze is meaningful for transfers.
   */
  async setAPassStatus(
    walletInput: string,
    status: 1 | 2,
    seed?: {
      cvRecordId?: string;
      tier?: number;
      subTier?: number;
      countries?: string[];
      expirationTime?: number;
      group?: string;
      subGroup?: string;
    },
  ): Promise<{
    txHash?: Hex;
    bindTxHash?: Hex;
    chainWallet?: Address;
    skipped?: boolean;
    reason?: string;
  }> {
    if (!this.enabled || !this.walletClient || !this.account || !this.publicClient) {
      return { skipped: true, reason: 'chain_disabled' };
    }

    const wallet = toChainAddress(walletInput);

    try {
      // Ensure a record exists so status flips affect isEligible
      const existing = await this.publicClient.readContract({
        address: this.addresses.ATokenRegistry as Address,
        abi: ATokenRegistryAbi,
        functionName: 'getRecord',
        args: [wallet],
      });
      const cv = (existing as { cvRecordId: Hex }).cvRecordId;
      let bindTxHash: Hex | undefined;
      if (!cv || cv === ZERO_ADDRESS) {
        const bind = await this.bindAPass({
          wallet: walletInput,
          cvRecordId: seed?.cvRecordId ?? `CV_ONCHAIN_${walletInput.slice(0, 12)}`,
          tier: seed?.tier ?? 50,
          subTier: seed?.subTier ?? 1,
          group: seed?.group,
          subGroup: seed?.subGroup,
          expirationTime: seed?.expirationTime ?? 1893456000,
          status: 1,
          countries: seed?.countries ?? ['US', 'SG'],
        });
        if ('txHash' in bind) bindTxHash = bind.txHash;
      }

      const hash = await this.walletClient.writeContract({
        address: this.addresses.ATokenRegistry as Address,
        abi: ATokenRegistryAbi,
        functionName: 'setStatus',
        args: [wallet, status],
        account: this.account,
        chain: monadTestnet,
      });
      await this.publicClient.waitForTransactionReceipt({ hash });
      this.log.log(`setStatus ${walletInput} → ${wallet} status=${status} tx=${hash}`);
      return { txHash: hash, bindTxHash, chainWallet: wallet };
    } catch (e) {
      this.log.warn(`setAPassStatus failed: ${(e as Error).message}`);
      return { skipped: true, reason: (e as Error).message, chainWallet: wallet };
    }
  }

  /** Ensure deployer/issuer is eligible to call createFromApply */
  async ensureIssuerEligible(): Promise<void> {
    if (!this.enabled || !this.account) return;
    const me = this.account.address;
    try {
      // Probe at the TOP tier/subTier the bind grants (99/99). The registry uses
      // strict greater-than (r.tier > minTier && r.subTier > minSubTier), so a
      // stale weak record — e.g. an issuer-register bind of 50/1 — passes a
      // `(0,0)` probe yet FAILS a token rule of minSubTier=1 (1 > 1 is false),
      // blocking the bridge→market deposit as FROM_INELIGIBLE. Requiring 98/98
      // here means only a genuine 99/99 A-Pass short-circuits; anything weaker
      // triggers the re-bind below so the seller clears any launch rule.
      const ok = await this.publicClient!.readContract({
        address: this.addresses.ATokenRegistry as Address,
        abi: ATokenRegistryAbi,
        functionName: 'isEligible',
        args: [me, 98, 98, '0x0000', '0x0000'],
      });
      if (ok) return;
    } catch {
      /* bind */
    }
    await this.bindAPass({
      wallet: me,
      cvRecordId: 'CV_ISSUER_CLEANACE',
      tier: 99,
      subTier: 99,
      expirationTime: 1893456000,
      status: 1,
      countries: ['US', 'SG', 'DE'],
    });
  }

  /**
   * Public entry point for minting / binding an A-Token on ISSUED.
   *
   * C1 — Per-requestId locking: concurrent calls (e.g. webhook + polling)
   * share the same in-flight promise. Settles once, see same MintResult.
   *
   * C2 — Replay / recovery: if the on-chain factory already has a token for
   * this requestId (either via the pre-check, a duplicate writeContract
   * that reverted `"exists"`, or after an API restart), we re-read the
   * mapping and return the recovered token. Persistence to aTokenApply
   * happens via `recordMint` regardless of which path succeeded.
   */
  async mintOrBindOnIssued(input: MintInput): Promise<MintResult> {
    if (!this.enabled || !this.walletClient || !this.account || !this.publicClient) {
      return { action: 'skip', reason: 'chain_disabled' };
    }

    // Boundary: validate the rule at the api→viem edge so we throw a typed
    // InvalidBoundaryInputError (mappable to HTTP 400) instead of letting an
    // out-of-range uint8 / bad-group-bytes wreck viem's encoder. Audit D1–D3.
    const safeInput: MintInput =
      input.rule === undefined
        ? input
        : { ...input, rule: parseOnChainRule(input.rule) };

    // Cache short-circuit — same process, same requestId → instant dedupe
    const cached = this.minted.get(input.requestId);
    if (cached) {
      return { action: 'skip', reason: 'already_minted', token: cached };
    }

    // In-flight short-circuit — share the running promise across racers.
    // We synchronously set BEFORE any await, so a second concurrent caller
    // that arrives between the check and the kickoff always sees the entry.
    const inflight = this.inflightMint.get(input.requestId);
    if (inflight) return inflight;

    const promise = this.runMintOrBind(safeInput).finally(() => {
      this.inflightMint.delete(input.requestId);
    });
    this.inflightMint.set(input.requestId, promise);
    return promise;
  }

  /**
   * Pre-check the factory mapping, then route to live `bindFromApply` or
   * mock `createFromApply`. On any writeContract revert we attempt to
   * recover by re-reading the mapping (`recoverOrSkip`).
   */
  private async runMintOrBind(input: MintInput): Promise<MintResult> {
    if (!this.enabled || !this.walletClient || !this.account || !this.publicClient) {
      return { action: 'skip', reason: 'chain_disabled' };
    }

    const requestId32 = toRequestIdBytes32(input.requestId);

    // already registered on factory?
    try {
      const existing = await this.publicClient.readContract({
        address: this.addresses.ATokenFactory as Address,
        abi: ATokenFactoryAbi,
        functionName: 'tokenByRequestId',
        args: [requestId32],
      });
      if (existing && (existing as Address).toLowerCase() !== ZERO_ADDRESS) {
        const token = getAddress(existing as Address);
        await this.recordMint(input.requestId, token, undefined);
        return { action: 'skip', reason: 'factory_exists', token };
      }
    } catch {
      /* continue */
    }

    const meta = await this.loadLaunchMeta(input.requestId);
    // Defensive re-parsing at the consumption site (LOW-2): even though
    // rememberLaunch validates meta.rule on entry, an in-memory rebuild
    // after a hot restart, or a future caller that bypasses rememberLaunch,
    // could reintroduce raw data. parseOnChainRule is idempotent on already
    // canonical data — this is the last guard before viem encodes the rule.
    const metaRule = meta?.rule ? parseOnChainRule(meta.rule) : undefined;
    const rule = input.rule ?? metaRule ?? defaultRule();
    const onChainRule = ruleToOnChain(rule);
    const name = input.tokenName ?? meta?.tokenName ?? 'CleanACE A-Token';
    const symbol = input.tokenSymbol ?? meta?.tokenSymbol ?? 'CVA';
    const custody = meta?.custodyURI ?? `cleanace://apply/${input.requestId}`;
    const supply = meta?.initialSupply ?? 1_000_000n * 10n ** 6n;
    const mode = input.mode ?? (process.env.CLEANVERSE_MODE as 'mock' | 'live') ?? 'mock';

    await this.ensureIssuerEligible();

    const liveAddr = input.atokenAddress;
    const looksLikeRealEvm =
      !!liveAddr &&
      /^0x[0-9a-fA-F]{40}$/.test(liveAddr) &&
      !liveAddr.toLowerCase().startsWith('0xatok');

    // When auto-listing is on (default), prefer createFromApply so the bridge
    // holds inventory and can post SecondaryMarket offers. Pure live bind
    // leaves supply on Cleanverse custody with zero balance to list.
    const wantList = meta?.autoList !== false;

    // Live Cleanverse-deployed token → bind only when not auto-listing
    if (mode === 'live' && looksLikeRealEvm && !wantList) {
      try {
        const hash = await this.walletClient.writeContract({
          address: this.addresses.ATokenFactory as Address,
          abi: ATokenFactoryAbi,
          functionName: 'bindFromApply',
          args: [requestId32, liveAddr as Address, onChainRule, custody],
          account: this.account,
          chain: monadTestnet,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        await this.recordMint(input.requestId, liveAddr as Address, hash);
        this.log.log(`bindFromApply ${input.requestId} → ${liveAddr} tx=${hash}`);
        const listing = await this.listOnMarket({
          requestId: input.requestId,
          token: liveAddr as Address,
        });
        return { action: 'bind', token: liveAddr as Address, txHash: hash, listing };
      } catch (e) {
        return this.recoverOrSkip(input.requestId, requestId32, e, 'bindFromApply');
      }
    }

    try {
      const { request } = await this.publicClient.simulateContract({
        address: this.addresses.ATokenFactory as Address,
        abi: ATokenFactoryAbi,
        functionName: 'createFromApply',
        args: [requestId32, name, symbol, supply, onChainRule, custody],
        account: this.account,
      });
      const hash = await this.walletClient.writeContract(request);
      const receipt = await this.publicClient.waitForTransactionReceipt({ hash });

      // Resolve token from factory mapping (factory emits `ATokenIssued`; the
      // token address is whatever the event logged inside the transaction).
      const token = getAddress(
        (await this.publicClient.readContract({
          address: this.addresses.ATokenFactory as Address,
          abi: ATokenFactoryAbi,
          functionName: 'tokenByRequestId',
          args: [requestId32],
        })) as Address,
      );

      await this.recordMint(input.requestId, token, hash);
      this.log.log(
        `createFromApply ${input.requestId} → ${token} tx=${hash} block=${receipt.blockNumber}`,
      );
      const listing = await this.listOnMarket({ requestId: input.requestId, token });
      return { action: 'create', token, txHash: hash, listing };
    } catch (e) {
      return this.recoverOrSkip(input.requestId, requestId32, e, 'createFromApply');
    }
  }

  /**
   * After a writeContract failure (C2), re-read the factory mapping. If a
   * token already exists for this requestId — the typical case when the
   * factory `require(tokenByRequestId[requestId] == address(0), "exists")`
   * reverts because of a concurrent/duplicate submission — recover it and
   * treat the call as a successful skip. Persist the recovered token via
   * `recordMint` so the ATokenApply row matches reality.
   *
   * Returns `{action:'skip', reason:'factory_exists', token: …}` on success,
   * `{action:'skip', reason:'<original error>'}` otherwise. Never throws.
   */
  private async recoverOrSkip(
    requestId: string,
    requestId32: Hex,
    err: unknown,
    op: 'createFromApply' | 'bindFromApply',
  ): Promise<MintResult> {
    const msg = (err as Error)?.message ?? String(err);
    this.log.warn(`${op} failed, attempting tokenByRequestId recovery: ${msg}`);
    try {
      if (!this.publicClient) {
        this.log.error(`${op} failed and no publicClient: ${msg}`);
        return { action: 'skip', reason: msg };
      }
      const recovered = await this.publicClient.readContract({
        address: this.addresses.ATokenFactory as Address,
        abi: ATokenFactoryAbi,
        functionName: 'tokenByRequestId',
        args: [requestId32],
      });
      if (recovered && (recovered as Address).toLowerCase() !== ZERO_ADDRESS) {
        const token = getAddress(recovered as Address);
        await this.recordMint(requestId, token, undefined);
        this.log.warn(`${op} recovered existing token ${token}`);
        return { action: 'skip', reason: 'factory_exists', token };
      }
    } catch (readErr) {
      this.log.warn(
        `tokenByRequestId recovery read failed: ${(readErr as Error).message}`,
      );
    }
    this.log.error(`${op} failed permanently: ${msg}`);
    return { action: 'skip', reason: msg };
  }

  /**
   * Persist a successful (or recovered) mint to the in-memory cache AND the
   * aTokenApply row. Idempotent — callers may also write the same fields,
   * and the AToken row update is a no-op when fields match. Prisma failures
   * are swallowed so on-chain success isn't blocked by an offline database;
   * the in-memory cache + the eventual next API call will re-persist.
   */
  private async recordMint(
    requestId: string,
    token: Address,
    txHash: Hex | undefined,
  ): Promise<void> {
    this.minted.set(requestId, token);
    try {
      await this.prisma.aTokenApply.update({
        where: { requestId },
        data: {
          atokenAddress: token,
          txHash: txHash ?? undefined,
          applyStatus: 'ISSUED',
          issuedAt: new Date(),
        },
      });
    } catch (e) {
      // Don't block on-chain success on a missing DB write, but warn loudly
      // — the chain is the source of truth and a persistent write failure
      // means the next process restart will have to re-recover via the
      // pre-check + factory_exists path, which is correct but slower.
      this.log.warn(
        `aTokenApply persist failed for ${requestId} (chain token=${token}): ${(e as Error).message}`,
      );
    }
  }

  /**
   * After mint/bind: list inventory on SecondaryMarket so Marketplace open
   * offers includes every newly issued token. Uses the bridge signer (holds
   * createFromApply supply). Skips when autoList is false or balance is 0
   * (typical live bindFromApply without custody).
   *
   * pricePerUnit = human USDC * 1e18 (see SecondaryMarket.takeOffer: paid =
   * amount * pricePerUnit / 1e18 with amount in token raw units 1e6).
   */
  async listOnMarket(input: {
    requestId: string;
    token: Address;
  }): Promise<MarketListingResult> {
    if (!this.enabled || !this.walletClient || !this.account || !this.publicClient) {
      return { action: 'skip', reason: 'chain_disabled' };
    }

    const meta = await this.loadLaunchMeta(input.requestId);
    if (meta?.autoList === false) {
      return { action: 'skip', reason: 'auto_list_disabled' };
    }

    const priceHuman = (meta?.listPriceUsdc ?? '1.05').trim() || '1.05';
    const amountHuman = (meta?.listAmount ?? '100000').trim() || '100000';
    let pricePerUnit: bigint;
    let wantAmount: bigint;
    try {
      pricePerUnit = parseUnits(priceHuman, 18);
      wantAmount = parseUnits(amountHuman, 6);
    } catch {
      return { action: 'skip', reason: `invalid_price_or_amount (${priceHuman}/${amountHuman})` };
    }
    if (pricePerUnit <= 0n || wantAmount <= 0n) {
      return { action: 'skip', reason: 'price_or_amount_must_be_positive' };
    }

    const me = this.account.address;
    const bal = await this.balanceOf(input.token, me);
    if (bal <= 0n) {
      return {
        action: 'skip',
        reason:
          'no_token_balance_on_bridge — live bind does not mint inventory to the server; only createFromApply path auto-lists',
      };
    }
    const amount = bal < wantAmount ? bal : wantAmount;

    try {
      await this.ensureIssuerEligible();
      // Market is the `to` of the deposit transfer — bind a high-tier A-Pass so
      // CompliantRWAToken._update does not block SecondaryMarket as recipient.
      const market = this.addresses.SecondaryMarket as Address;
      await this.bindAPass({
        wallet: market,
        cvRecordId: 'CV_SECONDARY_MARKET',
        tier: 99,
        subTier: 99,
        expirationTime: 1893456000,
        status: 1,
        countries: ['US', 'SG', 'DE', 'GB', 'JP'],
      });

      const approveHash = await this.walletClient.writeContract({
        address: input.token,
        abi: ERC20_APPROVE_ABI,
        functionName: 'approve',
        args: [market, amount],
        account: this.account,
        chain: monadTestnet,
      });
      await this.publicClient.waitForTransactionReceipt({ hash: approveHash });

      const quote = this.addresses.MockUSDC as Address;
      const { request } = await this.publicClient.simulateContract({
        address: market,
        abi: SecondaryMarketAbi,
        functionName: 'createOffer',
        args: [input.token, amount, pricePerUnit, quote],
        account: this.account,
      });
      const hash = await this.walletClient.writeContract(request);
      await this.publicClient.waitForTransactionReceipt({ hash });

      // nextOfferId was incremented after create — last id is next-1
      const next = (await this.publicClient.readContract({
        address: market,
        abi: SecondaryMarketAbi,
        functionName: 'nextOfferId',
      })) as bigint;
      const offerId = Number(next) - 1;

      try {
        await this.prisma.offer.upsert({
          where: { offerId },
          create: {
            offerId,
            tokenAddr: input.token,
            seller: me,
            amount: amount.toString(),
            pricePerUnit: pricePerUnit.toString(),
            quote: 'USDC',
            active: true,
          },
          update: {
            active: true,
            amount: amount.toString(),
            pricePerUnit: pricePerUnit.toString(),
          },
        });
      } catch {
        /* DB optional */
      }

      this.log.log(
        `auto-list ${input.requestId} → offer #${offerId} token=${input.token} amount=${amount} price=${pricePerUnit} tx=${hash}`,
      );
      return {
        action: 'listed',
        offerId,
        amount: amount.toString(),
        pricePerUnit: pricePerUnit.toString(),
        txHash: hash,
      };
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      this.log.warn(`listOnMarket failed for ${input.requestId}: ${msg}`);
      return { action: 'skip', reason: msg };
    }
  }
}
