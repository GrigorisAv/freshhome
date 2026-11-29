import { Injectable } from '@nestjs/common';
import {
  type addBatchSchema,
  type AlreadyHaveDto,
  type BatchDto,
  type BatchMutationResult,
  categorizeProductName,
  computeBatchStatus,
  type consumeBatchSchema,
  daysBetween,
  DEFAULT_TIMEZONE,
  type discardBatchSchema,
  type InventoryChangedEvent,
  type InventoryDto,
  isLowStock,
  LOCATION_FOR_CATEGORY,
  type LowStockDto,
  normalizeText,
  todayInTimeZone,
  type updateBatchSchema,
} from '@freshhome/shared';
import type { z } from 'zod';
import { AppError } from '../common/errors.js';
import type { HouseholdProduct, InventoryBatch, Prisma, ProductCategoryCode } from '../generated/prisma/client.js';
import { HouseholdAccessService } from '../households/household-access.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';

type Tx = Prisma.TransactionClient;
type BatchWithProduct = InventoryBatch & { householdProduct: HouseholdProduct };

const UUID_RE = /^[0-9a-f-]{36}$/i;
const batchNotFound = () => new AppError(404, 'BATCH_NOT_FOUND', 'Item not found');
const conflict = (current: BatchDto) => new AppError(409, 'VERSION_CONFLICT', 'The item was changed by someone else', { current });

export const toDate = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
export const fromDate = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);


/**
 * Household pantry. Batches are never merged (each has its own expiry); every
 * quantity change writes an InventoryTransaction so it can be undone and audited.
 * Expiration dates are only ever what a user typed or confirmed.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
    private readonly realtime: RealtimeGateway,
  ) {}

  // ---------------------------------------------------------------- helpers

  private async householdClock(householdId: string, now: Date = new Date()) {
    const h = await this.prisma.household.findUniqueOrThrow({ where: { id: householdId }, select: { timezone: true, expiringSoonDays: true, defaultStorageLocationId: true } });
    return { today: todayInTimeZone(h.timezone || DEFAULT_TIMEZONE, now), soonDays: h.expiringSoonDays, defaultLocationId: h.defaultStorageLocationId };
  }

  toBatch(b: BatchWithProduct, today: string, soonDays: number): BatchDto {
    const expiresOn = fromDate(b.expiresOn);
    const quantity = Number(b.quantity);
    const status = computeBatchStatus({ quantity, expiresOn, consumedAt: b.consumedAt, discardedAt: b.discardedAt }, today, soonDays);
    return {
      id: b.id,
      productId: b.householdProductId,
      name: b.householdProduct.name,
      categoryCode: b.householdProduct.categoryCode,
      quantity,
      initialQuantity: Number(b.initialQuantity),
      unit: b.unit,
      storageLocationId: b.storageLocationId,
      expiresOn,
      expirationType: b.expirationType,
      expirationPending: b.expirationPending,
      openedOn: fromDate(b.openedOn),
      purchasedOn: fromDate(b.purchasedOn),
      priceCents: b.priceCents,
      status,
      daysLeft: expiresOn ? daysBetween(today, expiresOn) : null,
      version: b.version,
      createdAt: b.createdAt.toISOString(),
    };
  }

  private async batchDto(batchId: string): Promise<BatchDto> {
    const b = await this.prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batchId }, include: { householdProduct: true } });
    const c = await this.householdClock(b.householdId);
    return this.toBatch(b, c.today, c.soonDays);
  }

  private async emit(householdId: string, actorId: string, action: InventoryChangedEvent['action'], extra: { itemName?: string; count?: number } = {}) {
    const actor = await this.prisma.user.findUnique({ where: { id: actorId }, select: { displayName: true } });
    const event: InventoryChangedEvent = { householdId, actor: { id: actorId, displayName: actor?.displayName ?? '' }, action, ...extra };
    this.realtime.emitToHousehold(householdId, 'inventory.changed', event);
  }

  /** Loads a batch and checks write access; other households' batches are 404. */
  private async writableBatch(userId: string, batchId: string): Promise<BatchWithProduct> {
    if (!UUID_RE.test(batchId)) throw batchNotFound();
    const b = await this.prisma.inventoryBatch.findUnique({ where: { id: batchId }, include: { householdProduct: true } });
    if (!b) throw batchNotFound();
    try {
      await this.access.requireWriter(userId, b.householdId);
    } catch (e) {
      if (e instanceof AppError && e.code === 'HOUSEHOLD_NOT_FOUND') throw batchNotFound();
      throw e;
    }
    return b;
  }

  private async checkLocation(db: Tx | PrismaService, householdId: string, locationId: string | null | undefined): Promise<void> {
    if (!locationId) return;
    const loc = await db.storageLocation.findUnique({ where: { id: locationId } });
    if (!loc || loc.householdId !== householdId || loc.archivedAt) throw new AppError(400, 'INVALID_LOCATION', 'Unknown storage location');
  }

  /** Finds this household's product by normalized name, creating it if needed (race-safe). */
  async findOrCreateProduct(db: Tx | PrismaService, householdId: string, name: string, categoryCode: ProductCategoryCode | undefined, unit: InventoryBatch['unit']): Promise<HouseholdProduct> {
    const normalizedName = normalizeText(name).slice(0, 120);
    const existing = await db.householdProduct.findFirst({ where: { householdId, normalizedName, brand: null } });
    if (existing) return existing;
    try {
      return await db.householdProduct.create({
        data: { householdId, name: name.trim().replace(/\s+/g, ' ').slice(0, 120), normalizedName, categoryCode: categoryCode ?? (categorizeProductName(name) as ProductCategoryCode), defaultUnit: unit },
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') return db.householdProduct.findFirstOrThrow({ where: { householdId, normalizedName, brand: null } });
      throw e;
    }
  }

  async locationIdFor(db: Tx | PrismaService, householdId: string, product: HouseholdProduct, fallback: string | null): Promise<string | null> {
    if (product.defaultStorageLocationId) return product.defaultStorageLocationId;
    const loc = await db.storageLocation.findFirst({ where: { householdId, kind: LOCATION_FOR_CATEGORY[product.categoryCode], archivedAt: null }, orderBy: { sortOrder: 'asc' } });
    return loc?.id ?? fallback;
  }

  // ---------------------------------------------------------------- read

  async inventory(userId: string, householdId: string, now: Date = new Date()): Promise<InventoryDto> {
    await this.access.requireReader(userId, householdId);
    const clock = await this.householdClock(householdId, now);
    const [locations, batches, rules] = await Promise.all([
      this.prisma.storageLocation.findMany({ where: { householdId, archivedAt: null }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.inventoryBatch.findMany({
        where: { householdId, state: 'ACTIVE' },
        include: { householdProduct: true },
        orderBy: [{ expiresOn: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
      }),
      this.prisma.replenishmentRule.findMany({ where: { householdId, minimumQuantity: { not: null } }, include: { householdProduct: true } }),
    ]);
    const dtos = batches.map((b) => this.toBatch(b, clock.today, clock.soonDays));

    const lowStock: LowStockDto[] = [];
    for (const r of rules) {
      if (r.householdProduct.archivedAt) continue;
      const usable = dtos
        .filter((b) => b.productId === r.householdProductId && b.status !== 'EXPIRED')
        .reduce((s, b) => s + b.quantity, 0);
      const min = Number(r.minimumQuantity);
      if (isLowStock(usable, min)) lowStock.push({ productId: r.householdProductId, name: r.householdProduct.name, unit: r.householdProduct.defaultUnit, usable, minimumQuantity: min });
    }

    return {
      householdId,
      today: clock.today,
      expiringSoonDays: clock.soonDays,
      locations: locations.map((l) => ({ id: l.id, kind: l.kind, customName: l.customName })),
      batches: dtos,
      lowStock,
      counts: {
        active: dtos.length,
        expiringSoon: dtos.filter((b) => b.status === 'EXPIRING_SOON' || b.status === 'EXPIRING_TODAY').length,
        expired: dtos.filter((b) => b.status === 'EXPIRED').length,
        pendingDates: dtos.filter((b) => b.expirationPending).length,
      },
    };
  }

  /** "Already at home" hint for the shopping list: usable (non-expired) stock of a product with this name. */
  async alreadyHave(householdId: string, name: string, unit: InventoryBatch['unit']): Promise<AlreadyHaveDto | null> {
    const product = await this.prisma.householdProduct.findFirst({ where: { householdId, normalizedName: normalizeText(name), brand: null } });
    if (!product) return null;
    const clock = await this.householdClock(householdId);
    const batches = await this.prisma.inventoryBatch.findMany({ where: { householdProductId: product.id, state: 'ACTIVE' }, include: { householdProduct: true } });
    const usable = batches.map((b) => this.toBatch(b, clock.today, clock.soonDays)).filter((b) => b.status !== 'EXPIRED' && b.quantity > 0);
    if (!usable.length) return null;
    const sameUnit = usable.filter((b) => b.unit === unit);
    const pool = sameUnit.length ? sameUnit : usable;
    const dates = pool.map((b) => b.expiresOn).filter((d): d is string => !!d).sort();
    return { quantity: pool.reduce((s, b) => s + b.quantity, 0), unit: pool[0]!.unit, nearestExpiry: dates[0] ?? null };
  }

  // ---------------------------------------------------------------- write

  async addBatch(userId: string, householdId: string, input: z.output<typeof addBatchSchema>): Promise<BatchMutationResult> {
    await this.access.requireWriter(userId, householdId);
    if (input.id) {
      const existing = await this.prisma.inventoryBatch.findUnique({ where: { id: input.id } });
      if (existing) {
        if (existing.householdId !== householdId) throw batchNotFound();
        return { batch: await this.batchDto(existing.id), transactionId: null };
      }
    }
    await this.checkLocation(this.prisma, householdId, input.storageLocationId);
    const clock = await this.householdClock(householdId);

    const created = await this.prisma.$transaction(async (tx) => {
      let product = await this.findOrCreateProduct(tx, householdId, input.name, input.categoryCode, input.unit);
      if (input.noExpiration && product.tracksExpiration) {
        product = await tx.householdProduct.update({ where: { id: product.id }, data: { tracksExpiration: false } });
      } else if (input.expiresOn && !product.tracksExpiration) {
        product = await tx.householdProduct.update({ where: { id: product.id }, data: { tracksExpiration: true } });
      }
      const locationId = input.storageLocationId ?? (await this.locationIdFor(tx, householdId, product, clock.defaultLocationId));
      const batch = await tx.inventoryBatch.create({
        data: {
          ...(input.id ? { id: input.id } : {}),
          householdId,
          householdProductId: product.id,
          storageLocationId: locationId,
          quantity: input.quantity,
          initialQuantity: input.quantity,
          unit: input.unit,
          purchasedOn: toDate(clock.today),
          expiresOn: input.expiresOn ? toDate(input.expiresOn) : null,
          expirationType: input.expiresOn ? input.expirationType : 'UNSPECIFIED',
          expirationSource: input.expiresOn ? 'MANUAL' : null,
          expirationPending: !input.expiresOn && !input.noExpiration && product.tracksExpiration,
          priceCents: input.priceCents ?? null,
        },
      });
      const t = await tx.inventoryTransaction.create({
        data: { householdId, batchId: batch.id, userId, type: 'MANUAL_ADD', quantityDelta: input.quantity, toLocationId: locationId },
      });
      if (input.minimumQuantity !== undefined) {
        await tx.replenishmentRule.upsert({
          where: { householdProductId: product.id },
          create: { householdId, householdProductId: product.id, minimumQuantity: input.minimumQuantity },
          update: { minimumQuantity: input.minimumQuantity },
        });
      }
      return { batch, transactionId: t.id, name: product.name };
    });
    await this.emit(householdId, userId, 'BATCH_ADDED', { itemName: created.name });
    return { batch: await this.batchDto(created.batch.id), transactionId: created.transactionId };
  }

  /** Conditional write on `version` so concurrent edits by two members never silently overwrite each other. */
  private async writeVersioned(tx: Tx, b: InventoryBatch, data: Prisma.InventoryBatchUncheckedUpdateManyInput): Promise<void> {
    const r = await tx.inventoryBatch.updateMany({ where: { id: b.id, version: b.version }, data: { ...data, version: { increment: 1 } } });
    if (r.count !== 1) throw new AppError(409, 'VERSION_CONFLICT', 'The item was changed by someone else');
  }

  private async withConflictDto<T>(batchId: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof AppError && e.code === 'VERSION_CONFLICT') throw conflict(await this.batchDto(batchId));
      throw e;
    }
  }

  async updateBatch(userId: string, batchId: string, input: z.output<typeof updateBatchSchema>): Promise<BatchMutationResult> {
    const b = await this.writableBatch(userId, batchId);
    if (input.expectedVersion !== undefined && input.expectedVersion !== b.version) throw conflict(await this.batchDto(batchId));
    if (b.state !== 'ACTIVE') throw new AppError(409, 'BATCH_NOT_ACTIVE', 'This item is no longer in the pantry');
    await this.checkLocation(this.prisma, b.householdId, input.storageLocationId);

    const txId = await this.withConflictDto(batchId, () =>
      this.prisma.$transaction(async (tx) => {
        const data: Prisma.InventoryBatchUncheckedUpdateManyInput = {};
        let transactionId: string | null = null;
        if (input.expiresOn !== undefined) {
          data.expiresOn = input.expiresOn ? toDate(input.expiresOn) : null;
          data.expirationSource = input.expiresOn ? 'MANUAL' : null;
          data.expirationType = input.expiresOn ? (input.expirationType ?? b.expirationType) : 'UNSPECIFIED';
          data.expirationPending = !input.expiresOn && b.householdProduct.tracksExpiration && !input.noExpiration;
        } else if (input.expirationType) {
          data.expirationType = input.expirationType;
        }
        if (input.noExpiration) {
          data.expirationPending = false;
          await tx.householdProduct.update({ where: { id: b.householdProductId }, data: { tracksExpiration: false } });
        }
        if (input.openedOn !== undefined) data.openedOn = input.openedOn ? toDate(input.openedOn) : null;
        if (input.storageLocationId !== undefined && input.storageLocationId !== b.storageLocationId) {
          data.storageLocationId = input.storageLocationId;
          const t = await tx.inventoryTransaction.create({
            data: { householdId: b.householdId, batchId, userId, type: 'MOVE', quantityDelta: 0, fromLocationId: b.storageLocationId, toLocationId: input.storageLocationId },
          });
          transactionId = t.id;
        }
        if (input.quantity !== undefined && input.quantity !== Number(b.quantity)) {
          data.quantity = input.quantity;
          if (input.quantity === 0) {
            data.state = 'CONSUMED';
            data.consumedAt = new Date();
          }
          const t = await tx.inventoryTransaction.create({
            data: { householdId: b.householdId, batchId, userId, type: 'ADJUST', quantityDelta: input.quantity - Number(b.quantity) },
          });
          transactionId = t.id;
        }
        await this.writeVersioned(tx, b, data);
        return transactionId;
      }),
    );
    await this.emit(b.householdId, userId, 'BATCH_UPDATED', { itemName: b.householdProduct.name });
    return { batch: await this.batchDto(batchId), transactionId: txId };
  }

  /** Replays of the same client operationId return the first result (offline retries are safe). */
  private async replay(batchId: string, operationId: string | undefined): Promise<BatchMutationResult | null> {
    if (!operationId) return null;
    const t = await this.prisma.inventoryTransaction.findFirst({ where: { batchId, operationId } });
    return t ? { batch: await this.batchDto(batchId), transactionId: t.id } : null;
  }

  async consume(userId: string, batchId: string, input: z.output<typeof consumeBatchSchema>): Promise<BatchMutationResult> {
    const b = await this.writableBatch(userId, batchId);
    const replayed = await this.replay(batchId, input.operationId);
    if (replayed) return replayed;
    if (input.expectedVersion !== undefined && input.expectedVersion !== b.version) throw conflict(await this.batchDto(batchId));
    if (b.state !== 'ACTIVE') throw new AppError(409, 'BATCH_NOT_ACTIVE', 'This item is no longer in the pantry');
    const left = Number(b.quantity);
    const amount = Math.min(input.quantity ?? left, left);
    const remaining = round3(left - amount);

    const t = await this.withConflictDto(batchId, () =>
      this.prisma.$transaction(async (tx) => {
        await this.writeVersioned(tx, b, { quantity: remaining, ...(remaining <= 0 ? { state: 'CONSUMED', consumedAt: new Date() } : {}) });
        await tx.consumptionEvent.create({ data: { householdId: b.householdId, householdProductId: b.householdProductId, batchId, quantity: amount, unit: b.unit, finished: remaining <= 0 } });
        return tx.inventoryTransaction.create({
          data: { householdId: b.householdId, batchId, userId, type: 'CONSUME', quantityDelta: -amount, operationId: input.operationId ?? null },
        });
      }),
    );
    await this.emit(b.householdId, userId, 'BATCH_CONSUMED', { itemName: b.householdProduct.name });
    return { batch: await this.batchDto(batchId), transactionId: t.id };
  }

  async discard(userId: string, batchId: string, input: z.output<typeof discardBatchSchema>): Promise<BatchMutationResult> {
    const b = await this.writableBatch(userId, batchId);
    const replayed = await this.replay(batchId, input.operationId);
    if (replayed) return replayed;
    if (input.expectedVersion !== undefined && input.expectedVersion !== b.version) throw conflict(await this.batchDto(batchId));
    if (b.state !== 'ACTIVE') throw new AppError(409, 'BATCH_NOT_ACTIVE', 'This item is no longer in the pantry');
    const left = Number(b.quantity);
    const amount = Math.min(input.quantity ?? left, left);
    const remaining = round3(left - amount);
    const initial = Number(b.initialQuantity);
    // Estimated from what was actually paid for the batch; null when no price is known.
    const estimatedCostCents = b.priceCents != null && initial > 0 ? Math.round((b.priceCents * amount) / initial) : null;

    const t = await this.withConflictDto(batchId, () =>
      this.prisma.$transaction(async (tx) => {
        await this.writeVersioned(tx, b, { quantity: remaining, ...(remaining <= 0 ? { state: 'DISCARDED', discardedAt: new Date() } : {}) });
        await tx.wasteEvent.create({ data: { householdId: b.householdId, householdProductId: b.householdProductId, batchId, quantity: amount, unit: b.unit, reason: input.reason, estimatedCostCents } });
        return tx.inventoryTransaction.create({
          data: { householdId: b.householdId, batchId, userId, type: 'DISCARD', quantityDelta: -amount, operationId: input.operationId ?? null, note: input.reason },
        });
      }),
    );
    await this.emit(b.householdId, userId, 'BATCH_DISCARDED', { itemName: b.householdProduct.name });
    return { batch: await this.batchDto(batchId), transactionId: t.id };
  }

  /**
   * Reverses one consume / discard / adjust / move. Only the batch's latest change
   * can be undone (so quantities and locations always stay consistent), and only once.
   */
  async undo(userId: string, transactionId: string): Promise<BatchMutationResult> {
    if (!UUID_RE.test(transactionId)) throw batchNotFound();
    const t = await this.prisma.inventoryTransaction.findUnique({ where: { id: transactionId }, include: { reversedBy: true } });
    if (!t) throw batchNotFound();
    const b = await this.writableBatch(userId, t.batchId);
    if (t.type === 'UNDO' || t.type === 'PURCHASE' || t.type === 'MANUAL_ADD') throw new AppError(400, 'UNDO_NOT_ALLOWED', 'This change cannot be undone');
    if (t.reversedBy) throw new AppError(409, 'ALREADY_UNDONE', 'This change was already undone');
    const latest = await this.prisma.inventoryTransaction.findFirst({ where: { batchId: b.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    if (latest?.id !== t.id) throw new AppError(409, 'UNDO_STALE', 'The item has changed since; undo is no longer possible');

    const delta = Number(t.quantityDelta);
    const restored = round3(Number(b.quantity) - delta);
    const u = await this.withConflictDto(b.id, () =>
      this.prisma.$transaction(async (tx) => {
        const data: Prisma.InventoryBatchUncheckedUpdateManyInput = { quantity: restored };
        if (restored > 0) Object.assign(data, { state: 'ACTIVE', consumedAt: null, discardedAt: null });
        if (t.type === 'MOVE') data.storageLocationId = t.fromLocationId;
        await this.writeVersioned(tx, b, data);
        // Remove the stats event this change produced so waste/consumption totals stay true.
        if (t.type === 'CONSUME') {
          const ev = await tx.consumptionEvent.findFirst({ where: { batchId: b.id, quantity: -delta }, orderBy: { occurredAt: 'desc' } });
          if (ev) await tx.consumptionEvent.delete({ where: { id: ev.id } });
        }
        if (t.type === 'DISCARD') {
          const ev = await tx.wasteEvent.findFirst({ where: { batchId: b.id, quantity: -delta }, orderBy: { occurredAt: 'desc' } });
          if (ev) await tx.wasteEvent.delete({ where: { id: ev.id } });
        }
        return tx.inventoryTransaction.create({
          data: { householdId: b.householdId, batchId: b.id, userId, type: 'UNDO', quantityDelta: -delta, reversesId: t.id, fromLocationId: t.toLocationId, toLocationId: t.fromLocationId },
        });
      }),
    );
    await this.emit(b.householdId, userId, 'UNDONE', { itemName: b.householdProduct.name });
    return { batch: await this.batchDto(b.id), transactionId: u.id };
  }

  async setMinimum(userId: string, productId: string, minimumQuantity: number | null): Promise<{ productId: string; minimumQuantity: number | null }> {
    if (!UUID_RE.test(productId)) throw batchNotFound();
    const p = await this.prisma.householdProduct.findUnique({ where: { id: productId } });
    if (!p) throw batchNotFound();
    try {
      await this.access.requireWriter(userId, p.householdId);
    } catch (e) {
      if (e instanceof AppError && e.code === 'HOUSEHOLD_NOT_FOUND') throw batchNotFound();
      throw e;
    }
    await this.prisma.replenishmentRule.upsert({
      where: { householdProductId: p.id },
      create: { householdId: p.householdId, householdProductId: p.id, minimumQuantity },
      update: { minimumQuantity },
    });
    await this.emit(p.householdId, userId, 'BATCH_UPDATED', { itemName: p.name });
    return { productId: p.id, minimumQuantity };
  }

  emitChanged(householdId: string, actorId: string, action: InventoryChangedEvent['action'], extra: { itemName?: string; count?: number } = {}) {
    return this.emit(householdId, actorId, action, extra);
  }
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
