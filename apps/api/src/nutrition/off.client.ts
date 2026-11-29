import { Inject, Injectable, Logger } from '@nestjs/common';
import { categorizeProductName, EU_ALLERGENS, type NutritionPer100 } from '@freshhome/shared';
import { ENV, type Env } from '../config/env.js';
import type { ProductCategoryCode } from '../generated/prisma/client.js';

/** A product as Open Food Facts publishes it, reduced to what FreshHome shows. */
export interface OffProduct {
  code: string;
  name: string | null;
  brand: string | null;
  quantityText: string | null;
  imageUrl: string | null;
  categoryCode: ProductCategoryCode;
  nutriScore: string | null;
  novaGroup: number | null;
  nutrition: NutritionPer100 | null;
  allergens: string[];
  traces: string[];
  ingredientsText: string | null;
  lastModified: Date | null;
}

export type OffResult = { status: 'found'; product: OffProduct } | { status: 'not_found' } | { status: 'unavailable' };
export type OffFetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ status: number; json: () => Promise<unknown> }>;

const EU = new Set<string>(EU_ALLERGENS);
const isEuAllergen = (a: string) => EU.has(a);

const FIELDS = [
  'code', 'product_name', 'product_name_el', 'product_name_en', 'brands', 'quantity', 'image_front_small_url',
  'nutriscore_grade', 'nova_group', 'allergens_tags', 'traces_tags', 'nutriments', 'categories_tags',
  'last_modified_t', 'ingredients_text_el', 'ingredients_text', 'ingredients_text_en',
].join(',');

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null);
const tags = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.startsWith('en:')).map((x) => x.slice(3)))] : [];

function category(tagsList: string[], name: string | null): ProductCategoryCode {
  const has = (...k: string[]) => tagsList.some((t) => k.some((x) => t.includes(x)));
  if (has('frozen')) return 'FROZEN';
  if (has('dairies', 'dairy', 'yogurt', 'cheese', 'milk')) return 'DAIRY';
  if (has('meat', 'fish', 'seafood', 'poultry')) return 'MEAT_FISH';
  if (has('bread', 'bakery', 'pastries', 'biscuits')) return 'BAKERY';
  if (has('beverages', 'waters', 'juices', 'wines', 'beers', 'sodas', 'coffees', 'teas')) return 'BEVERAGES';
  if (has('fresh-fruits', 'fresh-vegetables', 'fruits', 'vegetables')) return 'PRODUCE';
  const guess = name ? (categorizeProductName(name) as ProductCategoryCode) : 'OTHER';
  // Everything in Open Food Facts is food: fall back to the pantry rather than "other".
  return guess === 'OTHER' ? 'PANTRY' : guess;
}

/**
 * Server-side Open Food Facts client. Lookups go through our API so the user's
 * device never contacts a third party, and only the barcode is sent — no user data.
 * Data is ODbL-licensed: the app shows the attribution wherever it is displayed.
 */
@Injectable()
export class OffClient {
  private readonly log = new Logger('OpenFoodFacts');
  /** Replaceable in tests. */
  fetcher: OffFetcher = (url, init) => fetch(url, init);

  constructor(@Inject(ENV) private readonly env: Env) {}

  async product(code: string): Promise<OffResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await this.fetcher(`${this.env.OFF_BASE_URL}/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`, {
        headers: { 'User-Agent': this.env.OFF_USER_AGENT, Accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.status === 404) return { status: 'not_found' };
      if (res.status !== 200) return { status: 'unavailable' };
      const body = (await res.json()) as { status?: number; product?: Record<string, unknown> };
      if (body.status === 0 || !body.product) return { status: 'not_found' };
      return { status: 'found', product: this.map(code, body.product) };
    } catch (e) {
      this.log.warn(`lookup failed: ${(e as Error).message}`);
      return { status: 'unavailable' };
    } finally {
      clearTimeout(timer);
    }
  }

  private map(code: string, p: Record<string, unknown>): OffProduct {
    const n = (p['nutriments'] ?? {}) as Record<string, unknown>;
    const nutrition: NutritionPer100 = {
      energyKcal: num(n['energy-kcal_100g']),
      energyKj: num(n['energy-kj_100g'] ?? n['energy_100g']),
      fat: num(n['fat_100g']),
      saturatedFat: num(n['saturated-fat_100g']),
      carbohydrates: num(n['carbohydrates_100g']),
      sugars: num(n['sugars_100g']),
      fiber: num(n['fiber_100g']),
      proteins: num(n['proteins_100g']),
      salt: num(n['salt_100g']),
    };
    const hasNutrition = Object.values(nutrition).some((v) => v != null);
    const name = str(p['product_name_el'], 120) ?? str(p['product_name'], 120) ?? str(p['product_name_en'], 120);
    const grade = typeof p['nutriscore_grade'] === 'string' && /^[a-e]$/.test(p['nutriscore_grade']) ? p['nutriscore_grade'] : null;
    const nova = typeof p['nova_group'] === 'number' && [1, 2, 3, 4].includes(p['nova_group']) ? p['nova_group'] : null;
    const modified = typeof p['last_modified_t'] === 'number' ? new Date(p['last_modified_t'] * 1000) : null;
    return {
      code,
      name,
      brand: str(typeof p['brands'] === 'string' ? p['brands'].split(',')[0] : null, 80),
      quantityText: str(p['quantity'], 40),
      imageUrl: typeof p['image_front_small_url'] === 'string' && p['image_front_small_url'].startsWith('https://images.openfoodfacts.org/') ? p['image_front_small_url'] : null,
      categoryCode: category(tags(p['categories_tags']), name),
      nutriScore: grade,
      novaGroup: nova,
      nutrition: hasNutrition ? nutrition : null,
      // Only the 14 EU-regulated allergens; other tags (e.g. 'contains-naturally-occurring-sugars') are not allergens.
      allergens: tags(p['allergens_tags']).filter(isEuAllergen),
      traces: tags(p['traces_tags']).filter(isEuAllergen),
      ingredientsText: str(p['ingredients_text_el'], 4000) ?? str(p['ingredients_text'], 4000) ?? str(p['ingredients_text_en'], 4000),
      lastModified: modified,
    };
  }
}
