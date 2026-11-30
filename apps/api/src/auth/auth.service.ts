import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { AuthResponse, LoginResponse, UserDto } from '@freshhome/shared';
import type { z } from 'zod';
import type { loginSchema, registerSchema } from '@freshhome/shared';
import { LEGAL_VERSIONS } from '@freshhome/shared';
import { ENV, type Env } from '../config/env.js';
import { Errors } from '../common/errors.js';
import { randomToken, sha256Hex } from '../common/crypto.js';
import { MailService } from '../mail/mail.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AppSettingsService } from '../settings/app-settings.service.js';
import type { User } from '../generated/prisma/client.js';
import { AppleVerifierService } from './apple-verifier.service.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';
import { decryptSecret, encryptSecret, generateTotpSecret, otpauthUri, verifyTotp } from './totp.js';

/** AuthResponse plus the session type, which the controller needs for the cookie and then strips. */
export type SessionResult = AuthResponse & { rememberMe: boolean };

const RESET_TTL_MS = 60 * 60 * 1000;
const VERIFY_TTL_MS = 48 * 60 * 60 * 1000;

export function toUserDto(u: User): UserDto {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    locale: u.locale,
    timezone: u.timezone,
    emailVerified: !!u.emailVerifiedAt,
    platformRole: u.platformRole,
    mfaEnabled: !!u.totpEnabledAt,
    termsAcceptedVersion: u.termsVersion ?? null,
    createdAt: u.createdAt.toISOString(),
  };
}

@Injectable()
export class AuthService implements OnApplicationBootstrap {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly mail: MailService,
    private readonly apple: AppleVerifierService,
    private readonly settings: AppSettingsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Test mode only: accounts made before the switch was turned on are not left waiting for an e-mail. */
  async onApplicationBootstrap(): Promise<void> {
    if (!this.env.TEST_SKIP_EMAIL_VERIFICATION) return;
    const r = await this.prisma.user.updateMany({ where: { emailVerifiedAt: null, deletedAt: null }, data: { emailVerifiedAt: new Date() } });
    new Logger('Auth').warn(`TEST MODE: e-mail verification is skipped (${r.count} waiting account(s) activated)`);
  }

  private link(path: string, token: string): string {
    return `${this.env.APP_PUBLIC_URL.replace(/\/$/, '')}/${path}?token=${encodeURIComponent(token)}`;
  }

  private async session(user: User, opts: { userAgent?: string | undefined; rememberMe?: boolean; mfaVerified?: boolean }): Promise<SessionResult> {
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const t = await this.tokens.issue(user.id, opts);
    return {
      user: toUserDto(user),
      accessToken: t.accessToken,
      refreshToken: t.refreshToken,
      expiresIn: t.expiresIn,
      mfa: !!opts.mfaVerified,
      rememberMe: t.rememberMe,
    };
  }

  async register(input: z.output<typeof registerSchema>, userAgent?: string): Promise<SessionResult> {
    const existing = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw Errors.emailTaken();
    if (!(await this.settings.config()).registrationOpen) {
      // Closed registration still admits people with a pending e-mail invitation to a household.
      const invited = await this.prisma.householdInvitation.findFirst({
        where: { email: input.email, revokedAt: null, acceptedAt: null, expiresAt: { gt: new Date() } },
      });
      if (!invited) throw Errors.registrationClosed();
    }
    // Public registration can never create administrators: platformRole defaults to USER and is not accepted from input.
    const user = await this.prisma.user.create({
      data: {
        email: input.email,
        passwordHash: await this.passwords.hash(input.password),
        displayName: input.displayName,
        locale: input.locale,
        // Consent record: which versions were accepted, and when.
        termsVersion: LEGAL_VERSIONS.terms,
        privacyVersion: LEGAL_VERSIONS.privacy,
        termsAcceptedAt: new Date(),
        ...(this.env.TEST_SKIP_EMAIL_VERIFICATION ? { emailVerifiedAt: new Date() } : {}),
      },
    });
    await this.sendVerification(user);
    return this.session(user, { userAgent, rememberMe: true });
  }

  async login(input: z.output<typeof loginSchema>, userAgent?: string): Promise<SessionResult | Extract<LoginResponse, { mfaRequired: true }>> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const ok = await this.passwords.verify(user && !user.deletedAt ? user.passwordHash : null, input.password);
    if (!user || !ok) throw Errors.invalidCredentials();
    if (user.status === 'SUSPENDED') throw Errors.accountSuspended();
    if (user.totpEnabledAt) {
      return { mfaRequired: true, mfaToken: await this.tokens.signMfaChallenge(user.id, input.rememberMe) };
    }
    return this.session(user, { userAgent, rememberMe: input.rememberMe });
  }

  async completeMfaLogin(mfaToken: string, code: string, userAgent?: string): Promise<SessionResult> {
    const challenge = await this.tokens.verifyMfaChallenge(mfaToken);
    if (!challenge) throw Errors.invalidMfaCode();
    const user = await this.prisma.user.findUnique({ where: { id: challenge.userId } });
    if (!user || user.deletedAt) throw Errors.invalidMfaCode();
    if (user.status === 'SUSPENDED') throw Errors.accountSuspended();
    await this.consumeTotp(user, code);
    return this.session(user, { userAgent, rememberMe: challenge.rememberMe, mfaVerified: true });
  }

  async refresh(refreshToken: string, userAgent?: string): Promise<SessionResult> {
    const { userId, tokens } = await this.tokens.rotate(refreshToken, userAgent);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const claims = await this.tokens.verifyAccess(tokens.accessToken);
    return {
      user: toUserDto(user),
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn: tokens.expiresIn,
      mfa: !!claims?.mfa,
      rememberMe: tokens.rememberMe,
    };
  }

  logout(refreshToken: string): Promise<void> {
    return this.tokens.revoke(refreshToken);
  }

  // ---------------------------------------------------------------- e-mail verification

  async sendVerification(user: User): Promise<void> {
    if (user.emailVerifiedAt) return;
    const token = randomToken();
    await this.prisma.emailVerificationToken.create({
      data: { userId: user.id, tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + VERIFY_TTL_MS) },
    });
    const el = user.locale === 'el';
    await this.mail.sendTemplate(user.email, el ? 'FreshHome — Επιβεβαίωση email' : 'FreshHome — Confirm your email', {
      lang: el ? 'el' : 'en',
      preheader: el ? 'Επιβεβαίωσε το email σου για να ξεκινήσεις.' : 'Confirm your email to get started.',
      greeting: el ? `Γεια σου ${user.displayName},` : `Hi ${user.displayName},`,
      paragraphs: [el ? 'Επιβεβαίωσε το email σου για να ολοκληρωθεί ο λογαριασμός σου στο FreshHome.' : 'Confirm your email to finish setting up your FreshHome account.'],
      action: { label: el ? 'Επιβεβαίωση email' : 'Confirm email', url: this.link('verify-email', token) },
      note: el ? 'Ο σύνδεσμος ισχύει 48 ώρες.' : 'The link is valid for 48 hours.',
      reason: el ? 'Λάβατε αυτό το μήνυμα επειδή δημιουργήθηκε λογαριασμός FreshHome με αυτό το email.' : 'You received this because a FreshHome account was created with this email.',
    });
  }

  async resendVerification(userId: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await this.sendVerification(user);
  }

  async verifyEmail(token: string): Promise<void> {
    const record = await this.prisma.emailVerificationToken.findUnique({ where: { tokenHash: sha256Hex(token) } });
    if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) throw Errors.invalidVerificationToken();
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.emailVerificationToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
      if (claimed.count !== 1) throw Errors.invalidVerificationToken();
      await tx.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() } });
    });
  }

  // ---------------------------------------------------------------- password reset

  async forgotPassword(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt || !user.passwordHash || user.status === 'SUSPENDED') return;
    const token = randomToken();
    await this.prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) },
    });
    const el = user.locale === 'el';
    const link = this.link('reset-password', token);
    await this.mail.sendTemplate(user.email, el ? 'FreshHome — Επαναφορά κωδικού' : 'FreshHome — Reset your password', {
      lang: el ? 'el' : 'en',
      preheader: el ? 'Όρισε νέο κωδικό για το FreshHome.' : 'Set a new FreshHome password.',
      greeting: el ? `Γεια σου ${user.displayName},` : `Hi ${user.displayName},`,
      paragraphs: [el ? 'Πάτησε το κουμπί για να ορίσεις νέο κωδικό.' : 'Use the button to set a new password.'],
      action: { label: el ? 'Ορισμός νέου κωδικού' : 'Set a new password', url: link },
      note: el ? 'Ισχύει για 1 ώρα. Αν δεν το ζήτησες εσύ, αγνόησε αυτό το μήνυμα· ο κωδικός σου δεν αλλάζει.' : "Valid for 1 hour. If you didn't request this, ignore this message; your password stays the same.",
      reason: el ? 'Λάβατε αυτό το μήνυμα επειδή ζητήθηκε επαναφορά κωδικού για αυτό το email.' : 'You received this because a password reset was requested for this email.',
    });
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const record = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256Hex(token) } });
    if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) throw Errors.invalidResetToken();
    const passwordHash = await this.passwords.hash(password);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
      if (claimed.count !== 1) throw Errors.invalidResetToken();
      const user = await tx.user.findUniqueOrThrow({ where: { id: record.userId } });
      // Receiving the reset e-mail proves ownership of the address.
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash, emailVerifiedAt: user.emailVerifiedAt ?? new Date() },
      });
      await tx.refreshToken.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    });
  }

  // ---------------------------------------------------------------- two-factor (TOTP)

  async beginTotpSetup(userId: string): Promise<{ secret: string; otpauthUri: string }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.totpEnabledAt) throw Errors.mfaMandatory(); // already enabled; disable first (non-admins only)
    const secret = generateTotpSecret();
    await this.prisma.user.update({ where: { id: userId }, data: { totpSecretEnc: encryptSecret(secret, this.env.totpKey), totpLastStep: null } });
    return { secret, otpauthUri: otpauthUri(secret, user.email) };
  }

  async enableTotp(userId: string, code: string, userAgent?: string): Promise<SessionResult> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.totpSecretEnc) throw Errors.mfaNotEnrolled();
    await this.consumeTotp(user, code);
    const updated = await this.prisma.user.update({ where: { id: userId }, data: { totpEnabledAt: new Date() } });
    // Other sessions were not MFA-verified: sign them out.
    await this.tokens.revokeAllForUser(userId);
    return this.session(updated, { userAgent, rememberMe: true, mfaVerified: true });
  }

  async disableTotp(userId: string, code: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.platformRole !== 'USER') throw Errors.mfaMandatory();
    if (!user.totpEnabledAt) throw Errors.mfaNotEnrolled();
    await this.consumeTotp(user, code);
    await this.prisma.user.update({ where: { id: userId }, data: { totpEnabledAt: null, totpSecretEnc: null, totpLastStep: null } });
  }

  /** Verifies a code and atomically advances the replay counter. */
  private async consumeTotp(user: User, code: string): Promise<void> {
    if (!user.totpSecretEnc) throw Errors.mfaNotEnrolled();
    const step = verifyTotp(decryptSecret(user.totpSecretEnc, this.env.totpKey), code);
    if (step === null) throw Errors.invalidMfaCode();
    const claimed = await this.prisma.user.updateMany({
      where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
      data: { totpLastStep: step },
    });
    if (claimed.count !== 1) throw Errors.invalidMfaCode(); // replayed code
  }

  // ---------------------------------------------------------------- Apple

  async signInWithApple(identityToken: string, displayName: string | undefined, userAgent?: string): Promise<SessionResult> {
    const identity = await this.apple.verify(identityToken);
    let user = await this.prisma.user.findUnique({ where: { appleSubject: identity.subject } });
    if (!user && identity.email && identity.emailVerified) {
      const byEmail = await this.prisma.user.findUnique({ where: { email: identity.email } });
      if (byEmail && !byEmail.deletedAt) {
        user = await this.prisma.user.update({ where: { id: byEmail.id }, data: { appleSubject: identity.subject } });
      }
    }
    if (!user) {
      if (!identity.email) throw Errors.appleTokenInvalid();
      user = await this.prisma.user.create({
        data: {
          email: identity.email,
          appleSubject: identity.subject,
          emailVerifiedAt: identity.emailVerified ? new Date() : null,
          displayName: displayName?.trim().slice(0, 60) || identity.email.split('@')[0]!.slice(0, 60),
        },
      });
    }
    if (user.deletedAt) throw Errors.invalidCredentials();
    if (user.status === 'SUSPENDED') throw Errors.accountSuspended();
    return this.session(user, { userAgent });
  }

  get capabilities(): { appleSignIn: boolean; passwordResetEmail: boolean } {
    return { appleSignIn: this.apple.isConfigured, passwordResetEmail: this.mail.isDeliveryConfigured };
  }
}
