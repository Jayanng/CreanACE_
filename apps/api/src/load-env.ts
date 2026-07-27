/**
 * Load monorepo env files before Nest / Prisma boot.
 * Nest ConfigModule alone is not always early enough for PrismaClient.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function loadEnvFile(file: string) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith('#')) continue;
    const i = s.indexOf('=');
    if (i === -1) continue;
    const k = s.slice(0, i).trim();
    let v = s.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    if (process.env[k] === undefined) process.env[k] = v;
  }
}

// dist/main.js → apps/api ; ts watch uses same outDir
const apiRoot = resolve(__dirname, '..');
const monorepoRoot = resolve(apiRoot, '../..');

for (const f of [
  resolve(apiRoot, '.env'),
  resolve(monorepoRoot, '.env'),
  resolve(monorepoRoot, '.env.deploy'),
  resolve(monorepoRoot, '.env.sandbox'),
]) {
  loadEnvFile(f);
}
