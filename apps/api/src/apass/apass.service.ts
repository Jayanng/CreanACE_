import { Injectable } from '@nestjs/common';
import type {
  GenerateAPassInput,
  QueryAPassListInput,
  UpdateStatusInput,
} from '@cleanace/cleanverse';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';

@Injectable()
export class APassService {
  constructor(
    private readonly cv: CleanverseService,
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
  ) {}

  generate(input: GenerateAPassInput) {
    return this.cv.client.generateAPass(input);
  }

  async update(input: UpdateStatusInput) {
    const result = await this.cv.client.updateStatus(input);
    // TODO: also call ATokenRegistry.setStatus on-chain with ATTESTOR_PRIVATE_KEY
    this.events.broadcast('compliance', {
      kind: input.status === '2' ? 'APassFrozen' : 'APassRestored',
      wallet: input.wallet.address,
      chain: input.wallet.chain,
      txHash: result.txHash,
    });
    return result;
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
