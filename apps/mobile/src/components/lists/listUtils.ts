import type { ListItemDto } from '@freshhome/shared';

/** Roughly the order you walk a Greek supermarket: fresh first, household goods last. */
export const STORE_ORDER: ListItemDto['categoryCode'][] = ['PRODUCE', 'BAKERY', 'MEAT_FISH', 'DAIRY', 'FROZEN', 'PANTRY', 'BEVERAGES', 'CLEANING', 'PERSONAL_CARE', 'OTHER'];

export function groupByCategory(items: ListItemDto[]): Array<{ category: ListItemDto['categoryCode']; items: ListItemDto[] }> {
  return STORE_ORDER.map((category) => ({ category, items: items.filter((i) => i.categoryCode === category) })).filter((g) => g.items.length > 0);
}

/** Cost of what's already in the basket (actual price where entered, else estimate). */
export function basketCents(items: ListItemDto[]): { cents: number; unpriced: number } {
  let cents = 0;
  let unpriced = 0;
  for (const i of items) {
    if (i.state !== 'PURCHASED') continue;
    const p = i.actualPriceCents ?? i.estimatedPriceCents;
    if (p == null) unpriced++;
    else cents += Math.round(p * i.quantity);
  }
  return { cents, unpriced };
}
