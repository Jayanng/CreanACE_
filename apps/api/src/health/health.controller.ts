import { Controller, Get } from '@nestjs/common';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { ChainService } from '../chain/chain.service';
import { monadTestnetDeployments } from '@cleanace/shared';

@Controller()
export class HealthController {
  constructor(
    private readonly cv: CleanverseService,
    private readonly chain: ChainService,
  ) {}

  @Get('healthz')
  healthz() {
    return {
      code: '0000',
      data: {
        ok: true as const,
        chainId: monadTestnetDeployments.chainId,
        block: 0,
        cleanverseMode: this.cv.mode,
        chainBridge: this.chain.isEnabled,
        signer: this.chain.signerAddress,
        contracts: {
          ATokenRegistry: monadTestnetDeployments.ATokenRegistry,
          ATokenFactory: monadTestnetDeployments.ATokenFactory,
          ComplianceEngine: monadTestnetDeployments.ComplianceEngine,
          SecondaryMarket: monadTestnetDeployments.SecondaryMarket,
          MockUSDC: monadTestnetDeployments.MockUSDC,
        },
      },
    };
  }
}
