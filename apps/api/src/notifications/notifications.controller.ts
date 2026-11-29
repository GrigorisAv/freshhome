import { Body, Controller, Delete, Get, Global, HttpCode, Module, Post, Put, Query, Req } from '@nestjs/common';
import { type NotificationSettingsDto, notificationSettingsSchema, pushSubscriptionSchema } from '@freshhome/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { HouseholdAccessService } from '../households/household-access.service.js';
import { InventoryModule } from '../inventory/inventory.controller.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotifierService } from './notifier.service.js';
import { DEFAULT_PREFS, ReminderService } from './reminder.service.js';

@Controller('me')
export class NotificationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
    private readonly notifier: NotifierService,
  ) {}

  private async dto(userId: string, householdId: string): Promise<NotificationSettingsDto> {
    const [p, household, subscriptions] = await Promise.all([
      this.prisma.notificationPreference.findUnique({ where: { userId_householdId: { userId, householdId } } }),
      this.prisma.household.findUniqueOrThrow({ where: { id: householdId }, select: { timezone: true } }),
      this.prisma.pushSubscription.count({ where: { userId } }),
    ]);
    return {
      householdId,
      expiryRemindersOn: p?.expiryRemindersOn ?? DEFAULT_PREFS.expiryRemindersOn,
      reminderDays: p?.reminderDays ?? DEFAULT_PREFS.reminderDays,
      digestTime: p?.digestTime ?? DEFAULT_PREFS.digestTime,
      lowStockOn: p?.lowStockOn ?? DEFAULT_PREFS.lowStockOn,
      quietHoursStart: p ? p.quietHoursStart : DEFAULT_PREFS.quietHoursStart,
      quietHoursEnd: p ? p.quietHoursEnd : DEFAULT_PREFS.quietHoursEnd,
      timezone: household.timezone,
      push: { configured: this.notifier.pushConfigured, publicKey: this.notifier.publicKey, subscriptions },
    };
  }

  @Get('notification-settings')
  async get(@CurrentUser() u: AuthUser, @Query('householdId', new ZodPipe(z.uuid())) householdId: string) {
    await this.access.requireMember(u.userId, householdId);
    return this.dto(u.userId, householdId);
  }

  @Put('notification-settings')
  async put(@CurrentUser() u: AuthUser, @Body(new ZodPipe(notificationSettingsSchema)) b: z.output<typeof notificationSettingsSchema>) {
    await this.access.requireMember(u.userId, b.householdId);
    const { householdId, ...data } = b;
    // Quiet hours are both set or both cleared.
    if (!data.quietHoursStart || !data.quietHoursEnd) Object.assign(data, { quietHoursStart: null, quietHoursEnd: null });
    await this.prisma.notificationPreference.upsert({
      where: { userId_householdId: { userId: u.userId, householdId } },
      create: { userId: u.userId, householdId, ...data },
      update: data,
    });
    return this.dto(u.userId, householdId);
  }

  @Post('push-subscriptions')
  @HttpCode(201)
  async subscribe(@CurrentUser() u: AuthUser, @Body(new ZodPipe(pushSubscriptionSchema)) b: z.output<typeof pushSubscriptionSchema>, @Req() req: { headers: Record<string, string | undefined> }) {
    const userAgent = req.headers['user-agent']?.slice(0, 255) ?? null;
    // An endpoint belongs to one browser; if another account used it before on this device, it moves to this user.
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: b.endpoint },
      create: { userId: u.userId, endpoint: b.endpoint, p256dh: b.keys.p256dh, auth: b.keys.auth, userAgent },
      update: { userId: u.userId, p256dh: b.keys.p256dh, auth: b.keys.auth, userAgent },
    });
    return { subscribed: true, pushConfigured: this.notifier.pushConfigured };
  }

  @Delete('push-subscriptions')
  async unsubscribe(@CurrentUser() u: AuthUser, @Query('endpoint', new ZodPipe(z.url().max(1024))) endpoint: string) {
    const r = await this.prisma.pushSubscription.deleteMany({ where: { userId: u.userId, endpoint } });
    return { removed: r.count };
  }

  @Post('push-subscriptions/test')
  @HttpCode(200)
  async test(@CurrentUser() u: AuthUser) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.userId }, select: { locale: true } });
    const el = user.locale !== 'en';
    const sent = await this.notifier.push(u.userId, {
      title: 'FreshHome',
      body: el ? 'Οι ειδοποιήσεις λειτουργούν σε αυτή τη συσκευή.' : 'Notifications work on this device.',
      url: '/notification-settings',
      tag: 'TEST',
    });
    return { sent, pushConfigured: this.notifier.pushConfigured };
  }
}

/** Global so budget alerts (spending) and others can deliver without import cycles. */
@Global()
@Module({ providers: [NotifierService], exports: [NotifierService] })
export class NotifierModule {}

@Module({ imports: [InventoryModule], controllers: [NotificationsController], providers: [ReminderService], exports: [ReminderService] })
export class NotificationsModule {}
