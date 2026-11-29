import { Injectable } from '@nestjs/common';
import {
  type AddItemResult,
  type addItemSchema,
  categorizeProductName,
  type ItemSuggestionDto,
  type ListChangedEvent,
  type ListDetailDto,
  type ListItemDto,
  type ListSummaryDto,
  normalizeText,
  type updateItemSchema,
} from '@freshhome/shared';
import type { z } from 'zod';
import { AppError, Errors } from '../common/errors.js';
import type { Prisma, ShoppingList, ShoppingListItem } from '../generated/prisma/client.js';
import { HouseholdAccessService } from '../households/household-access.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';

type ItemRow = ShoppingListItem;

const conflict = (current: ListItemDto) => new AppError(409, 'VERSION_CONFLICT', 'The item was changed by someone else', { current });
const listNotFound = () => new AppError(404, 'LIST_NOT_FOUND', 'List not found');

/**
 * Shared shopping lists. Every operation resolves the list's household and goes
 * through HouseholdAccessService (members read; OWNER/MEMBER write; READ_ONLY can't),
 * which also requires the household to have an active plan.
 */
@Injectable()
export class ListsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
    private readonly realtime: RealtimeGateway,
    private readonly inventory: InventoryService,
  ) {}

  // ---------------------------------------------------------------- helpers

  private async people(ids: Array<string | null>): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (!unique.length) return new Map();
    const users = await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, displayName: true } });
    return new Map(users.map((u) => [u.id, u.displayName]));
  }

  private toItem(i: ItemRow, names: Map<string, string>): ListItemDto {
    return {
      id: i.id,
      listId: i.listId,
      name: i.name,
      categoryCode: i.categoryCode,
      quantity: Number(i.quantity),
      unit: i.unit,
      note: i.note,
      state: i.state,
      estimatedPriceCents: i.estimatedPriceCents,
      actualPriceCents: i.actualPriceCents,
      position: i.position,
      version: i.version,
      addedBy: i.addedById && names.has(i.addedById) ? { id: i.addedById, displayName: names.get(i.addedById)! } : null,
      purchasedBy: i.purchasedById && names.has(i.purchasedById) ? { id: i.purchasedById, displayName: names.get(i.purchasedById)! } : null,
      purchasedAt: i.purchasedAt?.toISOString() ?? null,
      createdAt: i.createdAt.toISOString(),
    };
  }

  private async itemDto(i: ItemRow): Promise<ListItemDto> {
    return this.toItem(i, await this.people([i.addedById, i.purchasedById]));
  }

  private summarize(list: ShoppingList, items: Array<Pick<ItemRow, 'state' | 'quantity' | 'estimatedPriceCents' | 'actualPriceCents'>>, defaultId: string | null): ListSummaryDto {
    let total = 0;
    let unpriced = 0;
    for (const i of items) {
      const price = i.actualPriceCents ?? i.estimatedPriceCents;
      if (price == null) unpriced += 1;
      else total += Math.round(price * Number(i.quantity));
    }
    return {
      id: list.id,
      householdId: list.householdId,
      name: list.name,
      isDefault: list.id === defaultId,
      pending: items.filter((i) => i.state === 'PENDING').length,
      purchased: items.filter((i) => i.state === 'PURCHASED').length,
      estimatedTotalCents: total,
      unpricedItems: unpriced,
      updatedAt: list.updatedAt.toISOString(),
    };
  }

  private async loadList(listId: string): Promise<ShoppingList> {
    if (!/^[0-9a-f-]{36}$/i.test(listId)) throw listNotFound();
    const list = await this.prisma.shoppingList.findUnique({ where: { id: listId } });
    if (!list || list.archivedAt) throw listNotFound();
    return list;
  }

  /** Resolves list → household and checks membership; non-members get 404 (no probing). */
  private async readable(userId: string, listId: string) {
    const list = await this.loadList(listId);
    try {
      await this.access.requireReader(userId, list.householdId);
    } catch (e) {
      if (e instanceof AppError && e.code === 'HOUSEHOLD_NOT_FOUND') throw listNotFound();
      throw e;
    }
    return list;
  }

  private async writable(userId: string, listId: string) {
    const list = await this.loadList(listId);
    try {
      await this.access.requireWriter(userId, list.householdId);
    } catch (e) {
      if (e instanceof AppError && e.code === 'HOUSEHOLD_NOT_FOUND') throw listNotFound();
      throw e;
    }
    return list;
  }

  private async emit(list: ShoppingList, actorId: string, action: ListChangedEvent['action'], itemName?: string): Promise<void> {
    await this.prisma.shoppingList.update({ where: { id: list.id }, data: { version: { increment: 1 } } });
    const actor = await this.prisma.user.findUnique({ where: { id: actorId }, select: { id: true, displayName: true } });
    const event: ListChangedEvent = {
      householdId: list.householdId,
      listId: list.id,
      actor: { id: actorId, displayName: actor?.displayName ?? '' },
      action,
      ...(itemName ? { itemName } : {}),
    };
    this.realtime.emitToHousehold(list.householdId, 'list.changed', event);
  }

  // ---------------------------------------------------------------- lists

  async lists(userId: string, householdId: string): Promise<ListSummaryDto[]> {
    await this.access.requireReader(userId, householdId);
    const household = await this.prisma.household.findUniqueOrThrow({ where: { id: householdId } });
    const lists = await this.prisma.shoppingList.findMany({
      where: { householdId, archivedAt: null },
      include: { items: { where: { state: { not: 'REMOVED' } }, select: { state: true, quantity: true, estimatedPriceCents: true, actualPriceCents: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return lists
      .map((l) => this.summarize(l, l.items, household.defaultShoppingListId))
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  }

  async create(userId: string, householdId: string, name: string): Promise<ListSummaryDto> {
    await this.access.requireWriter(userId, householdId);
    const list = await this.prisma.shoppingList.create({ data: { householdId, name } });
    const household = await this.prisma.household.findUniqueOrThrow({ where: { id: householdId } });
    if (!household.defaultShoppingListId) await this.prisma.household.update({ where: { id: householdId }, data: { defaultShoppingListId: list.id } });
    await this.emit(list, userId, 'LIST_CREATED');
    return this.summarize(list, [], household.defaultShoppingListId ?? list.id);
  }

  async get(userId: string, listId: string): Promise<ListDetailDto> {
    const list = await this.readable(userId, listId);
    const [household, items] = await Promise.all([
      this.prisma.household.findUniqueOrThrow({ where: { id: list.householdId } }),
      this.prisma.shoppingListItem.findMany({ where: { listId, state: { not: 'REMOVED' } }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] }),
    ]);
    const names = await this.people(items.flatMap((i) => [i.addedById, i.purchasedById]));
    return { ...this.summarize(list, items, household.defaultShoppingListId), items: items.map((i) => this.toItem(i, names)) };
  }

  async update(userId: string, listId: string, input: { name?: string | undefined; archived?: boolean | undefined }): Promise<ListSummaryDto> {
    const list = await this.writable(userId, listId);
    const household = await this.prisma.household.findUniqueOrThrow({ where: { id: list.householdId } });
    if (input.archived && household.defaultShoppingListId === listId) throw new AppError(409, 'DEFAULT_LIST', 'The default list cannot be archived');
    const updated = await this.prisma.shoppingList.update({
      where: { id: listId },
      data: { ...(input.name ? { name: input.name } : {}), ...(input.archived ? { archivedAt: new Date() } : {}) },
    });
    await this.emit(updated, userId, 'LIST_UPDATED');
    return this.summarize(updated, [], household.defaultShoppingListId);
  }

  /** "Duplicate previous list": copies every non-removed item as pending. */
  async duplicate(userId: string, listId: string, name: string): Promise<ListSummaryDto> {
    const source = await this.readable(userId, listId);
    await this.access.requireWriter(userId, source.householdId);
    const items = await this.prisma.shoppingListItem.findMany({ where: { listId, state: { not: 'REMOVED' } }, orderBy: { position: 'asc' } });
    const copy = await this.prisma.$transaction(async (tx) => {
      const l = await tx.shoppingList.create({ data: { householdId: source.householdId, name } });
      if (items.length) {
        await tx.shoppingListItem.createMany({
          data: items.map((i, idx) => ({
            householdId: i.householdId,
            listId: l.id,
            name: i.name,
            categoryCode: i.categoryCode,
            quantity: i.quantity,
            unit: i.unit,
            note: i.note,
            estimatedPriceCents: i.actualPriceCents ?? i.estimatedPriceCents,
            position: idx,
            source: 'HISTORY' as const,
            addedById: userId,
          })),
        });
      }
      return l;
    });
    await this.emit(copy, userId, 'LIST_CREATED');
    const household = await this.prisma.household.findUniqueOrThrow({ where: { id: source.householdId } });
    return this.summarize(copy, items.map((i) => ({ ...i, state: 'PENDING' as const })), household.defaultShoppingListId);
  }

  // ---------------------------------------------------------------- items

  async addItem(userId: string, listId: string, input: z.output<typeof addItemSchema>): Promise<AddItemResult> {
    const list = await this.writable(userId, listId);

    // Idempotent retry: the same client id returns the item already created.
    if (input.id) {
      const existing = await this.prisma.shoppingListItem.findUnique({ where: { id: input.id } });
      if (existing) {
        if (existing.householdId !== list.householdId) throw listNotFound();
        return { item: await this.itemDto(existing), merged: false };
      }
    }

    // A pending item with the same name → increase its quantity instead of a duplicate row.
    const key = normalizeText(input.name);
    const pending = await this.prisma.shoppingListItem.findMany({ where: { listId, state: 'PENDING' } });
    const same = pending.find((p) => normalizeText(p.name) === key && p.unit === input.unit);
    if (same) {
      const updated = await this.prisma.shoppingListItem.update({
        where: { id: same.id },
        data: { quantity: { increment: input.quantity }, version: { increment: 1 } },
      });
      await this.emit(list, userId, 'ITEM_UPDATED', updated.name);
      return { item: await this.itemDto(updated), merged: true, alreadyHave: await this.inventory.alreadyHave(list.householdId, updated.name, updated.unit) };
    }

    // Remember the last price paid for this product in this household (shown as an estimate).
    let estimate = input.estimatedPriceCents ?? null;
    if (estimate == null) {
      const last = await this.prisma.shoppingListItem.findFirst({
        where: { householdId: list.householdId, actualPriceCents: { not: null }, name: { equals: input.name.trim(), mode: 'insensitive' } },
        orderBy: { purchasedAt: 'desc' },
        select: { actualPriceCents: true },
      });
      estimate = last?.actualPriceCents ?? null;
    }
    const maxPos = await this.prisma.shoppingListItem.aggregate({ where: { listId }, _max: { position: true } });
    const item = await this.prisma.shoppingListItem.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        householdId: list.householdId,
        listId,
        name: input.name.trim().replace(/\s+/g, ' '),
        categoryCode: input.categoryCode ?? categorizeProductName(input.name),
        quantity: input.quantity,
        unit: input.unit,
        note: input.note || null,
        estimatedPriceCents: estimate,
        source: input.source,
        position: (maxPos._max.position ?? -1) + 1,
        addedById: userId,
      },
    });
    await this.prisma.householdActivity.create({
      data: { householdId: list.householdId, actorId: userId, type: 'LIST_ITEM_ADDED', entityType: 'ShoppingListItem', entityId: item.id, data: { name: item.name } as Prisma.InputJsonValue },
    });
    await this.emit(list, userId, 'ITEM_ADDED', item.name);
    // A hint only: the item is still added — the household decides.
    return { item: await this.itemDto(item), merged: false, alreadyHave: await this.inventory.alreadyHave(list.householdId, item.name, item.unit) };
  }

  async updateItem(userId: string, itemId: string, input: z.output<typeof updateItemSchema>): Promise<ListItemDto> {
    if (!/^[0-9a-f-]{36}$/i.test(itemId)) throw Errors.notFound();
    const current = await this.prisma.shoppingListItem.findUnique({ where: { id: itemId } });
    if (!current) throw Errors.notFound();
    const list = await this.writable(userId, current.listId);

    if (input.expectedVersion !== undefined && input.expectedVersion !== current.version) {
      throw conflict(await this.itemDto(current));
    }
    const { expectedVersion: _v, state, ...fields } = input;
    const data: Prisma.ShoppingListItemUpdateManyMutationInput = { ...fields, version: { increment: 1 } };
    if (fields.name) data.categoryCode = fields.categoryCode ?? categorizeProductName(fields.name);
    if (state && state !== current.state) {
      data.state = state;
      if (state === 'PURCHASED') {
        data.purchasedAt = new Date();
        data.purchasedById = userId;
      }
      if (state === 'PENDING') {
        data.purchasedAt = null;
        data.purchasedById = null;
      }
    }
    // Conditional write: two members editing the same item at once cannot silently overwrite each other.
    const r = await this.prisma.shoppingListItem.updateMany({ where: { id: itemId, version: current.version }, data });
    if (r.count !== 1) {
      const fresh = await this.prisma.shoppingListItem.findUniqueOrThrow({ where: { id: itemId } });
      throw conflict(await this.itemDto(fresh));
    }
    const updated = await this.prisma.shoppingListItem.findUniqueOrThrow({ where: { id: itemId } });
    const action: ListChangedEvent['action'] =
      state === 'PURCHASED' ? 'ITEM_PURCHASED' : state === 'REMOVED' ? 'ITEM_REMOVED' : state === 'PENDING' && current.state === 'PURCHASED' ? 'ITEM_UNPURCHASED' : 'ITEM_UPDATED';
    if (state === 'PURCHASED') {
      await this.prisma.householdActivity.create({
        data: { householdId: list.householdId, actorId: userId, type: 'LIST_ITEM_PURCHASED', entityType: 'ShoppingListItem', entityId: itemId, data: { name: updated.name } as Prisma.InputJsonValue },
      });
    }
    await this.emit(list, userId, action, updated.name);
    return this.itemDto(updated);
  }

  /** Removes everything already bought (soft: state REMOVED, so history keeps prices). */
  async clearPurchased(userId: string, listId: string): Promise<{ cleared: number }> {
    const list = await this.writable(userId, listId);
    const r = await this.prisma.shoppingListItem.updateMany({ where: { listId, state: 'PURCHASED' }, data: { state: 'REMOVED', version: { increment: 1 } } });
    if (r.count) await this.emit(list, userId, 'PURCHASED_CLEARED');
    return { cleared: r.count };
  }

  // ---------------------------------------------------------------- suggestions

  /** Autocomplete from this household's own history: most frequently added first. */
  async suggestions(userId: string, householdId: string, q: string): Promise<ItemSuggestionDto[]> {
    await this.access.requireReader(userId, householdId);
    const term = q.trim();
    const rows = await this.prisma.$queryRaw<Array<{ name: string; category: string; unit: string; times: bigint; last_price: number | null }>>`
      SELECT (array_agg("name" ORDER BY "createdAt" DESC))[1] AS name,
             (array_agg("categoryCode"::text ORDER BY "createdAt" DESC))[1] AS category,
             (array_agg("unit"::text ORDER BY "createdAt" DESC))[1] AS unit,
             COUNT(*)::bigint AS times,
             (array_agg("actualPriceCents" ORDER BY "purchasedAt" DESC NULLS LAST))[1] AS last_price
      FROM "ShoppingListItem"
      WHERE "householdId" = ${householdId}::uuid
        AND (${term} = '' OR "name" ILIKE ${'%' + term + '%'})
      GROUP BY lower("name")
      ORDER BY times DESC, max("createdAt") DESC
      LIMIT 8`;
    return rows.map((r) => ({
      name: r.name,
      categoryCode: r.category as ItemSuggestionDto['categoryCode'],
      unit: r.unit as ItemSuggestionDto['unit'],
      timesAdded: Number(r.times),
      lastPriceCents: r.last_price,
    }));
  }
}
