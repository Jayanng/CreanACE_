const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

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
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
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
  rampWidget: (body: { quoteToken: string }) =>
    api('/ramp/widget', { method: 'POST', body: JSON.stringify(body) }),
  rampOrder: (orderId: string) => api(`/ramp/order/${orderId}`),
};
