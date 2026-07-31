/**
 * Default to SAME-ORIGIN (empty string → relative URL) so the browser fetches
 * `/apass/...`/`/atoken/...`/etc. against `:3000`, and Next.js's rewrites in
 * `next.config.ts` proxy them server-side to `http://localhost:3001`.
 *
 * Why same-origin matters: in GitHub Codespaces / gitpod / VS Code port
 * forwarding / ngrok, the browser's origin is `https://xxx-3000.*` (HTTPS),
 * NOT `http://localhost:3000`. A direct `fetch('http://localhost:3001/...')`
 * triggers CORS + mixed-content blocks → "Failed to fetch" in the wizard.
 *
 * Override via `NEXT_PUBLIC_API_URL` at build time when you genuinely want to
 * cross-origin the API (e.g. against a deployed staging API).
 *
 * Runtime guard: even if a root `.env` (or shell export) bakes
 * `http://localhost:3001` into the client bundle, ignore it when the page is
 * not on localhost — process env wins over `.env.local` in Next.js, so the
 * empty override alone is not enough in Codespaces.
 */
const RAW_API_URL = process.env.NEXT_PUBLIC_API_URL ?? '';

function resolveApiUrl(): string {
  const raw = RAW_API_URL.trim();
  if (!raw || raw === '/') return '';
  if (typeof window !== 'undefined') {
    const pageIsLocal =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';
    const apiIsLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i.test(
      raw,
    );
    if (!pageIsLocal && apiIsLocal) return '';
  }
  // Avoid `//apass/...` (protocol-relative) when someone sets API_URL to `/`.
  return raw.replace(/\/$/, '');
}

export type ApiResult<T> = {
  code: string;
  data: T;
  message?: string;
  subCode?: string;
};

export async function api<T>(
  path: string,
  init?: RequestInit,
): Promise<ApiResult<T>> {
  const res = await fetch(`${resolveApiUrl()}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    // Surface non-2xx before JSON parse so proxy/upstream HTML errors aren't opaque.
    let message = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as ApiResult<T>;
      if (errBody?.message) return errBody;
      message = errBody?.message || message;
    } catch {
      /* non-JSON body */
    }
    throw new Error(message);
  }
  const json = (await res.json()) as ApiResult<T>;
  return json;
}

export const endpoints = {
  healthz: () =>
    api<{
      ok: boolean;
      cleanverseMode: string;
      chainBridge?: boolean;
      signer?: string;
      chainId?: number;
      block?: number;
      indexer?: {
        enabled: boolean;
        lastProcessedBlock: number;
        pollMs: number;
        batch: number;
      };
      contracts?: Record<string, string>;
    }>('/healthz'),
  verifyAPass: (body: { chain: string; atoken: string; address: string }) =>
    api('/apass/verify', { method: 'POST', body: JSON.stringify(body) }),
  queryAPass: (chain: string, addr: string) => api(`/apass/${chain}/${addr}`),
  generateAPass: (body: unknown) =>
    api('/apass/generate', { method: 'POST', body: JSON.stringify(body) }),
  updateStatus: (body: unknown) =>
    api('/apass/update', { method: 'POST', body: JSON.stringify(body) }),
  launchAToken: (body: unknown) =>
    api('/atoken/launch', { method: 'POST', body: JSON.stringify(body) }),
  launchWrappedAToken: (body: unknown) =>
    api('/atoken/launch_wrapped', { method: 'POST', body: JSON.stringify(body) }),
  registerAToken: (body: unknown) =>
    api('/atoken/register', { method: 'POST', body: JSON.stringify(body) }),
  registerWrappedAToken: (body: unknown) =>
    api('/atoken/register_wrapped', { method: 'POST', body: JSON.stringify(body) }),
  applyStatus: (requestId: string) => api(`/atoken/apply/${requestId}`),
  myATokens: () => api('/atoken/mine'),
  aTokenRules: (chain: string, atoken: string) =>
    api(`/atoken/rules?chain=${chain}&atoken=${atoken}`),
  simulate: (body: { chain: string; atoken: string; address: string }) =>
    api('/market/simulate', { method: 'POST', body: JSON.stringify(body) }),
  offers: () => api('/market/offers'),
  takeOffer: (body: {
    offerId?: number;
    buyer: string;
    amount: string;
    chain?: string;
    tokenAddr?: string;
  }) => api('/market/take', { method: 'POST', body: JSON.stringify(body) }),
  activity: () => api('/compliance/activity'),
  ledgerTxs: (params?: { chain?: string; address?: string; pageSize?: number }) => {
    const q = new URLSearchParams();
    if (params?.chain) q.set('chain', params.chain);
    if (params?.address) q.set('address', params.address);
    if (params?.pageSize) q.set('pageSize', String(params.pageSize));
    const qs = q.toString();
    return api<{
      items: Array<{
        txHash: string;
        chain?: string;
        from?: string;
        to?: string;
        amount?: string;
        token?: string;
        timestamp?: number;
        type?: string;
      }>;
      total?: number;
    }>(`/compliance/txs${qs ? `?${qs}` : ''}`);
  },
  institutionTxs: (params: {
    institution: string;
    user: string;
    type?: 'deposit' | 'withdraw';
    chain?: string;
    symbol?: string;
    pageSize?: number;
  }) => {
    const q = new URLSearchParams();
    q.set('institution', params.institution);
    q.set('user', params.user);
    if (params.type) q.set('type', params.type);
    if (params.chain) q.set('chain', params.chain);
    if (params.symbol) q.set('symbol', params.symbol);
    if (params.pageSize) q.set('pageSize', String(params.pageSize));
    const qs = q.toString();
    return api<{
      items: Array<{
        txs?: Array<{
          chain?: string;
          symbol?: string;
          txHash?: string;
          fromAddress?: string;
          fromOrgName?: string;
          toAddress?: string;
          amount?: string;
          feeAmount?: string;
          type?: string;
          blockNumber?: number;
          blockTime?: number;
          status?: string;
        }>;
      }>;
      total?: number;
    }>(`/compliance/institution-txs${qs ? `?${qs}` : ''}`);
  },
  portfolio: (address?: string) =>
    api(
      `/compliance/portfolio${address ? `?address=${encodeURIComponent(address)}` : ''}`,
    ),
  transfer: (body: {
    chain: string;
    atoken: string;
    from: string;
    to: string;
    amount: string;
  }) => api('/compliance/transfer', { method: 'POST', body: JSON.stringify(body) }),
  travelRule: (body: { chain: string; txHash: string }) =>
    api('/compliance/report', { method: 'POST', body: JSON.stringify(body) }),
  rampQuote: (body: {
    buyOrSell: 'BUY' | 'SELL';
    fiatCurrency: string;
    cryptoCurrency: string;
    amount: string | number;
    chain: string;
    wallet: string;
    paymentMethod?: string;
  }) => api('/ramp/quote', { method: 'POST', body: JSON.stringify(body) }),
  rampWidget: (body: {
    quoteToken: string;
    wallet: { address: string; chain: string };
    email?: string;
  }) => api('/ramp/widget', { method: 'POST', body: JSON.stringify(body) }),
  rampOrder: (orderId: string) => api(`/ramp/order/${orderId}`),
};
