import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

/**
 * Cleanverse Cooperate API AES helpers.
 * - AES/CBC/PKCS5Padding (Node PKCS7 == PKCS5 for 16-byte blocks)
 * - Key = Base64.decode(CLEANVERSE_API_KEY)
 * - IV  = 16 zero bytes
 * api-key must NEVER be sent over the wire — only used locally.
 */

function resolveKey(apiKey?: string): Buffer {
  const raw = apiKey ?? process.env.CLEANVERSE_API_KEY;
  if (!raw) throw new Error('CLEANVERSE_API_KEY is required for crypto operations');
  return Buffer.from(raw, 'base64');
}

function aesAlgo(key: Buffer): string {
  if (key.length === 16) return 'aes-128-cbc';
  if (key.length === 24) return 'aes-192-cbc';
  if (key.length === 32) return 'aes-256-cbc';
  throw new Error(`Invalid AES key length: ${key.length} (expected 16, 24, or 32)`);
}

const ZERO_IV = Buffer.alloc(16, 0);

/** Encrypt a JSON-serializable value → Base64 ciphertext string. */
export function encrypt(objOrString: unknown, apiKey?: string): string {
  const key = resolveKey(apiKey);
  const plaintext =
    typeof objOrString === 'string' ? objOrString : JSON.stringify(objOrString);
  const cipher = createCipheriv(aesAlgo(key), key, ZERO_IV);
  const buf = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return buf.toString('base64');
}

/** Decrypt a Base64 ciphertext → UTF-8 JSON string. */
export function decrypt(base64Ciphertext: string, apiKey?: string): string {
  const key = resolveKey(apiKey);
  const decipher = createDecipheriv(aesAlgo(key), key, ZERO_IV);
  const buf = Buffer.concat([
    decipher.update(Buffer.from(base64Ciphertext, 'base64')),
    decipher.final(),
  ]);
  return buf.toString('utf8');
}

/** HMAC-SHA256 over raw webhook body; returns lowercase hex. */
export function hmacSha256Hex(rawBody: string, keyBytes?: Buffer, apiKey?: string): string {
  const key = keyBytes ?? resolveKey(apiKey);
  return createHmac('sha256', key).update(rawBody, 'utf8').digest('hex');
}

export function randomRequestId(): string {
  return randomBytes(16).toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/, '$1-$2-$3-$4-$5');
}

/** Build AES envelope body for encrypted endpoints. */
export function encryptEnvelope(plaintext: unknown, apiKey?: string): { data: string } {
  return { data: encrypt(plaintext, apiKey) };
}
