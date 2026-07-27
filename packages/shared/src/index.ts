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

// Placeholder for forge-exported ABIs (filled by packages/contracts abi:export)
export const abis = {} as const;
