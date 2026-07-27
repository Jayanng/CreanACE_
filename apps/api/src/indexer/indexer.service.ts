import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  createPublicClient,
  http,
  parseAbiItem,
  type PublicClient,
  type Log,
} from 'viem';
import { defineChain } from 'viem';
import { monadTestnetDeployments } from '@cleanace/shared';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';

/** Monad public RPC caps eth_getLogs to a 100-block range */
const BATCH = 100;
const POLL_MS = 5000;

const monadTestnet = defineChain({
  id: monadTestnetDeployments.chainId,
  name: 'Monad Testnet',
  nativeCurrency: { name: 'MON', symbol: 'MON', decimals: 18 },
  rpcUrls: {
    default: { http: [process.env.MONAD_RPC_URL ?? monadTestnetDeployments.rpcUrl] },
  },
});

const transferCheckedEvent = parseAbiItem(
  'event TransferChecked(address indexed token, address indexed from, address indexed to, uint256 amount, bool allowed, bytes32 reason)',
);
const aTokenIssuedEvent = parseAbiItem(
  'event ATokenIssued(bytes32 requestId, address indexed token, address indexed issuer, string custodyURI)',
);
const offerTakenEvent = parseAbiItem(
  'event OfferTaken(uint256 indexed offerId, address indexed buyer, uint256 amount, uint256 paid)',
);
const offerCreatedEvent = parseAbiItem(
  'event OfferCreated(uint256 indexed offerId, address indexed seller, address indexed token, uint256 amount, uint256 pricePerUnit, address quote)',
);

/**
 * Resumable chain indexer: polls AuditEmitter + SecondaryMarket logs in ≤500 block
 * batches, persists AuditEvent rows, and broadcasts to the compliance WS room.
 */
@Injectable()
export class IndexerService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(IndexerService.name);
  private client: PublicClient | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private lastBlock = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
  ) {}

  async onModuleInit() {
    if (process.env.INDEXER_DISABLED === '1') {
      this.log.warn('Indexer disabled via INDEXER_DISABLED=1');
      return;
    }
    try {
      this.client = createPublicClient({
        chain: monadTestnet,
        transport: http(process.env.MONAD_RPC_URL ?? monadTestnetDeployments.rpcUrl),
      });
      this.lastBlock = await this.loadCursor();
      this.log.log(
        `Indexer ready · lastProcessedBlock=${this.lastBlock} · audit=${monadTestnetDeployments.AuditEmitter}`,
      );
      this.timer = setInterval(() => void this.tick(), POLL_MS);
      // first tick soon
      setTimeout(() => void this.tick(), 1500);
    } catch (e) {
      this.log.error(`Indexer init failed: ${(e as Error).message}`);
    }
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  get status() {
    return {
      enabled: Boolean(this.client),
      lastProcessedBlock: this.lastBlock,
      pollMs: POLL_MS,
      batch: BATCH,
    };
  }

  private async loadCursor(): Promise<number> {
    try {
      const row = await this.prisma.indexerState.findUnique({
        where: { id: 'singleton' },
      });
      if (row?.lastProcessedBlock) return row.lastProcessedBlock;
      // cold start: a few hundred blocks behind tip (RPC range limit)
      if (this.client) {
        const tip = Number(await this.client.getBlockNumber());
        return Math.max(0, tip - 300);
      }
    } catch {
      /* DB optional */
    }
    return 0;
  }

  private async saveCursor(block: number) {
    this.lastBlock = block;
    try {
      await this.prisma.indexerState.upsert({
        where: { id: 'singleton' },
        create: { id: 'singleton', lastProcessedBlock: block },
        update: { lastProcessedBlock: block },
      });
    } catch {
      /* ignore */
    }
  }

  private async tick() {
    if (!this.client || this.running) return;
    this.running = true;
    try {
      const tip = Number(await this.client.getBlockNumber());
      let from = this.lastBlock > 0 ? this.lastBlock + 1 : Math.max(0, tip - 300);
      if (from > tip) {
        this.running = false;
        return;
      }

      while (from <= tip) {
        const to = Math.min(from + BATCH - 1, tip);
        await this.ingestRange(from, to);
        await this.saveCursor(to);
        from = to + 1;
      }
    } catch (e) {
      this.log.warn(`Indexer tick: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  private async ingestRange(fromBlock: number, toBlock: number) {
    if (!this.client) return;
    const audit = monadTestnetDeployments.AuditEmitter as `0x${string}`;
    const market = monadTestnetDeployments.SecondaryMarket as `0x${string}`;

    const [transferLogs, issuedLogs, takenLogs, createdLogs] = await Promise.all([
      this.client.getLogs({
        address: audit,
        event: transferCheckedEvent,
        fromBlock: BigInt(fromBlock),
        toBlock: BigInt(toBlock),
      }),
      this.client.getLogs({
        address: audit,
        event: aTokenIssuedEvent,
        fromBlock: BigInt(fromBlock),
        toBlock: BigInt(toBlock),
      }),
      this.client.getLogs({
        address: market,
        event: offerTakenEvent,
        fromBlock: BigInt(fromBlock),
        toBlock: BigInt(toBlock),
      }),
      this.client.getLogs({
        address: market,
        event: offerCreatedEvent,
        fromBlock: BigInt(fromBlock),
        toBlock: BigInt(toBlock),
      }),
    ]);

    for (const log of transferLogs) {
      await this.persistLog('TransferChecked', log, {
        token: log.args.token,
        from: log.args.from,
        to: log.args.to,
        amount: log.args.amount?.toString(),
        allowed: log.args.allowed,
        reason: log.args.reason,
      });
    }
    for (const log of issuedLogs) {
      await this.persistLog('ATokenIssued', log, {
        requestId: log.args.requestId,
        token: log.args.token,
        issuer: log.args.issuer,
        custodyURI: log.args.custodyURI,
      });
    }
    for (const log of takenLogs) {
      await this.persistLog('OfferTaken', log, {
        offerId: log.args.offerId?.toString(),
        buyer: log.args.buyer,
        amount: log.args.amount?.toString(),
        paid: log.args.paid?.toString(),
      });
    }
    for (const log of createdLogs) {
      await this.persistLog('OfferCreated', log, {
        offerId: log.args.offerId?.toString(),
        seller: log.args.seller,
        token: log.args.token,
        amount: log.args.amount?.toString(),
      });
    }

    const n =
      transferLogs.length + issuedLogs.length + takenLogs.length + createdLogs.length;
    if (n > 0) {
      this.log.debug(`Indexed ${n} events blocks ${fromBlock}-${toBlock}`);
    }
  }

  private async persistLog(
    kind: string,
    log: Log & { args?: Record<string, unknown>; transactionHash?: `0x${string}` },
    payload: Record<string, unknown>,
  ) {
    const txHash = log.transactionHash ?? `0xidx${log.blockNumber}${log.logIndex}`;
    const blockNumber = Number(log.blockNumber ?? 0);
    try {
      // Idempotent-ish: skip if same tx+kind already stored recently
      const existing = await this.prisma.auditEvent.findFirst({
        where: { txHash, kind },
      });
      if (existing) return;

      await this.prisma.auditEvent.create({
        data: {
          kind,
          payload: { ...payload, source: 'indexer' },
          blockNumber,
          txHash,
        },
      });
    } catch {
      /* DB optional */
    }

    this.events.broadcast('compliance', {
      kind,
      ...payload,
      txHash,
      blockNumber,
      source: 'indexer',
    });
  }
}
