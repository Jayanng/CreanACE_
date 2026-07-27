/**
 * @cleanace/cleanverse — Cleanverse Cooperate API v5.6 adapter.
 *
 * Factory:
 *   createCleanverse({ mode: 'mock' | 'live' })
 * Default mode is mock unless CLEANVERSE_MODE=live.
 *
 * Stay chain-agnostic: no wagmi/viem imports here.
 */

export type { CleanverseAdapter, CleanverseConfig, CleanverseMode } from './types';
export * from './types';
export { ApiError, NeedsOverrideError, extractSubCode } from './errors';
export {
  encrypt,
  decrypt,
  hmacSha256Hex,
  encryptEnvelope,
  randomRequestId,
} from './crypto';
export { CooperateHttp } from './http';
export {
  DEMO_WALLETS,
  DEMO_CHAIN,
  DEMO_PERSONAS,
  SEED_APASS,
  SEED_ATOKENS,
  SEED_ATOKEN_BY_ADDRESS,
} from './fixtures';
export { createMockAdapter } from './mock';
export { createRealAdapter } from './real';

import type { CleanverseAdapter, CleanverseConfig, CleanverseMode } from './types';
import { createMockAdapter } from './mock';
import { createRealAdapter } from './real';

function resolveMode(config?: CleanverseConfig): CleanverseMode {
  if (config?.mode) return config.mode;
  const env = (process.env.CLEANVERSE_MODE || 'mock').toLowerCase();
  return env === 'live' ? 'live' : 'mock';
}

/** Create a Cleanverse adapter. Backend should call this once and inject the instance. */
export function createCleanverse(config: CleanverseConfig = {}): CleanverseAdapter {
  const mode = resolveMode(config);
  if (mode === 'live') return createRealAdapter(config);
  return createMockAdapter();
}
