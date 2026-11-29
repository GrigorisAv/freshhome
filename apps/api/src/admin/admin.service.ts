import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import { Errors } from '../common/errors.js';
import { randomToken, sha256Hex } from '../common/crypto.js';
import { EntitlementService } from '../billing/entitlement.service.js';
import { FamilyAccessService } from '../billing/family-access.service.js';
import { StripeService } from '../billing/stripe.service.js';
import type { PlanTier, Prisma } from '../generated/prisma/client.js';
import { MailService } from '../mail/mail.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TokenService } from '../auth/token.service.js';
import { AppSettingsService } from '../settings/app-settings.service.js';
import { AuditService } from './audit.service.js';

const DAY = 86_400_000;
const ACTIVATION_TTL_MS = 7 * DAY;

export const SETTING_KEYS = [
  'branding',
  'maintenance',
  'registration',
  'trial',
  'announcement',
  'support',
  'legal',
  'featureFlags',
  'emailTemplates',
  'notifications',
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

@Injectable()
export class AdminService {
  private readonly logger = new Logger('Admin');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementService,
    private readonly stripe: StripeService,
    private readonly mail: MailService,
    private readonly tokens: TokenService,
    private readonly appSettings: AppSettingsService,
    private readonly family: FamilyAccessService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // ---------------------------------------------------------------- overview & metrics

  async overview() {
    const now = new Date();
    const d30 = new Date(now.getTime() - 30 * DAY);
    const livemode = this.stripe.mode === 'live';
    const [
      totalUsers,
      byStatus,
      byTier,
      familyMembers,
      complimentary,
      failedPayments30d,
      activeSubs,
      trialsEnded,
      trialsConverted,
      canceled30d,
      paid30d,
      paidAll,
    ] = await Promise.all([
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.subscription.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.subscription.groupBy({ by: ['planId'], where: { status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } }, _count: { _all: true } }),
      this.prisma.householdMember.count({ where: { role: { not: 'OWNER' } } }),
      this.prisma.complimentaryGrant.count({ where: { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } }),
      this.prisma.paymentRecord.count({ where: { status: 'FAILED', createdAt: { gte: d30 }, livemode } }),
      this.prisma.subscription.findMany({ where: { status: { in: ['ACTIVE', 'PAST_DUE'] } }, include: { price: true } }),
      this.prisma.subscription.count({ where: { trialStart: { not: null }, status: { not: 'TRIALING' } } }),
      this.prisma.subscription.count({ where: { trialStart: { not: null }, status: { in: ['ACTIVE', 'PAST_DUE'] } } }),
      this.prisma.subscription.count({ where: { canceledAt: { gte: d30 } } }),
      this.prisma.paymentRecord.aggregate({ where: { status: { in: ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'] }, paidAt: { gte: d30 }, livemode }, _sum: { amountCents: true, amountRefundedCents: true } }),
      this.prisma.paymentRecord.aggregate({ where: { status: { in: ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'] }, livemode }, _sum: { amountCents: true, amountRefundedCents: true } }),
    ]);
    const plans = await this.prisma.subscriptionPlan.findMany();
    const tierOf = new Map(plans.map((p) => [p.id, p.tier]));
    const count = (s: string) => byStatus.find((b) => b.status === s)?._count._all ?? 0;

    // MRR counts only paying states (ACTIVE / PAST_DUE) — never trials or complimentary access.
    const mrrCents = activeSubs.reduce((sum, s) => {
      if (!s.price) return sum;
      return sum + (s.price.interval === 'YEAR' ? Math.round(s.price.amountCents / 12) : s.price.amountCents);
    }, 0);
    const activeAtStart = activeSubs.length + canceled30d;

    return {
      generatedAt: now.toISOString(),
      paymentsMode: this.stripe.mode,
      users: { total: totalUsers, familyMembers, complimentary },
      subscriptions: {
        active: count('ACTIVE'),
        trialing: count('TRIALING'),
        pastDue: count('PAST_DUE') + count('UNPAID'),
        canceled: count('CANCELED'),
        expired: count('INCOMPLETE_EXPIRED'),
        personal: byTier.filter((b) => tierOf.get(b.planId) === 'PERSONAL').reduce((s, b) => s + b._count._all, 0),
        family: byTier.filter((b) => tierOf.get(b.planId) === 'FAMILY').reduce((s, b) => s + b._count._all, 0),
      },
      failedPayments30d,
      trialConversionRate: trialsEnded ? trialsConverted / trialsEnded : null,
      churn30d: activeAtStart ? canceled30d / activeAtStart : null,
      recurring: {
        note: 'MRR/ARR are contracted recurring revenue from paying subscriptions (VAT-inclusive list prices). They are not cash received and not profit.',
        mrrCents,
        arrCents: mrrCents * 12,
      },
      collected: {
        note: 'Gross amounts collected via Stripe (VAT-inclusive), minus refunds. Not profit; Stripe fees and taxes are not deducted.',
        last30dCents: (paid30d._sum.amountCents ?? 0) - (paid30d._sum.amountRefundedCents ?? 0),
        allTimeCents: (paidAll._sum.amountCents ?? 0) - (paidAll._sum.amountRefundedCents ?? 0),
      },
    };
  }

  // ---------------------------------------------------------------- users

  async listUsers(q: { search?: string; status?: string; access?: string; page: number; pageSize: number }) {
    const where: Prisma.UserWhereInput = { deletedAt: null };
    if (q.search) {
      where.OR = [
        { email: { contains: q.search, mode: 'insensitive' } },
        { displayName: { contains: q.search, mode: 'insensitive' } },
      ];
    }
    if (q.status === 'SUSPENDED' || q.status === 'ACTIVE') where.status = q.status;
    if (q.access === 'COMPLIMENTARY') where.complimentaryGrants = { some: { revokedAt: null } };
    if (q.access === 'SUBSCRIBED') where.subscriptions = { some: { status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } } };
    if (q.access === 'TRIALING') where.subscriptions = { some: { status: 'TRIALING' } };
    const [total, rows] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { memberships: { select: { householdId: true, role: true } } },
      }),
    ]);
    const items = await Promise.all(
      rows.map(async (u) => ({
        id: u.id,
        email: u.email,
        displayName: u.displayName,
        status: u.status,
        platformRole: u.platformRole,
        isProtected: u.isProtected,
        emailVerified: !!u.emailVerifiedAt,
        mfaEnabled: !!u.totpEnabledAt,
        termsAcceptedVersion: u.termsVersion ?? null,
        createdAt: u.createdAt.toISOString(),
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
        households: u.memberships.length,
        entitlement: await this.entitlements.forUser(u.id),
      })),
    );
    return { total, page: q.page, pageSize: q.pageSize, items };
  }

  async userDetail(adminId: string, userId: string) {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        memberships: { include: { household: { select: { id: true, name: true } } } },
        complimentaryGrants: { orderBy: { createdAt: 'desc' } },
        subscriptions: { include: { plan: true, price: true }, orderBy: { createdAt: 'desc' } },
        stripeCustomer: true,
      },
    });
    if (!u) throw Errors.notFound();
    // Viewing customer data is itself audited.
    await this.audit.record({ actorId: adminId, action: 'ADMIN_VIEW_USER', targetUserId: userId });
    const dashboard = this.stripe.mode === 'live' ? 'https://dashboard.stripe.com' : 'https://dashboard.stripe.com/test';
    return {
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      status: u.status,
      platformRole: u.platformRole,
      isProtected: u.isProtected,
      emailVerified: !!u.emailVerifiedAt,
      mfaEnabled: !!u.totpEnabledAt,
        termsAcceptedVersion: u.termsVersion ?? null,
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      households: u.memberships.map((m) => ({ id: m.household.id, name: m.household.name, role: m.role })),
      grants: u.complimentaryGrants.map((g) => ({
        id: g.id,
        tier: g.tier,
        startsAt: g.startsAt.toISOString(),
        expiresAt: g.expiresAt?.toISOString() ?? null,
        revokedAt: g.revokedAt?.toISOString() ?? null,
        note: g.note,
      })),
      subscriptions: u.subscriptions.map((s) => ({
        id: s.id,
        plan: s.plan.code,
        interval: s.price?.interval ?? null,
        status: s.status,
        trialEnd: s.trialEnd?.toISOString() ?? null,
        currentPeriodEnd: s.currentPeriodEnd?.toISOString() ?? null,
        cancelAtPeriodEnd: s.cancelAtPeriodEnd,
        stripeSubscriptionId: s.stripeSubscriptionId,
        stripeUrl: `${dashboard}/subscriptions/${s.stripeSubscriptionId}`,
      })),
      stripeCustomerUrl: u.stripeCustomer ? `${dashboard}/customers/${u.stripeCustomer.stripeCustomerId}` : null,
      entitlement: await this.entitlements.forUser(u.id),
    };
  }

  private async issueActivation(userId: string): Promise<string> {
    const token = randomToken();
    await this.prisma.passwordResetToken.create({
      data: { userId, tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + ACTIVATION_TTL_MS) },
    });
    return `${this.env.APP_PUBLIC_URL.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(token)}&activate=1`;
  }

  private async sendActivation(userId: string): Promise<{ emailed: boolean }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const link = await this.issueActivation(userId);
    const el = user.locale === 'el';
    await this.mail.sendTemplate(user.email, el ? 'Ο λογαριασμός σας στο FreshHome είναι έτοιμος' : 'Your FreshHome account is ready', {
      lang: el ? 'el' : 'en',
      preheader: el ? 'Ορίστε κωδικό για να ξεκινήσετε.' : 'Set a password to get started.',
      greeting: el ? `Γεια σας ${user.displayName},` : `Hi ${user.displayName},`,
      paragraphs: [
        el ? 'Σας δημιουργήθηκε λογαριασμός στο FreshHome με δωρεάν πρόσβαση.' : 'An account with complimentary access has been created for you on FreshHome.',
        el ? 'Δεν απαιτείται κάρτα ή συνδρομή.' : 'No card or subscription is required.',
      ],
      action: { label: el ? 'Ορισμός κωδικού' : 'Set your password', url: link },
      note: el ? 'Ο σύνδεσμος ισχύει 7 ημέρες.' : 'The link is valid for 7 days.',
      reason: el ? 'Λάβατε αυτό το μήνυμα επειδή η ομάδα του FreshHome δημιούργησε λογαριασμό για αυτό το email.' : 'You received this because the FreshHome team created an account for this email.',
    });
    return { emailed: this.mail.isDeliveryConfigured };
  }

  async createComplimentaryAccount(
    adminId: string,
    input: { fullName: string; email: string; tier: PlanTier; expiresAt?: Date | null; note?: string; sendInvite: boolean; locale: 'el' | 'en' },
  ) {
    const existing = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw Errors.emailTaken();
    const user = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        // No password until the person activates; the activation link proves e-mail ownership.
        data: { email: input.email, displayName: input.fullName, locale: input.locale, passwordHash: null },
      });
      await tx.complimentaryGrant.create({
        data: { userId: u.id, tier: input.tier, expiresAt: input.expiresAt ?? null, note: input.note ?? null, grantedById: adminId },
      });
      return u;
    });
    await this.audit.record({
      actorId: adminId,
      action: 'COMPLIMENTARY_ACCOUNT_CREATED',
      targetUserId: user.id,
      details: { tier: input.tier, expiresAt: input.expiresAt?.toISOString() ?? null, invited: input.sendInvite },
    });
    const activation = input.sendInvite ? await this.sendActivation(user.id) : { emailed: false };
    return { userId: user.id, ...activation };
  }

  /**
   * Grant complimentary access to an existing user. If they pay through Stripe,
   * the subscription is set to cancel at period end so no further charge occurs
   * (the current, already-paid period is not refunded automatically).
   */
  async grantComplimentary(adminId: string, userId: string, input: { tier: PlanTier; expiresAt?: Date | null; note?: string }) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) throw Errors.notFound();
    const live = await this.prisma.subscription.findMany({ where: { userId, status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE', 'UNPAID'] }, cancelAtPeriodEnd: false } });
    for (const s of live) {
      await this.stripe.client.subscriptions.update(s.stripeSubscriptionId, { cancel_at_period_end: true }, { idempotencyKey: `comp-cancel:${s.id}` });
      await this.prisma.subscription.update({ where: { id: s.id }, data: { cancelAtPeriodEnd: true } });
    }
    const previous = await this.family.before(userId);
    const grant = await this.prisma.$transaction(async (tx) => {
      // One active grant at a time: supersede older ones.
      await tx.complimentaryGrant.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      return tx.complimentaryGrant.create({
        data: { userId, tier: input.tier, expiresAt: input.expiresAt ?? null, note: input.note ?? null, grantedById: adminId },
      });
    });
    await this.audit.record({
      actorId: adminId,
      action: 'COMPLIMENTARY_GRANTED',
      targetUserId: userId,
      details: { grantId: grant.id, tier: input.tier, expiresAt: input.expiresAt?.toISOString() ?? null, stripeSubscriptionsCancelledAtPeriodEnd: live.length },
    });
    await this.family.afterChange(userId, previous);
    return { grantId: grant.id, stripeSubscriptionsScheduledToCancel: live.length };
  }

  async updateGrant(adminId: string, grantId: string, input: { expiresAt?: Date | null; tier?: PlanTier }) {
    const grant = await this.prisma.complimentaryGrant.findUnique({ where: { id: grantId } });
    if (!grant || grant.revokedAt) throw Errors.notFound();
    const previous = await this.family.before(grant.userId);
    const updated = await this.prisma.complimentaryGrant.update({
      where: { id: grantId },
      data: { ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}), ...(input.tier ? { tier: input.tier } : {}) },
    });
    await this.audit.record({
      actorId: adminId,
      action: 'COMPLIMENTARY_UPDATED',
      targetUserId: grant.userId,
      details: { grantId, from: { tier: grant.tier, expiresAt: grant.expiresAt?.toISOString() ?? null }, to: { tier: updated.tier, expiresAt: updated.expiresAt?.toISOString() ?? null } },
    });
    await this.family.afterChange(grant.userId, previous);
    return { ok: true };
  }

  async revokeGrant(adminId: string, grantId: string) {
    const grant = await this.prisma.complimentaryGrant.findUnique({ where: { id: grantId }, include: { user: true } });
    if (!grant || grant.revokedAt) throw Errors.notFound();
    if (grant.user.isProtected) throw Errors.protectedAccount();
    const previous = await this.family.before(grant.userId);
    await this.prisma.complimentaryGrant.update({ where: { id: grantId }, data: { revokedAt: new Date() } });
    await this.audit.record({ actorId: adminId, action: 'COMPLIMENTARY_REVOKED', targetUserId: grant.userId, details: { grantId } });
    await this.family.afterChange(grant.userId, previous);
    return { ok: true };
  }

  async setStatus(adminId: string, userId: string, status: 'ACTIVE' | 'SUSPENDED', reason?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) throw Errors.notFound();
    if (user.isProtected || userId === adminId) throw Errors.protectedAccount();
    await this.prisma.user.update({ where: { id: userId }, data: { status } });
    if (status === 'SUSPENDED') await this.tokens.revokeAllForUser(userId);
    await this.audit.record({ actorId: adminId, action: status === 'SUSPENDED' ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_REACTIVATED', targetUserId: userId, details: { reason: reason ?? null } });
    return { ok: true };
  }

  async resendActivation(adminId: string, userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) throw Errors.notFound();
    const r = await this.sendActivation(userId);
    await this.audit.record({ actorId: adminId, action: 'ACTIVATION_RESENT', targetUserId: userId });
    return r;
  }

  // ---------------------------------------------------------------- households

  async listHouseholds(page: number, pageSize: number, search?: string) {
    const where: Prisma.HouseholdWhereInput = { deletedAt: null, ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.household.count({ where }),
      this.prisma.household.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          members: { include: { user: { select: { id: true, email: true, displayName: true } } } },
          _count: { select: { invitations: { where: { revokedAt: null, acceptedAt: null, expiresAt: { gt: new Date() } } } } },
        },
      }),
    ]);
    const items = await Promise.all(
      rows.map(async (h) => {
        const owner = h.members.find((m) => m.role === 'OWNER');
        const e = await this.entitlements.householdOwnerEntitlement(h.id);
        return {
          id: h.id,
          name: h.name,
          owner: owner ? { id: owner.user.id, email: owner.user.email, displayName: owner.user.displayName } : null,
          memberCount: h.members.length,
          pendingInvitations: h._count.invitations,
          plan: e?.tier ?? null,
          access: e?.access ?? 'RESTRICTED',
          source: e?.source ?? 'NONE',
          createdAt: h.createdAt.toISOString(),
        };
      }),
    );
    return { total, page, pageSize, items };
  }

  // ---------------------------------------------------------------- plans & pricing

  async listPlans() {
    return this.prisma.subscriptionPlan.findMany({
      include: { prices: { orderBy: [{ interval: 'asc' }, { version: 'desc' }] }, _count: { select: { subscriptions: true } } },
      orderBy: { sortOrder: 'asc' },
    });
  }

  /**
   * New price version for future subscribers. Existing subscriptions keep their
   * Stripe price; migrating them is a separate, consented Stripe procedure.
   */
  async createPriceVersion(adminId: string, input: { planId: string; interval: 'MONTH' | 'YEAR'; amountCents: number; trialDays: number; stripePriceId?: string | null }) {
    const latest = await this.prisma.planPrice.findFirst({ where: { planId: input.planId, interval: input.interval }, orderBy: { version: 'desc' } });
    const price = await this.prisma.$transaction(async (tx) => {
      await tx.planPrice.updateMany({ where: { planId: input.planId, interval: input.interval, isActive: true }, data: { isActive: false } });
      return tx.planPrice.create({
        data: {
          planId: input.planId,
          interval: input.interval,
          version: (latest?.version ?? 0) + 1,
          amountCents: input.amountCents,
          trialDays: input.trialDays,
          stripePriceId: input.stripePriceId ?? null,
          isActive: true,
        },
      });
    });
    await this.audit.record({ actorId: adminId, action: 'PRICE_VERSION_CREATED', details: { priceId: price.id, planId: input.planId, interval: input.interval, amountCents: input.amountCents, trialDays: input.trialDays, previousVersion: latest?.version ?? null } });
    return price;
  }

  async updatePrice(adminId: string, priceId: string, input: { stripePriceId?: string | null; isActive?: boolean }) {
    const price = await this.prisma.planPrice.update({ where: { id: priceId }, data: input });
    await this.audit.record({ actorId: adminId, action: 'PRICE_UPDATED', details: { priceId, ...input } });
    return price;
  }

  async updatePlan(adminId: string, planId: string, input: { isActive?: boolean; isPublic?: boolean; nameEl?: string; nameEn?: string }) {
    const plan = await this.prisma.subscriptionPlan.update({ where: { id: planId }, data: input });
    await this.audit.record({ actorId: adminId, action: 'PLAN_UPDATED', details: { planId, ...input } });
    return plan;
  }

  /** Member limits change by creating a new plan (existing subscribers keep theirs). */
  async createPlan(adminId: string, input: { code: string; tier: PlanTier; nameEl: string; nameEn: string; memberLimit: number; isPublic: boolean }) {
    const plan = await this.prisma.subscriptionPlan.create({ data: { ...input, isActive: true, sortOrder: 99 } });
    await this.audit.record({ actorId: adminId, action: 'PLAN_CREATED', details: { planId: plan.id, ...input } });
    return plan;
  }

  // ---------------------------------------------------------------- settings & audit

  async getSettings() {
    const rows = await this.prisma.appSetting.findMany();
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  async setSetting(adminId: string, key: SettingKey, value: Prisma.InputJsonValue) {
    const before = await this.prisma.appSetting.findUnique({ where: { key } });
    await this.prisma.appSetting.upsert({ where: { key }, create: { key, value, updatedById: adminId }, update: { value, updatedById: adminId } });
    this.appSettings.invalidate();
    await this.audit.record({ actorId: adminId, action: 'SETTING_CHANGED', details: { key, before: before?.value ?? null, after: value } });
    return { ok: true };
  }

  async auditLogs(page: number, pageSize: number, targetUserId?: string) {
    const where = targetUserId ? { targetUserId } : {};
    const [total, items] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    return { total, page, pageSize, items };
  }

  // ---------------------------------------------------------------- finance

  async financial() {
    const livemode = this.stripe.mode === 'live';
    const local = {
      byStatus: await this.prisma.paymentRecord.groupBy({ by: ['status'], where: { livemode }, _sum: { amountCents: true, amountRefundedCents: true, taxCents: true }, _count: { _all: true } }),
      payouts: await this.prisma.payoutRecord.findMany({ where: { livemode }, orderBy: { createdAt: 'desc' }, take: 20 }),
      monthly: await this.prisma.$queryRaw<Array<{ month: string; gross: bigint; refunded: bigint }>>`
        SELECT to_char(date_trunc('month', "paidAt"), 'YYYY-MM') AS month,
               COALESCE(SUM("amountCents"),0)::bigint AS gross,
               COALESCE(SUM("amountRefundedCents"),0)::bigint AS refunded
        FROM "PaymentRecord"
        WHERE "paidAt" IS NOT NULL AND livemode = ${livemode}
        GROUP BY 1 ORDER BY 1 DESC LIMIT 12`,
    };
    let stripe: Record<string, unknown> = { configured: false };
    if (this.stripe.mode !== 'disabled') {
      try {
        const [balance, payouts, account] = await Promise.all([
          this.stripe.client.balance.retrieve(),
          this.stripe.client.payouts.list({ limit: 10 }),
          this.stripe.client.accounts.retrieveCurrent(),
        ]);
        const bank = account.external_accounts?.data.find((a) => a.object === 'bank_account') as
          | { bank_name?: string | null; last4?: string; currency?: string; country?: string; status?: string }
          | undefined;
        stripe = {
          configured: true,
          payoutsEnabled: account.payouts_enabled,
          chargesEnabled: account.charges_enabled,
          payoutSchedule: account.settings?.payouts?.schedule ?? null,
          available: balance.available.map((b) => ({ amountCents: b.amount, currency: b.currency.toUpperCase() })),
          pending: balance.pending.map((b) => ({ amountCents: b.amount, currency: b.currency.toUpperCase() })),
          // Masked only — never the full IBAN.
          payoutAccount: bank ? { bankName: bank.bank_name ?? null, last4: bank.last4 ?? null, currency: bank.currency?.toUpperCase() ?? null, country: bank.country ?? null, status: bank.status ?? null } : null,
          latestPayouts: payouts.data.map((p) => ({ id: p.id, amountCents: p.amount, currency: p.currency.toUpperCase(), status: p.status, arrivalDate: new Date(p.arrival_date * 1000).toISOString(), failureMessage: p.failure_message })),
        };
      } catch (e) {
        this.logger.warn(`Stripe financial lookup failed: ${e instanceof Error ? e.message : String(e)}`);
        stripe = { configured: true, error: 'STRIPE_UNREACHABLE' };
      }
    }
    return {
      mode: this.stripe.mode,
      dashboardUrl: this.stripe.mode === 'live' ? 'https://dashboard.stripe.com' : 'https://dashboard.stripe.com/test',
      note: 'Gross amounts are VAT-inclusive and before Stripe fees. Net revenue and VAT liability must be confirmed with your accountant.',
      stripe,
      local: {
        byStatus: local.byStatus.map((b) => ({ status: b.status, count: b._count._all, grossCents: b._sum.amountCents ?? 0, refundedCents: b._sum.amountRefundedCents ?? 0, taxCents: b._sum.taxCents ?? 0 })),
        monthly: local.monthly.map((m) => ({ month: m.month, grossCents: Number(m.gross), refundedCents: Number(m.refunded) })),
        payouts: local.payouts,
      },
    };
  }
}
