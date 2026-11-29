import { Injectable } from '@nestjs/common';
import { EntitlementService } from '../billing/entitlement.service.js';
import { Errors } from '../common/errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { HouseholdMember } from '../generated/prisma/client.js';

/**
 * The single authorization choke point for household-scoped data.
 * Every service that reads or writes household data must call one of these
 * first and then filter by the returned householdId. Non-members get 404, not
 * 403, so household ids cannot be probed.
 *
 * Permission rules:
 *   OWNER      read + write + manage members/invitations/billing
 *   MEMBER     read + write shared data (lists, inventory, purchases, meals)
 *   READ_ONLY  read only
 * Shared data also requires the household (via its owner) to have an active plan.
 */
@Injectable()
export class HouseholdAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
  ) {}

  async requireMember(userId: string, householdId: string): Promise<HouseholdMember> {
    if (!isUuid(householdId)) throw Errors.householdNotFound();
    const membership = await this.prisma.householdMember.findFirst({
      where: { userId, householdId, household: { deletedAt: null } },
    });
    if (!membership) throw Errors.householdNotFound();
    return membership;
  }

  async requireOwner(userId: string, householdId: string): Promise<HouseholdMember> {
    const m = await this.requireMember(userId, householdId);
    if (m.role !== 'OWNER') throw Errors.notOwner();
    return m;
  }

  /**
   * Read access to shared data: member + the owner has an active plan. Other members additionally
   * need the owner to be on Family: after a switch to Personal their access is paused (not removed).
   */
  async requireReader(userId: string, householdId: string): Promise<HouseholdMember> {
    const m = await this.requireMember(userId, householdId);
    const owner = await this.entitlements.householdOwnerEntitlement(householdId);
    if (!owner || owner.access === 'RESTRICTED') throw Errors.subscriptionRequired();
    if (m.role !== 'OWNER' && owner.tier !== 'FAMILY') throw Errors.familyAccessPaused();
    return m;
  }

  /** Write access to shared data: OWNER or MEMBER (not READ_ONLY) + active plan. */
  async requireWriter(userId: string, householdId: string): Promise<HouseholdMember> {
    const m = await this.requireReader(userId, householdId);
    if (m.role === 'READ_ONLY') throw Errors.readOnly();
    return m;
  }

  async householdIdsFor(userId: string): Promise<string[]> {
    const rows = await this.prisma.householdMember.findMany({
      where: { userId, household: { deletedAt: null } },
      select: { householdId: true },
    });
    return rows.map((r) => r.householdId);
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(v: string): boolean {
  return UUID_RE.test(v);
}
