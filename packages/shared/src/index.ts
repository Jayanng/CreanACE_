/** Shared types between apps/web and apps/api. ABIs land in ./abis after forge export. */

export type Hex = `0x${string}`;

export type ChainName =
  | 'solana'
  | 'base'
  | 'avalanche'
  | 'arbitrum'
  | 'ethereum'
  | 'polygon'
  | 'bsc'
  | 'monad'
  | 'hashkey'
  | 'platon';

export type InstitutionRole = 'issue_member' | 'gateway_member' | 'service_partner';

export type ApiEnvelope<T> = {
  code: string;
  data: T;
  message?: string;
};

export type Healthz = {
  ok: true;
  chainId: number;
  block: number;
  cleanverseMode: 'mock' | 'live';
};

export {
  ATokenRegistryAbi,
  AuditEmitterAbi,
  ComplianceEngineAbi,
  CompliantRWATokenAbi,
  ATokenFactoryAbi,
  SecondaryMarketAbi,
  MockUSDCAbi,
} from './abis';

export { monadTestnetDeployments } from './deployments/monad-testnet';
export type { MonadTestnetDeployments } from './deployments/monad-testnet';

import {
  ATokenRegistryAbi,
  AuditEmitterAbi,
  ComplianceEngineAbi,
  CompliantRWATokenAbi,
  ATokenFactoryAbi,
  SecondaryMarketAbi,
  MockUSDCAbi,
} from './abis';

/** Convenience map of forge-exported ABIs */
export const abis = {
  ATokenRegistry: ATokenRegistryAbi,
  AuditEmitter: AuditEmitterAbi,
  ComplianceEngine: ComplianceEngineAbi,
  CompliantRWAToken: CompliantRWATokenAbi,
  ATokenFactory: ATokenFactoryAbi,
  SecondaryMarket: SecondaryMarketAbi,
  MockUSDC: MockUSDCAbi,
} as const;
