import { categorizeProductName } from './categorize.js';
import type { ProductCategory } from './domain.js';
import { normalizeText } from './text.js';

/**
 * Supermarket price comparison: for each item on a shopping list, find the matching product
 * at every chain, total the list per chain and say which chain is cheapest. When a chain
 * does not sell the product, suggest the most similar one it does sell (clearly marked).
 *
 * Pure functions only (no I/O): the API loads candidate products from the price catalogue
 * and calls `compareList`. Prices are shelf prices from an outside dataset; nothing here
 * invents or estimates a price except the clearly labelled "estimate for missing items".
 */

// ------------------------------------------------------------------ DTOs

export type PriceMatchStatus = 'EXACT' | 'SUBSTITUTE' | 'MISSING';

export interface PriceLineDto {
  itemId: string;
  itemName: string;
  status: PriceMatchStatus;
  /** The product priced at this chain (the same as the reference, or a substitute). Null when missing. */
  product: { name: string; brand: string | null; size: string | null } | null;
  /** Shelf price of one package. */
  unitPriceCents: number | null;
  /** Price for the quantity on the list. For a missing item: the median at the other chains (an estimate). */
  lineCents: number | null;
  /** The quantity did not map to whole packages (e.g. 1.5 kg of a 1 kg pack): the line is proportional. */
  approximate: boolean;
}

export interface ChainComparisonDto {
  chainCode: string;
  chainName: string;
  /** Sum of the items this chain has (exact or substitute). */
  totalCents: number;
  /** totalCents plus, for each missing item, its median price elsewhere — so chains compare fairly. */
  comparableCents: number;
  exact: number;
  substitutes: number;
  missing: number;
  lines: PriceLineDto[];
}

export interface PriceComparisonDto {
  /** Ranked cheapest first by comparableCents (chains that have fewer than half the items go last). */
  chains: ChainComparisonDto[];
  cheapestChainCode: string | null;
  /** How much the cheapest saves against the most expensive ranked chain. */
  savingsCents: number;
  /** Items found in no chain at all (not in the price catalogue). */
  notInCatalogue: Array<{ itemId: string; itemName: string }>;
  /** Items compared (on the list and found in at least one chain). */
  comparedItems: number;
  /** Latest price date in the data, ISO yyyy-mm-dd. */
  pricesAsOf: string | null;
  attribution: string | null;
  /** No price data has been imported yet. */
  noData: boolean;
}

// ------------------------------------------------------------------ inputs

export interface CatalogueProduct {
  id: string;
  name: string;
  brand: string | null;
  barcode: string | null;
  categoryCode: ProductCategory;
  sizeAmount: number | null;
  /** g | ml | pcs */
  sizeUnit: string | null;
  /** Shelf price per chain code, in cents. */
  prices: Record<string, number>;
}

export interface ComparisonItem {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  categoryCode: ProductCategory;
  /** Barcodes of the household product this item is linked to, if any (exact matching). */
  barcodes: string[];
}

// ------------------------------------------------------------------ text

/** Words that say nothing about what the product is. */
const STOPWORDS = new Set([
  'ΚΑΙ', 'ΜΕ', 'ΓΙΑ', 'ΤΟ', 'ΤΑ', 'Ο', 'Η', 'ΟΙ', 'ΤΗΣ', 'ΤΟΥ', 'ΤΩΝ', 'ΣΕ', 'ΣΤΟ', 'ΣΤΗ', 'ΣΤΗΝ', 'ΑΠΟ', 'ΧΩΡΙΣ', 'Χ', 'X',
  'ΣΥΣΚ', 'ΣΥΣΚΕΥΑΣΙΑ', 'ΤΕΜ', 'ΤΕΜΑΧΙΟ', 'ΤΕΜΑΧΙΑ', 'ΤΜΧ', 'ΠΕΡΙΠΟΥ', 'ΝΕΟ', 'ΠΡΟΣΦΟΡΑ', 'ΔΩΡΟ',
]);

/** Units written apart from their number («500 γρ», «1 λτ»): not words about the product. */
const UNIT_WORDS = new Set(['ML', 'L', 'LT', 'LTR', 'ΛΤ', 'ΛΙΤ', 'ΛΙΤΡΟ', 'ΛΙΤΡΑ', 'ΜΛ', 'G', 'GR', 'ΓΡ', 'ΓΡΑΜ', 'KG', 'ΚΙΛ', 'ΚΙΛΟ', 'ΚΙΛΑ', 'ΚΓ', 'PCS']);

/** Upper-case, accent-free words of a product name, without sizes and filler words. */
export function matchTokens(name: string): string[] {
  return normalizeText(name)
    .replace(/[^A-Z0-9Α-Ω.,]+/g, ' ')
    .split(' ')
    .map((t) => t.replace(/^[.,]+|[.,]+$/g, ''))
    // Sizes (1L, 500ΓΡ, 6Χ330ML) are parsed separately by parseSize, so any word with a digit is left out.
    .filter((t) => t.length > 1 && !/\d/.test(t) && !STOPWORDS.has(t) && !UNIT_WORDS.has(t));
}

/** The normalised form stored for each catalogue product (space-separated tokens). */
export const normalizeForMatch = (name: string): string => matchTokens(name).join(' ');

/**
 * Two words are the same word in different forms: equal, or sharing a prefix of at least four
 * letters that leaves at most two letters over in the shorter one
 * (ΓΑΛΑ/ΓΑΛΑΚΤΟΣ, ΝΤΟΜΑΤΑ/ΝΤΟΜΑΤΕΣ, ΚΑΦΕ/ΚΑΦΕΣ; not ΤΥΡΙ/ΤΥΡΟΠΙΤΑ).
 */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const min = Math.min(a.length, b.length);
  if (min < 4) return false;
  let p = 0;
  while (p < min && a[p] === b[p]) p++;
  return p >= 4 && p >= min - 2;
}

const containsWord = (words: string[], w: string) => words.some((x) => sameWord(x, w));

// ------------------------------------------------------------------ sizes

export interface PackageSize {
  amount: number;
  unit: 'g' | 'ml' | 'pcs';
}

/** Reads a package size from a product name: «1L», «500 γρ», «1,5 λτ», «6x330ml», «10 τεμ». */
export function parseSize(name: string): PackageSize | null {
  const n = normalizeText(name).replace(/,/g, '.');
  // (?![A-ZΑ-Ω]) instead of \b: in JavaScript \b does not treat Greek letters as word characters.
  const multi = /(\d+)\s*[XΧ]\s*(\d+(?:\.\d+)?)\s*(ML|ΜΛ|LT|L|ΛΤ|Λ|GR|G|ΓΡ|Γ|KG|ΚΙΛ[Α-Ω]*)(?![A-ZΑ-Ω])/.exec(n);
  const single = /(\d+(?:\.\d+)?)\s*(ML|ΜΛ|LTR|LT|L|ΛΙΤ[Α-Ω]*|ΛΤ|Λ|KG|ΚΙΛ[Α-Ω]*|ΚΓ|GR|G|ΓΡ[Α-Ω]*|Γ|ΤΕΜ[Α-Ω]*|PCS|ΤΜΧ)(?![A-ZΑ-Ω])/.exec(n);
  const m = multi ?? single;
  if (!m) return null;
  const count = multi ? Number(m[1]) : 1;
  const value = Number(multi ? m[2] : m[1]);
  const u = (multi ? m[3] : m[2])!;
  if (!Number.isFinite(value) || value <= 0) return null;
  if (/^(ML|ΜΛ)$/.test(u)) return { amount: count * value, unit: 'ml' };
  if (/^(L|LT|LTR|ΛΤ|Λ|ΛΙΤ)/.test(u)) return { amount: count * value * 1000, unit: 'ml' };
  if (/^(KG|ΚΙΛ|ΚΓ)/.test(u)) return { amount: count * value * 1000, unit: 'g' };
  if (/^(G|GR|ΓΡ|Γ)/.test(u)) return { amount: count * value, unit: 'g' };
  return { amount: count * value, unit: 'pcs' };
}

export function formatSize(amount: number | null, unit: string | null): string | null {
  if (!amount || !unit) return null;
  if (unit === 'ml') return amount >= 1000 ? `${+(amount / 1000).toFixed(2)} L` : `${amount} ml`;
  if (unit === 'g') return amount >= 1000 ? `${+(amount / 1000).toFixed(2)} kg` : `${amount} g`;
  return `${amount} τεμ.`;
}

// ------------------------------------------------------------------ scoring

const COUNTABLE = new Set(['PIECE', 'PACK', 'BOTTLE', 'CARTON', 'CAN', 'JAR']);

/**
 * How well a catalogue product answers what the person wrote (0…~1.5).
 * Every word they wrote should appear in the product (recall matters most); a product whose
 * name starts with their first word is preferred («Γάλα φρέσκο…» over «Σοκολάτα γάλακτος»);
 * the same aisle is preferred and a different aisle is penalised.
 */
export function queryScore(queryWords: string[], itemCategory: ProductCategory, product: { words: string[]; categoryCode: ProductCategory; brand?: string | null }): number {
  if (!queryWords.length || !product.words.length) return 0;
  const brandWords = product.brand ? matchTokens(product.brand) : [];
  const haystack = [...product.words, ...brandWords];
  const matched = queryWords.filter((w) => containsWord(haystack, w)).length;
  const recall = matched / queryWords.length;
  if (recall < 0.5) return 0;
  const precision = product.words.filter((w) => containsWord(queryWords, w)).length / product.words.length;
  const first = sameWord(product.words[0]!, queryWords[0]!) ? 0.15 : 0;
  let aisle = 0;
  if (itemCategory !== 'OTHER' && product.categoryCode !== 'OTHER') aisle = itemCategory === product.categoryCode ? 0.2 : -0.35;
  return recall + 0.15 * precision + first + aisle;
}

/** How alike two catalogue products are (for substitutes): shared words, same aisle, similar size. */
export function similarity(a: { words: string[]; categoryCode: ProductCategory; sizeAmount: number | null; sizeUnit: string | null }, b: typeof a): number {
  const shared = a.words.filter((w) => containsWord(b.words, w)).length;
  const union = new Set([...a.words, ...b.words]).size || 1;
  let s = shared / union;
  if (a.categoryCode === b.categoryCode) s += 0.2;
  if (a.sizeAmount && b.sizeAmount && a.sizeUnit === b.sizeUnit) s += 0.2 * Math.max(0, 1 - Math.abs(Math.log(a.sizeAmount / b.sizeAmount)));
  return s;
}

/** Below this a product is not considered a match for what was written. */
export const MIN_QUERY_SCORE = 0.75;

// ------------------------------------------------------------------ quantity

function toBase(quantity: number, unit: string): { amount: number; unit: 'g' | 'ml' } | null {
  if (unit === 'KG') return { amount: quantity * 1000, unit: 'g' };
  if (unit === 'G') return { amount: quantity, unit: 'g' };
  if (unit === 'L') return { amount: quantity * 1000, unit: 'ml' };
  if (unit === 'ML') return { amount: quantity, unit: 'ml' };
  return null;
}

/** Price for the list quantity: packages for countable units, proportional for kg/g/l/ml when the size is known. */
export function linePrice(item: Pick<ComparisonItem, 'quantity' | 'unit'>, product: Pick<CatalogueProduct, 'sizeAmount' | 'sizeUnit'>, unitPriceCents: number): { cents: number; approximate: boolean } {
  const qty = item.quantity > 0 ? item.quantity : 1;
  if (COUNTABLE.has(item.unit)) return { cents: Math.round(unitPriceCents * qty), approximate: !Number.isInteger(qty) };
  const base = toBase(qty, item.unit);
  if (base && product.sizeAmount && product.sizeUnit === base.unit) {
    const packs = base.amount / product.sizeAmount;
    return { cents: Math.round(unitPriceCents * packs), approximate: !Number.isInteger(packs) };
  }
  // Weight/volume without a known package size: one package, flagged.
  return { cents: unitPriceCents, approximate: true };
}

// ------------------------------------------------------------------ the comparison

interface Candidate extends CatalogueProduct {
  words: string[];
  score: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
};

/**
 * Compares a shopping list across chains.
 * `candidates[itemId]` holds catalogue products that may match the item (the API pre-filters
 * them by name); every chain in `chains` gets a column, even when it has none of the items.
 */
export function compareList(input: {
  items: ComparisonItem[];
  candidates: Record<string, CatalogueProduct[]>;
  chains: Array<{ code: string; name: string }>;
  pricesAsOf: string | null;
  attribution: string | null;
}): PriceComparisonDto {
  const { items, chains } = input;
  const noData = !chains.length;
  const lines = new Map<string, PriceLineDto[]>(chains.map((c) => [c.code, []]));
  const notInCatalogue: PriceComparisonDto['notInCatalogue'] = [];
  let comparedItems = 0;

  for (const item of items) {
    const queryWords = matchTokens(item.name);
    const category = item.categoryCode !== 'OTHER' ? item.categoryCode : categorizeProductName(item.name);
    const pool: Candidate[] = (input.candidates[item.id] ?? []).map((p) => ({ ...p, words: matchTokens(p.name), score: 0 }));

    // 1. Barcode: the very product the household has linked to this item.
    let reference: Candidate | undefined = pool.find((p) => p.barcode && item.barcodes.includes(p.barcode));
    if (reference) reference.score = 2;

    // 2. By name: the best match, preferring a product sold by more chains (like-for-like comparison).
    for (const p of pool) if (p !== reference) p.score = queryScore(queryWords, category, p);
    const matches = pool.filter((p) => p === reference || p.score >= MIN_QUERY_SCORE);
    if (!reference && matches.length) {
      const best = Math.max(...matches.map((p) => p.score));
      reference = matches
        .filter((p) => p.score >= best - 0.1)
        .sort((a, b) => Object.keys(b.prices).length - Object.keys(a.prices).length || b.score - a.score || a.name.localeCompare(b.name))[0];
    }
    if (!reference) {
      notInCatalogue.push({ itemId: item.id, itemName: item.name });
      continue;
    }
    comparedItems++;

    const found: number[] = [];
    const perChain = new Map<string, PriceLineDto>();
    for (const chain of chains) {
      let product: Candidate | undefined;
      let status: PriceMatchStatus = 'MISSING';
      if (reference.prices[chain.code] !== undefined) {
        product = reference;
        status = 'EXACT';
      } else {
        // The most similar product this chain sells that still answers what was written.
        product = matches
          .filter((p) => p.prices[chain.code] !== undefined && (category === 'OTHER' || p.categoryCode === 'OTHER' || p.categoryCode === category))
          .sort((a, b) => similarity(reference!, b) - similarity(reference!, a) || a.prices[chain.code]! - b.prices[chain.code]!)[0];
        if (product) status = 'SUBSTITUTE';
      }
      if (product) {
        const unit = product.prices[chain.code]!;
        const { cents, approximate } = linePrice(item, product, unit);
        found.push(cents);
        perChain.set(chain.code, {
          itemId: item.id,
          itemName: item.name,
          status,
          product: { name: product.name, brand: product.brand, size: formatSize(product.sizeAmount, product.sizeUnit) },
          unitPriceCents: unit,
          lineCents: cents,
          approximate,
        });
      }
    }
    const estimate = found.length ? median(found) : null;
    for (const chain of chains) {
      lines.get(chain.code)!.push(
        perChain.get(chain.code) ?? { itemId: item.id, itemName: item.name, status: 'MISSING', product: null, unitPriceCents: null, lineCents: estimate, approximate: true },
      );
    }
  }

  const result: ChainComparisonDto[] = chains.map((c) => {
    const ls = lines.get(c.code)!;
    const have = ls.filter((l) => l.status !== 'MISSING');
    const totalCents = have.reduce((s, l) => s + (l.lineCents ?? 0), 0);
    const missingEstimate = ls.filter((l) => l.status === 'MISSING').reduce((s, l) => s + (l.lineCents ?? 0), 0);
    return {
      chainCode: c.code,
      chainName: c.name,
      totalCents,
      comparableCents: totalCents + missingEstimate,
      exact: ls.filter((l) => l.status === 'EXACT').length,
      substitutes: ls.filter((l) => l.status === 'SUBSTITUTE').length,
      missing: ls.filter((l) => l.status === 'MISSING').length,
      lines: ls,
    };
  });

  // A chain that has fewer than half the items cannot really be "the cheapest": rank it after the others.
  const enough = (c: ChainComparisonDto) => comparedItems > 0 && c.missing * 2 <= comparedItems;
  result.sort((a, b) => Number(enough(b)) - Number(enough(a)) || a.comparableCents - b.comparableCents || a.chainName.localeCompare(b.chainName));
  const ranked = result.filter(enough);
  const cheapest = ranked[0] ?? null;
  const priciest = ranked[ranked.length - 1] ?? null;

  return {
    chains: result,
    cheapestChainCode: cheapest?.chainCode ?? null,
    savingsCents: cheapest && priciest ? priciest.comparableCents - cheapest.comparableCents : 0,
    notInCatalogue,
    comparedItems,
    pricesAsOf: input.pricesAsOf,
    attribution: input.attribution,
    noData,
  };
}
