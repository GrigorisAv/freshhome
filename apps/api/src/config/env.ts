import { createHash } from 'node:crypto';
import { z } from 'zod';
import { MAIL_API_PROVIDERS, type MailApiProvider } from '../mail/http-providers.js';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** development | staging | production — shown in admin, used to guard live payments. */
  APP_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(60),
  /** Session length when "remember me" is off. */
  SHORT_SESSION_HOURS: z.coerce.number().int().positive().default(24),
  CORS_ORIGINS: z.string().default(''),
  /** Public base URL of the PWA, e.g. https://app.freshhome.gr — used in e-mails and Stripe redirects. */
  APP_PUBLIC_URL: z.string().url().default('http://localhost:8081'),
  /** Secure cookies require HTTPS; defaults on in production. */
  COOKIE_SECURE: bool.optional(),
  /**
   * log: development only (prints to the console). smtp: any provider (Brevo, Postmark, Amazon SES, Mailgun, Resend…).
   * api: the provider's HTTPS API (Brevo, Resend, Postmark) — needed on Railway Trial/Hobby, which block outbound SMTP.
   */
  MAIL_DRIVER: z.enum(['log', 'disabled', 'smtp', 'api']).default('log'),
  /** Checked in loadEnv (not here) so a typo turns e-mail off instead of taking the whole app down. */
  MAIL_API_PROVIDER: z.string().optional(),
  /** Secret. Brevo: API key (xkeysib-…); Resend: re_…; Postmark: server token. */
  MAIL_API_KEY: z.string().optional(),
  MAIL_FROM: z.string().default('FreshHome <no-reply@example.com>'),
  /** Optional address replies should go to (e.g. your support inbox). */
  MAIL_REPLY_TO: z.string().email().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  /** true for port 465 (implicit TLS); with 587 the connection is upgraded with STARTTLS (required). */
  SMTP_SECURE: bool.optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  APPLE_BUNDLE_ID: z.string().optional(),
  INVITE_TTL_HOURS: z.coerce.number().int().positive().default(72),
  THROTTLE_LIMIT: z.coerce.number().int().positive().default(120),
  AUTH_THROTTLE_LIMIT: z.coerce.number().int().positive().default(10),
  /** 32 bytes, base64. Encrypts TOTP secrets at rest. Required in production. */
  TOTP_ENCRYPTION_KEY: z.string().optional(),
  /** Directory of the built PWA (expo export). Served by the API in production. */
  WEB_DIST_DIR: z.string().optional(),

  /**
   * Subscriptions on/off. Off (the default): FreshHome is a private app, everyone gets every
   * feature for free, payment endpoints answer 404 and the PWA hides all plan and payment screens.
   * The Stripe code stays in place so billing can be switched back on later.
   */
  BILLING_ENABLED: bool.default(false),
  /** Household size when billing is off (owner included). */
  FREE_MEMBER_LIMIT: z.coerce.number().int().min(1).max(50).default(10),

  // Billing (Stripe). Test keys only until live mode is explicitly approved.
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  /** Must be set to "true" in addition to an sk_live_ key — a deliberate second switch. */
  STRIPE_LIVE_MODE_APPROVED: bool.default(false),
  PAYMENT_GRACE_DAYS: z.coerce.number().int().min(0).max(30).default(3),

  // Super administrator provisioning (see `npm run admin:provision`).
  SUPERADMIN_EMAIL: z.string().email().optional(),
  /** Admin endpoints require TOTP; can only be relaxed outside production for local development. */
  ADMIN_REQUIRE_MFA: bool.default(true),

  /** Phone testing without an e-mail provider: accounts count as verified. Development only (see loadEnv). */
  TEST_SKIP_EMAIL_VERIFICATION: bool.default(false),

  // Reminders (expiry digest, trial reminders). Runs inside the API; safe with several instances (DB-deduplicated).
  REMINDERS_ENABLED: bool.optional(),
  REMINDER_TICK_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  // Web Push (VAPID). Generate once with `npx web-push generate-vapid-keys`; push is off until both are set.
  WEB_PUSH_PUBLIC_KEY: z.string().optional(),
  WEB_PUSH_PRIVATE_KEY: z.string().optional(),
  /** Contact for push services, e.g. mailto:support@your-domain. */
  WEB_PUSH_SUBJECT: z.string().default('mailto:no-reply@example.com'),

  // Open Food Facts (barcode lookups). Their API asks for an identifying User-Agent with a contact.
  OFF_BASE_URL: z.string().url().default('https://world.openfoodfacts.org'),
  OFF_USER_AGENT: z.string().default('FreshHome/0.1 (set OFF_USER_AGENT with a contact address)'),
});

export type Env = Omit<z.infer<typeof envSchema>, 'MAIL_API_PROVIDER'> & {
  MAIL_API_PROVIDER?: MailApiProvider;
  cookieSecure: boolean;
  totpKey: Buffer;
  stripeMode: 'disabled' | 'test' | 'live';
  remindersEnabled: boolean;
  /** Set when MAIL_DRIVER=api is misconfigured: e-mail is then off (the app keeps running) and this says why. */
  mailConfigError?: string;
};

/** Values pasted into a hosting dashboard often carry spaces, quotes or a trailing newline. */
const clean = (v: string | undefined) => v?.trim().replace(/^(["'])(.*)\1$/, '$2').trim() || undefined;

/**
 * MAIL_DRIVER=api problems, in plain words. Returned instead of thrown: a broken e-mail
 * setting must not take the whole app offline (sign-in, lists and the admin panel keep
 * working); e-mail is switched off and the log, preflight and mail:test say what to fix.
 */
function mailApiProblem(provider: string | undefined, key: string | undefined): string | null {
  const missing: string[] = [];
  if (!provider) missing.push(`MAIL_API_PROVIDER is missing or empty (use one of: ${MAIL_API_PROVIDERS.join(', ')})`);
  else if (!(MAIL_API_PROVIDERS as readonly string[]).includes(provider)) missing.push(`MAIL_API_PROVIDER is "${provider}"; use one of: ${MAIL_API_PROVIDERS.join(', ')}`);
  if (!key) missing.push('MAIL_API_KEY is missing or empty (paste the provider API key as its value)');
  else if (provider === 'brevo' && !key.startsWith('xkeysib-')) missing.push('MAIL_API_KEY does not look like a Brevo API key (it should start with "xkeysib-"; an SMTP key starts with "xsmtpsib-" and does not work here)');
  return missing.length ? `E-mail is OFF: ${missing.join('; ')}.` : null;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const e = parsed.data;
  const prod = e.NODE_ENV === 'production';
  if (prod && e.MAIL_DRIVER === 'log') e.MAIL_DRIVER = 'disabled'; // never log tokens in production
  if (e.MAIL_DRIVER === 'smtp') {
    if (!e.SMTP_HOST || !e.SMTP_USER || !e.SMTP_PASS) throw new Error('MAIL_DRIVER=smtp needs SMTP_HOST, SMTP_USER and SMTP_PASS');
  }
  const mailProvider = clean(e.MAIL_API_PROVIDER)?.toLowerCase();
  const mailKey = clean(e.MAIL_API_KEY);
  let mailConfigError: string | undefined;
  if (e.MAIL_DRIVER === 'api') {
    mailConfigError = mailApiProblem(mailProvider, mailKey) ?? undefined;
    if (mailConfigError) e.MAIL_DRIVER = 'disabled';
  }
  if (prod && (e.MAIL_DRIVER === 'smtp' || e.MAIL_DRIVER === 'api') && /@example\.(com|org|net)/i.test(e.MAIL_FROM)) {
    throw new Error('Set MAIL_FROM to an address on your own (verified) domain');
  }
  // APP_ENV and live keys are checked too, in case a server is deployed without NODE_ENV=production.
  if (e.TEST_SKIP_EMAIL_VERIFICATION && (prod || e.APP_ENV !== 'development' || /^[sr]k_live_/.test(e.STRIPE_SECRET_KEY ?? ''))) {
    throw new Error('TEST_SKIP_EMAIL_VERIFICATION is for testing only: it cannot be used in staging, production or with live payments');
  }
  if (prod && !e.ADMIN_REQUIRE_MFA) throw new Error('ADMIN_REQUIRE_MFA cannot be disabled in production');

  let totpKey: Buffer;
  if (e.TOTP_ENCRYPTION_KEY) {
    totpKey = Buffer.from(e.TOTP_ENCRYPTION_KEY, 'base64');
    if (totpKey.length !== 32) throw new Error('TOTP_ENCRYPTION_KEY must be 32 bytes, base64-encoded');
  } else if (prod) {
    throw new Error('TOTP_ENCRYPTION_KEY is required in production');
  } else {
    totpKey = createHash('sha256').update(`totp:${e.JWT_ACCESS_SECRET}`).digest(); // dev/test only
  }

  let stripeMode: Env['stripeMode'] = 'disabled';
  if (e.STRIPE_SECRET_KEY?.startsWith('sk_test_') || e.STRIPE_SECRET_KEY?.startsWith('rk_test_')) stripeMode = 'test';
  if (e.STRIPE_SECRET_KEY?.startsWith('sk_live_') || e.STRIPE_SECRET_KEY?.startsWith('rk_live_')) {
    if (!e.STRIPE_LIVE_MODE_APPROVED) throw new Error('A live Stripe key is configured but STRIPE_LIVE_MODE_APPROVED is not "true".');
    stripeMode = 'live';
  }

  if (!!e.WEB_PUSH_PUBLIC_KEY !== !!e.WEB_PUSH_PRIVATE_KEY) throw new Error('Set both WEB_PUSH_PUBLIC_KEY and WEB_PUSH_PRIVATE_KEY, or neither');
  // Off in tests (they drive the scheduler explicitly); on elsewhere unless disabled.
  const remindersEnabled = e.REMINDERS_ENABLED ?? e.NODE_ENV !== 'test';

  return {
    ...e,
    MAIL_API_PROVIDER: mailProvider as MailApiProvider | undefined,
    MAIL_API_KEY: mailKey,
    cookieSecure: e.COOKIE_SECURE ?? prod,
    totpKey,
    stripeMode,
    remindersEnabled,
    ...(mailConfigError ? { mailConfigError } : {}),
  };
}

export const ENV = Symbol('ENV');
