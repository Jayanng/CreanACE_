import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@cleanace/shared'],
  reactStrictMode: true,
};

export default nextConfig;
