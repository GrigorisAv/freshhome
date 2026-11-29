import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ENV, type Env } from '../config/env.js';
import { Errors } from '../common/errors.js';
import { randomToken, sha256Hex } from '../common/crypto.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  rememberMe: boolean;
}

export interface SessionOptions {
  userAgent?: string | undefined;
  familyId?: string;
  rememberMe?: boolean;
  mfaVerified?: boolean;
}

export interface AccessClaims {
  userId: string;
  mfa: boolean;
}

/**
 * Access tokens: short-lived HS256 JWTs (stateless), carrying whether the session passed MFA.
 * Refresh tokens: opaque random strings, stored hashed, rotated on every use.
 * Presenting an already-rotated token revokes the entire family (RFC 6819 §5.2.2.3).
 * Web clients receive the refresh token only as an httpOnly cookie (see auth.cookies.ts).
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private refreshTtlMs(rememberMe: boolean): number {
    return rememberMe ? this.env.REFRESH_TOKEN_TTL_DAYS * 86_400_000 : this.env.SHORT_SESSION_HOURS * 3_600_000;
  }

  async issue(userId: string, opts: SessionOptions = {}): Promise<IssuedTokens> {
    const rememberMe = opts.rememberMe ?? true;
    const mfaVerified = opts.mfaVerified ?? false;
    const refreshToken = randomToken();
    await this.prisma.refreshToken.create({
      data: {
        userId,
        familyId: opts.familyId ?? randomUUID(),
        tokenHash: sha256Hex(refreshToken),
        expiresAt: new Date(Date.now() + this.refreshTtlMs(rememberMe)),
        userAgent: opts.userAgent?.slice(0, 255) ?? null,
        rememberMe,
        mfaVerified,
      },
    });
    return {
      accessToken: await this.signAccess(userId, mfaVerified),
      refreshToken,
      expiresIn: this.env.ACCESS_TOKEN_TTL_SECONDS,
      rememberMe,
    };
  }

  signAccess(userId: string, mfa: boolean): Promise<string> {
    return this.jwt.signAsync(
      { sub: userId, typ: 'access', mfa },
      { secret: this.env.JWT_ACCESS_SECRET, expiresIn: this.env.ACCESS_TOKEN_TTL_SECONDS, algorithm: 'HS256' },
    );
  }

  /** Short-lived token proving the password step succeeded, exchanged for a session after TOTP. */
  signMfaChallenge(userId: string, rememberMe: boolean): Promise<string> {
    return this.jwt.signAsync(
      { sub: userId, typ: 'mfa', rm: rememberMe },
      { secret: this.env.JWT_ACCESS_SECRET, expiresIn: 300, algorithm: 'HS256' },
    );
  }

  async verifyMfaChallenge(token: string): Promise<{ userId: string; rememberMe: boolean } | null> {
    try {
      const p = await this.jwt.verifyAsync<{ sub: string; typ: string; rm: boolean }>(token, {
        secret: this.env.JWT_ACCESS_SECRET,
        algorithms: ['HS256'],
      });
      return p.typ === 'mfa' ? { userId: p.sub, rememberMe: !!p.rm } : null;
    } catch {
      return null;
    }
  }

  async verifyAccess(token: string): Promise<AccessClaims | null> {
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; typ: string; mfa?: boolean }>(token, {
        secret: this.env.JWT_ACCESS_SECRET,
        algorithms: ['HS256'],
      });
      if (payload.typ !== 'access' || typeof payload.sub !== 'string') return null;
      return { userId: payload.sub, mfa: payload.mfa === true };
    } catch {
      return null;
    }
  }

  async rotate(presented: string, userAgent?: string): Promise<{ userId: string; tokens: IssuedTokens }> {
    const tokenHash = sha256Hex(presented);
    const existing = await this.prisma.refreshToken.findUnique({ where: { tokenHash }, include: { user: true } });
    if (!existing) throw Errors.invalidRefreshToken();

    if (existing.rotatedAt || existing.revokedAt) {
      await this.revokeFamily(existing.familyId);
      throw Errors.invalidRefreshToken();
    }
    if (existing.expiresAt.getTime() <= Date.now() || existing.user.deletedAt) throw Errors.invalidRefreshToken();
    if (existing.user.status === 'SUSPENDED') {
      await this.revokeFamily(existing.familyId);
      throw Errors.accountSuspended();
    }

    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: existing.id, rotatedAt: null, revokedAt: null },
      data: { rotatedAt: new Date() },
    });
    if (claimed.count !== 1) {
      await this.revokeFamily(existing.familyId);
      throw Errors.invalidRefreshToken();
    }
    const tokens = await this.issue(existing.userId, {
      userAgent,
      familyId: existing.familyId,
      rememberMe: existing.rememberMe,
      mfaVerified: existing.mfaVerified,
    });
    return { userId: existing.userId, tokens };
  }

  async revoke(presented: string): Promise<void> {
    const existing = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256Hex(presented) } });
    if (existing) await this.revokeFamily(existing.familyId);
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async listSessions(userId: string) {
    return this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, rotatedAt: null, expiresAt: { gt: new Date() } },
      select: { familyId: true, createdAt: true, userAgent: true, rememberMe: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeFamilyForUser(userId: string, familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { userId, familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }
}
