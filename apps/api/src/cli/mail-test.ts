/**
 * Sends one test e-mail with the configured provider and explains what went wrong, if anything.
 * Run it where the app runs, so it uses that environment's variables and network:
 *
 *   railway ssh   (then, inside the container)   npm run mail:test -- --to=you@example.com
 *
 * Locally (repository root): npm run mail:test -w @freshhome/api -- --to=you@example.com
 *
 * Never prints the API key or SMTP password.
 */
import { loadEnv } from '../config/env.js';
import { explainApiError } from '../mail/http-providers.js';
import { MailService } from '../mail/mail.service.js';
import { renderEmail } from '../mail/template.js';

try {
  process.loadEnvFile('.env');
} catch {
  /* platform env */
}

const to = process.argv.find((a) => a.startsWith('--to='))?.slice(5).trim();
if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
  console.error('Usage: npm run mail:test -- --to=you@example.com');
  process.exit(2);
}

let env: ReturnType<typeof loadEnv>;
try {
  env = loadEnv();
} catch (e) {
  console.error(`✖ Configuration: ${(e as Error).message}`);
  process.exit(1);
}

const via = env.MAIL_DRIVER === 'api' ? `${env.MAIL_API_PROVIDER} HTTPS API` : env.MAIL_DRIVER === 'smtp' ? `SMTP ${env.SMTP_HOST}:${env.SMTP_PORT}` : null;
if (env.mailConfigError) {
  console.error(`✖ ${env.mailConfigError}`);
  console.error('  Fix the variable in Railway → service → Variables, click Deploy, wait until it is Active, then run this again in a new Console.');
  process.exit(1);
}
if (!via) {
  console.error(`✖ MAIL_DRIVER is "${env.MAIL_DRIVER}". Set MAIL_DRIVER=api (with MAIL_API_PROVIDER and MAIL_API_KEY) or MAIL_DRIVER=smtp.`);
  process.exit(1);
}

const mail = new MailService(env);
const { html, text } = renderEmail({
  lang: 'el',
  preheader: 'Δοκιμαστικό email από το FreshHome',
  greeting: 'Γεια σου,',
  paragraphs: [
    `Αυτό είναι ένα δοκιμαστικό email από το FreshHome (${env.APP_ENV}). Αν το βλέπεις στα εισερχόμενα, η αποστολή λειτουργεί.`,
    'This is a FreshHome test e-mail. If it is in your inbox (not spam), sending works.',
  ],
  action: { label: 'Άνοιγμα FreshHome', url: env.APP_PUBLIC_URL },
  reason: 'Το έστειλε ο διαχειριστής με την εντολή mail:test.',
});

console.log(`Sending a test e-mail to ${to}\n  via:      ${via}\n  from:     ${env.MAIL_FROM}\n  reply-to: ${env.MAIL_REPLY_TO ?? '(not set)'}`);
try {
  await mail.transport!({ to, subject: `FreshHome — δοκιμαστικό email (${env.APP_ENV})`, text, html, from: env.MAIL_FROM, ...(env.MAIL_REPLY_TO ? { replyTo: env.MAIL_REPLY_TO } : {}) });
  console.log('\n✔ Accepted by the provider. Check the inbox (and the spam folder) of that address.');
  console.log('  In spam? Check the domain\'s SPF, DKIM and DMARC records with the provider (or mail-tester.com).');
  process.exit(0);
} catch (e) {
  const message = (e as Error).message;
  console.error(`\n✖ Not sent: ${message}`);
  if (env.MAIL_DRIVER === 'api') console.error(`  Hint: ${explainApiError(message)}`);
  else if (/timeout|ETIMEDOUT|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH/i.test(message)) console.error('  Hint: the SMTP port looks blocked. Railway blocks SMTP on Trial and Hobby plans: use MAIL_DRIVER=api instead.');
  else if (/auth|535|534/i.test(message)) console.error('  Hint: SMTP_USER or SMTP_PASS is wrong.');
  process.exit(1);
}
