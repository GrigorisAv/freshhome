import { Body, Controller, Delete, Get, HttpCode, Patch, Post, Put, Res } from '@nestjs/common';
import type { Response } from 'express';
import { acceptLegalSchema, LEGAL_VERSIONS, updateProfileSchema } from '@freshhome/shared';
import { z } from 'zod';
import { AuditService } from '../admin/audit.service.js';
import { clearRefreshCookie } from '../auth/auth.cookies.js';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators.js';
import { toUserDto } from '../auth/auth.service.js';
import { EntitlementService } from '../billing/entitlement.service.js';
import { StripeService } from '../billing/stripe.service.js';
import { Inject } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import { AppError, Errors } from '../common/errors.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { HouseholdsService } from '../households/households.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';

const preferencesSchema = z.object({
  dietaryPreferences: z.array(z.string().max(40)).max(20).optional(),
  /** Allergies are health data: only accepted together with explicit consent. */
  allergies: z.array(z.string().max(40)).max(20).optional(),
  healthDataConsent: z.boolean().optional(),
  preferredSupermarkets: z.array(z.string().max(60)).max(10).optional(),
  usage: z.enum(['PERSONAL', 'FAMILY']).optional(),
  onboardingCompleted: z.boolean().optional(),
  marketingConsent: z.boolean().optional(),
});

@Controller('me')
export class UsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly households: HouseholdsService,
    private readonly realtime: RealtimeGateway,
    private readonly entitlements: EntitlementService,
    private readonly stripe: StripeService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get()
  async me(@CurrentUser() { userId }: AuthUser) {
    const [user, households, entitlement, preference] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId } }),
      this.households.listForUser(userId),
      this.entitlements.forUser(userId),
      this.prisma.userPreference.findUnique({ where: { userId } }),
    ]);
    return {
      user: toUserDto(user),
      households,
      entitlement,
      preferences: preference
        ? {
            dietaryPreferences: preference.dietaryPreferences,
            allergies: preference.allergies,
            healthDataConsent: !!preference.healthDataConsentAt,
            preferredSupermarkets: preference.preferredSupermarkets,
            usage: preference.usage,
            onboardingCompleted: !!preference.onboardingCompletedAt,
          }
        : null,
    };
  }

  @Patch()
  async update(@CurrentUser() { userId }: AuthUser, @Body(new ZodPipe(updateProfileSchema)) body: z.output<typeof updateProfileSchema>) {
    const user = await this.prisma.user.update({ where: { id: userId }, data: body });
    if (body.displayName) {
      const ids = await this.prisma.householdMember.findMany({ where: { userId }, select: { householdId: true } });
      for (const { householdId } of ids) this.realtime.emitToHousehold(householdId, 'household.updated', { householdId });
    }
    return toUserDto(user);
  }

  @Put('preferences')
  async preferences(@CurrentUser() { userId }: AuthUser, @Body(new ZodPipe(preferencesSchema)) b: z.output<typeof preferencesSchema>) {
    if (b.allergies?.length && !b.healthDataConsent) throw Errors.consentRequired();
    const data = {
      ...(b.dietaryPreferences ? { dietaryPreferences: b.dietaryPreferences } : {}),
      ...(b.preferredSupermarkets ? { preferredSupermarkets: b.preferredSupermarkets } : {}),
      ...(b.usage ? { usage: b.usage } : {}),
      ...(b.onboardingCompleted ? { onboardingCompletedAt: new Date() } : {}),
      // Withdrawing consent deletes the health data it covered.
      ...(b.healthDataConsent === false ? { allergies: [], healthDataConsentAt: null } : {}),
      ...(b.healthDataConsent === true ? { healthDataConsentAt: new Date(), ...(b.allergies ? { allergies: b.allergies } : {}) } : {}),
    };
    await this.prisma.userPreference.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    if (b.marketingConsent !== undefined) {
      await this.prisma.user.update({ where: { id: userId }, data: { marketingConsentAt: b.marketingConsent ? new Date() : null } });
    }
    return { ok: true };
  }

  /** Accept the current Terms (and acknowledge the Privacy policy), e.g. after an update. */
  @Post('legal/accept')
  @HttpCode(200)
  async acceptLegal(@CurrentUser() { userId }: AuthUser, @Body(new ZodPipe(acceptLegalSchema)) b: z.output<typeof acceptLegalSchema>) {
    // Only the versions currently published can be accepted (no accepting text the user did not see).
    if (b.termsVersion !== LEGAL_VERSIONS.terms || b.privacyVersion !== LEGAL_VERSIONS.privacy) throw new AppError(409, 'LEGAL_VERSION_OUTDATED', 'A newer version has been published');
    await this.prisma.user.update({ where: { id: userId }, data: { termsVersion: b.termsVersion, privacyVersion: b.privacyVersion, termsAcceptedAt: new Date() } });
    return { termsAcceptedVersion: b.termsVersion };
  }

  @Get('notifications')
  notifications(@CurrentUser() { userId }: AuthUser) {
    return this.prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  @Post('notifications/read')
  @HttpCode(200)
  async markNotificationsRead(@CurrentUser() { userId }: AuthUser) {
    const r = await this.prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
    return { updated: r.count };
  }

  /** GDPR data portability: everything we hold about this user, as JSON. */
  @Get('export')
  async export(@CurrentUser() { userId }: AuthUser) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        memberships: { include: { household: true } },
        notificationPreferences: true,
        preference: true,
        notifications: true,
        complimentaryGrants: { select: { tier: true, startsAt: true, expiresAt: true, revokedAt: true } },
        subscriptions: { select: { status: true, trialStart: true, trialEnd: true, currentPeriodEnd: true, createdAt: true } },
        deviceTokens: { select: { platform: true, createdAt: true, lastSeenAt: true } },
      },
    });
    const payments = await this.prisma.paymentRecord.findMany({
      where: { userId },
      select: { amountCents: true, currency: true, status: true, paidAt: true },
    });
    const { passwordHash: _ph, appleSubject: _as, totpSecretEnc: _ts, totpLastStep: _tl, ...profile } = user;
    return { exportedAt: new Date().toISOString(), format: 'freshhome-export/v2', profile, payments };
  }

  /**
   * Account deletion (GDPR erasure). Protected accounts (super admin) cannot be deleted
   * here. Live Stripe subscriptions are cancelled immediately so no further charge occurs.
   * Ownership of shared households passes to the longest-standing other member.
   */
  @Delete()
  @HttpCode(204)
  async remove(@CurrentUser() { userId }: AuthUser, @Res({ passthrough: true }) res: Response): Promise<void> {
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (me.isProtected) throw Errors.protectedAccount();
    const live = await this.prisma.subscription.findMany({ where: { userId, status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE', 'UNPAID', 'INCOMPLETE'] } } });
    for (const s of live) await this.stripe.client.subscriptions.cancel(s.stripeSubscriptionId, {}, { idempotencyKey: `delete-cancel:${s.id}` });

    const memberships = await this.prisma.householdMember.findMany({ where: { userId } });
    await this.prisma.$transaction(async (tx) => {
      for (const m of memberships) {
        const others = await tx.householdMember.findMany({
          where: { householdId: m.householdId, userId: { not: userId } },
          orderBy: { joinedAt: 'asc' },
        });
        if (others.length === 0) await tx.household.delete({ where: { id: m.householdId } });
        else if (m.role === 'OWNER') await tx.householdMember.update({ where: { id: others[0]!.id }, data: { role: 'OWNER' } });
      }
      // Payment records are kept for statutory accounting retention, detached from the person.
      await tx.paymentRecord.updateMany({ where: { userId }, data: { userId: null } });
      await tx.user.delete({ where: { id: userId } });
    });
    await this.audit.record({ actorId: null, action: 'ACCOUNT_DELETED_BY_USER', details: { cancelledSubscriptions: live.length } });
    clearRefreshCookie(res, this.env);
    for (const m of memberships) {
      this.realtime.emitToHousehold(m.householdId, 'household.member_left', { householdId: m.householdId, userId });
    }
  }
}
