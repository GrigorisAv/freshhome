import { Body, Controller, Delete, Get, Headers, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  type AuthResponse,
  forgotPasswordSchema,
  type LoginResponse,
  loginSchema,
  mfaVerifySchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  totpCodeSchema,
  verifyEmailSchema,
} from '@freshhome/shared';
import { z } from 'zod';
import { ENV, type Env } from '../config/env.js';
import { Errors } from '../common/errors.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { clearRefreshCookie, hasCsrfHeader, readCookie, REFRESH_COOKIE, setRefreshCookie, wantsBodyTransport } from './auth.cookies.js';
import { type AuthUser, CurrentUser, Public } from './auth.decorators.js';
import { AuthService, type SessionResult } from './auth.service.js';
import { TokenService } from './token.service.js';

const appleSchema = z.object({
  identityToken: z.string().min(20).max(4096),
  displayName: z.string().max(60).optional(),
});

/** Stricter per-IP limit on credential endpoints. */
const AUTH_LIMIT = { default: { limit: Number(process.env['AUTH_THROTTLE_LIMIT'] ?? 10), ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Browsers get the refresh token as an httpOnly cookie and never see it in JSON. */
  private deliver(req: Request, res: Response, session: SessionResult): AuthResponse {
    const { rememberMe, ...auth } = session;
    if (wantsBodyTransport(req)) return auth;
    setRefreshCookie(res, { refreshToken: auth.refreshToken!, accessToken: auth.accessToken, expiresIn: auth.expiresIn, rememberMe }, this.env);
    const { refreshToken: _omit, ...rest } = auth;
    return rest;
  }

  private presentedRefreshToken(req: Request, bodyToken: string | undefined): string {
    if (bodyToken) return bodyToken;
    const cookie = readCookie(req, REFRESH_COOKIE);
    if (!cookie) throw Errors.invalidRefreshToken();
    if (!hasCsrfHeader(req)) throw Errors.csrf();
    return cookie;
  }

  @Public()
  @Get('capabilities')
  capabilities() {
    return this.auth.capabilities;
  }

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post('register')
  async register(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodPipe(registerSchema)) body: z.output<typeof registerSchema>,
    @Headers('user-agent') ua?: string,
  ): Promise<AuthResponse> {
    return this.deliver(req, res, await this.auth.register(body, ua));
  }

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post('login')
  @HttpCode(200)
  async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodPipe(loginSchema)) body: z.output<typeof loginSchema>,
    @Headers('user-agent') ua?: string,
  ): Promise<LoginResponse> {
    const r = await this.auth.login(body, ua);
    if ('mfaRequired' in r) return r;
    return this.deliver(req, res, r);
  }

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post('mfa/verify')
  @HttpCode(200)
  async mfaVerify(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodPipe(mfaVerifySchema)) body: z.output<typeof mfaVerifySchema>,
    @Headers('user-agent') ua?: string,
  ) {
    return this.deliver(req, res, await this.auth.completeMfaLogin(body.mfaToken, body.code, ua));
  }

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post('apple')
  @HttpCode(200)
  async apple(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodPipe(appleSchema)) body: z.output<typeof appleSchema>,
    @Headers('user-agent') ua?: string,
  ) {
    return this.deliver(req, res, await this.auth.signInWithApple(body.identityToken, body.displayName, ua));
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodPipe(refreshSchema)) body: z.output<typeof refreshSchema>,
    @Headers('user-agent') ua?: string,
  ) {
    const usingCookie = !body.refreshToken;
    try {
      const session = await this.auth.refresh(this.presentedRefreshToken(req, body.refreshToken), ua);
      if (usingCookie) {
        // The rotated session keeps its type (remember me or browser-session only).
        const { rememberMe, refreshToken, ...rest } = session;
        setRefreshCookie(res, { refreshToken: refreshToken!, accessToken: rest.accessToken, expiresIn: rest.expiresIn, rememberMe }, this.env);
        return rest;
      }
      const { rememberMe: _rm, ...auth } = session;
      return auth;
    } catch (e) {
      if (usingCookie) clearRefreshCookie(res, this.env);
      throw e;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodPipe(refreshSchema)) body: z.output<typeof refreshSchema>,
  ): Promise<void> {
    clearRefreshCookie(res, this.env);
    const token = body.refreshToken ?? readCookie(req, REFRESH_COOKIE);
    if (token) await this.auth.logout(token);
  }

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post('forgot-password')
  @HttpCode(202)
  async forgot(@Body(new ZodPipe(forgotPasswordSchema)) body: z.output<typeof forgotPasswordSchema>) {
    await this.auth.forgotPassword(body.email);
    return { accepted: true };
  }

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post('reset-password')
  @HttpCode(204)
  async reset(@Body(new ZodPipe(resetPasswordSchema)) body: z.output<typeof resetPasswordSchema>): Promise<void> {
    await this.auth.resetPassword(body.token, body.password);
  }

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post('verify-email')
  @HttpCode(204)
  async verifyEmail(@Body(new ZodPipe(verifyEmailSchema)) body: z.output<typeof verifyEmailSchema>): Promise<void> {
    await this.auth.verifyEmail(body.token);
  }

  @Throttle(AUTH_LIMIT)
  @Post('resend-verification')
  @HttpCode(202)
  async resendVerification(@CurrentUser() user: AuthUser) {
    await this.auth.resendVerification(user.userId);
    return { accepted: true };
  }

  // ------------------------------------------------------------ 2FA management (signed in)

  @Post('2fa/setup')
  @HttpCode(200)
  setup2fa(@CurrentUser() user: AuthUser) {
    return this.auth.beginTotpSetup(user.userId);
  }

  @Throttle(AUTH_LIMIT)
  @Post('2fa/enable')
  @HttpCode(200)
  async enable2fa(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(totpCodeSchema)) body: z.output<typeof totpCodeSchema>,
    @Headers('user-agent') ua?: string,
  ) {
    return this.deliver(req, res, await this.auth.enableTotp(user.userId, body.code, ua));
  }

  @Throttle(AUTH_LIMIT)
  @Post('2fa/disable')
  @HttpCode(204)
  async disable2fa(@CurrentUser() user: AuthUser, @Body(new ZodPipe(totpCodeSchema)) body: z.output<typeof totpCodeSchema>) {
    await this.auth.disableTotp(user.userId, body.code);
  }

  // ------------------------------------------------------------ sessions

  @Get('sessions')
  sessions(@CurrentUser() user: AuthUser) {
    return this.tokens.listSessions(user.userId);
  }

  @Delete('sessions/:familyId')
  @HttpCode(204)
  async revokeSession(@CurrentUser() user: AuthUser, @Param('familyId') familyId: string) {
    await this.tokens.revokeFamilyForUser(user.userId, familyId);
  }

  @Delete('sessions')
  @HttpCode(204)
  async revokeAll(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    await this.tokens.revokeAllForUser(user.userId);
    clearRefreshCookie(res, this.env);
  }
}
