import { Injectable } from '@nestjs/common';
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
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';

@Injectable()
export class ATokenService {
  constructor(
    private readonly cv: CleanverseService,
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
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

  async launch(input: LaunchATokenInput) {
    const data = await this.cv.client.launchAToken(input);
    await this.upsertApply(data.requestId, 'LAUNCH', input.chain, {
      tokenSymbol: input.token_symbol,
    });
    return data;
  }

  async launchWrapped(input: LaunchWrappedATokenInput) {
    const data = await this.cv.client.launchWrappedAToken(input);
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
    // TODO: on ISSUED call ATokenFactory.createFromApply (mock) or bindFromApply (live)
    return data;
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
