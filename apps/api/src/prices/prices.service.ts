import { Injectable } from '@nestjs/common';
import { type CatalogueProduct, type ComparisonItem, compareList, matchTokens, type PriceComparisonDto, type ProductCategory } from '@freshhome/shared';
import { Errors } from '../common/errors.js';
import { HouseholdAccessService } from '../households/household-access.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Candidate products loaded per list item before scoring (the scoring itself is in @freshhome/shared). */
const CANDIDATES_PER_ITEM = 400;

@Injectable()
export class PricesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
  ) {}

  /** Compares the list's still-to-buy items across every supermarket chain in the price catalogue. */
  async compareList(userId: string, listId: string): Promise<PriceComparisonDto> {
    const list = await this.prisma.shoppingList.findUnique({ where: { id: listId } });
    if (!list || list.archivedAt) throw Errors.notFound();
    await this.access.requireReader(userId, list.householdId);

    const [chains, lastImport, rawItems] = await Promise.all([
      this.prisma.priceChain.findMany({ where: { quotes: { some: {} } }, orderBy: { name: 'asc' }, select: { code: true, name: true } }),
      this.prisma.priceImport.findFirst({ orderBy: { createdAt: 'desc' }, select: { attribution: true } }),
      this.prisma.shoppingListItem.findMany({
        where: { listId, state: 'PENDING' },
        orderBy: { position: 'asc' },
        select: {
          id: true,
          name: true,
          quantity: true,
          unit: true,
          categoryCode: true,
          householdProduct: { select: { product: { select: { barcodes: { select: { code: true } } } } } },
        },
      }),
    ]);
    const newest = await this.prisma.priceQuote.aggregate({ _max: { observedOn: true } });

    const items: ComparisonItem[] = rawItems.map((i) => ({
      id: i.id,
      name: i.name,
      quantity: Number(i.quantity),
      unit: i.unit,
      categoryCode: i.categoryCode as ProductCategory,
      barcodes: i.householdProduct?.product?.barcodes.map((b) => b.code) ?? [],
    }));

    const candidates: Record<string, CatalogueProduct[]> = {};
    if (chains.length) {
      for (const item of items) candidates[item.id] = await this.candidatesFor(item);
    }

    return compareList({
      items,
      candidates,
      chains,
      pricesAsOf: newest._max.observedOn?.toISOString().slice(0, 10) ?? null,
      attribution: lastImport?.attribution ?? null,
    });
  }

  /**
   * Products whose name shares a word stem with the item (or its linked barcode).
   * Coarse on purpose: the shared scoring decides what really matches.
   */
  private async candidatesFor(item: ComparisonItem): Promise<CatalogueProduct[]> {
    const stems = [...new Set(matchTokens(item.name).map((w) => w.slice(0, Math.min(w.length, 4))))].filter((s) => s.length >= 3);
    const or = [
      ...stems.map((s) => ({ normalizedName: { contains: s } })),
      ...(item.barcodes.length ? [{ barcode: { in: item.barcodes } }] : []),
    ];
    if (!or.length) return [];
    const rows = await this.prisma.priceProduct.findMany({
      where: { OR: or, quotes: { some: {} } },
      take: CANDIDATES_PER_ITEM,
      select: {
        id: true,
        name: true,
        brand: true,
        barcode: true,
        categoryCode: true,
        sizeAmount: true,
        sizeUnit: true,
        quotes: { select: { priceCents: true, chain: { select: { code: true } } } },
      },
    });
    return rows.map((p) => ({
      id: p.id,
      name: p.name,
      brand: p.brand,
      barcode: p.barcode,
      categoryCode: p.categoryCode as ProductCategory,
      sizeAmount: p.sizeAmount === null ? null : Number(p.sizeAmount),
      sizeUnit: p.sizeUnit,
      prices: Object.fromEntries(p.quotes.map((q) => [q.chain.code, q.priceCents])),
    }));
  }
}
