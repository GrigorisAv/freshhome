import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ENV, type Env } from '../config/env.js';
import { Errors } from '../common/errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AppSettingsService } from '../settings/app-settings.service.js';
import { ADMIN_ONLY, type AuthUser, IS_PUBLIC } from './auth.decorators.js';
import { TokenService } from './token.service.js';

/**
 * Global guard. Verifies the access token, then re-reads the account so that
 * suspension, deletion and role changes take effect immediately (one PK lookup).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
    private readonly settings: AppSettingsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true; // WebSocket auth happens in the gateway handshake
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<{ headers: Record<string, string | undefined>; user?: AuthUser }>();
    const header = req.headers['authorization'];
    if (!header?.startsWith('Bearer ')) throw Errors.unauthorized();
    const claims = await this.tokens.verifyAccess(header.slice(7));
    if (!claims) throw Errors.unauthorized();

    const user = await this.prisma.user.findUnique({
      where: { id: claims.userId },
      select: { status: true, deletedAt: true, platformRole: true, emailVerifiedAt: true },
    });
    if (!user || user.deletedAt) throw Errors.unauthorized();
    if (user.status === 'SUSPENDED') throw Errors.accountSuspended();
    if (user.platformRole === 'USER') {
      // Maintenance mode applies to customers only; administrators keep working.
      const { maintenance } = await this.settings.config();
      if (maintenance.enabled) throw Errors.maintenance(maintenance.message);
    }

    req.user = {
      userId: claims.userId,
      mfa: claims.mfa,
      platformRole: user.platformRole,
      emailVerified: !!user.emailVerifiedAt,
    };

    if (this.reflector.getAllAndOverride<boolean>(ADMIN_ONLY, targets)) {
      if (user.platformRole === 'USER') throw Errors.notFound(); // do not reveal the admin surface
      if (this.env.ADMIN_REQUIRE_MFA && !claims.mfa) throw Errors.mfaRequired();
    }
    return true;
  }
}
