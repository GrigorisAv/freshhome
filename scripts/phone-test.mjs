#!/usr/bin/env node
/**
 * Runs the complete app (database + API + installable PWA) for testing on real phones,
 * free, inside a GitHub Codespace — or on this computer for a quick local look.
 *
 *   npm run phone-test
 *
 * - Builds everything if needed, and again after git pull brings a new version.
 * - Generates test-only secrets once (kept in .phone-test/, ignored by Git).
 * - E-mails are not sent: sign-up needs no activation; password-reset links are printed here.
 * - Payments are off (no Stripe keys): use the super admin's Family household and
 *   invite your testers with an invitation code (members need no plan).
 * - Data persists in apps/api/.pglite while the codespace exists.
 */
import { execSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const api = path.join(root, 'apps/api');
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit' });

// ---- 1. Public address (Codespaces gives an https URL per forwarded port)
const cs = process.env.CODESPACE_NAME;
const domain = process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN ?? 'app.github.dev';
const publicUrl = cs ? `https://${cs}-3000.${domain}` : 'http://localhost:3000';

// Packages missing: install them in the codespace; on a computer, say where this is meant to run.
if (!existsSync(path.join(root, 'node_modules/typescript/package.json'))) {
  if (cs || process.argv.includes('--install')) {
    console.log('Installing the packages (a few minutes)...');
    run('npm ci');
  } else {
    console.error(`
This is your computer, not the Codespace, so nothing was started.
To test on your phones: open your Codespace on GitHub and run this in ITS terminal:

  npm run phone-test

(Only to run it on this computer: npm run phone-test -- --install. Phones cannot open that one.)
`);
    process.exit(1);
  }
}

// ---- 2. Test-only secrets, generated once and kept out of Git
const secretsDir = path.join(root, '.phone-test');
const secretsFile = path.join(secretsDir, 'secrets.json');
mkdirSync(secretsDir, { recursive: true });
let secrets = existsSync(secretsFile) ? JSON.parse(readFileSync(secretsFile, 'utf8')) : null;
if (!secrets) {
  const webpush = await import('web-push');
  const keys = (webpush.default ?? webpush).generateVAPIDKeys();
  secrets = {
    JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
    TOTP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    WEB_PUSH_PUBLIC_KEY: keys.publicKey,
    WEB_PUSH_PRIVATE_KEY: keys.privateKey,
  };
  writeFileSync(secretsFile, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  console.log('Generated test-only secrets in .phone-test/secrets.json (not committed).');
}

// ---- 3. Build if needed, and again whenever the code changed (e.g. after git pull).
// Never underneath a running app: that covers --admin and a second start.
const listening = (port) => new Promise((r) => net.connect(port, '127.0.0.1').on('connect', function () { this.end(); r(true); }).on('error', () => r(false)));
const gitHead = () => {
  try {
    return execSync('git rev-parse HEAD', { cwd: root }).toString().trim();
  } catch {
    return 'unknown';
  }
};
const stampFile = path.join(secretsDir, 'built.json');
const stamp = existsSync(stampFile) ? JSON.parse(readFileSync(stampFile, 'utf8')) : {};
const version = { head: gitHead(), lock: createHash('sha256').update(readFileSync(path.join(root, 'package-lock.json'))).digest('hex') };
const inUse = (await listening(3000)) || (await listening(5432));
if (!inUse && (stamp.head !== version.head || process.argv.includes('--rebuild'))) {
  console.log('Preparing this version of the app (a few minutes)...');
  if (stamp.lock && stamp.lock !== version.lock) run('npm ci');
  run('npm run build -w @freshhome/shared');
  run('npm run build -w @freshhome/api');
  run('npm run build:web -w mobile');
  writeFileSync(stampFile, JSON.stringify(version));
}
if (!existsSync(path.join(root, 'packages/shared/dist/index.js'))) run('npm run build -w @freshhome/shared');
if (!existsSync(path.join(api, 'dist/src/main.js'))) run('npm run build -w @freshhome/api');
if (!existsSync(path.join(root, 'apps/mobile/dist/index.html'))) run('npm run build:web -w mobile');

// ---- 4. Start the database, then the API (which serves the PWA)
const env = {
  ...process.env,
  NODE_ENV: 'development',
  APP_ENV: 'development',
  DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/postgres?sslmode=disable',
  DATABASE_POOL_MAX: '5',
  APP_PUBLIC_URL: publicUrl,
  // https in Codespaces → the session cookie must be Secure.
  COOKIE_SECURE: cs ? 'true' : 'false',
  MAIL_DRIVER: 'log',
  // No e-mail provider here: people can use the app right after signing up.
  TEST_SKIP_EMAIL_VERIFICATION: 'true',
  WEB_DIST_DIR: path.join(root, 'apps/mobile/dist'),
  OFF_USER_AGENT: 'FreshHome/0.1 phone-test (github.com)',
  REMINDER_TICK_SECONDS: '300',
  ...secrets,
};
for (const k of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']) delete env[k];

const waitFor = (port) =>
  new Promise((resolve) => {
    const tryOnce = () => net.connect(port, '127.0.0.1').on('connect', function () { this.end(); resolve(); }).on('error', () => setTimeout(tryOnce, 500));
    tryOnce();
  });

// Admin mode (second terminal, while the app runs): npm run phone-test -- --admin=you@example.com
const adminArg = process.argv.find((a) => a.startsWith('--admin='));
if (adminArg) {
  const running = await new Promise((r) => net.connect(5432, '127.0.0.1').on('connect', function () { this.end(); r(true); }).on('error', () => r(false)));
  if (!running) {
    console.error('Start the app first (npm run phone-test in another terminal), then run this again.');
    process.exit(1);
  }
  runAdmin('node dist/src/cli/provision-admin.js', api);
  process.exit(0);
}
function runAdmin(cmd, cwd) {
  execSync(cmd, { cwd, stdio: 'inherit', env: { ...env, SUPERADMIN_EMAIL: adminArg?.slice('--admin='.length) } });
}

// Reopening the codespace runs this again: never start a second copy on the same database.
const alreadyUp = await new Promise((r) => net.connect(3000, '127.0.0.1').on('connect', function () { this.end(); r(true); }).on('error', () => r(false)));
if (alreadyUp) {
  console.log(`FreshHome is already running. Open on your phones:  ${publicUrl}`);
  process.exit(0);
}

const db = spawn(process.execPath, ['scripts/pglite-dev.mjs'], { cwd: api, env, stdio: ['ignore', 'inherit', 'inherit'] });
await waitFor(5432);
const server = spawn(process.execPath, ['dist/src/main.js'], { cwd: api, env, stdio: ['ignore', 'pipe', 'inherit'] });
server.stdout.on('data', (b) => {
  const s = b.toString();
  process.stdout.write(s);
  // Make e-mail links easy to spot (password reset, admin set-up).
  for (const m of s.matchAll(/(https?:\/\/\S+(?:verify-email|reset-password|join)\S*)/g)) console.log(`\n  📧  LINK: ${m[1]}\n`);
});
await waitFor(3000);

// ---- 5. Make the port reachable from phones without a GitHub login
if (cs) {
  try {
    execSync(`gh codespace ports visibility 3000:public -c ${cs}`, { stdio: 'ignore' });
  } catch {
    console.log('Could not make port 3000 public automatically: in the PORTS tab, right-click 3000 → Port Visibility → Public.');
  }
}

console.log(`
──────────────────────────────────────────────────────────────
 FreshHome is running for phone testing
 Open on your phones:  ${publicUrl}
 First time? See docs/PHONE_TESTING.md (admin account, inviting testers).
 No e-mails here: accounts are active right after sign-up.
 Stop: Ctrl+C (wait for "stopped" so the database closes cleanly).
──────────────────────────────────────────────────────────────
`);

let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  server.kill('SIGTERM');
  // Give the database time to shut down cleanly (an abrupt kill can corrupt it).
  setTimeout(() => db.kill('SIGINT'), 1500);
  db.on('exit', () => {
    console.log('stopped');
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 10_000);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
