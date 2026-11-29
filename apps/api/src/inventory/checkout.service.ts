import { Injectable } from '@nestjs/common';
import { type CheckoutResultDto, type ListChangedEvent, type listCheckoutSchema, todayInTimeZone } from '@freshhome/shared';
import type { z } from 'zod';
import { AppError } from '../common/errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { HouseholdAccessService } from '../households/household-access.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { SpendingService } from '../spending/spending.service.js';
import { InventoryService, toDate } from './inventory.service.js';

const listNotFound = () => new AppError(404, 'LIST_NOT_FOUND', 'List not found');

/**
 * "Τέλος αγορών": turns the items marked as bought into a completed shopping
 * session and (per item, as the user chose) pantry batches. Runs exactly once per
 * checkoutKey: retries after a dropped connection change nothing.
 * Items not marked as bought stay on the list untouched.
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
    private readonly realtime: RealtimeGateway,
    private readonly inventory: InventoryService,
    private readonly spending: SpendingService,
  ) {}

  private async summary(sessionId: string, created: boolean): Promise<CheckoutResultDto> {
    const s = await this.prisma.shoppingSession.findUniqueOrThrow({ where: { id: sessionId }, include: { items: { include: { inventoryBatch: true } } } });
    const batches = s.items.map((i) => i.inventoryBatch).filter((b) => !!b);
    return {
      sessionId: s.id,
      created,
      itemsPurchased: s.items.length,
      batchesCreated: batches.length,
      pendingDates: batches.filter((b) => b.expirationPending).length,
      totalCents: s.totalCents,
    };
  }

  async checkout(userId: string, listId: string, input: z.output<typeof listCheckoutSchema>): Promise<CheckoutResultDto> {
    if (!/^[0-9a-f-]{36}$/i.test(listId)) throw listNotFound();
    const list = await this.prisma.shoppingList.findUnique({ where: { id: listId } });
    if (!list || list.archivedAt) throw listNotFound();
    try {
      await this.access.requireWriter(userId, list.householdId);
    } catch (e) {
      if (e instanceof AppError && e.code === 'HOUSEHOLD_NOT_FOUND') throw listNotFound();
      throw e;
    }

    const prior = await this.prisma.shoppingSession.findUnique({ where: { checkoutKey: input.checkoutKey } });
    if (prior) {
      if (prior.householdId !== list.householdId) throw listNotFound();
      return this.summary(prior.id, false);
    }

    const household = await this.prisma.household.findUniqueOrThrow({ where: { id: list.householdId } });
    const today = todayInTimeZone(household.timezone);
    const options = new Map(input.items.map((i) => [i.listItemId, i]));
    for (const o of input.items) {
      if (o.storageLocationId) {
        const loc = await this.prisma.storageLocation.findUnique({ where: { id: o.storageLocationId } });
        if (!loc || loc.householdId !== list.householdId) throw new AppError(400, 'INVALID_LOCATION', 'Unknown storage location');
      }
    }

    let sessionId: string;
    try {
      sessionId = await this.prisma.$transaction(async (tx) => {
        // Serialize checkouts of the same list: two members tapping "done" at once can't double-add.
        await tx.$queryRaw`SELECT id FROM "ShoppingList" WHERE id = ${listId}::uuid FOR UPDATE`;
        const bought = await tx.shoppingListItem.findMany({ where: { listId, state: 'PURCHASED' }, orderBy: { position: 'asc' } });
        if (!bought.length) throw new AppError(409, 'NOTHING_PURCHASED', 'No items are marked as bought');

        const priced = bought.filter((i) => i.actualPriceCents != null);
        const totalCents = priced.length ? priced.reduce((s, i) => s + Math.round(i.actualPriceCents! * Number(i.quantity)), 0) : null;
        const session = await tx.shoppingSession.create({
          data: {
            householdId: list.householdId,
            listId,
            supermarketId: list.supermarketId,
            completedById: userId,
            state: 'COMPLETED',
            completedAt: new Date(),
            totalCents,
            checkoutKey: input.checkoutKey,
          },
        });

        for (const item of bought) {
          const opt = options.get(item.id);
          const addToInventory = opt?.addToInventory ?? true;
          const product = await this.inventory.findOrCreateProduct(tx, list.householdId, item.name, item.categoryCode, item.unit);
          const paid = item.actualPriceCents != null ? Math.round(item.actualPriceCents * Number(item.quantity)) : null;
          const sItem = await tx.shoppingSessionItem.create({
            data: { sessionId: session.id, listItemId: item.id, householdProductId: product.id, name: item.name, quantity: item.quantity, unit: item.unit, priceCents: paid, addToInventory },
          });
          if (addToInventory) {
            const locationId = opt?.storageLocationId ?? (await this.inventory.locationIdFor(tx, list.householdId, product, household.defaultStorageLocationId));
            const expiresOn = opt?.expiresOn ?? null;
            const batch = await tx.inventoryBatch.create({
              data: {
                householdId: list.householdId,
                householdProductId: product.id,
                storageLocationId: locationId,
                quantity: item.quantity,
                initialQuantity: item.quantity,
                unit: item.unit,
                purchasedOn: toDate(today),
                expiresOn: expiresOn ? toDate(expiresOn) : null,
                expirationType: expiresOn ? (opt?.expirationType ?? 'UNSPECIFIED') : 'UNSPECIFIED',
                expirationSource: expiresOn ? 'MANUAL' : null,
                // No date typed at the store → it waits in the "add expiry dates" queue (never guessed).
                expirationPending: !expiresOn && product.tracksExpiration,
                priceCents: paid,
                sessionItemId: sItem.id,
              },
            });
            await tx.inventoryTransaction.create({
              data: { householdId: list.householdId, batchId: batch.id, userId, type: 'PURCHASE', quantityDelta: item.quantity, toLocationId: locationId },
            });
          }
        }
        await tx.shoppingListItem.updateMany({
          where: { id: { in: bought.map((i) => i.id) } },
          data: { state: 'REMOVED', version: { increment: 1 } },
        });
        // Link list rows to the household product so later hints and history line up.
        for (const item of bought) {
          const sItem = await tx.shoppingSessionItem.findFirst({ where: { sessionId: session.id, listItemId: item.id }, select: { householdProductId: true } });
          if (sItem?.householdProductId) await tx.shoppingListItem.update({ where: { id: item.id }, data: { householdProductId: sItem.householdProductId } });
        }
        await tx.shoppingList.update({ where: { id: listId }, data: { version: { increment: 1 } } });
        await tx.householdActivity.create({
          data: { householdId: list.householdId, actorId: userId, type: 'SHOPPING_COMPLETED', entityType: 'ShoppingSession', entityId: session.id, data: { items: bought.length, totalCents } as Prisma.InputJsonValue },
        });
        return session.id;
      });
    } catch (e) {
      // A concurrent retry with the same key won the race: return its result.
      if ((e as { code?: string }).code === 'P2002') {
        const s = await this.prisma.shoppingSession.findUnique({ where: { checkoutKey: input.checkoutKey } });
        if (s && s.householdId === list.householdId) return this.summary(s.id, false);
      }
      throw e;
    }

    const result = await this.summary(sessionId, true);
    const actor = await this.prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
    const event: ListChangedEvent = { householdId: list.householdId, listId, actor: { id: userId, displayName: actor?.displayName ?? '' }, action: 'CHECKOUT_COMPLETED' };
    this.realtime.emitToHousehold(list.householdId, 'list.changed', event);
    this.realtime.emitToHousehold(list.householdId, 'spending.changed', { householdId: list.householdId });
    await this.spending.checkThresholds(list.householdId);
    if (result.batchesCreated) await this.inventory.emitChanged(list.householdId, userId, 'CHECKOUT', { count: result.batchesCreated });
    return result;
  }
}
