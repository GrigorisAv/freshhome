import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'isPublic';
/** Marks a route as not requiring an access token. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ADMIN_ONLY = 'adminOnly';
/** Platform administrators only (ADMIN or SUPER_ADMIN), with a TOTP-verified session. */
export const AdminOnly = () => SetMetadata(ADMIN_ONLY, true);

export interface AuthUser {
  userId: string;
  /** Session passed TOTP verification. */
  mfa: boolean;
  platformRole: 'USER' | 'ADMIN' | 'SUPER_ADMIN';
  emailVerified: boolean;
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<{ user?: AuthUser }>();
  if (!req.user) throw new Error('CurrentUser used on a public route');
  return req.user;
});
