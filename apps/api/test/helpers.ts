/**
 * Integration-test harness: an in-process PostgreSQL (PGlite, real Postgres
 * compiled to WASM) exposed over the Postgres wire protocol, so the API uses
 * the exact production driver stack (pg + @prisma/adapter-pg). No Docker needed.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import type { INestApplication } from '@nestjs/common';

const here = path.dirname(fileURLToPath(import.meta.url));
// Compiled tests live in dist/test; migrations live in <api>/prisma/migrations.
const migrationsDir = path.resolve(here, '../../prisma/migrations');

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (typeof addr === 'object' && addr) {
        const { port } = addr;
        srv.close(() => resolve(port));
      } else reject(new Error('no port'));
    });
  });
}

export interface TestContext {
  baseUrl: string;
  app: INestApplication;
  outbox: Array<{ to: string; subject: string; text: string }>;
  /** Direct DB access for arranging state that only CLI/webhooks/admins can create. */
  prisma: import('../src/prisma/prisma.service.js').PrismaService;
  dbUrl: string;
  close: () => Promise<void>;
}

export async function startTestApp(envOverrides: Record<string, string> = {}): Promise<TestContext> {
  const db = await PGlite.create();
  for (const dir of readdirSync(migrationsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    await db.exec(readFileSync(path.join(migrationsDir, dir, 'migration.sql'), 'utf8'));
  }
  const dbPort = await freePort();
  const dbServer = new PGLiteSocketServer({ db, port: dbPort, host: '127.0.0.1', maxConnections: 8 });
  await dbServer.start();

  const env = {
    NODE_ENV: 'test',
    DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${dbPort}/postgres?sslmode=disable`,
    DATABASE_POOL_MAX: '1',
    JWT_ACCESS_SECRET: 'test-secret-that-is-at-least-32-characters-long',
    AUTH_THROTTLE_LIMIT: '1000',
    THROTTLE_LIMIT: '10000',
    MAIL_DRIVER: 'log',
    // Most suites test the paid product; private-mode.spec.ts covers BILLING_ENABLED=false.
    BILLING_ENABLED: 'true',
    APP_PUBLIC_URL: 'freshhome://',
    ...envOverrides,
  };
  Object.assign(process.env, env);
  // Import after env is set: throttle decorators read limits at module load.
  const { loadEnv } = await import('../src/config/env.js');
  const { createApp } = await import('../src/app.factory.js');
  const { MailService } = await import('../src/mail/mail.service.js');
  const { PrismaService } = await import('../src/prisma/prisma.service.js');
  const app = await createApp(loadEnv(env), { logger: false });
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  const mail = app.get(MailService);

  return {
    baseUrl: url.replace('[::1]', '127.0.0.1'),
    app,
    outbox: mail.outbox,
    prisma: app.get(PrismaService),
    dbUrl: env.DATABASE_URL,
    close: async () => {
      await app.close();
      await dbServer.stop();
      await db.close();
    },
  };
}

export interface ApiResult<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

/**
 * Test client. Uses body token transport (like a native client) unless `cookies: true`,
 * which behaves like the browser PWA (no X-Token-Transport header).
 */
export function client(baseUrl: string) {
  return async function api<T = any>(
    method: string,
    route: string,
    opts: { body?: unknown; token?: string; headers?: Record<string, string>; browser?: boolean } = {},
  ): Promise<ApiResult<T>> {
    const url = route.startsWith('/health') ? `${baseUrl}${route}` : `${baseUrl}/api/v1${route}`;
    const res = await fetch(url, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(opts.browser ? {} : { 'x-token-transport': 'body' }),
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.headers ?? {}),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined, headers: res.headers };
  };
}

/** Arrange Family access for a household owner without Stripe (as the admin dashboard would). */
export async function grantPlan(ctx: TestContext, userId: string, tier: 'PERSONAL' | 'FAMILY' = 'FAMILY', expiresAt: Date | null = null) {
  await ctx.prisma.complimentaryGrant.create({ data: { userId, tier, expiresAt } });
}

/** Make a platform admin directly in the DB (the real path is the provisioning CLI). */
export async function makeSuperAdmin(ctx: TestContext, userId: string) {
  await ctx.prisma.user.update({ where: { id: userId }, data: { platformRole: 'SUPER_ADMIN', isProtected: true } });
}

let counter = 0;
export function uniqueEmail(prefix = 'user'): string {
  counter += 1;
  return `${prefix}.${process.pid}.${counter}.${Date.now()}@example.com`;
}

export async function registerUser(
  api: ReturnType<typeof client>,
  displayName = 'Μαρία',
): Promise<{ token: string; refreshToken: string; userId: string; email: string; password: string }> {
  const email = uniqueEmail();
  const password = 'σωστό-άλογο-μπαταρία';
  const r = await api('POST', '/auth/register', { body: { email, password, displayName, acceptTerms: true } });
  if (r.status !== 201) throw new Error(`register failed: ${r.status} ${JSON.stringify(r.body)}`);
  return { token: r.body.accessToken, refreshToken: r.body.refreshToken, userId: r.body.user.id, email, password };
}
