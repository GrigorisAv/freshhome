import { daysBetween, type IsoDate } from './dates.js';
import type { BatchStatus } from './domain.js';

export interface BatchStatusInput {
  quantity: number;
  expiresOn: IsoDate | null;
  consumedAt?: Date | string | null;
  discardedAt?: Date | string | null;
}

export const DEFAULT_EXPIRING_SOON_DAYS = 3;

/** Lifecycle + freshness status of a single inventory batch. Low stock is a product-level concept (see below). */
export function computeBatchStatus(
  batch: BatchStatusInput,
  today: IsoDate,
  soonDays: number = DEFAULT_EXPIRING_SOON_DAYS,
): Exclude<BatchStatus, 'LOW_STOCK'> {
  if (batch.discardedAt) return 'DISCARDED';
  if (batch.consumedAt || batch.quantity <= 0) return 'CONSUMED';
  if (!batch.expiresOn) return 'AVAILABLE';
  const days = daysBetween(today, batch.expiresOn);
  if (days < 0) return 'EXPIRED';
  if (days === 0) return 'EXPIRING_TODAY';
  if (days <= soonDays) return 'EXPIRING_SOON';
  return 'AVAILABLE';
}

/** Usable quantity: active batches that are not expired. Expired stock is never counted as "already at home". */
export function usableQuantity(batches: BatchStatusInput[], today: IsoDate): number {
  return batches.reduce((sum, b) => {
    const s = computeBatchStatus(b, today);
    return s === 'AVAILABLE' || s === 'EXPIRING_SOON' || s === 'EXPIRING_TODAY' ? sum + b.quantity : sum;
  }, 0);
}

export function isLowStock(usable: number, minimumQuantity: number | null | undefined): boolean {
  return minimumQuantity != null && minimumQuantity > 0 && usable < minimumQuantity;
}
