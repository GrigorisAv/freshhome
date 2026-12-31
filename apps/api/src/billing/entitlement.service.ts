import { Inject, Injectable } from '@nestjs/common';
import type { EntitlementDto, PlanTierDto } from '@freshhome/shared';
import { ENV, type Env } from '../config/env.js';
import { sha256Hex } from '../common/crypto.js';
import { PrismaService } from '../prisma/prisma.service.js';

const DAY = 86_400_000;
const LIVE_STATUSES = ['TRIALING', 'ACTIVE', 'PAST_DUE', 'UNPAID'] as const;

export const trialEmailHash = (email: string) => sha256Hex(`trial:${email.trim().toLowerCase()}`);

/**
 * The single source of truth for "what may this person use".
 * Precedence: super admin → complimentary grant → own subscription → membership
 * in a household whose owner has Family access → restricted.
 * Admin roles and billing are deliberately separate: only SUPER_ADMIN implies access.
 */
@Injectable()
export class EntitlementService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Member limit of the current (active) plan for a tier — used for grants and super admin. */
  async currentLimit(tier: PlanTierDto): Promise<number> {
    const plan = await this.prisma.subscriptionPlan.findFirst({
      where: { tier },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    });
    return plan?.memberLimit ?? 1;
  }

  /** Entitlement from the person's own grants/subscription only (no household inheritance). */
  async ownEntitlement(userId: string, now = new Date()): Promise<EntitlementDto> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });

    // Private app (billing off): everyone has every feature, with a household of FREE_MEMBER_LIMIT people.
    if (!this.env.BILLING_ENABLED) {
      return this.dto({ access: 'FULL', tier: 'FAMILY', source: user.platformRole === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'FREE', memberLimit: this.env.FREE_MEMBER_LIMIT });
    }

    if (user.platformRole === 'SUPER_ADMIN') {
      return this.dto({ access: 'FULL', tier: 'FAMILY', source: 'SUPER_ADMIN', memberLimit: await this.currentLimit('FAMILY') });
    }

    const grant = await this.prisma.complimentaryGrant.findFirst({
      where: { userId, revokedAt: null, startsAt: { lte: now }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      // Enum order is PERSONAL < FAMILY, so desc prefers a Family grant.
      orderBy: [{ tier: 'desc' }, { createdAt: 'desc' }],
    });
    if (grant) {
      return this.dto({
        access: 'FULL',
        tier: grant.tier,
        source: 'COMPLIMENTARY',
        memberLimit: await this.currentLimit(grant.tier),
        endsAt: grant.expiresAt,
      });
    }

    const sub = await this.prisma.subscription.findFirst({
      where: { userId, status: { in: [...LIVE_STATUSES] } },
      include: { plan: true, price: true },
      orderBy: { createdAt: 'desc' },
    });
    if (sub) {
      const subscription: EntitlementDto['subscription'] = {
        status: sub.status,
        interval: sub.price?.interval ?? null,
        amountCents: sub.price?.amountCents ?? null,
        currency: sub.price?.currency ?? 'EUR',
        trialEnd: sub.trialEnd?.toISOString() ?? null,
        currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
        cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      };
      // Subscribers keep the member limit of the plan they bought (grandfathering).
      const base = { tier: sub.plan.tier, source: 'SUBSCRIPTION' as const, memberLimit: sub.plan.memberLimit, subscription };
      if (sub.status === 'TRIALING' || sub.status === 'ACTIVE') {
        const endsAt = sub.cancelAtPeriodEnd ? (sub.status === 'TRIALING' ? sub.trialEnd : sub.currentPeriodEnd) : null;
        return this.dto({ ...base, access: 'FULL', endsAt });
      }
      // PAST_DUE / UNPAID: access continues for the grace period, then billing-only access.
      const graceEnds = new Date((sub.pastDueSince ?? sub.updatedAt).getTime() + this.env.PAYMENT_GRACE_DAYS * DAY);
      if (graceEnds > now) return this.dto({ ...base, access: 'GRACE', endsAt: graceEnds });
      return this.dto({ ...base, access: 'RESTRICTED', tier: null, memberLimit: 1 });
    }

    return this.dto({
      access: 'RESTRICTED',
      tier: null,
      source: 'NONE',
      memberLimit: 1,
      trialEligible: await this.isTrialEligible(userId, user.email),
    });
  }

  /** Full entitlement, including access inherited from a Family household. */
  async forUser(userId: string, now = new Date()): Promise<EntitlementDto> {
    const own = await this.ownEntitlement(userId, now);
    if (own.access !== 'RESTRICTED' && own.tier === 'FAMILY') return own;

    const memberships = await this.prisma.householdMember.findMany({
      where: { userId, role: { not: 'OWNER' }, household: { deletedAt: null } },
      select: { householdId: true, household: { select: { name: true, members: { where: { role: 'OWNER' }, select: { user: { select: { displayName: true } } } } } } },
    });
    const paused: NonNullable<EntitlementDto['pausedHouseholds']> = [];
    for (const m of memberships) {
      const owner = await this.householdOwnerEntitlement(m.householdId, now);
      if (owner && owner.access !== 'RESTRICTED' && owner.tier === 'FAMILY') {
        // Members never see the owner's billing details and do not get their own trial.
        return { ...owner, source: 'HOUSEHOLD_MEMBER', subscription: null, trialEligible: false };
      }
      // The owner no longer has Family: membership is paused (kept), and the member is told why.
      paused.push({ householdId: m.householdId, householdName: m.household.name, ownerName: m.household.members[0]?.user.displayName ?? '' });
    }
    return paused.length ? { ...own, pausedHouseholds: paused } : own;
  }

  async householdOwnerEntitlement(householdId: string, now = new Date()): Promise<EntitlementDto | null> {
    const owner = await this.prisma.householdMember.findFirst({ where: { householdId, role: 'OWNER' } });
    return owner ? this.ownEntitlement(owner.userId, now) : null;
  }

  /** Seats the household may use (owner included), from the owner's plan. */
  async householdMemberLimit(householdId: string): Promise<{ limit: number; tier: PlanTierDto | null }> {
    const e = await this.householdOwnerEntitlement(householdId);
    if (!e || e.access === 'RESTRICTED') return { limit: 1, tier: null };
    return { limit: e.memberLimit, tier: e.tier };
  }

  /** Can this person use the household's shared data right now? (members inherit from the owner) */
  async householdHasAccess(householdId: string): Promise<boolean> {
    const e = await this.householdOwnerEntitlement(householdId);
    return !!e && e.access !== 'RESTRICTED';
  }

  async isTrialEligible(userId: string, email: string): Promise<boolean> {
    const [used, anySub] = await Promise.all([
      this.prisma.trialUsage.findUnique({ where: { emailHash: trialEmailHash(email) } }),
      this.prisma.subscription.findFirst({ where: { userId }, select: { id: true } }),
    ]);
    return !used && !anySub;
  }

  private dto(p: {
    access: EntitlementDto['access'];
    tier: PlanTierDto | null;
    source: EntitlementDto['source'];
    memberLimit: number;
    endsAt?: Date | null;
    subscription?: EntitlementDto['subscription'];
    trialEligible?: boolean;
  }): EntitlementDto {
    return {
      access: p.access,
      tier: p.tier,
      source: p.source,
      memberLimit: p.memberLimit,
      accessEndsAt: p.endsAt?.toISOString() ?? null,
      subscription: p.subscription ?? null,
      trialEligible: p.trialEligible ?? false,
    };
  }
}
