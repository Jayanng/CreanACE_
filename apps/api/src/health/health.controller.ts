import { Controller, Get } from '@nestjs/common';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { ChainService } from '../chain/chain.service';
import { IndexerService } from '../indexer/indexer.service';
import { monadTestnetDeployments } from '@cleanace/shared';

@Controller()
export class HealthController {
  constructor(
    private readonly cv: CleanverseService,
    private readonly chain: ChainService,
    private readonly indexer: IndexerService,
  ) {}

  @Get('healthz')
  async healthz() {
    const block = await this.chain.currentBlock();

    return {
      code: '0000',
      data: {
        ok: true as const,
        chainId: monadTestnetDeployments.chainId,
        block,
        cleanverseMode: this.cv.mode,
        chainBridge: this.chain.isEnabled,
        signer: this.chain.signerAddress,
        indexer: this.indexer.status,
        contracts: {
          ATokenRegistry: monadTestnetDeployments.ATokenRegistry,
          ATokenFactory: monadTestnetDeployments.ATokenFactory,
          ComplianceEngine: monadTestnetDeployments.ComplianceEngine,
          SecondaryMarket: monadTestnetDeployments.SecondaryMarket,
          MockUSDC: monadTestnetDeployments.MockUSDC,
          AuditEmitter: monadTestnetDeployments.AuditEmitter,
        },
      },
    };
  }
}
