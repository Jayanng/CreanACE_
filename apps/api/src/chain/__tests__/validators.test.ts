import { describe, expect, it } from 'vitest';
import type { ComplianceRule } from '@cleanace/cleanverse';
import {
  InvalidBoundaryInputError,
  OnChainRuleSchema,
  clampInt,
  parseExpirationSec,
  parseOnChainRule,
  parseUint8,
  EXPIRATION_FALLBACK_SEC,
  EXPIRATION_NEVER,
} from '../validators';

// ──────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────

/** Run `fn` and assert it throws an InvalidBoundaryInputError; return it. */
function expectBoundaryError(fn: () => unknown): InvalidBoundaryInputError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(InvalidBoundaryInputError);
    return e as InvalidBoundaryInputError;
  }
  throw new Error('expected InvalidBoundaryInputError to be thrown');
}

// ──────────────────────────────────────────────────────────────────────────
// InvalidBoundaryInputError shape
// ──────────────────────────────────────────────────────────────────────────

describe('InvalidBoundaryInputError', () => {
  it('exposes field / issue / value and the descriptive message', () => {
    const e = new InvalidBoundaryInputError('tier', 'out of range', 999);
    expect(e.name).toBe('InvalidBoundaryInputError');
    expect(e).toBeInstanceOf(Error);
    expect(e.field).toBe('tier');
    expect(e.issue).toBe('out of range');
    expect(e.value).toBe(999);
    expect(e.message).toBe('Invalid tier: out of range (got 999)');
  });

  it('omits the value suffix when value is undefined', () => {
    const e = new InvalidBoundaryInputError('rule', 'too small');
    expect(e.value).toBeUndefined();
    expect(e.message).toBe('Invalid rule: too small');
  });

  it('serialises BigInt values without throwing (HIGH-1 fix)', () => {
    expect(() => new InvalidBoundaryInputError('meta', 'bad', { a: BigInt(1) })).not.toThrow();
    const e = new InvalidBoundaryInputError('meta', 'bad', { a: BigInt(1) });
    expect(e.message).toMatch(/Invalid meta: bad/);
    expect(e.message).toContain('BigInt');
    expect(e.value).toEqual({ a: BigInt(1) });
  });

  it('serialises circular references without throwing', () => {
    const circ: Record<string, unknown> = { name: 'x' };
    circ.self = circ;
    expect(() => new InvalidBoundaryInputError('meta', 'bad', circ)).not.toThrow();
    const e = new InvalidBoundaryInputError('meta', 'bad', circ);
    expect(e.message).toMatch(/Invalid meta: bad \(got \[unserializable\]\)/);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// parseUint8 / clampInt
// ──────────────────────────────────────────────────────────────────────────

describe('parseUint8 / clampInt', () => {
  it('accepts boundary values 0 and 255', () => {
    expect(parseUint8(0, 'tier')).toBe(0);
    expect(parseUint8(255, 'tier')).toBe(255);
    expect(parseUint8(99, 'tier')).toBe(99);
  });

  it('throws InvalidBoundaryInputError for out-of-range ints', () => {
    expectBoundaryError(() => parseUint8(256, 'tier'));
    expectBoundaryError(() => parseUint8(-1, 'tier'));
    expectBoundaryError(() => parseUint8(NaN, 'tier'));
    expectBoundaryError(() => parseUint8(Infinity, 'tier'));
    expectBoundaryError(() => parseUint8(1.5, 'tier'));
  });

  it('throws on wrong types', () => {
    expectBoundaryError(() => parseUint8('50', 'tier'));
    expectBoundaryError(() => parseUint8(null, 'tier'));
    expectBoundaryError(() => parseUint8({ value: 50 }, 'tier'));
    expectBoundaryError(() => parseUint8(undefined as unknown as number, 'tier'));
  });

  it('clampInt shares the same boundary semantics with custom range', () => {
    expect(clampInt(10, 'rank', 0, 100)).toBe(10);
    expectBoundaryError(() => clampInt(101, 'rank', 0, 100));
    expectBoundaryError(() => clampInt(-1, 'rank', 0, 100));
    expectBoundaryError(() => clampInt(NaN, 'rank', 0, 100));
  });

  it('clampInt surfaces field name in the error', () => {
    const e = expectBoundaryError(() => clampInt(101, 'rank', 0, 100));
    expect(e.field).toBe('rank');
    expect(e.issue).toMatch(/\[0, 100\]/);
    expect(e.value).toBe(101);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// parseExpirationSec
// ──────────────────────────────────────────────────────────────────────────

describe('parseExpirationSec', () => {
  const now = Math.floor(Date.now() / 1000);

  it('returns the fallback when value is undefined or null', () => {
    expect(parseExpirationSec(undefined)).toBe(EXPIRATION_FALLBACK_SEC);
    expect(parseExpirationSec(null)).toBe(EXPIRATION_FALLBACK_SEC);
  });

  it('treats 0 as "never expires" and passes it through', () => {
    expect(parseExpirationSec(0)).toBe(EXPIRATION_NEVER);
  });

  it('passes through a sane future timestamp unchanged', () => {
    const future = now + 3600; // 1 hour from now
    expect(parseExpirationSec(future)).toBe(future);
  });

  it('clamps past values to now + 24h grace window', () => {
    const past = now - 7 * 24 * 60 * 60; // 7 days ago
    const result = parseExpirationSec(past);
    expect(result).toBeGreaterThan(now);
    expect(result).toBeLessThanOrEqual(now + 24 * 60 * 60 + 5);
  });

  it('clamps far-future values to now + 100y', () => {
    const farFuture = now + 200 * 365 * 24 * 60 * 60;
    const result = parseExpirationSec(farFuture);
    const limit = now + 100 * 365 * 24 * 60 * 60;
    expect(result).toBeLessThanOrEqual(limit + 5);
    expect(result).toBeGreaterThan(now);
  });

  it('rejects ms-vs-sec heuristically (numbers > 1e10)', () => {
    const ms = 1_714_761_600_000; // milliseconds since epoch
    const e = expectBoundaryError(() => parseExpirationSec(ms));
    expect(e.field).toBe('expirationTime');
    expect(e.issue).toMatch(/milliseconds|seconds since epoch/);
  });

  it('rejects negative integers (clamps to now + 24h grace, no throw)', () => {
    const result = parseExpirationSec(-1);
    expect(result).toBeGreaterThan(now);
  });

  it('rejects NaN, Infinity, and non-numeric types', () => {
    expectBoundaryError(() => parseExpirationSec(NaN));
    expectBoundaryError(() => parseExpirationSec(Infinity));
    expectBoundaryError(() => parseExpirationSec(-Infinity));
    expectBoundaryError(() => parseExpirationSec('123'));
    expectBoundaryError(() => parseExpirationSec({}));
    expectBoundaryError(() => parseExpirationSec([]));
  });

  it('uses the passed-in field name in the error', () => {
    const e = expectBoundaryError(() => parseExpirationSec(NaN, 'exp'));
    expect(e.field).toBe('exp');
  });
});

// ──────────────────────────────────────────────────────────────────────────
// parseOnChainRule
// ──────────────────────────────────────────────────────────────────────────

describe('parseOnChainRule', () => {
  const valid: ComplianceRule = {
    allowed_group: '',
    allowed_sub_group: '',
    min_tier: 30,
    min_sub_tier: 0,
    is_black_list: false,
    countries: ['US', 'SG'],
  };

  // ----- accept paths -----

  it('accepts a canonical rule and returns it unchanged', () => {
    const r = parseOnChainRule(valid);
    expect(r).toEqual(valid);
  });

  it('is idempotent on canonical data (no re-mutation)', () => {
    const once = parseOnChainRule(valid);
    const twice = parseOnChainRule(once);
    expect(twice).toEqual(once);
    expect(twice.allowed_group).toBe('');
    expect(twice.countries).toEqual(['US', 'SG']);
  });

  it('uppercases allowed_group / allowed_sub_group', () => {
    const r = parseOnChainRule({
      ...valid,
      allowed_group: 'ab',
      allowed_sub_group: 'xy',
    });
    expect(r.allowed_group).toBe('AB');
    expect(r.allowed_sub_group).toBe('XY');
  });

  it('accepts lowercase ISO country codes and upper-cases them', () => {
    const r = parseOnChainRule({ ...valid, countries: ['us', 'sg'] });
    expect(r.countries).toEqual(['US', 'SG']);
  });

  it('dedupes repeated countries (case-insensitively, after toUpperCase)', () => {
    const r = parseOnChainRule({ ...valid, countries: ['US', 'US', 'sg'] });
    expect(r.countries).toEqual(['US', 'SG']);
  });

  it('accepts uint8 boundary values 0 and 255', () => {
    expect(parseOnChainRule({ ...valid, min_tier: 0 }).min_tier).toBe(0);
    expect(parseOnChainRule({ ...valid, min_tier: 255 }).min_tier).toBe(255);
    expect(parseOnChainRule({ ...valid, min_sub_tier: 0 }).min_sub_tier).toBe(0);
    expect(parseOnChainRule({ ...valid, min_sub_tier: 255 }).min_sub_tier).toBe(255);
  });

  it('accepts is_black_list = true', () => {
    const r = parseOnChainRule({ ...valid, is_black_list: true });
    expect(r.is_black_list).toBe(true);
  });

  it('accepts missing optional fields (countries, is_black_list) — LOW-1 cleanup', () => {
    const r = parseOnChainRule({
      allowed_group: '',
      allowed_sub_group: '',
      min_tier: 30,
      min_sub_tier: 0,
    });
    expect(r.countries).toBeUndefined();
    expect(r.is_black_list).toBeUndefined();
  });

  // ----- reject paths -----

  it('rejects multi-byte UTF-8 in allowed_group (audit D1)', () => {
    const e = expectBoundaryError(() =>
      parseOnChainRule({ ...valid, allowed_group: '🌍' }),
    );
    expect(e.field).toBe('ComplianceRule');
    expect(e.issue).toMatch(/allowed_group/);
    expect(e.value).toBeTruthy();
  });

  it('rejects lone surrogate (UTF-16 fragment) in allowed_sub_group', () => {
    expectBoundaryError(() =>
      parseOnChainRule({ ...valid, allowed_sub_group: '\uD83C' }),
    );
  });

  it('rejects group strings longer than 2 chars (audit D1)', () => {
    expectBoundaryError(() =>
      parseOnChainRule({ ...valid, allowed_group: 'ACCREDITED' }),
    );
    expectBoundaryError(() =>
      parseOnChainRule({ ...valid, allowed_sub_group: 'XYZ1' }),
    );
  });

  it('rejects min_tier out of ABI range (audit D3)', () => {
    const e = expectBoundaryError(() =>
      parseOnChainRule({ ...valid, min_tier: 256 }),
    );
    expect(e.issue).toMatch(/min_tier/);
  });

  it('rejects negative min_tier', () => {
    expectBoundaryError(() => parseOnChainRule({ ...valid, min_tier: -1 }));
  });

  it('rejects non-integer min_tier', () => {
    expectBoundaryError(() => parseOnChainRule({ ...valid, min_tier: 1.5 }));
  });

  it('rejects min_sub_tier out of range', () => {
    expectBoundaryError(() =>
      parseOnChainRule({ ...valid, min_sub_tier: 256 }),
    );
    expectBoundaryError(() =>
      parseOnChainRule({ ...valid, min_sub_tier: -1 }),
    );
  });

  it('rejects country codes that are not exactly 2 letters (audit D2)', () => {
    const cases: unknown[] = [
      ['USA'], // 3 chars
      ['U'],   // 1 char
      ['U1'],  // digit
      ['U-'],  // hyphen
      [''],    // empty
    ];
    for (const countries of cases) {
      const e = expectBoundaryError(() =>
        parseOnChainRule({ ...valid, countries: countries as string[] }),
      );
      expect(e.issue).toMatch(/countries/);
    }
  });

  it('rejects is_black_list when not a strict boolean (LOW-2)', () => {
    const cases: unknown[] = [1, 'true', null, 'false', 0, {}];
    for (const bl of cases) {
      expectBoundaryError(() =>
        parseOnChainRule({ ...valid, is_black_list: bl as boolean }),
      );
    }
  });

  it('rejects non-string allowed_group (LOW-2)', () => {
    expectBoundaryError(() =>
      parseOnChainRule({ ...valid, allowed_group: 42 as unknown as string }),
    );
    expectBoundaryError(() =>
      parseOnChainRule({ ...valid, allowed_group: null as unknown as string }),
    );
    expectBoundaryError(() =>
      parseOnChainRule({ ...valid, allowed_sub_group: {} as unknown as string }),
    );
  });

  it('rejects missing required fields', () => {
    expectBoundaryError(() =>
      parseOnChainRule({ ...valid, min_tier: undefined as unknown as number }),
    );
    expectBoundaryError(() =>
      parseOnChainRule({ ...valid, allowed_group: undefined as unknown as string }),
    );
    expectBoundaryError(() =>
      parseOnChainRule({ ...valid, allowed_sub_group: undefined as unknown as string }),
    );
  });

  it('rejects non-object inputs entirely', () => {
    expectBoundaryError(() => parseOnChainRule(null));
    expectBoundaryError(() => parseOnChainRule('rule'));
    expectBoundaryError(() => parseOnChainRule(42));
    expectBoundaryError(() => parseOnChainRule([]));
  });

  it('aggregates multiple issues into a single error message', () => {
    const e = expectBoundaryError(() =>
      parseOnChainRule({
        allowed_group: '🌍',
        allowed_sub_group: 'XYZ',
        min_tier: 300,
        min_sub_tier: -1,
        countries: ['US', 'X1'],
      }),
    );
    expect(e.field).toBe('ComplianceRule');
    expect(e.issue).toMatch(/allowed_group/);
    expect(e.issue).toMatch(/allowed_sub_group/);
    expect(e.issue).toMatch(/min_tier/);
    expect(e.issue).toMatch(/min_sub_tier/);
    expect(e.issue).toMatch(/countries/);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// OnChainRuleSchema (Zod schema direct usage for advanced consumers)
// ──────────────────────────────────────────────────────────────────────────

describe('OnChainRuleSchema', () => {
  it('parses a canonical rule', () => {
    const parsed = OnChainRuleSchema.safeParse({
      allowed_group: '',
      allowed_sub_group: '',
      min_tier: 30,
      min_sub_tier: 0,
      is_black_list: false,
      countries: ['US'],
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects the same shapes as parseOnChainRule', () => {
    const parsed = OnChainRuleSchema.safeParse({
      allowed_group: '🌍',
      allowed_sub_group: '',
      min_tier: 30,
      min_sub_tier: 0,
    });
    expect(parsed.success).toBe(false);
  });
});
