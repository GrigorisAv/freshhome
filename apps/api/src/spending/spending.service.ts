import { Injectable } from '@nestjs/common';
import {
  type addPurchaseSchema,
  type BudgetPeriodDto,
  daysBetween,
  periodRange,
  type PurchaseDto,
  type SpendingSummaryDto,
  todayInTimeZone,
  type updatePurchaseSchema,
} from '@freshhome/shared';
import type { z } from 'zod';
import { AppError } from '../common/errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { HouseholdAccessService } from '../households/household-access.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotifierService } from '../notifications/notifier.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';

const purchaseNotFound = () => new AppError(404, 'PURCHASE_NOT_FOUND', 'Purchase not found');
const UUID_RE = /^[0-9a-f-]{36}$/i;
/** Noon UTC of a calendar date: lands on the same local date for European households. */
const noonUtc = (iso: string) => new Date(`${iso}T12:00:00.000Z`);
const THRESHOLDS = [80, 100] as const;

/**
 * Household spending, from what members actually recorded: completed shopping
 * sessions (item prices or a typed receipt total) and purchases entered by hand.
 * Nothing is estimated except where labelled (waste estimate, straight-line projection).
 */
@Injectable()
export class SpendingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
    private readonly realtime: RealtimeGateway,
    private readonly notifier: NotifierService,
  ) {}

  private async clock(householdId: string) {
    const h = await this.prisma.household.findUniqueOrThrow({ where: { id: householdId }, select: { timezone: true } });
    return { tz: h.timezone, today: todayInTimeZone(h.timezone) };
  }

  private async spentBetween(householdId: string, tz: string, start: string, end: string): Promise<number> {
    const r = await this.prisma.$queryRaw<Array<{ cents: bigint | null }>>`
      SELECT COALESCE(SUM("totalCents"), 0)::bigint AS cents FROM "ShoppingSession"
      WHERE "householdId" = ${householdId}::uuid AND state = 'COMPLETED'
        AND ("completedAt" AT TIME ZONE ${tz})::date BETWEEN ${start}::date AND ${end}::date`;
    return Number(r[0]?.cents ?? 0);
  }

  private async findOrCreateStore(householdId: string, name: string): Promise<string> {
    const existing = await this.prisma.supermarket.findFirst({ where: { householdId, name: { equals: name, mode: 'insensitive' } } });
    if (existing) return existing.id;
    try {
      return (await this.prisma.supermarket.create({ data: { householdId, name } })).id;
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') return (await this.prisma.supermarket.findFirstOrThrow({ where: { householdId, name } })).id;
      throw e;
    }
  }

  // ---------------------------------------------------------------- summary

  async summary(userId: string, householdId: string, period: BudgetPeriodDto, offset: number): Promise<SpendingSummaryDto> {
    await this.access.requireReader(userId, householdId);
    const { tz, today } = await this.clock(householdId);
    const { start, end } = periodRange(today, period, offset);
    const isCurrent = offset === 0;

    const sessions = await this.prisma.$queryRaw<
      Array<{ id: string; local_date: Date; total: number | null; manual_total: boolean; note: string | null; store: string | null; list_name: string | null; list_id: string | null; completed_by: string | null; by_name: string | null; items: bigint; priced: bigint }>
    >`
      SELECT s.id, (s."completedAt" AT TIME ZONE ${tz})::date AS local_date, s."totalCents" AS total,
             s."totalEnteredManually" AS manual_total, s.note, sm.name AS store, l.name AS list_name, s."listId" AS list_id,
             s."completedById" AS completed_by, u."displayName" AS by_name,
             (SELECT COUNT(*) FROM "ShoppingSessionItem" i WHERE i."sessionId" = s.id)::bigint AS items,
             (SELECT COUNT(*) FROM "ShoppingSessionItem" i WHERE i."sessionId" = s.id AND i."priceCents" IS NOT NULL)::bigint AS priced
      FROM "ShoppingSession" s
      LEFT JOIN "Supermarket" sm ON sm.id = s."supermarketId"
      LEFT JOIN "ShoppingList" l ON l.id = s."listId"
      LEFT JOIN "User" u ON u.id = s."completedById"
      WHERE s."householdId" = ${householdId}::uuid AND s.state = 'COMPLETED'
        AND (s."completedAt" AT TIME ZONE ${tz})::date BETWEEN ${start}::date AND ${end}::date
      ORDER BY s."completedAt" DESC`;

    const purchases: PurchaseDto[] = sessions.map((s) => ({
      id: s.id,
      date: s.local_date.toISOString().slice(0, 10),
      storeName: s.store,
      note: s.note,
      totalCents: s.total,
      totalEnteredManually: s.manual_total,
      manual: !s.list_id && Number(s.items) === 0,
      listName: s.list_name,
      itemsCount: Number(s.items),
      pricedItems: Number(s.priced),
      completedBy: s.completed_by ? { id: s.completed_by, displayName: s.by_name ?? '' } : null,
    }));
    const spentCents = purchases.reduce((sum, p) => sum + (p.totalCents ?? 0), 0);

    // Category breakdown only from item prices of sessions whose total IS the item sum.
    const cats = await this.prisma.$queryRaw<Array<{ category: string; cents: bigint }>>`
      SELECT COALESCE(hp."categoryCode"::text, 'OTHER') AS category, SUM(i."priceCents")::bigint AS cents
      FROM "ShoppingSessionItem" i
      JOIN "ShoppingSession" s ON s.id = i."sessionId"
      LEFT JOIN "HouseholdProduct" hp ON hp.id = i."householdProductId"
      WHERE s."householdId" = ${householdId}::uuid AND s.state = 'COMPLETED' AND s."totalEnteredManually" = false
        AND i."priceCents" IS NOT NULL
        AND (s."completedAt" AT TIME ZONE ${tz})::date BETWEEN ${start}::date AND ${end}::date
      GROUP BY 1 ORDER BY 2 DESC`;
    const byCategory = cats.map((c) => ({ categoryCode: c.category as SpendingSummaryDto['byCategory'][number]['categoryCode'], cents: Number(c.cents) }));
    const allocated = byCategory.reduce((s, c) => s + c.cents, 0);

    const storeMap = new Map<string | null, { cents: number; count: number }>();
    for (const p of purchases) {
      if (p.totalCents == null) continue;
      const e = storeMap.get(p.storeName) ?? { cents: 0, count: 0 };
      e.cents += p.totalCents;
      e.count += 1;
      storeMap.set(p.storeName, e);
    }
    const byStore = [...storeMap.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.cents - a.cents);

    const waste = await this.prisma.$queryRaw<Array<{ cents: bigint; events: bigint; unpriced: bigint }>>`
      SELECT COALESCE(SUM("estimatedCostCents"), 0)::bigint AS cents, COUNT(*)::bigint AS events,
             COUNT(*) FILTER (WHERE "estimatedCostCents" IS NULL)::bigint AS unpriced
      FROM "WasteEvent"
      WHERE "householdId" = ${householdId}::uuid
        AND ("occurredAt" AT TIME ZONE ${tz})::date BETWEEN ${start}::date AND ${end}::date`;

    const trend: SpendingSummaryDto['trend'] = [];
    for (let k = -5; k <= 0; k++) {
      const r = periodRange(today, period, offset + k);
      trend.push({ start: r.start, cents: k === 0 ? spentCents : await this.spentBetween(householdId, tz, r.start, r.end) });
    }
    const previousSpentCents = trend[trend.length - 2]!.cents;

    const budgetRow = await this.prisma.budget.findFirst({ where: { householdId }, orderBy: { createdAt: 'desc' } });
    const budget = budgetRow ? { period: budgetRow.period, amountCents: budgetRow.amountCents } : null;
    const matches = budget?.period === period;
    const daysTotal = daysBetween(start, end) + 1;
    const daysElapsed = isCurrent ? daysBetween(start, today) + 1 : daysTotal;

    return {
      householdId,
      period,
      offset,
      start,
      end,
      today,
      isCurrent,
      currency: 'EUR',
      spentCents,
      purchasesCount: purchases.length,
      unpricedPurchases: purchases.filter((p) => p.totalCents == null).length,
      previousSpentCents,
      budget,
      remainingCents: matches ? budget!.amountCents - spentCents : null,
      usedPercent: matches ? Math.round((spentCents / budget!.amountCents) * 100) : null,
      projectedCents: isCurrent && daysElapsed < daysTotal && spentCents > 0 ? Math.round((spentCents / daysElapsed) * daysTotal) : null,
      daysElapsed,
      daysTotal,
      byCategory,
      unallocatedCents: Math.max(0, spentCents - allocated),
      byStore,
      waste: { estimatedCents: Number(waste[0]?.cents ?? 0), events: Number(waste[0]?.events ?? 0), unpricedEvents: Number(waste[0]?.unpriced ?? 0) },
      trend,
      purchases,
    };
  }

  // ---------------------------------------------------------------- budget

  async setBudget(userId: string, householdId: string, period: BudgetPeriodDto, amountCents: number | null) {
    await this.access.requireWriter(userId, householdId);
    const { today } = await this.clock(householdId);
    // One active budget per household (weekly or monthly).
    await this.prisma.$transaction(async (tx) => {
      await tx.budget.deleteMany({ where: { householdId } });
      if (amountCents != null) await tx.budget.create({ data: { householdId, period, amountCents, activeFrom: new Date(`${today}T00:00:00Z`) } });
    });
    await this.prisma.householdActivity.create({
      data: { householdId, actorId: userId, type: amountCents == null ? 'BUDGET_REMOVED' : 'BUDGET_SET', data: { period, amountCents } as Prisma.InputJsonValue },
    });
    this.realtime.emitToHousehold(householdId, 'spending.changed', { householdId });
    await this.checkThresholds(householdId);
    return { budget: amountCents == null ? null : { period, amountCents } };
  }

  /**
   * Notifies every member once per period when spending first reaches 80% and 100%
   * of the budget. Deduplicated per household, period and threshold.
   */
  async checkThresholds(householdId: string): Promise<void> {
    const budget = await this.prisma.budget.findFirst({ where: { householdId }, orderBy: { createdAt: 'desc' } });
    if (!budget || budget.amountCents <= 0) return;
    const { tz, today } = await this.clock(householdId);
    const { start, end } = periodRange(today, budget.period, 0);
    const spent = await this.spentBetween(householdId, tz, start, end);
    const pct = (spent / budget.amountCents) * 100;
    const reached = THRESHOLDS.filter((t) => pct >= t);
    if (!reached.length) return;
    const top = reached[reached.length - 1]!;
    const kind = `BUDGET_${top}`;
    const already = await this.prisma.notification.findFirst({
      where: { householdId, kind: { in: THRESHOLDS.filter((t) => t >= top).map((t) => `BUDGET_${t}`) }, data: { path: ['periodStart'], equals: start } },
    });
    if (already) return;
    const members = await this.prisma.householdMember.findMany({ where: { householdId }, include: { user: { select: { id: true, locale: true } } } });
    const eur = (c: number, el: boolean) => new Intl.NumberFormat(el ? 'el-GR' : 'en-GB', { style: 'currency', currency: budget.currency }).format(c / 100);
    for (const m of members) {
      const el = m.user.locale !== 'en';
      const title = top === 100 ? (el ? 'Ξεπεράσατε το budget' : 'Budget reached') : el ? 'Πλησιάζετε το budget' : 'Approaching your budget';
      const body = el
        ? `Έχετε ξοδέψει ${eur(spent, true)} από ${eur(budget.amountCents, true)} (${Math.round(pct)}%) σε αυτή την περίοδο.`
        : `You have spent ${eur(spent, false)} of ${eur(budget.amountCents, false)} (${Math.round(pct)}%) this period.`;
      await this.notifier.notify({ userId: m.userId, householdId, kind, title, body, url: '/spending', data: { periodStart: start, period: budget.period, spentCents: spent } });
    }
  }

  // ---------------------------------------------------------------- purchases

  async addPurchase(userId: string, householdId: string, input: z.output<typeof addPurchaseSchema>): Promise<{ id: string; created: boolean }> {
    await this.access.requireWriter(userId, householdId);
    if (input.id) {
      const existing = await this.prisma.shoppingSession.findUnique({ where: { id: input.id } });
      if (existing) {
        if (existing.householdId !== householdId) throw purchaseNotFound();
        return { id: existing.id, created: false };
      }
    }
    const { today } = await this.clock(householdId);
    const date = input.date ?? today;
    if (daysBetween(today, date) > 0) throw new AppError(400, 'DATE_IN_FUTURE', 'The date is in the future');
    const supermarketId = input.storeName ? await this.findOrCreateStore(householdId, input.storeName) : null;
    const s = await this.prisma.shoppingSession.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        householdId,
        supermarketId,
        completedById: userId,
        state: 'COMPLETED',
        startedAt: noonUtc(date),
        completedAt: date === today ? new Date() : noonUtc(date),
        totalCents: input.totalCents,
        totalEnteredManually: true,
        note: input.note || null,
      },
    });
    this.realtime.emitToHousehold(householdId, 'spending.changed', { householdId });
    await this.checkThresholds(householdId);
    return { id: s.id, created: true };
  }

  private async writableSession(userId: string, id: string) {
    if (!UUID_RE.test(id)) throw purchaseNotFound();
    const s = await this.prisma.shoppingSession.findUnique({ where: { id }, include: { items: { select: { priceCents: true } } } });
    if (!s || s.state !== 'COMPLETED') throw purchaseNotFound();
    try {
      await this.access.requireWriter(userId, s.householdId);
    } catch (e) {
      if (e instanceof AppError && e.code === 'HOUSEHOLD_NOT_FOUND') throw purchaseNotFound();
      throw e;
    }
    return s;
  }

  async updatePurchase(userId: string, id: string, input: z.output<typeof updatePurchaseSchema>): Promise<{ id: string }> {
    const s = await this.writableSession(userId, id);
    const data: Prisma.ShoppingSessionUncheckedUpdateInput = {};
    if (input.totalCents !== undefined) {
      if (input.totalCents === null) {
        // Back to the sum of the prices recorded for its items (null when none were priced).
        const priced = s.items.filter((i) => i.priceCents != null);
        if (!s.items.length) throw new AppError(400, 'TOTAL_REQUIRED', 'A purchase entered by hand needs a total');
        data.totalCents = priced.length ? priced.reduce((sum, i) => sum + i.priceCents!, 0) : null;
        data.totalEnteredManually = false;
      } else {
        data.totalCents = input.totalCents;
        data.totalEnteredManually = true;
      }
    }
    if (input.storeName !== undefined) data.supermarketId = input.storeName ? await this.findOrCreateStore(s.householdId, input.storeName) : null;
    if (input.note !== undefined) data.note = input.note || null;
    if (input.date !== undefined) {
      const { today } = await this.clock(s.householdId);
      if (daysBetween(today, input.date) > 0) throw new AppError(400, 'DATE_IN_FUTURE', 'The date is in the future');
      data.completedAt = input.date === today ? new Date() : noonUtc(input.date);
    }
    await this.prisma.shoppingSession.update({ where: { id }, data });
    this.realtime.emitToHousehold(s.householdId, 'spending.changed', { householdId: s.householdId });
    await this.checkThresholds(s.householdId);
    return { id };
  }

  /** Only purchases entered by hand can be deleted; shopping-trip history stays (it is linked to the pantry). */
  async deletePurchase(userId: string, id: string): Promise<{ deleted: true }> {
    const s = await this.writableSession(userId, id);
    if (s.listId || s.items.length) throw new AppError(409, 'PURCHASE_NOT_DELETABLE', 'Only purchases entered by hand can be deleted');
    await this.prisma.shoppingSession.delete({ where: { id } });
    this.realtime.emitToHousehold(s.householdId, 'spending.changed', { householdId: s.householdId });
    return { deleted: true };
  }

}
