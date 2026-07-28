import { Injectable, Logger } from '@nestjs/common';
import type {
  LaunchATokenInput,
  LaunchWrappedATokenInput,
  ListMyATokensInput,
  RegisterATokenInput,
  RegisterWrappedATokenInput,
  RuleMutationInput,
  WhitelistInput,
  WhitelistRemoveInput,
} from '@cleanace/cleanverse';
import type { Address } from 'viem';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { ChainService } from '../chain/chain.service';

@Injectable()
export class ATokenService {
  private readonly log = new Logger(ATokenService.name);

  constructor(
    private readonly cv: CleanverseService,
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
    private readonly chain: ChainService,
  ) {}

  private async upsertApply(
    requestId: string,
    flowType: string,
    chain: string,
    extra: Record<string, string | undefined> = {},
  ) {
    try {
      await this.prisma.aTokenApply.upsert({
        where: { requestId },
        create: {
          requestId,
          flowType,
          applyStatus: 'PENDING',
          chain,
          tokenSymbol: extra.tokenSymbol,
          originTokenAddress: extra.originTokenAddress,
          atokenAddress: extra.atokenAddress,
        },
        update: {},
      });
    } catch {
      // DB optional during scaffold
    }
    this.events.broadcast('compliance', {
      kind: 'ApplyStatusChanged',
      requestId,
      applyStatus: 'PENDING',
    });
  }

  /** When Cleanverse reports ISSUED → mint/bind on Monad via ATokenFactory */
  private async handleIssued(opts: {
    requestId: string;
    atokenAddress?: string | null;
    tokenName?: string;
    tokenSymbol?: string;
  }) {
    const mint = await this.chain.mintOrBindOnIssued({
      requestId: opts.requestId,
      atokenAddress: opts.atokenAddress,
      tokenName: opts.tokenName,
      tokenSymbol: opts.tokenSymbol,
      mode: this.cv.mode,
    });

    if (mint.token) {
      try {
        await this.prisma.aTokenApply.update({
          where: { requestId: opts.requestId },
          data: {
            applyStatus: 'ISSUED',
            atokenAddress: mint.token,
            txHash: mint.txHash,
            issuedAt: new Date(),
          },
        });
      } catch {
        /* ignore */
      }
    }

    this.events.broadcast('compliance', {
      kind: 'ATokenMinted',
      requestId: opts.requestId,
      ...mint,
    });

    try {
      await this.prisma.auditEvent.create({
        data: {
          kind: 'ATokenMinted',
          payload: {
            requestId: opts.requestId,
            action: mint.action,
            token: mint.token,
            reason: mint.reason,
          },
          blockNumber: 0,
          txHash: mint.txHash ?? `0xmint${Date.now().toString(16)}`,
        },
      });
    } catch {
      /* ignore */
    }

    this.log.log(
      `ISSUED ${opts.requestId} → on-chain ${mint.action} ${mint.token ?? mint.reason}`,
    );
    return mint;
  }

  async launch(
    input: LaunchATokenInput & {
      list_price_usdc?: string;
      list_amount?: string;
      auto_list?: boolean;
    },
  ) {
    const { list_price_usdc, list_amount, auto_list, ...cvInput } = input;
    const data = await this.cv.client.launchAToken(cvInput);
    this.chain.rememberLaunch({
      requestId: data.requestId,
      tokenName: input.token_name,
      tokenSymbol: input.token_symbol,
      adminAddress: input.admin_address as Address,
      rule: input.rule,
      chain: input.chain,
      flowType: 'LAUNCH',
      listPriceUsdc: list_price_usdc ?? '1.05',
      listAmount: list_amount ?? '100000',
      autoList: auto_list !== false,
    });
    await this.upsertApply(data.requestId, 'LAUNCH', input.chain, {
      tokenSymbol: input.token_symbol,
    });
    return data;
  }

  async launchWrapped(
    input: LaunchWrappedATokenInput & {
      list_price_usdc?: string;
      list_amount?: string;
      auto_list?: boolean;
    },
  ) {
    const { list_price_usdc, list_amount, auto_list, ...cvInput } = input;
    const data = await this.cv.client.launchWrappedAToken(cvInput);
    this.chain.rememberLaunch({
      requestId: data.requestId,
      tokenName: input.token_name,
      tokenSymbol: input.token_symbol,
      adminAddress: input.admin_address as Address,
      rule: input.rule,
      chain: input.chain,
      flowType: 'LAUNCH_WRAPPED',
      listPriceUsdc: list_price_usdc ?? '1.05',
      listAmount: list_amount ?? '100000',
      autoList: auto_list !== false,
    });
    await this.upsertApply(data.requestId, 'LAUNCH_WRAPPED', input.chain, {
      tokenSymbol: input.token_symbol,
      originTokenAddress: input.origin_token_address,
    });
    return data;
  }

  async register(input: RegisterATokenInput) {
    const data = await this.cv.client.registerAToken(input);
    await this.upsertApply(data.requestId, 'REGISTER_ATOKEN', input.chain, {
      atokenAddress: input.atoken_address,
    });
    return data;
  }

  async registerWrapped(input: RegisterWrappedATokenInput) {
    const data = await this.cv.client.registerWrappedAToken(input);
    if (input.rule) {
      this.chain.rememberLaunch({
        requestId: data.requestId,
        tokenName: 'Wrapped A-Token',
        tokenSymbol: 'WATOK',
        adminAddress: '0x0000000000000000000000000000000000000001',
        rule: input.rule,
        chain: input.chain,
        flowType: 'REGISTER_WRAPPED',
      });
    }
    await this.upsertApply(data.requestId, 'REGISTER_WRAPPED', input.chain, {
      atokenAddress: input.atoken_address,
      originTokenAddress: input.origin_token_address,
    });
    return data;
  }

  async applyStatus(requestId: string) {
    const data = await this.cv.client.queryApplyStatus(requestId);
    try {
      await this.prisma.aTokenApply.update({
        where: { requestId },
        data: {
          applyStatus: String(data.applyStatus),
          atokenAddress: data.atokenAddress,
          txHash: data.txHash,
          issuedAt: data.applyStatus === 'ISSUED' ? new Date() : undefined,
        },
      });
    } catch {
      /* ignore */
    }
    this.events.broadcast('compliance', {
      kind: 'ApplyStatusChanged',
      requestId,
      applyStatus: data.applyStatus,
      atokenAddress: data.atokenAddress,
    });

    let onchain: Awaited<ReturnType<ChainService['mintOrBindOnIssued']>> | undefined;
    if (String(data.applyStatus) === 'ISSUED') {
      onchain = await this.handleIssued({
        requestId,
        atokenAddress: data.atokenAddress,
        tokenName: data.tokenName,
        tokenSymbol: data.tokenSymbol,
      });
    }

    return {
      ...data,
      // Prefer on-chain token address after mint
      atokenAddress: onchain?.token ?? data.atokenAddress,
      onchain,
    };
  }

  listMine(input: ListMyATokensInput) {
    return this.cv.client.listMyATokens(input);
  }

  addRule(input: RuleMutationInput) {
    return this.cv.client.addATokenRule(input);
  }

  removeRule(chain: string, atoken: string, index: number) {
    return this.cv.client.removeATokenRule(chain, atoken, index);
  }

  rules(chain: string, atoken: string) {
    return this.cv.client.queryATokenRules(chain, atoken);
  }

  setPaused(chain: string, atoken: string, paused: boolean) {
    return this.cv.client.setATokenPaused(chain, atoken, paused);
  }

  isPaused(chain: string, atoken: string) {
    return this.cv.client.isATokenPaused(chain, atoken);
  }

  whitelistAdd(input: WhitelistInput) {
    return this.cv.client.addInstitutionalWhitelist(input);
  }

  whitelistRemove(input: WhitelistRemoveInput) {
    return this.cv.client.removeInstitutionalWhitelist(input);
  }

  whitelistRestore(input: WhitelistRemoveInput) {
    return this.cv.client.restoreInstitutionalWhitelist(input);
  }
}
