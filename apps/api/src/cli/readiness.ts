import { LEGAL_REQUIRED_FIELDS } from '@freshhome/shared';
import type { Env } from '../config/env.js';

/**
 * Launch readiness checks. Pure functions over the parsed environment and a few
 * database facts, so they can be unit-tested. They never return secret values —
 * only whether something is set, and why it matters.
 */
export type Level = 'ok' | 'warn' | 'fail';
export interface Check {
  level: Level;
  area: string;
  message: string;
}
export type Target = 'staging' | 'production';

const DEFAULT_OFF_UA = 'FreshHome/0.1 (set OFF_USER_AGENT with a contact address)';
const PLACEHOLDER = /change[-_ ]?me|placeholder|example|secret123|not[-_ ]a[-_ ]real/i;

export function envChecks(env: Env, target: Target): Check[] {
  const out: Check[] = [];
  const add = (level: Level, area: string, message: string) => out.push({ level, area, message });
  const strict: Level = target === 'production' ? 'fail' : 'warn';

  add(env.NODE_ENV === 'production' ? 'ok' : 'fail', 'Runtime', env.NODE_ENV === 'production' ? 'NODE_ENV=production' : `NODE_ENV is "${env.NODE_ENV}"; deployments must run with NODE_ENV=production`);
  add(env.APP_ENV === target ? 'ok' : 'warn', 'Runtime', env.APP_ENV === target ? `APP_ENV=${target}` : `APP_ENV is "${env.APP_ENV}", expected "${target}" (shown in admin, guards live payments)`);

  let url: URL | null = null;
  try {
    url = new URL(env.APP_PUBLIC_URL);
  } catch {
    url = null;
  }
  const local = !url || /^(localhost|127\.|\[::1\])/.test(url.hostname);
  add(url?.protocol === 'https:' && !local ? 'ok' : 'fail', 'Web address', url?.protocol === 'https:' && !local ? `APP_PUBLIC_URL is ${url.origin}` : 'APP_PUBLIC_URL must be the public https:// address (links in e-mails, Stripe returns, cookies)');
  add(env.cookieSecure ? 'ok' : 'fail', 'Security', env.cookieSecure ? 'Session cookie is Secure' : 'COOKIE_SECURE is off; sessions would be sent over plain HTTP');
  add(PLACEHOLDER.test(env.JWT_ACCESS_SECRET) ? 'fail' : 'ok', 'Security', PLACEHOLDER.test(env.JWT_ACCESS_SECRET) ? 'JWT_ACCESS_SECRET looks like a placeholder; generate a random 64-byte value' : 'JWT_ACCESS_SECRET set');
  add(process.env['TOTP_ENCRYPTION_KEY'] ? 'ok' : 'fail', 'Security', process.env['TOTP_ENCRYPTION_KEY'] ? 'TOTP_ENCRYPTION_KEY set' : 'TOTP_ENCRYPTION_KEY missing (admin 2FA secrets)');
  add(env.ADMIN_REQUIRE_MFA ? 'ok' : 'fail', 'Security', env.ADMIN_REQUIRE_MFA ? 'Admin 2FA required' : 'ADMIN_REQUIRE_MFA is off');

  // Payments: test mode is expected until the owner explicitly approves live payments.
  if (env.stripeMode === 'disabled') add(strict, 'Payments', 'Stripe is not configured (STRIPE_SECRET_KEY); nobody can subscribe');
  else if (env.stripeMode === 'test') add(target === 'staging' ? 'ok' : 'warn', 'Payments', target === 'staging' ? 'Stripe in TEST mode' : 'Stripe in TEST mode: no real charges (switch to live only with the owner’s explicit approval)');
  else add('warn', 'Payments', 'Stripe in LIVE mode (STRIPE_LIVE_MODE_APPROVED=true): real charges are enabled');
  if (env.stripeMode !== 'disabled') add(env.STRIPE_WEBHOOK_SECRET ? 'ok' : 'fail', 'Payments', env.STRIPE_WEBHOOK_SECRET ? 'Stripe webhook secret set' : 'STRIPE_WEBHOOK_SECRET missing: subscriptions would never activate');

  // E-mail: without a provider, production sends nothing (no verification, reset or invitation e-mails).
  if (env.MAIL_DRIVER === 'smtp' || env.MAIL_DRIVER === 'api') {
    add('ok', 'E-mail', env.MAIL_DRIVER === 'smtp' ? `SMTP via ${env.SMTP_HOST}:${env.SMTP_PORT}` : `HTTPS API via ${env.MAIL_API_PROVIDER}`);
    const placeholder = /@example\.(com|org|net)/i.test(env.MAIL_FROM);
    add(placeholder ? 'fail' : 'ok', 'E-mail', placeholder ? 'MAIL_FROM is a placeholder address' : 'MAIL_FROM set to your own domain');
    add(env.MAIL_REPLY_TO ? 'ok' : 'warn', 'E-mail', env.MAIL_REPLY_TO ? 'MAIL_REPLY_TO set' : 'MAIL_REPLY_TO not set: replies go to the no-reply sender');
    if (env.MAIL_DRIVER === 'smtp') add('warn', 'E-mail', 'SMTP is blocked on Railway Trial/Hobby plans; if e-mails never arrive, use MAIL_DRIVER=api');
  } else add('fail', 'E-mail', env.mailConfigError ?? 'MAIL_DRIVER is not "api" or "smtp": verification, password-reset and invitation e-mails will not be sent');

  add(env.WEB_PUSH_PUBLIC_KEY && env.WEB_PUSH_PRIVATE_KEY ? 'ok' : 'warn', 'Notifications', env.WEB_PUSH_PUBLIC_KEY ? 'Web Push keys set' : 'Web Push keys missing: reminders only appear in the in-app inbox');
  add(env.remindersEnabled ? 'ok' : 'warn', 'Notifications', env.remindersEnabled ? 'Reminder scheduler on' : 'REMINDERS_ENABLED=false: no expiry or trial reminders');
  add(env.OFF_USER_AGENT === DEFAULT_OFF_UA ? 'warn' : 'ok', 'Barcodes', env.OFF_USER_AGENT === DEFAULT_OFF_UA ? 'OFF_USER_AGENT still the default; Open Food Facts asks for an app name and contact' : 'OFF_USER_AGENT set');
  return out;
}

export interface DbFacts {
  pendingMigrations: string[];
  superAdmins: Array<{ mfa: boolean }>;
  legal: Record<string, string>;
  /** Public, active plan prices without a Stripe price id (cannot be bought). */
  unlinkedPrices: string[];
}

export function dbChecks(f: DbFacts, target: Target, stripeEnabled: boolean): Check[] {
  const out: Check[] = [];
  const add = (level: Level, area: string, message: string) => out.push({ level, area, message });
  add(f.pendingMigrations.length ? 'fail' : 'ok', 'Database', f.pendingMigrations.length ? `Migrations not applied: ${f.pendingMigrations.join(', ')}` : 'All migrations applied');
  if (!f.superAdmins.length) add('fail', 'Admin', 'No super admin yet: run npm run admin:provision in the server shell (railway ssh)');
  else add(f.superAdmins.every((a) => a.mfa) ? 'ok' : 'warn', 'Admin', f.superAdmins.every((a) => a.mfa) ? 'Super admin exists with 2FA' : 'Super admin has not enrolled 2FA yet (admin pages stay locked until they do)');
  const missing = LEGAL_REQUIRED_FIELDS.filter((k) => !f.legal[k]?.trim());
  add(missing.length ? (target === 'production' ? 'fail' : 'warn') : 'ok', 'Legal', missing.length ? `Business details missing in admin → Ρυθμίσεις → Νομικά: ${missing.join(', ')}` : 'Business details complete');
  if (stripeEnabled) add(f.unlinkedPrices.length ? 'fail' : 'ok', 'Payments', f.unlinkedPrices.length ? `Prices without a Stripe price id (admin → Πλάνα): ${f.unlinkedPrices.join(', ')}` : 'All public prices linked to Stripe');
  return out;
}

export function summarize(checks: Check[]): { fails: number; warns: number; text: string } {
  const icon = { ok: '✔', warn: '!', fail: '✖' } as const;
  const lines = checks.map((c) => `${icon[c.level]} [${c.area}] ${c.message}`);
  const fails = checks.filter((c) => c.level === 'fail').length;
  const warns = checks.filter((c) => c.level === 'warn').length;
  lines.push('', fails ? `NOT READY: ${fails} blocking, ${warns} to review.` : warns ? `Ready with ${warns} item(s) to review.` : 'Ready.');
  return { fails, warns, text: lines.join('\n') };
}
