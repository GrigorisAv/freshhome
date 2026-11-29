import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const FORBIDDEN_KEYS = /pass|secret|token|card|iban|cvc|otp|totp/i;

/** Append-only audit trail. Strips anything that looks like a credential before writing. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: {
    actorId: string | null;
    action: string;
    targetUserId?: string | null;
    targetHouseholdId?: string | null;
    details?: Record<string, unknown>;
    ip?: string | null;
  }): Promise<void> {
    const details = entry.details
      ? Object.fromEntries(Object.entries(entry.details).filter(([k]) => !FORBIDDEN_KEYS.test(k)))
      : undefined;
    await this.prisma.auditLog.create({
      data: {
        actorId: entry.actorId,
        action: entry.action,
        targetUserId: entry.targetUserId ?? null,
        targetHouseholdId: entry.targetHouseholdId ?? null,
        details: details as Prisma.InputJsonValue | undefined,
        ip: entry.ip ?? null,
      },
    });
  }
}
