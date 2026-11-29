#!/usr/bin/env node
/**
 * Zero-install development database: a persistent PGlite (PostgreSQL compiled to
 * WASM) served over the Postgres wire protocol on localhost:5432.
 * Use when Docker/PostgreSQL are not available. NOT for production.
 *
 *   npm run db:dev -w @freshhome/api        # then, in another terminal:
 *   npm run start:dev -w @freshhome/api
 *
 * Data lives in apps/api/.pglite (delete the folder to reset).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, '.pglite');
const port = Number(process.env.PGLITE_PORT ?? 5432);

const db = await PGlite.create({ dataDir });
await db.exec('CREATE TABLE IF NOT EXISTS "_dev_migrations" (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
const applied = new Set((await db.query('SELECT name FROM "_dev_migrations"')).rows.map((r) => r.name));
const migrationsDir = path.join(root, 'prisma', 'migrations');
for (const dir of readdirSync(migrationsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
  if (applied.has(dir)) continue;
  const file = path.join(migrationsDir, dir, 'migration.sql');
  if (!existsSync(file)) continue;
  await db.exec(readFileSync(file, 'utf8'));
  await db.query('INSERT INTO "_dev_migrations" (name) VALUES ($1)', [dir]);
  console.log(`[pglite] applied ${dir}`);
}

const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 16 });
await server.start();
console.log(`[pglite] PostgreSQL wire protocol on 127.0.0.1:${port} (data: ${dataDir})`);

const shutdown = async () => {
  await server.stop();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
