import { http, createConfig } from 'wagmi';
import { injected } from '@wagmi/core';
import { defineChain } from 'viem';

const MONAD_CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 10143);
const MONAD_RPC =
  process.env.NEXT_PUBLIC_MONAD_RPC ?? 'https://testnet-rpc.monad.xyz';

/**
 * Monad Testnet only. MetaMask will still open on whatever network the user
 * last used (often Ethereum) unless we call switchChain / pass chainId on
 * connect and writeContract — see Nav + marketplace/portfolio.
 */
export const monadTestnet = defineChain({
  id: MONAD_CHAIN_ID,
  name: 'Monad Testnet',
  nativeCurrency: { name: 'MON', symbol: 'MON', decimals: 18 },
  rpcUrls: {
    default: {
      http: [MONAD_RPC],
    },
  },
  blockExplorers: {
    default: {
      name: 'MonadVision',
      url: 'https://testnet.monadvision.com',
    },
  },
  testnet: true,
});

export const MONAD_TESTNET_ID = monadTestnet.id;

export const wagmiConfig = createConfig({
  chains: [monadTestnet],
  // Import injected from @wagmi/core — NOT wagmi/connectors (that barrel pulls baseAccount → x402)
  connectors: [injected({ shimDisconnect: true, unstable_shimAsyncInject: 2_000 })],
  transports: {
    // Always point at Monad RPC — bare http() can fall back to ethereum defaults in some envs.
    [monadTestnet.id]: http(MONAD_RPC),
  },
  ssr: true,
});
