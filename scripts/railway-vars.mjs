#!/usr/bin/env node
/**
 * Prints a ready-to-paste block of Railway variables for a NEW environment
 * (staging or production), with freshly generated secrets.
 *
 *   npm run railway:vars                      # staging
 *   npm run railway:vars -- --target=production
 *   npm run railway:vars -- --url=https://freshhome-staging.up.railway.app --email=you@your-domain
 *
 * Paste the output into Railway → service → Variables → Raw Editor.
 * Nothing is written to disk and nothing is sent anywhere. Run it once per
 * environment: staging and production must never share secrets. Keep a copy of
 * TOTP_ENCRYPTION_KEY and JWT_ACCESS_SECRET in your password manager.
 */
import { createECDH, randomBytes } from 'node:crypto';

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const target = arg('target') === 'production' ? 'production' : 'staging';
const url = arg('url') ?? '<your Railway https address, e.g. https://freshhome-staging.up.railway.app>';
const email = arg('email') ?? '<your e-mail>';

// Web Push (VAPID) keys: a P-256 key pair, base64url, the same format as `web-push generate-vapid-keys`.
const ecdh = createECDH('prime256v1');
ecdh.generateKeys();
const vapidPublic = ecdh.getPublicKey().toString('base64url');
const vapidPrivate = ecdh.getPrivateKey().toString('base64url');

const lines = [
  `# FreshHome — ${target} (generated ${new Date().toISOString().slice(0, 10)}). Never commit these values.`,
  'NODE_ENV=production',
  `APP_ENV=${target}`,
  'DATABASE_URL=${{Postgres.DATABASE_URL}}',
  `APP_PUBLIC_URL=${url}`,
  `JWT_ACCESS_SECRET=${randomBytes(48).toString('base64url')}`,
  `TOTP_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`,
  `SUPERADMIN_EMAIL=${email}`,
  `WEB_PUSH_PUBLIC_KEY=${vapidPublic}`,
  `WEB_PUSH_PRIVATE_KEY=${vapidPrivate}`,
  `WEB_PUSH_SUBJECT=mailto:${email}`,
  `OFF_USER_AGENT=FreshHome/0.1 (${email})`,
  'STRIPE_LIVE_MODE_APPROVED=false',
  '# E-mail (docs/RAILWAY_STAGING.md → Connecting e-mail). Remove the # once you have the Brevo key:',
  '# MAIL_DRIVER=api',
  '# MAIL_API_PROVIDER=brevo',
  '# MAIL_API_KEY=<Brevo API key, xkeysib-...>',
  `# MAIL_FROM=FreshHome <${email}>`,
  `# MAIL_REPLY_TO=${email}`,
  '# Add later (Stripe TEST keys): STRIPE_SECRET_KEY=sk_test_..., STRIPE_WEBHOOK_SECRET=whsec_...',
];
console.log(lines.join('\n'));
