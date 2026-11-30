/**
 * Launch readiness check. Run it in the deployed environment (it uses that
 * environment's variables and database), e.g. on Railway:
 *
 *   railway ssh   (then, inside the container)   npm run preflight -- --target=staging
 *
 * Locally (repository root): npm run preflight -w @freshhome/api -- --target=staging
 *
 * Prints what is missing or unsafe; never prints secret values. Exit code 1 when
 * something blocks launch.
 */
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { loadEnv } from '../config/env.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { type Check, type DbFacts, dbChecks, envChecks, summarize, type Target } from './readiness.js';

try {
  process.loadEnvFile('.env');
} catch {
  /* platform env */
}

const target: Target = process.argv.includes('--target=production') ? 'production' : 'staging';
const checks: Check[] = [];
let env: ReturnType<typeof loadEnv>;
try {
  env = loadEnv();
} catch (e) {
  console.log(`✖ [Configuration] ${(e as Error).message}`);
  process.exit(1);
}
checks.push(...envChecks(env, target));

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL, max: 1 }) });
try {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const migrationsDir = path.resolve(here, '../../../prisma/migrations');
  const expected = readdirSync(migrationsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  const applied = await prisma.$queryRaw<Array<{ migration_name: string }>>`SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL`.catch(() => []);
  const appliedSet = new Set(applied.map((r) => r.migration_name));
  const legalRow = await prisma.appSetting.findUnique({ where: { key: 'legal' } });
  const facts: DbFacts = {
    pendingMigrations: expected.filter((m) => !appliedSet.has(m)),
    superAdmins: (await prisma.user.findMany({ where: { platformRole: 'SUPER_ADMIN', deletedAt: null }, select: { totpEnabledAt: true } })).map((u) => ({ mfa: !!u.totpEnabledAt })),
    legal: Object.fromEntries(Object.entries((legalRow?.value ?? {}) as Record<string, unknown>).map(([k, v]) => [k, typeof v === 'string' ? v : ''])),
    unlinkedPrices: (
      await prisma.planPrice.findMany({ where: { isActive: true, stripePriceId: null, plan: { isPublic: true, isActive: true } }, include: { plan: true } })
    ).map((p) => `${p.plan.code}/${p.interval}`),
  };
  checks.push(...dbChecks(facts, target, env.stripeMode !== 'disabled'));
} catch (e) {
  checks.push({ level: 'fail', area: 'Database', message: `Cannot read the database: ${(e as Error).message.split('\n')[0]}` });
} finally {
  await prisma.$disconnect().catch(() => undefined);
}

const s = summarize(checks);
console.log(`FreshHome readiness (${target})\n`);
console.log(s.text);
process.exit(s.fails ? 1 : 0);
