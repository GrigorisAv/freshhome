/**
 * Imports a supermarket price file (CSV) into the price catalogue used by the list comparison.
 * Run it where the app runs (Railway: `railway ssh`, after copying the file there), or locally
 * against the same database:
 *
 *   npm run prices:import -- --file=prices.csv --source=dataforgreece --attribution="Data for Greece (PosoKanei)"
 *
 * Columns are recognised by name in Greek or English (product/προϊόν, chain/αλυσίδα, price/τιμή,
 * and optionally barcode, brand, category, size, date). See docs/PRICE_COMPARISON.md.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { loadEnv } from '../config/env.js';
import { PrismaClient } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { PriceImportService } from '../prices/price-import.service.js';

try {
  process.loadEnvFile('.env');
} catch {
  /* platform env */
}

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const file = arg('file');
const source = (arg('source') ?? 'manual').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40) || 'manual';
const attribution = arg('attribution') ?? source;
if (!file) {
  console.error('Usage: npm run prices:import -- --file=prices.csv [--source=dataforgreece] [--attribution="Data for Greece"]');
  process.exit(2);
}

const env = loadEnv();
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL, max: 2 }) });
try {
  const text = readFileSync(file, 'utf8');
  const started = Date.now();
  const r = await new PriceImportService(prisma as unknown as PrismaService).importCsv(text, { source, attribution, fileName: path.basename(file) });
  console.log(`\nImported ${path.basename(file)} as source "${source}" in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  console.log(`  columns:  ${Object.entries(r.columns).map(([k, v]) => `${k}←"${v}"`).join(', ')}`);
  console.log(`  rows: ${r.rows} · products: ${r.products} · chains: ${r.chains} · prices written: ${r.quotes} · skipped: ${r.skipped}`);
  console.log(`  newest price date: ${r.latestOn ?? '—'}`);
  if (r.problems.length) console.log(`  skipped rows (first ${r.problems.length}):\n    ${r.problems.join('\n    ')}`);
  process.exit(0);
} catch (e) {
  console.error(`\n✖ ${(e as Error).message}`);
  process.exit(1);
} finally {
  await prisma.$disconnect().catch(() => undefined);
}
