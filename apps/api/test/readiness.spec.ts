import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadEnv } from '../src/config/env.js';
import { dbChecks, envChecks, summarize } from '../src/cli/readiness.js';

const ready = {
  NODE_ENV: 'production',
  APP_ENV: 'staging',
  DATABASE_URL: 'postgresql://x',
  JWT_ACCESS_SECRET: 'q7Gm2v9Lk4Xr8Tz1Wb6Nc3Hs5Jd0Fp9Ya2Ue7Ri4Ox1Kt6Mz',
  TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  APP_PUBLIC_URL: 'https://staging.freshhome.test',
  STRIPE_SECRET_KEY: 'sk_test_unit',
  STRIPE_WEBHOOK_SECRET: 'whsec_unit',
  MAIL_DRIVER: 'smtp',
  MAIL_FROM: 'FreshHome <no-reply@freshhome.test>',
  MAIL_REPLY_TO: 'support@freshhome.test',
  SMTP_HOST: 'smtp.provider.test',
  SMTP_USER: 'u',
  SMTP_PASS: 'p',
  WEB_PUSH_PUBLIC_KEY: 'pub',
  WEB_PUSH_PRIVATE_KEY: 'priv',
  OFF_USER_AGENT: 'FreshHome/1.0 (support@freshhome.test)',
};
const run = (vars: Record<string, string | undefined>, target: 'staging' | 'production' = 'staging') => {
  const prev = process.env['TOTP_ENCRYPTION_KEY'];
  process.env['TOTP_ENCRYPTION_KEY'] = vars['TOTP_ENCRYPTION_KEY'];
  try {
    return envChecks(loadEnv(vars as NodeJS.ProcessEnv), target);
  } finally {
    process.env['TOTP_ENCRYPTION_KEY'] = prev;
  }
};

describe('launch readiness check', () => {
  it('a complete staging configuration passes with no blocking items', () => {
    const c = run(ready);
    assert.deepEqual(c.filter((x) => x.level === 'fail'), []);
    assert.ok(c.some((x) => x.message === 'Stripe in TEST mode'));
  });

  it('flags what would break a launch, without printing secret values', () => {
    const c = run({ ...ready, APP_PUBLIC_URL: 'http://localhost:3000', MAIL_DRIVER: 'log', STRIPE_WEBHOOK_SECRET: undefined, JWT_ACCESS_SECRET: 'change-me-change-me-change-me-change-me' });
    const fails = c.filter((x) => x.level === 'fail').map((x) => x.area);
    assert.ok(fails.includes('Web address'));
    assert.ok(fails.includes('E-mail'));
    assert.ok(fails.includes('Payments'));
    assert.ok(fails.includes('Security'));
    const text = summarize(c).text;
    assert.ok(!text.includes('whsec_') && !text.includes('change-me-change') && !text.includes('sk_test_unit'), 'no secrets in the report');
    assert.match(text, /NOT READY/);
  });

  it('test-mode Stripe is a warning for production, never silently live', () => {
    const c = run({ ...ready, APP_ENV: 'production' }, 'production');
    assert.equal(c.find((x) => x.area === 'Payments' && /TEST mode/.test(x.message))?.level, 'warn');
  });

  it('database checks: migrations, super admin 2FA, business details, Stripe prices', () => {
    const facts = { pendingMigrations: ['20261203090000_legal_acceptance'], superAdmins: [{ mfa: false }], legal: { operatorName: 'X' }, unlinkedPrices: ['FAMILY/YEAR'] };
    const c = dbChecks(facts, 'production', true);
    assert.deepEqual(c.map((x) => [x.area, x.level]), [
      ['Database', 'fail'],
      ['Admin', 'warn'],
      ['Legal', 'fail'],
      ['Payments', 'fail'],
    ]);
    const good = dbChecks({ pendingMigrations: [], superAdmins: [{ mfa: true }], legal: { operatorName: 'a', address: 'b', vatNumber: 'c', email: 'd', hostingRegion: 'e', emailProvider: 'f', backupRetention: 'g' }, unlinkedPrices: [] }, 'production', true);
    assert.ok(good.every((x) => x.level === 'ok'));
  });
});
