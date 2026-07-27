import { z } from 'zod';
import type { ComplianceRule } from '@cleanace/cleanverse';
import { ComplianceRuleSchema } from '@cleanace/cleanverse';

/**
 * Thrown when an input destined for viem fails boundary validation.
 * Callers should map this to HTTP 400 at the controller layer (and to
 * Nest's `BadRequestException` if a global filter is wired).
 */
export class InvalidBoundaryInputError extends Error {
  constructor(
    public readonly field: string,
    public readonly issue: string,
    public readonly value?: unknown,
  ) {
    const v = value === undefined ? '' : ` (got ${safeStringify(value)})`;
    super(`Invalid ${field}: ${issue}${v}`);
    this.name = 'InvalidBoundaryInputError';
  }
}

/**
 * JSON.stringify with a BigInt replacer and a try/catch for circular refs.
 * JSON.stringify throws on BigInt by default and on circular structures;
 * both are common when callers pass arbitrary user payloads.
 */
function safeStringify(v: unknown): string {
  try {
    return JSON.stringify(v, (_key, val) => {
      if (typeof val === 'bigint') return `[BigInt ${(val as bigint).toString()}n]`;
      // JSON.stringify silently drops Symbol / function values, leaving a
      // misleading empty body in the boundary error. Replace with explicit
      // placeholders so the operator sees something in the (got …) suffix.
      if (typeof val === 'symbol' || typeof val === 'function') {
        return `[${typeof val}]`;
      }
      return val;
    });
  } catch {
    return '[unserializable]';
  }
}

// Numeric primitives --------------------------------------------------------

const SAFE_INT = (lo: number, hi: number) =>
  z.number().refine(
    (n) => Number.isFinite(n) && Number.isInteger(n) && n >= lo && n <= hi,
    { message: `must be a finite integer in [${lo}, ${hi}]` },
  );

function bad(value: unknown, msg: string, field: string): never {
  throw new InvalidBoundaryInputError(field, msg, value);
}

function ensureFiniteInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    bad(value, 'must be a finite number', field);
  }
  // Heuristic ms-vs-sec detection: any Unix-seconds timestamp beyond the year
  // 2286 (~1e10) is clearly milliseconds. This catches both integer and
  // non-integer cases (the previous check missed e.g. 1714761600000).
  if (Math.abs(value as number) > 1e10) {
    bad(value, 'looks like milliseconds — expected seconds since epoch', field);
  }
  return value as number;
}

/** Clamp a numeric to [lo, hi]. Throws on non-finite / wrong-type / out-of-range. */
export function clampInt(value: unknown, field: string, lo: number, hi: number): number {
  const r = SAFE_INT(lo, hi).safeParse(value);
  if (r.success) return r.data;
  bad(value, r.error.issues.map((i) => i.message).join('; '), field);
}

// Expiration time (seconds since epoch) ------------------------------------

const FAR_FUTURE_SEC = 100 * 365 * 24 * 60 * 60; // ~ year 2126
const PAST_GRACE_SEC = 24 * 60 * 60;            // 1 day
export const EXPIRATION_NEVER = 0;
export const EXPIRATION_FALLBACK_SEC = 1893456000; // 2030-01-01 UTC

/**
 * Parse + sanitize an `expirationTime` in seconds since epoch.
 * - `0` is passed through (means "never expires" in the registry).
 * - Far-future values are CLAMPED to `now + 100y` (uint64-safe).
 * - Past values are CLAMPED to `now + 24h` so A-Pass cache doesn't go
 *   stale the instant we register it.
 * - Numbers that look like ms (e.g. 1.7e12) are rejected, not guessed.
 *
 * Undefined / null return the EXPIRATION_FALLBACK_SEC, matching the prior
 * behaviour of `BigInt(input.expirationTime || EXPIRATION_FALLBACK_SEC)`.
 */
export function parseExpirationSec(
  value: unknown,
  field = 'expirationTime',
): number {
  if (value === undefined || value === null) return EXPIRATION_FALLBACK_SEC;
  const n = ensureFiniteInt(value, field);
  if (n === EXPIRATION_NEVER) return 0;
  const now = Math.floor(Date.now() / 1000);
  if (n < now - PAST_GRACE_SEC) return now + PAST_GRACE_SEC;
  if (n > now + FAR_FUTURE_SEC) return now + FAR_FUTURE_SEC;
  return n;
}

// Compliance rule -----------------------------------------------------------

/** 0-2 ASCII PRINTABLE characters (0x20-0x7E). Rejects multi-byte UTF-8, surrogate pairs. */
const ASCII_0_TO_2 = z
  .string()
  .max(2)
  .regex(/^[\x20-\x7E]{0,2}$/u, 'must be 0-2 ASCII printable chars');

/** ISO alpha-2 (auto-uppercased), e.g. "US" / "SG" — accepts lowercase input. */
const ISO_ALPHA2 = z
  .string()
  .max(4)
  .transform((s) => s.toUpperCase())
  .refine((s) => /^[A-Z]{2}$/u.test(s), {
    message: 'must be a 2-letter ISO country code (e.g. "US")',
  });

/**
 * Strict ComplianceRule schema for on-chain encoding.
 *
 * Stiffens the upstream @cleanace/cleanverse ComplianceRuleSchema with:
 * - allowed_group / allowed_sub_group: 0-2 ASCII printable chars
 *   (the previous behaviour silently truncated multi-byte UTF-8, producing
 *    bytes that never matched on-chain — see audit finding D1).
 * - min_tier / min_sub_tier: uint8 ABI range [0, 255]
 *   (the upstream schema only validates [0, 99]; in-range but ABI-illegal
 *    values would crash viem inside the contract call — see audit D3).
 * - countries: array of canonical ISO alpha-2, duplicates removed
 *   (audit D2: previous behaviour appended identical ISO codes 1:1, wasting
 *    gas on chain; non-alpha strings were silently dropped).
 * - is_black_list: must be a strict boolean.
 */
export const OnChainRuleSchema = ComplianceRuleSchema.extend({
  allowed_group: ASCII_0_TO_2,
  allowed_sub_group: ASCII_0_TO_2,
  min_tier: SAFE_INT(0, 255),
  min_sub_tier: SAFE_INT(0, 255),
  countries: z
    .array(ISO_ALPHA2)
    .transform((arr) => Array.from(new Set(arr)))
    .optional(),
  is_black_list: z.boolean({ invalid_type_error: 'is_black_list must be boolean' }).optional(),
});

/**
 * Strict parser for ComplianceRule.
 * Returns the canonical rule (uppercase group strings, deduped countries).
 * Throws {@link InvalidBoundaryInputError} on violation.
 */
export function parseOnChainRule(raw: unknown): ComplianceRule {
  const result = OnChainRuleSchema.safeParse(raw);
  if (result.success) {
    const r = result.data;
    // Defence in depth: even if group strings are within the regex above,
    // ensure canonical-case so the bytes encoded by padBytes2 are stable.
    return {
      ...r,
      allowed_group: r.allowed_group.toUpperCase(),
      allowed_sub_group: r.allowed_sub_group.toUpperCase(),
    };
  }
  const issue = result.error.issues
    .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    .join('; ');
  throw new InvalidBoundaryInputError('ComplianceRule', issue, raw);
}

/** Strict parser for uint8 numeric fields (tier, subTier, status). */
export function parseUint8(value: unknown, field: string): number {
  return clampInt(value, field, 0, 255);
}
