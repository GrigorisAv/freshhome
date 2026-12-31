import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { categorizeProductName, normalizeForMatch, normalizeText, parseSize } from '@freshhome/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { parseCsv } from './csv.js';

/** Column names we recognise, in Greek and English, compared without accents or case. */
const COLUMNS = {
  name: ['product', 'product name', 'product_name', 'name', 'title', 'description', 'περιγραφη', 'προιον', 'ονομα', 'ονομασια'],
  brand: ['brand', 'μαρκα', 'εταιρεια'],
  barcode: ['barcode', 'ean', 'ean13', 'gtin', 'κωδικος barcode'],
  chain: ['chain', 'merchant', 'store', 'retailer', 'supermarket', 'shop', 'αλυσιδα', 'καταστημα', 'σουπερ μαρκετ', 'super market'],
  price: ['price', 'final price', 'final_price', 'price_eur', 'price (eur)', 'τιμη', 'τελικη τιμη', 'τιμη (€)'],
  date: ['date', 'observed_on', 'last_update', 'updated', 'ημερομηνια', 'ημ/νια'],
  category: ['category', 'κατηγορια'],
  size: ['size', 'quantity', 'package', 'ποσοτητα', 'συσκευασια'],
  id: ['product_id', 'product id', 'id', 'sku', 'code', 'κωδικος'],
} as const;
type Column = keyof typeof COLUMNS;

const key = (s: string) => normalizeText(s).toLowerCase().replace(/\s+/g, ' ').trim();

/** Well-known chain names → stable codes (any other chain gets a code from its name). */
const KNOWN_CHAINS: Array<[RegExp, string, string]> = [
  [/ΣΚΛΑΒΕΝΙΤΗ|SKLAVENITI/, 'sklavenitis', 'Σκλαβενίτης'],
  [/^(ΑΒ|AB)\b|ΒΑΣΙΛΟΠΟΥΛ|VASIL/, 'ab', 'ΑΒ Βασιλόπουλος'],
  [/LIDL|ΛΙΝΤΛ/, 'lidl', 'Lidl'],
  [/ΜΑΣΟΥΤΗ|MASOUTI/, 'masoutis', 'Μασούτης'],
  [/MY ?MARKET|ΜΑΙ ΜΑΡΚΕΤ/, 'mymarket', 'My Market'],
  [/ΓΑΛΑΞΙΑ|GALAXIA/, 'galaxias', 'Γαλαξίας'],
  [/ΚΡΗΤΙΚΟ|KRITIKO/, 'kritikos', 'Κρητικός'],
  [/BAZAAR|ΜΠΑΖΑΑΡ/, 'bazaar', 'Bazaar'],
  [/MARKET ?IN|ΜΑΡΚΕΤ ΙΝ/, 'marketin', 'Market In'],
  [/ΕΓΝΑΤΙΑ|EGNATIA/, 'egnatia', 'Εγνατία'],
  [/ΣΥΝ\.? ?ΚΑ|SYNKA/, 'synka', 'ΣΥΝ.ΚΑ'],
  [/ΘΑΝΟΠΟΥΛ|THANOPOUL/, 'thanopoulos', 'Θανόπουλος'],
];

export function chainFor(raw: string): { code: string; name: string } {
  const n = normalizeText(raw);
  for (const [re, code, name] of KNOWN_CHAINS) if (re.test(n)) return { code, name };
  const code = n.toLowerCase().replace(/[^a-z0-9α-ω]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'unknown';
  return { code, name: raw.trim().slice(0, 80) };
}

/** «1,59», «1.59 €», «€1.59», «1.234,50» → cents. Null when it is not a positive price. */
export function priceToCents(raw: string): number | null {
  let s = raw.replace(/[€\s]|eur/gi, '');
  if (!s) return null;
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const v = Number(s);
  return Number.isFinite(v) && v > 0 && v < 10_000 ? Math.round(v * 100) : null;
}

/** «2026-12-28», «28/12/2026», «28-12-2026» → Date (UTC midnight). */
export function parseDay(raw: string | undefined): Date | null {
  if (!raw) return null;
  const s = raw.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(s);
  if (m) return new Date(Date.UTC(+m[3]!, +m[2]! - 1, +m[1]!));
  return null;
}

export interface ImportResult {
  rows: number;
  products: number;
  quotes: number;
  chains: number;
  skipped: number;
  /** Why rows were skipped (first few), for the person running the import. */
  problems: string[];
  latestOn: string | null;
  columns: Partial<Record<Column, string>>;
}

/**
 * Imports a price dataset (CSV, one row per product per chain) into the price catalogue.
 * The newest price per product and chain wins; re-importing the same file changes nothing.
 * Nothing here invents a price: rows without a valid product, chain or price are skipped and reported.
 */
@Injectable()
export class PriceImportService {
  constructor(private readonly prisma: PrismaService) {}

  async importCsv(text: string, opts: { source: string; attribution: string; fileName?: string; today?: Date }): Promise<ImportResult> {
    const rows = parseCsv(text);
    if (rows.length < 2) throw new Error('The file has no data rows.');
    const header = rows[0]!.map(key);
    const col: Partial<Record<Column, number>> = {};
    for (const [c, names] of Object.entries(COLUMNS) as Array<[Column, readonly string[]]>) {
      const i = header.findIndex((h) => names.includes(h));
      if (i >= 0) col[c] = i;
    }
    const columns = Object.fromEntries(Object.entries(col).map(([c, i]) => [c, rows[0]![i!]!])) as ImportResult['columns'];
    const missing = (['name', 'chain', 'price'] as const).filter((c) => col[c] === undefined);
    if (missing.length) {
      throw new Error(`Could not find the column(s) ${missing.join(', ')}. Header is: ${rows[0]!.join(' | ')}`);
    }

    const problems: string[] = [];
    const skip = (n: number, why: string) => {
      if (problems.length < 10) problems.push(`row ${n + 1}: ${why}`);
    };
    const today = opts.today ?? new Date();
    const fallbackDay = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

    type Row = { sourceKey: string; name: string; brand: string | null; barcode: string | null; category: string; size: string; chain: { code: string; name: string }; cents: number; day: Date };
    const parsed: Row[] = [];
    let skipped = 0;
    for (let r = 1; r < rows.length; r++) {
      const f = rows[r]!;
      const get = (c: Column) => (col[c] === undefined ? '' : (f[col[c]!] ?? '').trim());
      const name = get('name').slice(0, 200);
      const chainRaw = get('chain');
      const cents = priceToCents(get('price'));
      if (!name || !chainRaw || cents === null) {
        skipped++;
        skip(r, !name ? 'no product name' : !chainRaw ? 'no chain' : `no valid price («${get('price')}»)`);
        continue;
      }
      const barcode = get('barcode').replace(/\D/g, '') || null;
      const brand = get('brand').slice(0, 80) || null;
      const size = get('size');
      const id = get('id');
      const sourceKey = (barcode ? `ean:${barcode}` : id ? `id:${id}` : `h:${createHash('sha1').update(`${normalizeText(name)}|${normalizeText(brand ?? '')}|${size}`).digest('hex')}`).slice(0, 160);
      parsed.push({ sourceKey, name, brand, barcode: barcode && barcode.length >= 8 && barcode.length <= 14 ? barcode : null, category: get('category'), size, chain: chainFor(chainRaw), cents, day: parseDay(get('date')) ?? fallbackDay });
    }

    // Chains
    const chainIds = new Map<string, string>();
    for (const c of new Map(parsed.map((p) => [p.chain.code, p.chain])).values()) {
      const row = await this.prisma.priceChain.upsert({ where: { code: c.code }, create: { code: c.code, name: c.name }, update: {}, select: { id: true } });
      chainIds.set(c.code, row.id);
    }

    // Products (one per source key; the first row's details win)
    const productIds = new Map<string, string>();
    const unique = new Map<string, Row>();
    for (const p of parsed) if (!unique.has(p.sourceKey)) unique.set(p.sourceKey, p);
    for (const batch of chunks([...unique.values()], 200)) {
      const done = await this.prisma.$transaction(
        batch.map((p) => {
          const size = parseSize(p.size ? `${p.name} ${p.size}` : p.name);
          const data = {
            name: p.name,
            normalizedName: normalizeForMatch(`${p.name}`).slice(0, 200),
            brand: p.brand,
            barcode: p.barcode,
            categoryCode: categorizeProductName(`${p.category} ${p.name}`.trim()),
            sizeAmount: size?.amount ?? null,
            sizeUnit: size?.unit ?? null,
          };
          return this.prisma.priceProduct.upsert({
            where: { source_sourceKey: { source: opts.source, sourceKey: p.sourceKey } },
            create: { source: opts.source, sourceKey: p.sourceKey, ...data },
            update: data,
            select: { id: true, sourceKey: true },
          });
        }),
      );
      for (const d of done) productIds.set(d.sourceKey, d.id);
    }

    // Quotes: the newest row per product and chain
    const latest = new Map<string, Row>();
    for (const p of parsed) {
      const k = `${p.sourceKey}|${p.chain.code}`;
      const prev = latest.get(k);
      if (!prev || p.day >= prev.day) latest.set(k, p);
    }
    const run = await this.prisma.priceImport.create({
      data: { source: opts.source, attribution: opts.attribution.slice(0, 200), fileName: opts.fileName?.slice(0, 200) ?? null, rows: rows.length - 1, products: unique.size, quotes: latest.size, skipped },
    });
    // An older file never overwrites a newer price: compare with what is stored first.
    const stored = new Map<string, Date>();
    for (const ids of chunks([...new Set(productIds.values())], 1000)) {
      for (const q of await this.prisma.priceQuote.findMany({ where: { productId: { in: ids } }, select: { productId: true, chainId: true, observedOn: true } })) {
        stored.set(`${q.productId}|${q.chainId}`, q.observedOn);
      }
    }
    let latestOn: Date | null = null;
    let written = 0;
    for (const batch of chunks([...latest.values()], 300)) {
      const ops = [];
      for (const p of batch) {
        const productId = productIds.get(p.sourceKey)!;
        const chainId = chainIds.get(p.chain.code)!;
        if (!latestOn || p.day > latestOn) latestOn = p.day;
        const prev = stored.get(`${productId}|${chainId}`);
        if (prev && prev > p.day) continue;
        written++;
        ops.push(
          this.prisma.priceQuote.upsert({
            where: { productId_chainId: { productId, chainId } },
            create: { productId, chainId, priceCents: p.cents, observedOn: p.day, importId: run.id },
            update: { priceCents: p.cents, observedOn: p.day, importId: run.id },
          }),
        );
      }
      if (ops.length) await this.prisma.$transaction(ops);
    }
    await this.prisma.priceImport.update({ where: { id: run.id }, data: { latestOn, quotes: written } });

    return {
      rows: rows.length - 1,
      products: unique.size,
      quotes: written,
      chains: chainIds.size,
      skipped,
      problems,
      latestOn: latestOn ? (latestOn as Date).toISOString().slice(0, 10) : null,
      columns,
    };
  }
}

function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}
