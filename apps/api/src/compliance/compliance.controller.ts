import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { formatUnits } from 'viem';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { ChainService } from '../chain/chain.service';

@Controller('compliance')
export class ComplianceController {
  constructor(
    private readonly cv: CleanverseService,
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
    private readonly chain: ChainService,
  ) {}

  @Get('activity')
  async activity(@Query('limit') limit?: string) {
    try {
      const items = await this.prisma.auditEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: Number(limit ?? 50),
      });
      return { code: '0000', data: items };
    } catch {
      return { code: '0000', data: [] };
    }
  }

  @Get('portfolio')
  async portfolio(@Query('address') address?: string) {
    if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
      return { code: '0000', data: { address: address ?? null, totalValueUsd: '0', holdings: [] } };
    }

    // Candidate tokens = every A-Token this deployment has issued on-chain.
    let issued: { atokenAddress: string | null; tokenSymbol: string | null }[] = [];
    try {
      issued = await this.prisma.aTokenApply.findMany({
        where: { applyStatus: 'ISSUED', atokenAddress: { not: null } },
        select: { atokenAddress: true, tokenSymbol: true },
      });
    } catch {
      /* DB optional — fall back to on-chain-only reads below */
    }

    // De-dup token addresses (multiple applies can point at one token).
    const tokenAddrs = Array.from(
      new Set(
        issued
          .map((r) => r.atokenAddress)
          .filter((a): a is string => !!a && /^0x[0-9a-fA-F]{40}$/.test(a)),
      ),
    );

    // Live market price signal (quote base units per token unit, scaled 1e18).
    const priceByToken = new Map<string, bigint>();
    try {
      for (const o of await this.chain.activeOffers()) {
        const k = o.token.toLowerCase();
        if (!priceByToken.has(k)) priceByToken.set(k, BigInt(o.pricePerUnit));
      }
    } catch {
      /* no market data → valueUsd stays 0 */
    }

    const QUOTE_DECIMALS = 6; // MockUSDC
    const holdings: Array<{
      symbol: string;
      name: string;
      tokenAddr: string;
      chain: string;
      balance: string;
      decimals: number;
      valueUsd: string;
    }> = [];
    let totalValueUsd = 0;

    for (const token of tokenAddrs) {
      const [bal, meta] = await Promise.all([
        this.chain.balanceOf(token, address),
        this.chain.tokenMeta(token),
      ]);
      if (bal === 0n) continue; // only real, non-zero holdings
      const decimals = meta?.decimals ?? 6;

      // valueUsd = balance * pricePerUnit / 1e18, expressed in quote decimals.
      const price = priceByToken.get(token.toLowerCase());
      let valueUsd = '0';
      if (price) {
        const valueBase = (bal * price) / 10n ** 18n;
        valueUsd = formatUnits(valueBase, QUOTE_DECIMALS);
        totalValueUsd += Number(valueUsd);
      }

      holdings.push({
        symbol: meta?.symbol ?? 'CVA',
        name: meta?.name ?? 'CleanACE A-Token',
        tokenAddr: token,
        chain: 'monad-testnet',
        balance: bal.toString(),
        decimals,
        valueUsd,
      });
    }

    return {
      code: '0000',
      data: { address, totalValueUsd: String(totalValueUsd), holdings },
    };
  }

  @Post('transfer')
  async transfer(
    @Body()
    body: {
      chain: string;
      atoken: string;
      from: string;
      to: string;
      amount: string;
    },
  ) {
    // Defense-in-depth: both recipient AND sender must pass verify_apass
    // (sender freeze must block outbound moves — mirrors on-chain engine).
    const [toVerdict, fromVerdict] = await Promise.all([
      this.cv.client.verifyAPass(body.chain, body.atoken, body.to),
      this.cv.client.verifyAPass(body.chain, body.atoken, body.from),
    ]);
    const allowed = toVerdict.code === 4 && fromVerdict.code === 4;
    const blocking = toVerdict.code !== 4 ? toVerdict : fromVerdict;
    // Pre-check only — actual transfer is signed by the browser wallet.
    // Real tx hash arrives via the chain indexer after the wallet submits.
    try {
      await this.prisma.auditEvent.create({
        data: {
          kind: 'TransferCheck',
          payload: {
            ...body,
            toVerdict,
            fromVerdict,
            allowed,
            layer: 'api+verify_apass',
          },
          blockNumber: 0,
          txHash: '',
        },
      });
    } catch {
      /* ignore */
    }
    this.events.broadcast('compliance', {
      kind: 'TransferCheck',
      ...body,
      code: blocking.code,
      message: blocking.message,
      toCode: toVerdict.code,
      fromCode: fromVerdict.code,
      allowed,
    });
    if (!allowed) {
      return {
        code: '0002',
        message: blocking.message,
        data: { allowed, toVerdict, fromVerdict },
      };
    }
    return {
      code: '0000',
      data: {
        allowed: true,
        toVerdict,
        fromVerdict,
        // Return contract info so the browser wallet can call transfer directly.
        tokenAddr: body.atoken,
        chain: body.chain,
      },
    };
  }

  /**
   * Live validator ledger — transactions recorded by the Cleanverse Compliance
   * module (query_txs). Optionally filtered by address. Read-only; safe to poll.
   */
  @Get('txs')
  async txs(
    @Query('chain') chain?: string,
    @Query('address') address?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    try {
      const data = await this.cv.client.queryTxs({
        chain: chain || 'monad-testnet',
        address: address || undefined,
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : 50,
      });
      return { code: '0000', data };
    } catch (e) {
      return { code: '0000', data: { items: [] }, message: (e as Error).message };
    }
  }

  /**
   * Live institutional ledger — per-institution tx groups (query_institution_txs).
   * Used for the compliance officer's cross-institution audit view.
   */
  @Get('institution-txs')
  async institutionTxs(
    @Query('institution') institution: string,
    @Query('user') user: string,
    @Query('type') type?: string,
    @Query('chain') chain?: string,
    @Query('symbol') symbol?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    if (!institution || !user) {
      return {
        code: '0001',
        data: { items: [] },
        message: 'institution and user addresses are required',
      };
    }
    const txType = type === 'withdraw' ? 'withdraw' : 'deposit';
    try {
      const data = await this.cv.client.queryInstitutionTxs({
        chain: chain || 'monad-testnet',
        institutionAddress: institution,
        userAddress: user,
        type: txType,
        symbol: symbol || undefined,
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : 20,
      });
      return { code: '0000', data };
    } catch (e) {
      return { code: '0000', data: { items: [] }, message: (e as Error).message };
    }
  }

  @Post('report')
  async report(@Body() body: { chain: string; txHash: string }) {
    const data = await this.cv.client.downloadTravelRule({
      chain: body.chain,
      txHash: body.txHash,
    });
    this.events.broadcast('compliance', {
      kind: 'TravelRuleExport',
      ...body,
      fileName: (data as { fileName?: string })?.fileName,
    });
    return { code: '0000', data };
  }
}
