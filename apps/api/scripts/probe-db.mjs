/**
 * One-shot DB reachability probe. Prints host + OK/FAIL only (no secrets).
 */
import { PrismaClient } from '@prisma/client';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 0) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    if (!process.env[k]) process.env[k] = v;
  }
}

// Prefer monorepo root then apps/api
loadEnvFile(resolve(process.cwd(), '../../.env'));
loadEnvFile(resolve(process.cwd(), '.env'));

const url = process.env.DATABASE_URL;
if (!url) {
  console.log('RESULT=NO_DATABASE_URL');
  process.exit(2);
}

const host = (url.match(/@([^/?]+)/) || [])[1] || 'unknown';
const hasPooler = host.includes('pooler');
const hasSsl = url.includes('sslmode=');
const hasTimeout = url.includes('connect_timeout=');
console.log(
  `CONFIG host=${host} pooler=${hasPooler} sslmode=${hasSsl} connect_timeout=${hasTimeout}`,
);

const prisma = new PrismaClient({
  datasources: { db: { url } },
  log: ['error', 'warn'],
});

const t0 = Date.now();
const TIMEOUT_MS = 12_000;

try {
  await Promise.race([
    (async () => {
      await prisma.$connect();
      const rows = await prisma.$queryRawUnsafe('SELECT 1 AS ok');
      console.log(`RESULT=OK elapsed_ms=${Date.now() - t0} rows=${JSON.stringify(rows)}`);
    })(),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`timeout ${TIMEOUT_MS}ms`)), TIMEOUT_MS),
    ),
  ]);
  process.exitCode = 0;
} catch (e) {
  console.log(`RESULT=FAIL elapsed_ms=${Date.now() - t0} error=${e.message}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect().catch(() => undefined);
}
