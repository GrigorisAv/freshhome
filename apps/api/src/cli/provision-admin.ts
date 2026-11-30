/**
 * Super Administrator provisioning — the ONLY way to create a super admin.
 * Runs on the server shell (Railway: `railway ssh`, then `npm run admin:provision` inside the container),
 * never over HTTP. No password is set or stored here: it prints a one-time
 * password-setup link (valid 24 h). After setting a password the admin must
 * enrol TOTP before any admin endpoint works.
 *
 *   SUPERADMIN_EMAIL=you@example.com [SUPERADMIN_NAME="Your Name"] npm run admin:provision -w @freshhome/api
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { randomToken, sha256Hex } from '../common/crypto.js';
import { loadEnv } from '../config/env.js';
import { PrismaClient } from '../generated/prisma/client.js';

try {
  process.loadEnvFile('.env');
} catch {
  /* platform env */
}

const env = loadEnv();
if (!env.SUPERADMIN_EMAIL) {
  console.error('SUPERADMIN_EMAIL is not set.');
  process.exit(1);
}
const email = env.SUPERADMIN_EMAIL.trim().toLowerCase();
const name = (process.env['SUPERADMIN_NAME'] ?? 'Administrator').slice(0, 60);
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL, max: 1 }) });

try {
  const existing = await prisma.user.findUnique({ where: { email } });
  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: { platformRole: 'SUPER_ADMIN', isProtected: true, status: 'ACTIVE', deletedAt: null },
      })
    : await prisma.user.create({
        data: { email, displayName: name, platformRole: 'SUPER_ADMIN', isProtected: true, passwordHash: null },
      });

  let setupLink: string | null = null;
  if (!user.passwordHash) {
    const token = randomToken();
    await prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + 24 * 3_600_000) },
    });
    setupLink = `${env.APP_PUBLIC_URL.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(token)}&activate=1`;
  }
  await prisma.auditLog.create({
    data: { actorId: null, action: existing ? 'SUPERADMIN_PROMOTED_BY_CLI' : 'SUPERADMIN_CREATED_BY_CLI', targetUserId: user.id },
  });

  console.log(`\nSuper administrator: ${email} (${existing ? 'existing account promoted' : 'new account'})`);
  console.log('Protected: yes · Complimentary access: permanent (Family) · Payment details: never required');
  if (setupLink) {
    console.log('\nOne-time password setup link (expires in 24 hours, shown only now):');
    console.log(setupLink);
  } else {
    console.log('\nThe account already has a password. Use "Forgot password" if needed.');
  }
  console.log('\nNext: sign in, open Account → Security, and enable two-factor authentication. Admin pages stay locked until you do.\n');
} finally {
  await prisma.$disconnect();
}
