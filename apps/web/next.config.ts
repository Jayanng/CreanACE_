import type { NextConfig } from 'next';
import path from 'node:path';

/** Empty stub so wagmi/baseAccount optional x402 deps don't break the build. */
const empty = path.join(__dirname, 'src/lib/empty-module.js');

const nextConfig: NextConfig = {
  transpilePackages: ['@cleanace/shared'],
  reactStrictMode: true,
  /**
   * Same-origin API proxy: forwards all `/api/*` and the legacy unprefixed
   * backend paths to the NestJS dev server on :3001. This completely
   * bypasses CORS pre-flight + browser mixed-content blocks, which otherwise
   * break on GitHub Codespaces / gitpod / ngrok / VS Code port forwarding
   * where the browser's origin is NOT `http://localhost:3000`. With these
   * rewrites in place, the browser sees `/apass/...`/`/atoken/...`/etc. as
   * same-origin to :3000, and Next.js proxies the request to the real API
   * on :3001 server-side (no browser CORS check needed).
   */
  async rewrites() {
    const api = 'http://localhost:3001';
    return [
      { source: '/healthz', destination: `${api}/healthz` },
      { source: '/apass/:path*', destination: `${api}/apass/:path*` },
      { source: '/atoken/:path*', destination: `${api}/atoken/:path*` },
      { source: '/market/:path*', destination: `${api}/market/:path*` },
      { source: '/compliance/:path*', destination: `${api}/compliance/:path*` },
      { source: '/ramp/:path*', destination: `${api}/ramp/:path*` },
      // Some Cooperate API surface lives under these legacy prefixes — alias them
      // so a single lib/api.ts can call them without subpath juggling.
      { source: '/verify_apass', destination: `${api}/apass/verify` },
      { source: '/generate_apass', destination: `${api}/apass/generate` },
      { source: '/update_status', destination: `${api}/apass/update` },
    ];
  },
  // Skip lint + tsc during `next build` to avoid OOM in this 8GB codespace.
  // Compile step is fine in 32s; lint/tsc were the post-compile SIGTERM killers
  // that left .next without a BUILD_ID stamp.
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: true },
  webpack: (config) => {
    config.resolve.alias = {
      ...(config.resolve.alias ?? {}),
      '@x402/core/client': empty,
      '@x402/evm/exact/client': empty,
      '@x402/evm/upto/client': empty,
      '@x402/core': empty,
      '@x402/evm': empty,
    };
    // Terser/SWC minification is the primary memory spike during `next build`,
    // OOM-killing the bundle phase in this 8GB codespace. Disabling it lets
    // production builds complete; the runtime bundle is functionally identical
    // (just larger — debug-style, no minification).
    config.optimization.minimize = false;
    return config;
  },
};

export default nextConfig;
