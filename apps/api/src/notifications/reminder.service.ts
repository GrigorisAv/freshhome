import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { type BatchDto, DEFAULT_REMINDER_DAYS, formatDisplayDate, isWithinQuietHours, localMinutes, minutesOfDay, todayInTimeZone } from '@freshhome/shared';
import { ENV, type Env } from '../config/env.js';
import type { NotificationKind, Prisma } from '../generated/prisma/client.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotifierService } from './notifier.service.js';

export const DEFAULT_PREFS = {
  expiryRemindersOn: true,
  reminderDays: [...DEFAULT_REMINDER_DAYS] as number[],
  digestTime: '09:00',
  lowStockOn: true,
  quietHoursStart: '22:00' as string | null,
  quietHoursEnd: '08:00' as string | null,
};
type Prefs = typeof DEFAULT_PREFS;

const TRIAL_DAYS = [7, 3, 1] as const;
const DAY_MS = 86_400_000;

export interface TickResult {
  digests: number;
  trialReminders: number;
  skipped: number;
}

/**
 * Time-based reminders. Each tick looks at "now" and sends what is due:
 *  - a daily expiry digest per member, at their chosen time, outside quiet hours;
 *  - trial reminders 7, 3 and 1 days before the first charge.
 * Every send is claimed first through NotificationJob.dedupeKey (unique), so the
 * same reminder can never go out twice — across ticks, restarts or several instances.
 */
@Injectable()
export class ReminderService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Reminders');
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly notifier: NotifierService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.env.remindersEnabled) return;
    const run = () => void this.tick().catch((e) => this.log.error(`tick failed: ${(e as Error).message}`));
    this.timer = setInterval(run, this.env.REMINDER_TICK_SECONDS * 1000);
    this.timer.unref();
    setTimeout(run, 15_000).unref();
    this.log.log(`scheduler on (every ${this.env.REMINDER_TICK_SECONDS}s)`);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Claims a reminder; false when it was already claimed (sent, skipped or in flight elsewhere). */
  private async claim(data: { dedupeKey: string; userId: string; householdId: string | null; kind: NotificationKind; payload: Record<string, unknown> }): Promise<string | null> {
    try {
      const job = await this.prisma.notificationJob.create({
        data: { dedupeKey: data.dedupeKey, userId: data.userId, householdId: data.householdId, kind: data.kind, scheduledAt: new Date(), payload: data.payload as Prisma.InputJsonValue },
      });
      return job.id;
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') return null;
      throw e;
    }
  }

  private async finish(jobId: string, state: 'SENT' | 'CANCELLED' | 'FAILED', error?: string) {
    await this.prisma.notificationJob.update({ where: { id: jobId }, data: { state, sentAt: state === 'SENT' ? new Date() : null, attempts: { increment: 1 }, lastError: error?.slice(0, 500) ?? null } });
  }

  async tick(now: Date = new Date()): Promise<TickResult> {
    if (this.running) return { digests: 0, trialReminders: 0, skipped: 0 };
    this.running = true;
    try {
      const r: TickResult = { digests: 0, trialReminders: 0, skipped: 0 };
      await this.expiryDigests(now, r);
      await this.trialReminders(now, r);
      return r;
    } finally {
      this.running = false;
    }
  }

  // ---------------------------------------------------------------- expiry digest

  private async expiryDigests(now: Date, r: TickResult) {
    const members = await this.prisma.householdMember.findMany({
      include: { user: { select: { id: true, locale: true, status: true } }, household: { select: { id: true, timezone: true } } },
    });
    const prefsRows = await this.prisma.notificationPreference.findMany();
    const prefsByKey = new Map(prefsRows.map((p) => [`${p.userId}:${p.householdId}`, p]));

    for (const m of members) {
      if (m.user.status !== 'ACTIVE') continue;
      const p: Prefs = { ...DEFAULT_PREFS, ...pick(prefsByKey.get(`${m.userId}:${m.householdId}`)) };
      if (!p.expiryRemindersOn) continue;
      const tz = m.household.timezone;
      const minutes = localMinutes(tz, now);
      if (minutes < minutesOfDay(p.digestTime)) continue; // not yet today
      if (isWithinQuietHours(minutes, p.quietHoursStart, p.quietHoursEnd)) continue; // try again after quiet hours
      const today = todayInTimeZone(tz, now);
      const dedupeKey = `digest:${m.userId}:${m.householdId}:${today}`;
      if (await this.prisma.notificationJob.findUnique({ where: { dedupeKey }, select: { id: true } })) continue;

      // Goes through the normal access checks: a household without an active plan gets no reminders.
      let inv: Awaited<ReturnType<InventoryService['inventory']>>;
      try {
        inv = await this.inventory.inventory(m.userId, m.householdId, now);
      } catch {
        continue;
      }
      if (inv.today !== today) continue; // date rolled over mid-tick
      const due = inv.batches.filter((b) => b.daysLeft != null && (p.reminderDays.includes(b.daysLeft) || b.daysLeft === -1));
      const lowStock = p.lowStockOn ? inv.lowStock.length : 0;

      const jobId = await this.claim({ dedupeKey, userId: m.userId, householdId: m.householdId, kind: 'EXPIRY_DIGEST', payload: { batches: due.map((b) => b.id), lowStock } });
      if (!jobId) continue;
      if (!due.length && !lowStock) {
        await this.finish(jobId, 'CANCELLED', 'nothing due');
        r.skipped += 1;
        continue;
      }
      const msg = digestMessage(m.user.locale === 'en' ? 'en' : 'el', due, lowStock);
      try {
        await this.notifier.notify({ userId: m.userId, householdId: m.householdId, kind: 'EXPIRY_DIGEST', ...msg, url: '/pantry', data: { date: today } });
        await this.finish(jobId, 'SENT');
        r.digests += 1;
      } catch (e) {
        await this.finish(jobId, 'FAILED', (e as Error).message);
      }
    }
  }

  // ---------------------------------------------------------------- trial reminders

  private async trialReminders(now: Date, r: TickResult) {
    const subs = await this.prisma.subscription.findMany({
      where: { status: 'TRIALING', cancelAtPeriodEnd: false, trialEnd: { gt: now } },
      include: { user: { select: { id: true, locale: true, timezone: true, status: true } }, plan: true, price: true },
    });
    for (const s of subs) {
      if (s.user.status !== 'ACTIVE' || !s.trialEnd) continue;
      const msLeft = s.trialEnd.getTime() - now.getTime();
      const daysLeft = Math.ceil(msLeft / DAY_MS);
      const applicable = TRIAL_DAYS.filter((n) => daysLeft <= n);
      if (!applicable.length) continue;
      const n = applicable[applicable.length - 1]!; // the closest milestone; earlier ones are superseded
      const prefs = s.householdId ? await this.prisma.notificationPreference.findUnique({ where: { userId_householdId: { userId: s.userId, householdId: s.householdId } } }) : null;
      const quiet = { start: prefs?.quietHoursStart ?? DEFAULT_PREFS.quietHoursStart, end: prefs?.quietHoursEnd ?? DEFAULT_PREFS.quietHoursEnd };
      if (isWithinQuietHours(localMinutes(s.user.timezone, now), quiet.start, quiet.end)) continue;

      const dedupeKey = `trial:${s.id}:${n}`;
      const jobId = await this.claim({ dedupeKey, userId: s.userId, householdId: s.householdId, kind: 'TRIAL_REMINDER', payload: { subscriptionId: s.id, days: n } });
      if (!jobId) continue;
      // Mark the superseded milestones so they are never sent late.
      for (const older of TRIAL_DAYS.filter((x) => x > n)) {
        const id = await this.claim({ dedupeKey: `trial:${s.id}:${older}`, userId: s.userId, householdId: s.householdId, kind: 'TRIAL_REMINDER', payload: { superseded: true } });
        if (id) await this.finish(id, 'CANCELLED', 'superseded');
      }
      // Stripe's own trial_will_end notice (~3 days before) already reached the inbox: don't repeat it.
      const recent = await this.prisma.notification.findFirst({ where: { userId: s.userId, kind: 'TRIAL_ENDING', createdAt: { gt: new Date(now.getTime() - 36 * 3600_000) } } });
      if (recent && n === 3) {
        await this.finish(jobId, 'CANCELLED', 'covered by trial_will_end');
        r.skipped += 1;
        continue;
      }
      const el = s.user.locale !== 'en';
      const date = formatDisplayDate(s.trialEnd.toLocaleDateString('en-CA', { timeZone: s.user.timezone }));
      const amount = s.price ? new Intl.NumberFormat(el ? 'el-GR' : 'en-GB', { style: 'currency', currency: s.price.currency }).format(s.price.amountCents / 100) : null;
      const plan = el ? s.plan.nameEl : s.plan.nameEn;
      const interval = s.price ? (el ? (s.price.interval === 'YEAR' ? 'ετήσια' : 'μηνιαία') : s.price.interval === 'YEAR' ? 'yearly' : 'monthly') : '';
      const title = el
        ? n === 1
          ? 'Η δωρεάν δοκιμή λήγει αύριο'
          : `Η δωρεάν δοκιμή λήγει σε ${n} μέρες`
        : n === 1
          ? 'Your free trial ends tomorrow'
          : `Your free trial ends in ${n} days`;
      const body = el
        ? `Στις ${date} ξεκινά η συνδρομή ${plan}${amount ? ` (${amount}, ${interval})` : ''}, εκτός αν την ακυρώσετε. Μπορείτε να την ακυρώσετε οποιαδήποτε στιγμή από τη «Συνδρομή».`
        : `On ${date} your ${plan} subscription starts${amount ? ` (${amount}, ${interval})` : ''} unless you cancel. You can cancel any time under "Subscription".`;
      try {
        await this.notifier.notify({ userId: s.userId, householdId: s.householdId, kind: 'TRIAL_REMINDER', title, body, url: '/billing', data: { days: n, trialEnd: s.trialEnd.toISOString() } });
        await this.finish(jobId, 'SENT');
        r.trialReminders += 1;
      } catch (e) {
        await this.finish(jobId, 'FAILED', (e as Error).message);
      }
    }
  }
}

function pick(p: { expiryRemindersOn: boolean; reminderDays: number[]; digestTime: string; lowStockOn: boolean; quietHoursStart: string | null; quietHoursEnd: string | null } | undefined): Partial<Prefs> {
  if (!p) return {};
  return { expiryRemindersOn: p.expiryRemindersOn, reminderDays: p.reminderDays, digestTime: p.digestTime, lowStockOn: p.lowStockOn, quietHoursStart: p.quietHoursStart, quietHoursEnd: p.quietHoursEnd };
}

/** "Λήγουν σύντομα: 3 προϊόντα" + "Γιαούρτι (σήμερα), Γάλα (αύριο), …". Names only — no quantities or prices in pushes. */
export function digestMessage(lang: 'el' | 'en', due: BatchDto[], lowStock: number): { title: string; body: string } {
  const when = (d: number) =>
    lang === 'el'
      ? d < 0 ? 'έληξε' : d === 0 ? 'σήμερα' : d === 1 ? 'αύριο' : `σε ${d} μέρες`
      : d < 0 ? 'expired' : d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`;
  const sorted = [...due].sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0));
  const shown = sorted.slice(0, 4).map((b) => `${b.name} (${when(b.daysLeft!)})`);
  const more = sorted.length - shown.length;
  const parts: string[] = [];
  if (shown.length) parts.push(shown.join(', ') + (more > 0 ? (lang === 'el' ? ` και ${more} ακόμη` : ` and ${more} more`) : ''));
  if (lowStock) parts.push(lang === 'el' ? `${lowStock} ${lowStock === 1 ? 'προϊόν τελειώνει' : 'προϊόντα τελειώνουν'}` : `${lowStock} running low`);
  const title = due.length
    ? lang === 'el'
      ? `Λήγουν σύντομα: ${due.length} ${due.length === 1 ? 'προϊόν' : 'προϊόντα'}`
      : `Expiring soon: ${due.length} ${due.length === 1 ? 'item' : 'items'}`
    : lang === 'el'
      ? 'Κάποια προϊόντα τελειώνουν'
      : 'Some items are running low';
  return { title, body: parts.join(' · ') };
}
