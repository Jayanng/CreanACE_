/** Thrown when Cooperate API outer envelope code is not "0000". */
export class ApiError extends Error {
  readonly code: string;
  readonly subCode?: string;
  readonly data?: unknown;

  constructor(opts: { code: string; message: string; subCode?: string; data?: unknown }) {
    super(opts.message);
    this.name = 'ApiError';
    this.code = opts.code;
    this.subCode = opts.subCode;
    this.data = opts.data;
  }
}

/**
 * generate_apass can return code "1000" when an A-Pass group already exists.
 * Caller should retry with override:true (or pass allowOverride on the input).
 */
export class NeedsOverrideError extends Error {
  readonly code = '1000';

  constructor(message = 'A-Pass group exists; retry with override:true') {
    super(message);
    this.name = 'NeedsOverrideError';
  }
}

/** Extract bracketed sub-codes like [RM_007] or [12026] from message. */
export function extractSubCode(message: string | undefined | null): string | undefined {
  if (!message) return undefined;
  const m = message.match(/\[([^\]]+)\]/);
  return m?.[1];
}
