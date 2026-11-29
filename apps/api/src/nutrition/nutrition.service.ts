import { Injectable } from '@nestjs/common';
import {
  type AllergenWatchDto,
  EU_ALLERGENS,
  type linkBarcodeSchema,
  normalizeBarcode,
  type NutritionOverviewDto,
  type NutritionPer100,
  type ProductInfoDto,
} from '@freshhome/shared';
import type { z } from 'zod';
import { AppError } from '../common/errors.js';
import type { Prisma, Product } from '../generated/prisma/client.js';
import { HouseholdAccessService } from '../households/household-access.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { OffClient } from './off.client.js';

const EU = new Set<string>(EU_ALLERGENS);
const FRESH_MS = 30 * 86_400_000; // re-check published data monthly
const MISS_MS = 7 * 86_400_000; // unknown barcodes: ask again after a week
const invalid = () => new AppError(400, 'INVALID_BARCODE', 'Not a valid barcode');

/**
 * Barcode lookups and nutrition. Published data (Open Food Facts) is shown as-is
 * and labelled with its source; nothing is estimated. Allergen information is a
 * reminder to read the label — an empty list never means "free from".
 */
@Injectable()
export class NutritionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
    private readonly inventory: InventoryService,
    private readonly off: OffClient,
  ) {}

  /** Global (Open Food Facts) product for a code: from the cache, else fetched and cached. Null when unknown. */
  private async globalProduct(code: string): Promise<Product | null> {
    const link = await this.prisma.productBarcode.findFirst({ where: { code, householdId: null }, include: { product: true } });
    const cached = link?.product ?? null;
    if (cached?.fetchedAt && Date.now() - cached.fetchedAt.getTime() < FRESH_MS) return cached;
    if (!cached) {
      const miss = await this.prisma.barcodeMiss.findUnique({ where: { code } });
      if (miss && Date.now() - miss.checkedAt.getTime() < MISS_MS) return null;
    }
    const r = await this.off.product(code);
    if (r.status === 'unavailable') {
      if (cached) return cached; // stale but real data beats nothing
      throw new AppError(503, 'LOOKUP_UNAVAILABLE', 'Product database is unavailable');
    }
    if (r.status === 'not_found') {
      if (cached) return cached;
      await this.prisma.barcodeMiss.upsert({ where: { code }, create: { code }, update: { checkedAt: new Date() } });
      return null;
    }
    const p = r.product;
    const data = {
      name: p.name ?? code,
      brand: p.brand,
      categoryCode: p.categoryCode,
      imageUrl: p.imageUrl,
      packageSize: p.quantityText,
      source: 'OPEN_FOOD_FACTS',
      nutrition: (p.nutrition ?? undefined) as Prisma.InputJsonValue | undefined,
      nutriScore: p.nutriScore,
      novaGroup: p.novaGroup,
      allergens: p.allergens,
      traces: p.traces,
      ingredientsText: p.ingredientsText,
      offLastModified: p.lastModified,
      fetchedAt: new Date(),
    };
    await this.prisma.barcodeMiss.deleteMany({ where: { code } });
    if (cached) return this.prisma.product.update({ where: { id: cached.id }, data });
    try {
      const created = await this.prisma.product.create({ data: { ...data, barcodes: { create: { code, format: code.length === 8 ? 'EAN8' : 'EAN13' } } } });
      return created;
    } catch (e) {
      // Two scans of the same new code at once: use the one that won.
      if ((e as { code?: string }).code === 'P2002') return (await this.prisma.productBarcode.findFirstOrThrow({ where: { code, householdId: null }, include: { product: true } })).product;
      throw e;
    }
  }

  private async watchFor(userId: string): Promise<string[] | null> {
    const pref = await this.prisma.userPreference.findUnique({ where: { userId } });
    return pref?.healthDataConsentAt && pref.allergies.length ? pref.allergies : null;
  }

  private async inPantry(householdProductId: string): Promise<number> {
    const r = await this.prisma.inventoryBatch.aggregate({ where: { householdProductId, state: 'ACTIVE' }, _sum: { quantity: true } });
    return Number(r._sum.quantity ?? 0);
  }

  async lookup(userId: string, householdId: string, raw: string): Promise<ProductInfoDto> {
    await this.access.requireReader(userId, householdId);
    const code = normalizeBarcode(raw);
    if (!code) throw invalid();

    // The household's own link (the name they use) wins for naming; published data comes from Open Food Facts.
    const own = await this.prisma.productBarcode.findFirst({ where: { code, householdId }, include: { product: true } });
    const hp = own ? await this.prisma.householdProduct.findFirst({ where: { householdId, productId: own.productId, archivedAt: null } }) : null;
    let pub: Product | null = own?.product.source === 'OPEN_FOOD_FACTS' ? own.product : null;
    if (!pub) {
      try {
        pub = await this.globalProduct(code);
      } catch (e) {
        if (!hp) throw e; // nothing to show at all
      }
    }
    const watch = await this.watchFor(userId);
    // Older cache entries may hold non-allergen tags: serve only the EU-regulated ones.
    const allergens = (pub?.allergens ?? []).filter((a) => EU.has(a));
    const traces = (pub?.traces ?? []).filter((a) => EU.has(a));
    const base = own?.product ?? pub;

    return {
      code,
      found: !!(pub || hp),
      source: pub ? 'OPEN_FOOD_FACTS' : hp ? 'HOUSEHOLD' : null,
      name: hp?.name ?? pub?.name ?? null,
      brand: pub?.brand ?? null,
      quantityText: pub?.packageSize ?? null,
      imageUrl: pub?.imageUrl ?? null,
      categoryCode: hp?.categoryCode ?? base?.categoryCode ?? 'OTHER',
      nutriScore: (pub?.nutriScore as ProductInfoDto['nutriScore']) ?? null,
      novaGroup: (pub?.novaGroup as ProductInfoDto['novaGroup']) ?? null,
      nutrition: (pub?.nutrition as unknown as NutritionPer100 | null) ?? null,
      allergens,
      traces,
      allergenDataAvailable: !!pub && (allergens.length > 0 || traces.length > 0 || !!pub.ingredientsText),
      ingredientsText: pub?.ingredientsText ?? null,
      lastModified: pub?.offLastModified?.toISOString() ?? null,
      household: hp ? { productId: hp.id, name: hp.name, inPantry: await this.inPantry(hp.id) } : null,
      watch: watch && pub ? { contains: watch.filter((a) => allergens.includes(a)), mayContain: watch.filter((a) => traces.includes(a) && !allergens.includes(a)) } : null,
    };
  }

  /** Remembers which of the household's products a barcode is, so the next scan is instant and uses their name. */
  async link(userId: string, householdId: string, input: z.output<typeof linkBarcodeSchema>): Promise<ProductInfoDto> {
    await this.access.requireWriter(userId, householdId);
    const code = normalizeBarcode(input.code);
    if (!code) throw invalid();
    let pub: Product | null = null;
    try {
      pub = await this.globalProduct(code);
    } catch {
      pub = null; // offline from OFF: still link to a household-only product
    }
    const category = input.categoryCode ?? pub?.categoryCode;
    const hp = await this.inventory.findOrCreateProduct(this.prisma, householdId, input.name, category, 'PIECE');
    const product = pub ?? (await this.prisma.product.create({ data: { name: input.name, categoryCode: category ?? hp.categoryCode, source: 'USER' } }));
    await this.prisma.productBarcode.upsert({
      where: { code_householdId: { code, householdId } },
      create: { code, householdId, productId: product.id, format: code.length === 8 ? 'EAN8' : 'EAN13' },
      update: { productId: product.id },
    });
    if (hp.productId !== product.id) await this.prisma.householdProduct.update({ where: { id: hp.id }, data: { productId: product.id } });
    return this.lookup(userId, householdId, code);
  }

  // ---------------------------------------------------------------- allergen watch (health data: consent required)

  async getWatch(userId: string): Promise<AllergenWatchDto> {
    const pref = await this.prisma.userPreference.findUnique({ where: { userId } });
    return { allergens: pref?.healthDataConsentAt ? pref.allergies : [], consentAt: pref?.healthDataConsentAt?.toISOString() ?? null };
  }

  async setWatch(userId: string, consent: boolean, allergens: string[]): Promise<AllergenWatchDto> {
    if (allergens.length && !consent) throw new AppError(400, 'CONSENT_REQUIRED', 'Consent is required to store allergy information');
    // Withdrawing consent deletes the stored allergies (GDPR Art. 9 / 7(3)).
    const data = consent ? { allergies: [...new Set(allergens)], healthDataConsentAt: new Date() } : { allergies: [], healthDataConsentAt: null };
    const existing = await this.prisma.userPreference.findUnique({ where: { userId } });
    if (consent && existing?.healthDataConsentAt) data.healthDataConsentAt = existing.healthDataConsentAt;
    await this.prisma.userPreference.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    return this.getWatch(userId);
  }

  // ---------------------------------------------------------------- overview

  async overview(userId: string, householdId: string): Promise<NutritionOverviewDto> {
    await this.access.requireReader(userId, householdId);
    const watchList = (await this.watchFor(userId)) ?? [];
    const batches = await this.prisma.inventoryBatch.findMany({
      where: { householdId, state: 'ACTIVE' },
      select: { quantity: true, householdProduct: { select: { id: true, name: true, product: { include: { barcodes: true } } } } },
    });
    const byProduct = new Map<string, { name: string; qty: number; product: (typeof batches)[number]['householdProduct']['product'] }>();
    for (const b of batches) {
      const hp = b.householdProduct;
      const e = byProduct.get(hp.id) ?? { name: hp.name, qty: 0, product: hp.product };
      e.qty += Number(b.quantity);
      byProduct.set(hp.id, e);
    }
    const products: NutritionOverviewDto['products'] = [];
    let withoutData = 0;
    for (const [, e] of byProduct) {
      const p = e.product;
      if (!p || p.source !== 'OPEN_FOOD_FACTS') {
        withoutData += 1;
        continue;
      }
      const code = p.barcodes.find((x) => x.householdId === householdId)?.code ?? p.barcodes[0]?.code;
      if (!code) {
        withoutData += 1;
        continue;
      }
      products.push({
        code,
        productId: p.id,
        name: e.name,
        nutriScore: (p.nutriScore as ProductInfoDto['nutriScore']) ?? null,
        novaGroup: (p.novaGroup as ProductInfoDto['novaGroup']) ?? null,
        watchHits: watchList.filter((a) => p.allergens.includes(a) || p.traces.includes(a)),
        inPantry: Math.round(e.qty * 1000) / 1000,
      });
    }
    products.sort((a, b) => b.watchHits.length - a.watchHits.length || a.name.localeCompare(b.name, 'el'));
    return { products, withoutData, watch: await this.getWatch(userId) };
  }
}
