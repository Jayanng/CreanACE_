import type { NextConfig } from 'next';
import path from 'node:path';

/** Empty stub so wagmi/baseAccount optional x402 deps don't break the build. */
const empty = path.join(__dirname, 'src/lib/empty-module.js');

const nextConfig: NextConfig = {
  transpilePackages: ['@cleanace/shared'],
  reactStrictMode: true,
  webpack: (config) => {
    config.resolve.alias = {
      ...(config.resolve.alias ?? {}),
      '@x402/core/client': empty,
      '@x402/evm/exact/client': empty,
      '@x402/evm/upto/client': empty,
      '@x402/core': empty,
      '@x402/evm': empty,
    };
    return config;
  },
};

export default nextConfig;
