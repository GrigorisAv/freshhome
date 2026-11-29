import { Injectable, Logger } from '@nestjs/common';
import type { DowngradePreviewDto, EntitlementDto } from '@freshhome/shared';
import { Errors } from '../common/errors.js';
import { NotifierService } from '../notifications/notifier.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { EntitlementService } from './entitlement.service.js';
import { StripeService } from './stripe.service.js';

const hasFamily = (e: EntitlementDto | null) => !!e && e.access !== 'RESTRICTED' && e.tier === 'FAMILY';

/**
 * What happens to a family when its owner stops having a Family plan (downgrade to
 * Personal, cancellation, expired or revoked complimentary access) — and back again.
 *
 * Memberships are paused, never deleted: members keep their accounts, the household
 * keeps its data, and returning to Family restores everyone's access automatically.
 * Pending invitations are cancelled (they would take seats the plan no longer has),
 * and every affected member is told why in their inbox.
 */
@Injectable()
export class FamilyAccessService {
  private readonly log = new Logger('FamilyAccess');

  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
    private readonly notifier: NotifierService,
    private readonly realtime: RealtimeGateway,
    private readonly stripe: StripeService,
  ) {}

  /** Snapshot to compare against after a billing change. */
  before(ownerId: string): Promise<EntitlementDto> {
    return this.entitlements.ownEntitlement(ownerId);
  }

  /** Applies the consequences of a change in the owner's own plan. Safe to call when nothing changed. */
  async afterChange(ownerId: string, previous: EntitlementDto): Promise<void> {
    const now = await this.entitlements.ownEntitlement(ownerId);
    const lost = hasFamily(previous) && !hasFamily(now);
    const regained = !hasFamily(previous) && hasFamily(now);
    if (!lost && !regained) return;

    const owned = await this.prisma.householdMember.findMany({
      where: { userId: ownerId, role: 'OWNER', household: { deletedAt: null } },
      include: { household: { select: { id: true, name: true } }, user: { select: { displayName: true } } },
    });
    for (const o of owned) {
      const householdId = o.household.id;
      const members = await this.prisma.householdMember.findMany({
        where: { householdId, role: { not: 'OWNER' } },
        include: { user: { select: { id: true, locale: true } } },
      });
      let revoked = 0;
      if (lost) {
        const r = await this.prisma.householdInvitation.updateMany({
          where: { householdId, revokedAt: null, acceptedAt: null, expiresAt: { gt: new Date() } },
          data: { revokedAt: new Date() },
        });
        revoked = r.count;
      }
      for (const m of members) {
        // Paused members stop receiving live updates straight away.
        if (lost) await this.realtime.evict(householdId, m.userId);
        const el = m.user.locale !== 'en';
        const owner = o.user.displayName;
        const household = o.household.name;
        await this.notifier.notify({
          userId: m.userId,
          householdId,
          kind: lost ? 'FAMILY_ACCESS_PAUSED' : 'FAMILY_ACCESS_RESTORED',
          title: lost
            ? el ? `Η πρόσβαση στο «${household}» σταμάτησε` : `Access to "${household}" has paused`
            : el ? `Η πρόσβαση στο «${household}» επανήλθε` : `Access to "${household}" is back`,
          body: lost
            ? el
              ? `Το νοικοκυριό δεν έχει πλέον πρόγραμμα Family (${owner}). Ο λογαριασμός σας παραμένει. Η πρόσβαση επανέρχεται αυτόματα αν επιστρέψει το Family· μπορείτε επίσης να ξεκινήσετε δικό σας πρόγραμμα.`
              : `The household no longer has a Family plan (${owner}). Your account stays. Access returns automatically if Family is restored; you can also start your own plan.`
            : el
              ? `Το νοικοκυριό έχει ξανά πρόγραμμα Family. Οι λίστες και το σπίτι είναι πάλι διαθέσιμα.`
              : `The household has a Family plan again. Lists and pantry are available again.`,
          url: lost ? '/billing' : '/',
          data: { householdName: household },
        });
      }
      await this.prisma.householdActivity.create({
        data: { householdId, actorId: ownerId, type: lost ? 'FAMILY_ACCESS_PAUSED' : 'FAMILY_ACCESS_RESTORED', data: { members: members.length, invitationsCancelled: revoked } },
      });
      this.realtime.emitToHousehold(householdId, 'household.updated', { householdId });
      this.log.log(`${lost ? 'paused' : 'restored'} ${members.length} member(s) in ${householdId}; ${revoked} invitation(s) cancelled`);
    }
  }

  /** What switching this household's owner to Personal would mean — shown before anything changes. */
  async preview(userId: string, householdId: string): Promise<DowngradePreviewDto> {
    const membership = await this.prisma.householdMember.findFirst({ where: { userId, householdId, household: { deletedAt: null } } });
    if (!membership) throw Errors.householdNotFound();
    if (membership.role !== 'OWNER') throw Errors.notOwner();
    const [own, personal, members, pending, sub] = await Promise.all([
      this.entitlements.ownEntitlement(userId),
      this.entitlements.currentLimit('PERSONAL'),
      this.prisma.householdMember.findMany({ where: { householdId, role: { not: 'OWNER' } }, include: { user: { select: { displayName: true } } }, orderBy: { joinedAt: 'asc' } }),
      this.prisma.householdInvitation.count({ where: { householdId, revokedAt: null, acceptedAt: null, expiresAt: { gt: new Date() } } }),
      this.prisma.subscription.findFirst({ where: { userId, status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE'] } }, orderBy: { createdAt: 'desc' } }),
    ]);
    const how: DowngradePreviewDto['how'] =
      own.source === 'SUBSCRIPTION' && sub && this.stripe.mode !== 'disabled' ? 'STRIPE_PORTAL' : own.source === 'COMPLIMENTARY' || own.source === 'SUPER_ADMIN' ? 'ADMIN' : 'NOT_AVAILABLE';
    return {
      currentTier: own.access === 'RESTRICTED' ? null : own.tier,
      source: own.source,
      targetMemberLimit: personal,
      affectedMembers: members.map((m) => ({ userId: m.userId, displayName: m.user.displayName, role: m.role as 'MEMBER' | 'READ_ONLY' })),
      pendingInvitations: pending,
      how,
      periodEnd: sub?.currentPeriodEnd?.toISOString() ?? sub?.trialEnd?.toISOString() ?? null,
    };
  }
}
