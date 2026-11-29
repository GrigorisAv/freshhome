import { Inject, Injectable } from '@nestjs/common';
import {
  DEFAULT_STORAGE_LOCATIONS,
  type HouseholdDto,
  type InvitationDto,
  type PendingInvitationDto,
  type createHouseholdSchema,
  type createInvitationSchema,
  type updateHouseholdSchema,
} from '@freshhome/shared';
import type { z } from 'zod';
import { EntitlementService } from '../billing/entitlement.service.js';
import { ENV, type Env } from '../config/env.js';
import { Errors } from '../common/errors.js';
import { randomInviteCode, sha256Hex } from '../common/crypto.js';
import type { Prisma } from '../generated/prisma/client.js';
import { MailService } from '../mail/mail.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { HouseholdAccessService } from './household-access.service.js';

const DEFAULT_LIST_NAME = { el: 'Λίστα αγορών', en: 'Shopping list' } as const;

type Tx = Prisma.TransactionClient;

/** Pending = not accepted, not revoked, not expired, uses left. Pending invitations reserve seats. */
const pendingInviteWhere = (householdId: string, now = new Date()) => ({
  householdId,
  revokedAt: null,
  acceptedAt: null,
  expiresAt: { gt: now },
});

@Injectable()
export class HouseholdsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
    private readonly realtime: RealtimeGateway,
    private readonly entitlements: EntitlementService,
    private readonly mail: MailService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async listForUser(userId: string): Promise<HouseholdDto[]> {
    const memberships = await this.prisma.householdMember.findMany({
      where: { userId, household: { deletedAt: null } },
      orderBy: { joinedAt: 'asc' },
      select: { householdId: true },
    });
    return Promise.all(memberships.map((m) => this.get(userId, m.householdId)));
  }

  async get(userId: string, householdId: string): Promise<HouseholdDto> {
    const me = await this.access.requireMember(userId, householdId);
    const [h, pending, { limit }] = await Promise.all([
      this.prisma.household.findUniqueOrThrow({
        where: { id: householdId },
        include: { members: { include: { user: true }, orderBy: { joinedAt: 'asc' } } },
      }),
      this.prisma.householdInvitation.count({ where: pendingInviteWhere(householdId) }),
      this.entitlements.householdMemberLimit(householdId),
    ]);
    const members = h.members.filter((m) => !m.user.deletedAt);
    return {
      id: h.id,
      name: h.name,
      timezone: h.timezone,
      currency: h.currency,
      role: me.role,
      createdAt: h.createdAt.toISOString(),
      memberLimit: limit,
      seatsUsed: members.length + pending,
      members: members.map((m) => ({ userId: m.userId, displayName: m.user.displayName, role: m.role, joinedAt: m.joinedAt.toISOString() })),
    };
  }

  async create(userId: string, input: z.output<typeof createHouseholdSchema>): Promise<HouseholdDto> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const householdId = await this.prisma.$transaction(async (tx) => {
      const household = await tx.household.create({ data: { name: input.name, timezone: input.timezone } });
      await tx.householdMember.create({ data: { householdId: household.id, userId, role: 'OWNER' } });
      await tx.storageLocation.createMany({
        data: DEFAULT_STORAGE_LOCATIONS.map((kind, i) => ({ householdId: household.id, kind, sortOrder: i })),
      });
      const fridge = await tx.storageLocation.findFirstOrThrow({ where: { householdId: household.id, kind: 'FRIDGE' } });
      const list = await tx.shoppingList.create({
        data: { householdId: household.id, name: DEFAULT_LIST_NAME[user.locale], isRecurring: true },
      });
      await tx.household.update({
        where: { id: household.id },
        data: { defaultShoppingListId: list.id, defaultStorageLocationId: fridge.id },
      });
      await tx.notificationPreference.create({ data: { userId, householdId: household.id } });
      await tx.householdActivity.create({ data: { householdId: household.id, actorId: userId, type: 'HOUSEHOLD_CREATED' } });
      return household.id;
    });
    return this.get(userId, householdId);
  }

  async update(userId: string, householdId: string, input: z.output<typeof updateHouseholdSchema>): Promise<HouseholdDto> {
    await this.access.requireOwner(userId, householdId);
    await this.prisma.household.update({ where: { id: householdId }, data: input });
    this.realtime.emitToHousehold(householdId, 'household.updated', { householdId });
    return this.get(userId, householdId);
  }

  // ---------------------------------------------------------------- invitations

  /** Serializes seat accounting per household (row lock) so concurrent invites/joins cannot overbook. */
  private async lockHousehold(tx: Tx, householdId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "Household" WHERE id = ${householdId}::uuid FOR UPDATE`;
  }

  private async seatsUsed(tx: Tx, householdId: string): Promise<{ members: number; pending: number }> {
    const [members, pending] = await Promise.all([
      tx.householdMember.count({ where: { householdId } }),
      tx.householdInvitation.count({ where: pendingInviteWhere(householdId) }),
    ]);
    return { members, pending };
  }

  private inviteLink(code: string): string {
    return `${this.env.APP_PUBLIC_URL.replace(/\/$/, '')}/join?code=${code}`;
  }

  private pretty(code: string): string {
    return `${code.slice(0, 4)}-${code.slice(4)}`;
  }

  async createInvitation(
    userId: string,
    householdId: string,
    input: z.output<typeof createInvitationSchema>,
  ): Promise<InvitationDto & { link: string }> {
    await this.access.requireOwner(userId, householdId);
    const { limit, tier } = await this.entitlements.householdMemberLimit(householdId);
    if (tier !== 'FAMILY') throw Errors.familyPlanRequired();

    const code = randomInviteCode();
    const expiresAt = new Date(Date.now() + this.env.INVITE_TTL_HOURS * 3_600_000);
    const invite = await this.prisma.$transaction(async (tx) => {
      await this.lockHousehold(tx, householdId);
      const { members, pending } = await this.seatsUsed(tx, householdId);
      if (members + pending >= limit) throw Errors.householdFull();
      if (input.email) {
        const already = await tx.householdMember.findFirst({ where: { householdId, user: { email: input.email } } });
        if (already) throw Errors.alreadyMember();
        // Replace an older pending invite for the same address instead of reserving two seats.
        await tx.householdInvitation.updateMany({
          where: { ...pendingInviteWhere(householdId), email: input.email },
          data: { revokedAt: new Date() },
        });
      }
      return tx.householdInvitation.create({
        data: {
          householdId,
          createdById: userId,
          codeHash: sha256Hex(code),
          email: input.email ?? null,
          role: input.role,
          expiresAt,
          lastSentAt: input.email ? new Date() : null,
        },
      });
    });
    if (input.email) await this.sendInviteEmail(userId, householdId, input.email, code);
    await this.audit(userId, householdId, 'INVITATION_CREATED', { invitationId: invite.id, role: input.role, byEmail: !!input.email });
    return {
      id: invite.id,
      code: this.pretty(code),
      email: invite.email,
      role: invite.role,
      expiresAt: expiresAt.toISOString(),
      link: this.inviteLink(this.pretty(code)),
    };
  }

  async listInvitations(userId: string, householdId: string): Promise<PendingInvitationDto[]> {
    await this.access.requireOwner(userId, householdId);
    const rows = await this.prisma.householdInvitation.findMany({
      where: pendingInviteWhere(householdId),
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({ id: r.id, email: r.email, role: r.role, expiresAt: r.expiresAt.toISOString(), createdAt: r.createdAt.toISOString() }));
  }

  async revokeInvitation(userId: string, householdId: string, invitationId: string): Promise<void> {
    await this.access.requireOwner(userId, householdId);
    const r = await this.prisma.householdInvitation.updateMany({
      where: { id: invitationId, householdId, revokedAt: null, acceptedAt: null },
      data: { revokedAt: new Date() },
    });
    if (r.count !== 1) throw Errors.invalidInvite();
    await this.audit(userId, householdId, 'INVITATION_REVOKED', { invitationId });
  }

  /** Issues a fresh code for an e-mail invitation (only hashes are stored) and extends its expiry. */
  async resendInvitation(userId: string, householdId: string, invitationId: string): Promise<{ expiresAt: string }> {
    await this.access.requireOwner(userId, householdId);
    const invite = await this.prisma.householdInvitation.findFirst({ where: { id: invitationId, ...pendingInviteWhere(householdId) } });
    if (!invite || !invite.email) throw Errors.invalidInvite();
    const code = randomInviteCode();
    const expiresAt = new Date(Date.now() + this.env.INVITE_TTL_HOURS * 3_600_000);
    await this.prisma.householdInvitation.update({
      where: { id: invite.id },
      data: { codeHash: sha256Hex(code), expiresAt, lastSentAt: new Date() },
    });
    await this.sendInviteEmail(userId, householdId, invite.email, code);
    return { expiresAt: expiresAt.toISOString() };
  }

  private async sendInviteEmail(inviterId: string, householdId: string, email: string, code: string): Promise<void> {
    const [inviter, household, recipient] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: inviterId } }),
      this.prisma.household.findUniqueOrThrow({ where: { id: householdId } }),
      this.prisma.user.findUnique({ where: { email } }),
    ]);
    const el = (recipient?.locale ?? inviter.locale) === 'el';
    const link = this.inviteLink(this.pretty(code));
    const pretty = this.pretty(code);
    await this.mail.sendTemplate(email, el ? `${inviter.displayName}: πρόσκληση στο FreshHome` : `${inviter.displayName} invited you to FreshHome`, {
      lang: el ? 'el' : 'en',
      preheader: el ? `Πρόσκληση στο νοικοκυριό «${household.name}».` : `Invitation to the household "${household.name}".`,
      greeting: el ? 'Γεια σου,' : 'Hi,',
      paragraphs: [
        el ? `Ο/Η ${inviter.displayName} σε προσκαλεί στο νοικοκυριό «${household.name}» στο FreshHome.` : `${inviter.displayName} invited you to the household "${household.name}" on FreshHome.`,
        el ? `Ή χρησιμοποίησε τον κωδικό ${pretty} στην εφαρμογή.` : `Or use the code ${pretty} in the app.`,
        el ? 'Δεν χρειάζεται δική σου συνδρομή.' : "You don't need your own subscription.",
      ],
      action: { label: el ? 'Αποδοχή πρόσκλησης' : 'Accept invitation', url: link },
      note: el ? `Η πρόσκληση ισχύει ${this.env.INVITE_TTL_HOURS} ώρες.` : `The invitation is valid for ${this.env.INVITE_TTL_HOURS} hours.`,
      reason: el ? 'Λάβατε αυτό το μήνυμα επειδή ένα μέλος του FreshHome σάς προσκάλεσε στο νοικοκυριό του. Αν δεν σας αφορά, αγνοήστε το.' : 'You received this because a FreshHome member invited you to their household. If it is not for you, ignore it.',
    });
  }

  async join(userId: string, code: string): Promise<HouseholdDto> {
    const invite = await this.prisma.householdInvitation.findUnique({
      where: { codeHash: sha256Hex(code) },
      include: { household: true },
    });
    if (invite?.acceptedById === userId) throw Errors.alreadyMember();
    if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt.getTime() < Date.now() || invite.household.deletedAt) {
      throw Errors.invalidInvite();
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (invite.email && invite.email !== user.email) throw Errors.inviteEmailMismatch();
    const already = await this.prisma.householdMember.findUnique({
      where: { householdId_userId: { householdId: invite.householdId, userId } },
    });
    if (already) throw Errors.alreadyMember();
    const { limit } = await this.entitlements.householdMemberLimit(invite.householdId);

    await this.prisma.$transaction(async (tx) => {
      await this.lockHousehold(tx, invite.householdId);
      // Atomic single-use claim: concurrent joins with one code cannot both succeed.
      const claimed = await tx.householdInvitation.updateMany({
        where: { id: invite.id, revokedAt: null, acceptedAt: null, useCount: { lt: invite.maxUses } },
        data: { useCount: { increment: 1 }, acceptedAt: new Date(), acceptedById: userId },
      });
      if (claimed.count !== 1) throw Errors.invalidInvite();
      // The invite reserved a seat; re-check members only (handles plan downgrades since the invite was sent).
      const members = await tx.householdMember.count({ where: { householdId: invite.householdId } });
      if (members >= limit) throw Errors.householdFull();
      await tx.householdMember.create({ data: { householdId: invite.householdId, userId, role: invite.role === 'OWNER' ? 'MEMBER' : invite.role } });
      await tx.notificationPreference.create({ data: { userId, householdId: invite.householdId } });
      await tx.householdActivity.create({ data: { householdId: invite.householdId, actorId: userId, type: 'MEMBER_JOINED' } });
    });
    const dto = await this.get(userId, invite.householdId);
    this.realtime.emitToHousehold(invite.householdId, 'household.member_joined', { householdId: invite.householdId, userId, displayName: user.displayName });
    return dto;
  }

  // ---------------------------------------------------------------- membership

  async updateMemberRole(ownerId: string, householdId: string, memberUserId: string, role: 'MEMBER' | 'READ_ONLY'): Promise<HouseholdDto> {
    await this.access.requireOwner(ownerId, householdId);
    const target = await this.prisma.householdMember.findUnique({ where: { householdId_userId: { householdId, userId: memberUserId } } });
    if (!target) throw Errors.householdNotFound();
    if (target.role === 'OWNER') throw Errors.notOwner();
    await this.prisma.householdMember.update({ where: { id: target.id }, data: { role } });
    await this.audit(ownerId, householdId, 'MEMBER_ROLE_CHANGED', { memberUserId, role });
    this.realtime.emitToHousehold(householdId, 'household.updated', { householdId });
    return this.get(ownerId, householdId);
  }

  async leave(userId: string, householdId: string): Promise<void> {
    const me = await this.access.requireMember(userId, householdId);
    const memberCount = await this.prisma.householdMember.count({ where: { householdId } });
    if (me.role === 'OWNER' && memberCount > 1) throw Errors.ownerMustTransfer();
    if (memberCount === 1) {
      await this.prisma.household.delete({ where: { id: householdId } });
      return;
    }
    await this.prisma.$transaction([
      this.prisma.householdMember.delete({ where: { id: me.id } }),
      this.prisma.notificationPreference.deleteMany({ where: { userId, householdId } }),
      this.prisma.householdActivity.create({ data: { householdId, actorId: userId, type: 'MEMBER_LEFT' } }),
    ]);
    await this.realtime.evict(householdId, userId);
    this.realtime.emitToHousehold(householdId, 'household.member_left', { householdId, userId });
  }

  async removeMember(ownerId: string, householdId: string, memberUserId: string): Promise<void> {
    await this.access.requireOwner(ownerId, householdId);
    if (ownerId === memberUserId) return this.leave(ownerId, householdId);
    const target = await this.prisma.householdMember.findUnique({ where: { householdId_userId: { householdId, userId: memberUserId } } });
    if (!target) throw Errors.householdNotFound();
    await this.prisma.$transaction([
      this.prisma.householdMember.delete({ where: { id: target.id } }),
      this.prisma.notificationPreference.deleteMany({ where: { userId: memberUserId, householdId } }),
      this.prisma.householdActivity.create({
        data: { householdId, actorId: ownerId, type: 'MEMBER_REMOVED', entityType: 'User', entityId: memberUserId },
      }),
    ]);
    await this.audit(ownerId, householdId, 'MEMBER_REMOVED', { memberUserId });
    await this.realtime.evict(householdId, memberUserId);
    this.realtime.emitToHousehold(householdId, 'household.member_left', { householdId, userId: memberUserId });
  }

  async transferOwnership(ownerId: string, householdId: string, newOwnerId: string): Promise<HouseholdDto> {
    const me = await this.access.requireOwner(ownerId, householdId);
    const target = await this.prisma.householdMember.findUnique({ where: { householdId_userId: { householdId, userId: newOwnerId } } });
    if (!target) throw Errors.householdNotFound();
    await this.prisma.$transaction([
      this.prisma.householdMember.update({ where: { id: target.id }, data: { role: 'OWNER' } }),
      this.prisma.householdMember.update({ where: { id: me.id }, data: { role: 'MEMBER' } }),
    ]);
    await this.audit(ownerId, householdId, 'OWNERSHIP_TRANSFERRED', { newOwnerId });
    this.realtime.emitToHousehold(householdId, 'household.updated', { householdId });
    return this.get(ownerId, householdId);
  }

  private async audit(actorId: string, householdId: string, action: string, details: Record<string, unknown>): Promise<void> {
    await this.prisma.auditLog.create({ data: { actorId, targetHouseholdId: householdId, action, details: details as Prisma.InputJsonValue } });
  }
}
