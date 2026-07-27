import { randomUUID } from 'node:crypto';
import { ApiError, extractSubCode } from './errors';
import { encryptEnvelope } from './crypto';

export type CooperateResponse<T = unknown> = {
  code: string;
  message?: string;
  data: T;
};

export type HttpClientOptions = {
  baseUrl: string;
  apiId: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
};

/**
 * Thin fetch wrapper for Cleanverse Cooperate API.
 * Always sets `api-id` + `Content-Type: application/json`.
 * Optionally sets `X-Request-ID` (UUID) per call.
 */
export class CooperateHttp {
  readonly baseUrl: string;
  readonly apiId: string;
  readonly apiKey?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: HttpClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.apiId = opts.apiId;
    this.apiKey = opts.apiKey;
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'api-id': this.apiId,
      'X-Request-ID': randomUUID(),
    };
  }

  async request<T = unknown>(
    pathname: string,
    opts: {
      method?: 'GET' | 'POST';
      body?: unknown;
      encrypted?: boolean;
      /** If false, return raw envelope even when code !== 0000 */
      throwOnError?: boolean;
    } = {},
  ): Promise<CooperateResponse<T>> {
    const method = opts.method ?? 'POST';
    const throwOnError = opts.throwOnError !== false;
    let body: string | undefined;

    if (method !== 'GET' && opts.body !== undefined) {
      if (opts.encrypted) {
        body = JSON.stringify(encryptEnvelope(opts.body, this.apiKey));
      } else {
        body = JSON.stringify(opts.body);
      }
    }

    const url = `${this.baseUrl}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
    const res = await this.fetchImpl(url, {
      method,
      headers: this.headers(),
      body,
    });

    const text = await res.text();
    let json: CooperateResponse<T> | null = null;
    try {
      json = JSON.parse(text) as CooperateResponse<T>;
    } catch {
      throw new ApiError({
        code: String(res.status),
        message: `Non-JSON response (${res.status}): ${text.slice(0, 200)}`,
      });
    }

    if (throwOnError && String(json.code) !== '0000') {
      throw new ApiError({
        code: String(json.code),
        message: json.message ?? 'Cooperate API error',
        subCode: extractSubCode(json.message),
        data: json.data,
      });
    }

    return json;
  }

  postPlain<T = unknown>(pathname: string, body: unknown, throwOnError = true) {
    return this.request<T>(pathname, { method: 'POST', body, encrypted: false, throwOnError });
  }

  postEncrypted<T = unknown>(pathname: string, body: unknown, throwOnError = true) {
    return this.request<T>(pathname, { method: 'POST', body, encrypted: true, throwOnError });
  }

  get<T = unknown>(pathname: string, throwOnError = true) {
    return this.request<T>(pathname, { method: 'GET', throwOnError });
  }
}
