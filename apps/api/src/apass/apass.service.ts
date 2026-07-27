import { Injectable, Logger } from '@nestjs/common';
import type {
  GenerateAPassInput,
  QueryAPassListInput,
  UpdateStatusInput,
} from '@cleanace/cleanverse';
import type { Address } from 'viem';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { ChainService } from '../chain/chain.service';

@Injectable()
export class APassService {
  private readonly log = new Logger(APassService.name);

  constructor(
    private readonly cv: CleanverseService,
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
    private readonly chain: ChainService,
  ) {}

  async generate(input: GenerateAPassInput) {
    const data = await this.cv.client.generateAPass(input);

    // Mirror A-Pass on-chain so transfer hooks / freeze can see it
    const onchain = await this.chain.bindAPass({
      wallet: input.wallet.address as Address,
      cvRecordId: data.cvRecordId,
      tier: Number(data.tier) || 50,
      subTier: input.subTier ?? 1,
      subGroup: input.subGroup,
      expirationTime: input.expirationTime,
      status: 1,
      countries: (input.identityDataList ?? [])
        .map((i) => i.issuingCountryISO2)
        .filter(Boolean),
    });

    this.events.broadcast('compliance', {
      kind: 'APassBound',
      wallet: input.wallet.address,
      chain: input.wallet.chain,
      cvRecordId: data.cvRecordId,
      onchain,
    });

    return {
      ...data,
      onchain:
        'txHash' in onchain
          ? { bound: true, txHash: onchain.txHash }
          : { bound: false, reason: onchain.reason },
    };
  }

  async update(input: UpdateStatusInput) {
    const result = await this.cv.client.updateStatus(input);
    const status = (input.status === '2' ? 2 : 1) as 1 | 2;
    const kind = status === 2 ? 'APassFrozen' : 'APassRestored';

    // Seed on-chain record from off-chain A-Pass if possible
    let seed:
      | {
          cvRecordId?: string;
          tier?: number;
          subTier?: number;
          countries?: string[];
          expirationTime?: number;
        }
      | undefined;
    try {
      const rec = await this.cv.client.queryAPass(
        input.wallet.chain,
        input.wallet.address,
      );
      seed = {
        cvRecordId: rec.cvRecordId,
        tier: rec.tier,
        subTier: rec.subTier,
        countries: rec.countries,
        expirationTime: Number(rec.expirationTime),
      };
    } catch {
      /* freeze still binds a demo record */
    }

    const onchain = await this.chain.setAPassStatus(input.wallet.address, status, seed);

    const txHash =
      ('txHash' in onchain && onchain.txHash) ||
      result.txHash ||
      `0xstatus${Date.now().toString(16)}`;

    try {
      await this.prisma.auditEvent.create({
        data: {
          kind,
          payload: {
            wallet: input.wallet.address,
            chain: input.wallet.chain,
            status: input.status,
            offchainTxHash: result.txHash,
            onchain,
          },
          blockNumber: 0,
          txHash: String(txHash),
        },
      });
      await this.prisma.user.upsert({
        where: { wallet: input.wallet.address.toLowerCase() },
        create: {
          wallet: input.wallet.address.toLowerCase(),
          chain: input.wallet.chain,
          tier: seed?.tier ?? 50,
          subTier: seed?.subTier ?? 0,
          group: '',
          subGroup: '',
          countries: (seed?.countries ?? []).join(','),
          status,
          expirationTime: BigInt(seed?.expirationTime ?? 1893456000),
          cvRecordId: seed?.cvRecordId,
        },
        update: { status },
      });
    } catch (e) {
      this.log.debug(`audit/user persist skipped: ${(e as Error).message}`);
    }

    this.events.broadcast('compliance', {
      kind,
      wallet: input.wallet.address,
      chain: input.wallet.chain,
      txHash,
      onchain,
    });

    return {
      ...result,
      txHash,
      onchain,
    };
  }

  verify(chain: string, atoken: string, address: string) {
    return this.cv.client.verifyAPass(chain, atoken, address);
  }

  query(chain: string, address: string) {
    return this.cv.client.queryAPass(chain, address);
  }

  list(input: QueryAPassListInput) {
    return this.cv.client.queryAPassList(input);
  }

  deposit(chain: string, address: string) {
    return this.cv.client.queryDepositAddress(chain, address);
  }
}
