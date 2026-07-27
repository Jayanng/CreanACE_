import { Controller, Get } from '@nestjs/common';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { ChainService } from '../chain/chain.service';
import { IndexerService } from '../indexer/indexer.service';
import { monadTestnetDeployments } from '@cleanace/shared';
import { createPublicClient, http } from 'viem';
import { defineChain } from 'viem';

const monad = defineChain({
  id: monadTestnetDeployments.chainId,
  name: 'Monad Testnet',
  nativeCurrency: { name: 'MON', symbol: 'MON', decimals: 18 },
  rpcUrls: {
    default: { http: [process.env.MONAD_RPC_URL ?? monadTestnetDeployments.rpcUrl] },
  },
});

@Controller()
export class HealthController {
  constructor(
    private readonly cv: CleanverseService,
    private readonly chain: ChainService,
    private readonly indexer: IndexerService,
  ) {}

  @Get('healthz')
  async healthz() {
    let block = 0;
    try {
      const client = createPublicClient({
        chain: monad,
        transport: http(process.env.MONAD_RPC_URL ?? monadTestnetDeployments.rpcUrl),
      });
      block = Number(await client.getBlockNumber());
    } catch {
      /* offline ok */
    }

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
