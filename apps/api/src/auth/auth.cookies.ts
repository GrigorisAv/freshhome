import type { Request, Response } from 'express';
import type { Env } from '../config/env.js';
import type { IssuedTokens } from './token.service.js';

export const REFRESH_COOKIE = 'fh_rt';
const COOKIE_PATH = '/api/v1/auth';

/**
 * Browsers (the PWA) keep the refresh token only in an httpOnly, SameSite=Strict
 * cookie scoped to /api/v1/auth — unreadable by JavaScript, never sent cross-site.
 * Native/test clients that opt in with `X-Token-Transport: body` get it in the JSON body instead.
 */
export function wantsBodyTransport(req: Request): boolean {
  return String(req.headers['x-token-transport'] ?? '').toLowerCase() === 'body';
}

export function setRefreshCookie(res: Response, tokens: IssuedTokens, env: Env): void {
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'strict',
    path: COOKIE_PATH,
    // Session cookie when "remember me" is off.
    ...(tokens.rememberMe ? { maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86_400_000 } : {}),
  });
}

export function clearRefreshCookie(res: Response, env: Env): void {
  res.clearCookie(REFRESH_COOKIE, { httpOnly: true, secure: env.cookieSecure, sameSite: 'strict', path: COOKIE_PATH });
}

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return undefined;
}

/**
 * CSRF defence for cookie-authenticated endpoints (refresh/logout): besides
 * SameSite=Strict, require a custom header, which cross-site forms cannot send
 * and cross-origin scripts cannot send without a CORS preflight we do not allow.
 */
export function hasCsrfHeader(req: Request): boolean {
  return req.headers['x-requested-with'] === 'freshhome';
}
