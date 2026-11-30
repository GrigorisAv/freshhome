import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { AuthService } from '../src/auth/auth.service.js';
import { loadEnv } from '../src/config/env.js';
import { MailService, type OutgoingMail } from '../src/mail/mail.service.js';
import { renderEmail } from '../src/mail/template.js';
import { client, registerUser, startTestApp, type TestContext } from './helpers.js';

let ctx: TestContext;
let api: ReturnType<typeof client>;
let mail: MailService;
let sent: Array<OutgoingMail & { from: string; replyTo?: string }>;
let failing: boolean;

before(async () => {
  ctx = await startTestApp({ MAIL_FROM: 'FreshHome <no-reply@freshhome.test>', MAIL_REPLY_TO: 'support@freshhome.test' });
  api = client(ctx.baseUrl);
  mail = ctx.app.get(MailService);
  // Stands in for the SMTP provider.
  mail.transport = async (m) => {
    if (failing) throw new Error('421 service not available');
    sent.push(m);
  };
});
after(() => ctx.close());
beforeEach(() => {
  sent = [];
  failing = false;
});

describe('transactional e-mail', () => {
  it('verification e-mail: branded HTML + text, the link in both, sender and reply-to set', async () => {
    await registerUser(api, 'Ελένη');
    const m = sent.at(-1)!;
    assert.equal(m.subject, 'FreshHome — Επιβεβαίωση email');
    assert.equal(m.from, 'FreshHome <no-reply@freshhome.test>');
    assert.equal(m.replyTo, 'support@freshhome.test');
    const link = /https?:\/\/\S*verify-email\?token=[\w-]+|freshhome:\/\/\S*verify-email\?token=[\w-]+/.exec(m.text)?.[0];
    assert.ok(link, m.text);
    assert.ok(m.html!.includes(`href="${link}"`), 'button links to the same URL');
    assert.ok(m.html!.includes('<html lang="el">'));
    assert.match(m.text, /Γεια σου Ελένη,/);
    assert.match(m.text, /48 ώρες/);
  });

  it('names from users are escaped in HTML (no markup injection)', async () => {
    await registerUser(api, '<b>Μαρία</b> <img src=x onerror=alert(1)>');
    const html = sent.at(-1)!.html!;
    assert.ok(!html.includes('<b>Μαρία'));
    assert.ok(!html.includes('<img src=x'));
    assert.ok(html.includes('&lt;b&gt;Μαρία&lt;/b&gt;'));
  });

  it('a delivery failure is retried once and never breaks the request', async () => {
    const u = await registerUser(api);
    failing = true;
    let calls = 0;
    const real = mail.transport!;
    mail.transport = async (m) => {
      calls += 1;
      return real(m);
    };
    const r = await api('POST', '/auth/forgot-password', { body: { email: u.email } });
    assert.equal(r.status, 202, 'the user still gets the usual answer and can ask again');
    assert.equal(calls, 2, 'one retry');
    mail.transport = real;
  });

  it('template escapes attribute values and keeps a plain-text fallback', () => {
    const { html, text } = renderEmail({ lang: 'en', preheader: 'p', greeting: 'Hi', paragraphs: ['a & b'], action: { label: 'Go', url: 'https://x.test/?a="1"&b=2' }, reason: 'r' });
    assert.ok(html.includes('href="https://x.test/?a=&quot;1&quot;&amp;b=2"'));
    assert.ok(html.includes('a &amp; b'));
    assert.match(text, /Go: https:\/\/x\.test\/\?a="1"&b=2/);
  });
});

describe('test-only: skipping e-mail verification', () => {
  it('is off by default: new accounts wait, also across a restart', async () => {
    const u = await registerUser(api);
    await ctx.app.get(AuthService).onApplicationBootstrap();
    assert.equal((await ctx.prisma.user.findUniqueOrThrow({ where: { id: u.userId } })).emailVerifiedAt, null);
    assert.equal(sent.length, 1);
  });

  it('when on: new and waiting accounts are active, nothing is sent, no admin rights', async () => {
    const t = await startTestApp({ TEST_SKIP_EMAIL_VERIFICATION: 'true' });
    try {
      const u = await registerUser(client(t.baseUrl));
      const row = () => t.prisma.user.findUniqueOrThrow({ where: { id: u.userId } });
      assert.ok((await row()).emailVerifiedAt);
      assert.equal((await row()).platformRole, 'USER');
      assert.equal(t.outbox.length, 0);
      await t.prisma.user.update({ where: { id: u.userId }, data: { emailVerifiedAt: null } });
      await t.app.get(AuthService).onApplicationBootstrap();
      assert.ok((await row()).emailVerifiedAt, 'activated at start');
    } finally {
      delete process.env['TEST_SKIP_EMAIL_VERIFICATION'];
      await t.close();
    }
  });

  it('is refused in production, in staging and with a live payment key', () => {
    const base = { DATABASE_URL: 'postgresql://x', JWT_ACCESS_SECRET: 'x'.repeat(40), TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'), TEST_SKIP_EMAIL_VERIFICATION: 'true' };
    assert.doesNotThrow(() => loadEnv(base));
    for (const extra of [{ NODE_ENV: 'production' }, { APP_ENV: 'staging' }, { APP_ENV: 'production' }, { STRIPE_SECRET_KEY: ['sk', 'live', 'unit'].join('_'), STRIPE_LIVE_MODE_APPROVED: 'true' }]) {
      assert.throws(() => loadEnv({ ...base, ...extra }), /testing only/, JSON.stringify(Object.keys(extra)));
    }
  });
});

describe('mail configuration', () => {
  const base = { DATABASE_URL: 'postgresql://x', JWT_ACCESS_SECRET: 'x'.repeat(40) };
  it('SMTP needs host, user and password', () => {
    assert.throws(() => loadEnv({ ...base, MAIL_DRIVER: 'smtp', SMTP_HOST: 'smtp.provider.test' }), /SMTP_HOST, SMTP_USER and SMTP_PASS/);
    assert.doesNotThrow(() => loadEnv({ ...base, MAIL_DRIVER: 'smtp', SMTP_HOST: 'smtp.provider.test', SMTP_USER: 'u', SMTP_PASS: 'p' }));
  });
  it('production refuses a placeholder sender address', () => {
    const prod = { ...base, NODE_ENV: 'production', TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'), APP_PUBLIC_URL: 'https://app.freshhome.test', MAIL_DRIVER: 'smtp', SMTP_HOST: 'h', SMTP_USER: 'u', SMTP_PASS: 'p' };
    assert.throws(() => loadEnv(prod), /MAIL_FROM/);
  });
});
