import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import Stripe from 'stripe';
import { base32Decode, currentStep, hotp } from '../src/auth/totp.js';
import { loadEnv } from '../src/config/env.js';
import { client, grantPlan, makeSuperAdmin, registerUser, startTestApp, type TestContext, uniqueEmail } from './helpers.js';

const WEBHOOK_SECRET = 'whsec_test_freshhome_secret';
let ctx: TestContext;
let api: ReturnType<typeof client>;
const stripe = new Stripe('sk_test_dummy_for_signatures');

before(async () => {
  ctx = await startTestApp({ STRIPE_SECRET_KEY: 'sk_test_dummy_for_signatures', STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET });
  api = client(ctx.baseUrl);
});
after(() => ctx.close());

const tokenFrom = (text: string) => decodeURIComponent(/token=([^\s&]+)/.exec(text)![1]!);
const cookieOf = (h: Headers) => h.getSetCookie().find((c) => c.startsWith('fh_rt=')) ?? '';

async function adminSession(): Promise<{ token: string; userId: string }> {
  const u = await registerUser(api, 'Διαχειριστής');
  await makeSuperAdmin(ctx, u.userId);
  const setup = await api('POST', '/auth/2fa/setup', { token: u.token });
  const secret = base32Decode(setup.body.secret);
  const enabled = await api('POST', '/auth/2fa/enable', { token: u.token, body: { code: hotp(secret, currentStep()) } });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  return { token: enabled.body.accessToken, userId: u.userId };
}

// ---------------------------------------------------------------------------

describe('browser sessions (httpOnly cookie)', () => {
  it('keeps the refresh token out of JSON and requires the anti-CSRF header', async () => {
    const email = uniqueEmail();
    const reg = await api('POST', '/auth/register', { browser: true, body: { email, password: 'browser-session-pass', displayName: 'Web', acceptTerms: true } });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.refreshToken, undefined);
    const cookie = cookieOf(reg.headers);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    assert.match(cookie, /Path=\/api\/v1\/auth/);
    const value = cookie.split(';')[0]!;

    const noCsrf = await api('POST', '/auth/refresh', { browser: true, headers: { cookie: value } });
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.body.code, 'CSRF_CHECK_FAILED');

    const ok = await api('POST', '/auth/refresh', { browser: true, headers: { cookie: value, 'x-requested-with': 'freshhome' } });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.accessToken);
    assert.notEqual(cookieOf(ok.headers).split(';')[0], value, 'cookie rotated');
  });

  it('"remember me" off issues a browser-session cookie (no Max-Age)', async () => {
    const u = await registerUser(api);
    const r = await api('POST', '/auth/login', { browser: true, body: { email: u.email, password: u.password, rememberMe: false } });
    assert.equal(r.status, 200);
    assert.doesNotMatch(cookieOf(r.headers), /Max-Age/i);
    const r2 = await api('POST', '/auth/login', { browser: true, body: { email: u.email, password: u.password } });
    assert.match(cookieOf(r2.headers), /Max-Age/i);
  });
});

describe('email verification', () => {
  it('verifies with a single-use link and blocks checkout until verified', async () => {
    const u = await registerUser(api);
    const me1 = await api('GET', '/me', { token: u.token });
    assert.equal(me1.body.user.emailVerified, false);
    const blocked = await api('POST', '/billing/checkout', { token: u.token, body: { priceId: '0193a000-0000-7000-8000-000000000011', acceptRecurring: true } });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'EMAIL_NOT_VERIFIED');

    const mail = ctx.outbox.filter((m) => m.to === u.email).at(-1)!;
    assert.match(mail.subject, /Επιβεβαίωση email/);
    const token = tokenFrom(mail.text);
    assert.equal((await api('POST', '/auth/verify-email', { body: { token } })).status, 204);
    assert.equal((await api('POST', '/auth/verify-email', { body: { token } })).status, 400);
    assert.equal((await api('GET', '/me', { token: u.token })).body.user.emailVerified, true);
  });

  it('checkout requires explicit agreement to recurring billing', async () => {
    const u = await registerUser(api);
    const r = await api('POST', '/billing/checkout', { token: u.token, body: { priceId: '0193a000-0000-7000-8000-000000000011' } });
    assert.equal(r.status, 400);
    assert.ok(r.body.issues.some((i: { message: string }) => i.message === 'validation.acceptRecurring'));
  });
});

describe('two-factor authentication', () => {
  it('enrols, challenges at login, and rejects replayed codes', async () => {
    const u = await registerUser(api);
    const setup = await api('POST', '/auth/2fa/setup', { token: u.token });
    assert.match(setup.body.otpauthUri, /^otpauth:\/\/totp\/FreshHome/);
    const secret = base32Decode(setup.body.secret);
    const step = currentStep();
    assert.equal((await api('POST', '/auth/2fa/enable', { token: u.token, body: { code: '000000' } })).status, 401);
    const enabled = await api('POST', '/auth/2fa/enable', { token: u.token, body: { code: hotp(secret, step) } });
    assert.equal(enabled.status, 200);
    assert.equal(enabled.body.mfa, true);

    const login = await api('POST', '/auth/login', { body: { email: u.email, password: u.password } });
    assert.equal(login.body.mfaRequired, true);
    assert.equal(login.body.accessToken, undefined);
    // Same code again → replay → rejected.
    const replay = await api('POST', '/auth/mfa/verify', { body: { mfaToken: login.body.mfaToken, code: hotp(secret, step) } });
    assert.equal(replay.status, 401);
    const next = await api('POST', '/auth/mfa/verify', { body: { mfaToken: login.body.mfaToken, code: hotp(secret, step + 1) } });
    assert.equal(next.status, 200, JSON.stringify(next.body));
    assert.equal(next.body.mfa, true);
  });
});

describe('platform administration', () => {
  it('hides the admin surface from users and requires MFA for admins', async () => {
    const user = await registerUser(api);
    assert.equal((await api('GET', '/admin/overview', { token: user.token })).status, 404);

    const noMfa = await registerUser(api);
    await makeSuperAdmin(ctx, noMfa.userId);
    const r = await api('GET', '/admin/overview', { token: noMfa.token });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'MFA_REQUIRED');

    const admin = await adminSession();
    const ok = await api('GET', '/admin/overview', { token: admin.token });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.paymentsMode, 'test');
  });

  it('super admin has permanent Family access without payment and cannot be deleted', async () => {
    const admin = await adminSession();
    const e = await api('GET', '/billing/entitlement', { token: admin.token });
    assert.deepEqual([e.body.access, e.body.tier, e.body.source, e.body.accessEndsAt], ['FULL', 'FAMILY', 'SUPER_ADMIN', null]);
    const del = await api('DELETE', '/me', { token: admin.token });
    assert.equal(del.status, 409);
    assert.equal(del.body.code, 'PROTECTED_ACCOUNT');
  });

  it('public registration never grants admin rights', async () => {
    const r = await api('POST', '/auth/register', {
      body: { email: uniqueEmail(), password: 'trying-to-be-admin', displayName: 'X', platformRole: 'SUPER_ADMIN', acceptTerms: true },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.platformRole, 'USER');
  });

  it('provisioning CLI creates a protected super admin with a one-time setup link', async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const cli = path.resolve(here, '../src/cli/provision-admin.js');
    const email = uniqueEmail('owner');
    const { stdout } = await promisify(execFile)(process.execPath, [cli], {
      env: { ...process.env, SUPERADMIN_EMAIL: email, SUPERADMIN_NAME: 'Owner', DATABASE_URL: ctx.dbUrl },
      cwd: path.resolve(here, '../..'),
    });
    assert.match(stdout, /Super administrator/);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email } });
    assert.equal(user.platformRole, 'SUPER_ADMIN');
    assert.equal(user.isProtected, true);
    assert.equal(user.passwordHash, null);
    // The printed link sets the password (and verifies the e-mail).
    const token = tokenFrom(stdout);
    assert.equal((await api('POST', '/auth/reset-password', { body: { token, password: 'a-very-strong-admin-pass' } })).status, 204);
    const login = await api('POST', '/auth/login', { body: { email, password: 'a-very-strong-admin-pass' } });
    assert.equal(login.status, 200);
    assert.equal(login.body.user.emailVerified, true);
  });

  it('suspension blocks the account immediately and is audited; protected accounts cannot be suspended', async () => {
    const admin = await adminSession();
    const target = await registerUser(api);
    assert.equal((await api('POST', `/admin/users/${target.userId}/status`, { token: admin.token, body: { status: 'SUSPENDED', reason: 'abuse' } })).status, 200);
    const blocked = await api('GET', '/me', { token: target.token });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'ACCOUNT_SUSPENDED');
    assert.equal((await api('POST', '/auth/login', { body: { email: target.email, password: target.password } })).status, 403);
    assert.equal((await api('POST', `/admin/users/${target.userId}/status`, { token: admin.token, body: { status: 'ACTIVE' } })).status, 200);
    assert.equal((await api('POST', '/auth/login', { body: { email: target.email, password: target.password } })).status, 200);

    const audit = await api('GET', `/admin/audit?targetUserId=${target.userId}`, { token: admin.token });
    assert.deepEqual(audit.body.items.map((i: { action: string }) => i.action).sort(), ['ACCOUNT_REACTIVATED', 'ACCOUNT_SUSPENDED']);

    const other = await adminSession();
    const r = await api('POST', `/admin/users/${other.userId}/status`, { token: admin.token, body: { status: 'SUSPENDED' } });
    assert.equal(r.body.code, 'PROTECTED_ACCOUNT');
  });
});

describe('complimentary access', () => {
  it('creates a free Family account with no payment details, activated by e-mail', async () => {
    const admin = await adminSession();
    const email = uniqueEmail('friend');
    const r = await api('POST', '/admin/complimentary-accounts', {
      token: admin.token,
      body: { fullName: 'Ελένη Φίλη', email, tier: 'FAMILY', note: 'Οικογένεια', sendInvite: true },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const mail = ctx.outbox.filter((m) => m.to === email).at(-1)!;
    assert.match(mail.text, /Δεν απαιτείται κάρτα/);
    assert.equal((await api('POST', '/auth/reset-password', { body: { token: tokenFrom(mail.text), password: 'friend-sets-password' } })).status, 204);
    const login = await api('POST', '/auth/login', { body: { email, password: 'friend-sets-password' } });
    const e = await api('GET', '/billing/entitlement', { token: login.body.accessToken });
    assert.deepEqual([e.body.access, e.body.tier, e.body.source, e.body.subscription], ['FULL', 'FAMILY', 'COMPLIMENTARY', null]);
    assert.equal(await ctx.prisma.stripeCustomer.count({ where: { userId: r.body.userId } }), 0, 'no Stripe customer created');
  });

  it('temporary grants expire into restricted access (never into a charge); revocation is immediate', async () => {
    const admin = await adminSession();
    const u = await registerUser(api);
    await grantPlan(ctx, u.userId, 'PERSONAL', new Date(Date.now() - 1000));
    assert.equal((await api('GET', '/billing/entitlement', { token: u.token })).body.access, 'RESTRICTED');

    const g = await api('POST', `/admin/users/${u.userId}/complimentary`, { token: admin.token, body: { tier: 'PERSONAL' } });
    assert.equal(g.status, 201);
    assert.equal((await api('GET', '/billing/entitlement', { token: u.token })).body.tier, 'PERSONAL');
    // Upgrade Personal → Family.
    assert.equal((await api('PATCH', `/admin/grants/${g.body.grantId}`, { token: admin.token, body: { tier: 'FAMILY' } })).status, 200);
    assert.equal((await api('GET', '/billing/entitlement', { token: u.token })).body.tier, 'FAMILY');
    assert.equal((await api('POST', `/admin/grants/${g.body.grantId}/revoke`, { token: admin.token })).status, 200);
    const after = await api('GET', '/billing/entitlement', { token: u.token });
    assert.equal(after.body.access, 'RESTRICTED');
    assert.equal(after.body.trialEligible, true, 'still eligible for a normal trial later');
  });
});

describe('family seats and permissions', () => {
  async function familyOwner() {
    const owner = await registerUser(api, 'Ιδιοκτήτης');
    await grantPlan(ctx, owner.userId, 'FAMILY');
    const h = await api('POST', '/households', { token: owner.token, body: { name: 'Οικογένεια' } });
    return { owner, h: h.body };
  }

  it('Personal plans cannot invite; Family has 5 seats including the owner and pending invites reserve seats', async () => {
    const personal = await registerUser(api);
    await grantPlan(ctx, personal.userId, 'PERSONAL');
    const ph = await api('POST', '/households', { token: personal.token, body: { name: 'Μόνος' } });
    const denied = await api('POST', `/households/${ph.body.id}/invitations`, { token: personal.token, body: {} });
    assert.equal(denied.status, 402);
    assert.equal(denied.body.code, 'FAMILY_PLAN_REQUIRED');

    const { owner, h } = await familyOwner();
    assert.equal(h.memberLimit, 5);
    const invites = [];
    for (let i = 0; i < 4; i++) invites.push(await api('POST', `/households/${h.id}/invitations`, { token: owner.token, body: {} }));
    assert.ok(invites.every((r) => r.status === 201));
    const full = await api('POST', `/households/${h.id}/invitations`, { token: owner.token, body: {} });
    assert.equal(full.status, 409);
    assert.equal(full.body.code, 'HOUSEHOLD_FULL');
    assert.equal((await api('GET', `/households/${h.id}`, { token: owner.token })).body.seatsUsed, 5);

    // Revoking frees the seat.
    assert.equal((await api('DELETE', `/households/${h.id}/invitations/${invites[0]!.body.id}`, { token: owner.token })).status, 204);
    assert.equal((await api('POST', `/households/${h.id}/invitations`, { token: owner.token, body: {} })).status, 201);
  });

  it('concurrent invitations cannot overbook the last seat', async () => {
    const { owner, h } = await familyOwner();
    for (let i = 0; i < 3; i++) await api('POST', `/households/${h.id}/invitations`, { token: owner.token, body: {} });
    const race = await Promise.all([1, 2, 3].map(() => api('POST', `/households/${h.id}/invitations`, { token: owner.token, body: {} })));
    assert.deepEqual(race.map((r) => r.status).sort(), [201, 409, 409]);
  });

  it('e-mail invitations are bound to the address; members join with the invited role and no trial', async () => {
    const { owner, h } = await familyOwner();
    const invited = await registerUser(api, 'Παιδί');
    const stranger = await registerUser(api);
    const inv = await api('POST', `/households/${h.id}/invitations`, { token: owner.token, body: { email: invited.email, role: 'READ_ONLY' } });
    assert.equal(inv.status, 201);
    const mail = ctx.outbox.filter((m) => m.to === invited.email).at(-1)!;
    assert.match(mail.text, /Δεν χρειάζεται δική σου συνδρομή/);

    const wrong = await api('POST', '/households/join', { token: stranger.token, body: { code: inv.body.code } });
    assert.equal(wrong.body.code, 'INVITE_EMAIL_MISMATCH');
    const ok = await api('POST', '/households/join', { token: invited.token, body: { code: inv.body.code } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.role, 'READ_ONLY');

    const e = await api('GET', '/billing/entitlement', { token: invited.token });
    assert.deepEqual([e.body.access, e.body.tier, e.body.source, e.body.trialEligible, e.body.subscription], ['FULL', 'FAMILY', 'HOUSEHOLD_MEMBER', false, null]);

    // Resend rotates the code; revoke works; pending list is owner-only.
    const inv2 = await api('POST', `/households/${h.id}/invitations`, { token: owner.token, body: { email: uniqueEmail() } });
    assert.equal((await api('POST', `/households/${h.id}/invitations/${inv2.body.id}/resend`, { token: owner.token })).status, 200);
    assert.equal((await api('GET', `/households/${h.id}/invitations`, { token: invited.token })).status, 403);
    assert.equal((await api('GET', `/households/${h.id}/invitations`, { token: owner.token })).body.length, 1);
    assert.equal((await api('POST', '/households/join', { token: stranger.token, body: { code: inv2.body.code } })).status, 400, 'old code invalid after resend');
  });

  it('owner can change roles; members cannot', async () => {
    const { owner, h } = await familyOwner();
    const m = await registerUser(api);
    const inv = await api('POST', `/households/${h.id}/invitations`, { token: owner.token, body: {} });
    await api('POST', '/households/join', { token: m.token, body: { code: inv.body.code } });
    assert.equal((await api('PATCH', `/households/${h.id}/members/${m.userId}`, { token: m.token, body: { role: 'READ_ONLY' } })).status, 403);
    const r = await api('PATCH', `/households/${h.id}/members/${m.userId}`, { token: owner.token, body: { role: 'READ_ONLY' } });
    assert.equal(r.body.members.find((x: { userId: string }) => x.userId === m.userId).role, 'READ_ONLY');
  });
});

// ---------------------------------------------------------------------------

describe('Stripe billing (test mode, signed webhooks)', () => {
  let seq = 0;
  async function sendEvent(type: string, object: Record<string, unknown>, opts: { created?: number; id?: string; livemode?: boolean; secret?: string } = {}) {
    seq += 1;
    const event = {
      id: opts.id ?? `evt_test_${Date.now()}_${seq}`,
      object: 'event',
      type,
      created: opts.created ?? Math.floor(Date.now() / 1000),
      livemode: opts.livemode ?? false,
      data: { object },
    };
    const payload = JSON.stringify(event);
    const header = stripe.webhooks.generateTestHeaderString({ payload, secret: opts.secret ?? WEBHOOK_SECRET });
    const res = await fetch(`${ctx.baseUrl}/api/v1/billing/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': header },
      body: payload,
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown>, eventId: event.id };
  }

  const FAMILY_MONTHLY = '0193a000-0000-7000-8000-000000000021';
  const PERSONAL_YEARLY = '0193a000-0000-7000-8000-000000000012';

  async function subscriber() {
    const u = await registerUser(api);
    const cus = `cus_test_${u.userId.slice(0, 8)}${seq}`;
    await ctx.prisma.stripeCustomer.create({ data: { userId: u.userId, stripeCustomerId: cus } });
    return { ...u, cus };
  }

  function subscriptionObject(id: string, cus: string, status: string, stripePrice: string, extra: Record<string, unknown> = {}) {
    const now = Math.floor(Date.now() / 1000);
    return {
      id,
      object: 'subscription',
      customer: cus,
      status,
      cancel_at_period_end: false,
      trial_start: status === 'trialing' ? now : null,
      trial_end: status === 'trialing' ? now + 14 * 86400 : null,
      canceled_at: null,
      ended_at: null,
      metadata: {},
      items: { data: [{ price: { id: stripePrice }, current_period_start: now, current_period_end: now + 30 * 86400 }] },
      ...extra,
    };
  }

  before(async () => {
    const admin = await adminSession();
    // Attach (fake test-mode) Stripe Price ids, as the admin would after creating them in Stripe.
    for (const [id, sp] of [
      [FAMILY_MONTHLY, 'price_testFamilyMonthly'],
      [PERSONAL_YEARLY, 'price_testPersonalYearly'],
    ]) {
      const r = await api('PATCH', `/admin/prices/${id}`, { token: admin.token, body: { stripePriceId: sp } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
  });

  it('publishes the four public prices with VAT-inclusive EUR amounts and a 14-day trial', async () => {
    const r = await api('GET', '/billing/plans?locale=el');
    const flat = r.body.flatMap((p: { code: string; memberLimit: number; prices: Array<{ interval: string; amountCents: number; trialDays: number; purchasable: boolean }> }) =>
      p.prices.map((x) => `${p.code}/${x.interval}=${x.amountCents}/${x.trialDays}d/${x.purchasable}/${p.memberLimit}`),
    );
    assert.deepEqual(flat.sort(), [
      'FAMILY/MONTH=499/14d/true/5',
      'FAMILY/YEAR=4999/14d/false/5',
      'PERSONAL/MONTH=299/14d/false/1',
      'PERSONAL/YEAR=2999/14d/true/1',
    ]);
  });

  it('rejects unsigned or wrongly signed webhooks', async () => {
    const r = await fetch(`${ctx.baseUrl}/api/v1/billing/webhook`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 400);
    const bad = await sendEvent('customer.subscription.created', {}, { secret: 'whsec_wrong' });
    assert.equal(bad.status, 400);
  });

  it('trial → active lifecycle grants access, records trial usage, and ignores duplicates', async () => {
    const u = await subscriber();
    const sub = subscriptionObject(`sub_trial_${seq}`, u.cus, 'trialing', 'price_testFamilyMonthly');
    const first = await sendEvent('customer.subscription.created', sub);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    let e = (await api('GET', '/billing/entitlement', { token: u.token })).body;
    assert.deepEqual([e.access, e.tier, e.source, e.subscription.status, e.subscription.amountCents], ['FULL', 'FAMILY', 'SUBSCRIPTION', 'TRIALING', 499]);

    // Duplicate delivery of the same event id.
    const dup = await sendEvent('customer.subscription.created', sub, { id: first.eventId });
    assert.equal(dup.body['duplicate'], true);

    // Trial converts to paid.
    await sendEvent('customer.subscription.updated', { ...sub, status: 'active', trial_end: null }, { created: Math.floor(Date.now() / 1000) + 10 });
    e = (await api('GET', '/billing/entitlement', { token: u.token })).body;
    assert.equal(e.subscription.status, 'ACTIVE');

    // Second trial for the same e-mail is not offered even after cancellation.
    await sendEvent('customer.subscription.deleted', { ...sub, status: 'canceled', ended_at: Math.floor(Date.now() / 1000) }, { created: Math.floor(Date.now() / 1000) + 20 });
    e = (await api('GET', '/billing/entitlement', { token: u.token })).body;
    assert.equal(e.access, 'RESTRICTED');
    assert.equal(e.trialEligible, false);
  });

  it('applies events in order: an older event never overwrites newer state', async () => {
    const u = await subscriber();
    const sub = subscriptionObject(`sub_order_${seq}`, u.cus, 'active', 'price_testPersonalYearly');
    const t = Math.floor(Date.now() / 1000);
    await sendEvent('customer.subscription.updated', sub, { created: t + 100 });
    await sendEvent('customer.subscription.updated', { ...sub, status: 'canceled' }, { created: t + 50 });
    const e = (await api('GET', '/billing/entitlement', { token: u.token })).body;
    assert.deepEqual([e.subscription.status, e.subscription.interval, e.tier], ['ACTIVE', 'YEAR', 'PERSONAL']);
  });

  it('failed renewal: 3-day grace, then restricted (billing-only) access', async () => {
    const fresh = await subscriber();
    await sendEvent('customer.subscription.updated', subscriptionObject(`sub_grace_${seq}`, fresh.cus, 'past_due', 'price_testPersonalYearly'));
    assert.equal((await api('GET', '/billing/entitlement', { token: fresh.token })).body.access, 'GRACE');

    const old = await subscriber();
    const fourDaysAgo = Math.floor(Date.now() / 1000) - 4 * 86400;
    await sendEvent('customer.subscription.updated', subscriptionObject(`sub_lapsed_${seq}`, old.cus, 'past_due', 'price_testPersonalYearly'), { created: fourDaysAgo });
    assert.equal((await api('GET', '/billing/entitlement', { token: old.token })).body.access, 'RESTRICTED');

    await sendEvent('invoice.payment_failed', { id: `in_fail_${seq}`, customer: old.cus, amount_due: 2999, currency: 'eur' });
    const notes = await api('GET', '/me/notifications', { token: old.token });
    assert.ok(notes.body.some((n: { kind: string }) => n.kind === 'PAYMENT_FAILED'));
    const read = await api('POST', '/me/notifications/read', { token: old.token });
    assert.ok(read.body.updated >= 1);
    const after = await api('GET', '/me/notifications', { token: old.token });
    assert.ok(after.body.every((n: { readAt: string | null }) => n.readAt));
  });

  it('records payments and refunds; MRR excludes trials and complimentary access', async () => {
    const admin = await adminSession();
    const before = (await api('GET', '/admin/overview', { token: admin.token })).body;

    const u = await subscriber();
    const pi = `pi_test_${u.userId.slice(0, 8)}`;
    await sendEvent('customer.subscription.created', subscriptionObject(`sub_paid_${seq}`, u.cus, 'active', 'price_testPersonalYearly'));
    await sendEvent('invoice.paid', {
      id: `in_paid_${seq}`,
      customer: u.cus,
      amount_paid: 2999,
      currency: 'eur',
      payment_intent: pi,
      status_transitions: { paid_at: Math.floor(Date.now() / 1000) },
    });
    const t = await subscriber();
    await sendEvent('customer.subscription.created', subscriptionObject(`sub_trialonly_${seq}`, t.cus, 'trialing', 'price_testFamilyMonthly'));

    const afterPaid = (await api('GET', '/admin/overview', { token: admin.token })).body;
    assert.equal(afterPaid.recurring.mrrCents - before.recurring.mrrCents, Math.round(2999 / 12), 'annual price normalised; trial adds 0');
    assert.equal(afterPaid.collected.last30dCents - before.collected.last30dCents, 2999);

    await sendEvent('charge.refunded', { id: `ch_${seq}`, payment_intent: pi, amount: 2999, amount_refunded: 2999 });
    const inv = await api('GET', '/billing/invoices', { token: u.token });
    assert.equal(inv.body[0].status, 'REFUNDED');
    const afterRefund = (await api('GET', '/admin/overview', { token: admin.token })).body;
    assert.equal(afterRefund.collected.last30dCents, before.collected.last30dCents);
  });

  it('family members inherit access from the paying owner without seeing billing details', async () => {
    const owner = await subscriber();
    await sendEvent('customer.subscription.created', subscriptionObject(`sub_fam_${seq}`, owner.cus, 'active', 'price_testFamilyMonthly'));
    const h = await api('POST', '/households', { token: owner.token, body: { name: 'Σπίτι' } });
    const inv = await api('POST', `/households/${h.body.id}/invitations`, { token: owner.token, body: {} });
    assert.equal(inv.status, 201, JSON.stringify(inv.body));
    const kid = await registerUser(api);
    await api('POST', '/households/join', { token: kid.token, body: { code: inv.body.code } });
    const e = (await api('GET', '/billing/entitlement', { token: kid.token })).body;
    assert.deepEqual([e.source, e.tier, e.subscription], ['HOUSEHOLD_MEMBER', 'FAMILY', null]);
    assert.equal((await api('GET', '/billing/invoices', { token: kid.token })).body.length, 0);
  });

  /** Paying Family owner with a household, one member and one pending invitation. */
  async function familyWithMember() {
    const owner = await subscriber();
    const subId = `sub_down_${seq}`;
    const t0 = Math.floor(Date.now() / 1000);
    await sendEvent('customer.subscription.created', subscriptionObject(subId, owner.cus, 'active', 'price_testFamilyMonthly'), { created: t0 });
    const h = (await api('POST', '/households', { token: owner.token, body: { name: 'Σπίτι Παπά' } })).body;
    const member = await registerUser(api);
    const code = (await api('POST', `/households/${h.id}/invitations`, { token: owner.token, body: {} })).body.code;
    await api('POST', '/households/join', { token: member.token, body: { code } });
    const pending = await api('POST', `/households/${h.id}/invitations`, { token: owner.token, body: {} });
    assert.equal(pending.status, 201);
    return { owner, member, householdId: h.id as string, subId, t0 };
  }
  const memberSees = (token: string, householdId: string) => api('GET', `/households/${householdId}/lists`, { token });

  it('downgrade preview tells the owner exactly who is affected, before anything changes', async () => {
    const f = await familyWithMember();
    const p = await api('GET', `/billing/downgrade-preview?householdId=${f.householdId}`, { token: f.owner.token });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.deepEqual([p.body.currentTier, p.body.targetMemberLimit, p.body.affectedMembers.length, p.body.pendingInvitations, p.body.how], ['FAMILY', 1, 1, 1, 'STRIPE_PORTAL']);
    assert.equal((await api('GET', `/billing/downgrade-preview?householdId=${f.householdId}`, { token: f.member.token })).status, 403);
    // Previewing changed nothing.
    assert.equal((await memberSees(f.member.token, f.householdId)).status, 200);
  });

  it('switching to Personal pauses members (kept, notified once), cancels invitations; Family again restores them', async () => {
    const f = await familyWithMember();
    await sendEvent('customer.subscription.updated', subscriptionObject(f.subId, f.owner.cus, 'active', 'price_testPersonalYearly'), { created: f.t0 + 10 });

    assert.equal((await memberSees(f.member.token, f.householdId)).status, 402, 'member access paused');
    assert.equal((await memberSees(f.owner.token, f.householdId)).status, 200, 'owner keeps access on Personal');
    assert.equal(await ctx.prisma.householdMember.count({ where: { householdId: f.householdId } }), 2, 'membership kept, not deleted');
    assert.equal(await ctx.prisma.householdInvitation.count({ where: { householdId: f.householdId, revokedAt: null, acceptedAt: null } }), 0, 'pending invitation cancelled');
    const paused = await ctx.prisma.notification.findMany({ where: { userId: f.member.userId, kind: 'FAMILY_ACCESS_PAUSED' } });
    assert.equal(paused.length, 1);
    assert.match(paused[0]!.title, /Σπίτι Παπά/);
    const e = (await api('GET', '/billing/entitlement', { token: f.member.token })).body;
    assert.deepEqual(e.pausedHouseholds.map((x: { householdName: string }) => x.householdName), ['Σπίτι Παπά']);

    // A repeated Personal update changes nothing and notifies nobody again.
    await sendEvent('customer.subscription.updated', { ...subscriptionObject(f.subId, f.owner.cus, 'active', 'price_testPersonalYearly'), cancel_at_period_end: false }, { created: f.t0 + 20 });
    assert.equal(await ctx.prisma.notification.count({ where: { userId: f.member.userId, kind: 'FAMILY_ACCESS_PAUSED' } }), 1);

    await sendEvent('customer.subscription.updated', subscriptionObject(f.subId, f.owner.cus, 'active', 'price_testFamilyMonthly'), { created: f.t0 + 30 });
    assert.equal((await memberSees(f.member.token, f.householdId)).status, 200, 'restored automatically');
    assert.equal(await ctx.prisma.notification.count({ where: { userId: f.member.userId, kind: 'FAMILY_ACCESS_RESTORED' } }), 1);
    assert.equal((await api('GET', '/billing/entitlement', { token: f.member.token })).body.pausedHouseholds, undefined);
  });

  it('a cancelled Family subscription also tells members why their access stopped', async () => {
    const f = await familyWithMember();
    await sendEvent('customer.subscription.deleted', { ...subscriptionObject(f.subId, f.owner.cus, 'canceled', 'price_testFamilyMonthly'), ended_at: f.t0 + 5 }, { created: f.t0 + 10 });
    assert.equal((await memberSees(f.member.token, f.householdId)).status, 402);
    assert.equal(await ctx.prisma.notification.count({ where: { userId: f.member.userId, kind: 'FAMILY_ACCESS_PAUSED' } }), 1);
  });

  it('ignores live-mode events while running in test mode', async () => {
    const u = await subscriber();
    const r = await sendEvent('customer.subscription.created', subscriptionObject(`sub_live_${seq}`, u.cus, 'active', 'price_testFamilyMonthly'), { livemode: true });
    assert.equal(r.status, 200);
    assert.equal((await api('GET', '/billing/entitlement', { token: u.token })).body.access, 'RESTRICTED');
  });
});

describe('platform settings are enforced server-side', () => {
  it('maintenance blocks customers but not admins; closed registration still admits invitees', async () => {
    const admin = await adminSession();
    const customer = await registerUser(api);
    const put = (key: string, value: unknown) => api('PUT', `/admin/settings/${key}`, { token: admin.token, body: { value } });

    assert.equal((await put('maintenance', { enabled: true, message: 'Αναβάθμιση συστήματος' })).status, 200);
    const blocked = await api('GET', '/me', { token: customer.token });
    assert.equal(blocked.status, 503);
    assert.equal(blocked.body.code, 'MAINTENANCE');
    assert.equal((await api('GET', '/admin/overview', { token: admin.token })).status, 200);
    assert.equal((await api('GET', '/app/config')).body.maintenance.enabled, true);
    await put('maintenance', { enabled: false, message: '' });
    assert.equal((await api('GET', '/me', { token: customer.token })).status, 200);

    await put('registration', { open: false });
    const closed = await api('POST', '/auth/register', { body: { email: uniqueEmail(), password: 'closed-registration', displayName: 'X', acceptTerms: true } });
    assert.equal(closed.body.code, 'REGISTRATION_CLOSED');

    // An e-mail invitation still lets that person register.
    const owner = await registerUser(api).catch(() => null);
    assert.equal(owner, null, 'helper registration is also blocked while closed');
    await put('registration', { open: true });
    const fam = await registerUser(api);
    await grantPlan(ctx, fam.userId, 'FAMILY');
    const h = await api('POST', '/households', { token: fam.token, body: { name: 'Σπίτι' } });
    const invitedEmail = uniqueEmail('invited');
    await api('POST', `/households/${h.body.id}/invitations`, { token: fam.token, body: { email: invitedEmail } });
    await put('registration', { open: false });
    const ok = await api('POST', '/auth/register', { body: { email: invitedEmail, password: 'invited-person-pass', displayName: 'Invitee', acceptTerms: true } });
    assert.equal(ok.status, 201);
    await put('registration', { open: true });

    await put('announcement', { text: 'Καλώς ήρθατε!' });
    assert.equal((await api('GET', '/app/config')).body.announcement, 'Καλώς ήρθατε!');
  });
});

describe('configuration safety', () => {
  it('refuses a live Stripe key without explicit approval', () => {
    const base = { DATABASE_URL: 'postgres://x', JWT_ACCESS_SECRET: 'x'.repeat(40) };
    assert.throws(() => loadEnv({ ...base, STRIPE_SECRET_KEY: 'sk_live_abc' }), /STRIPE_LIVE_MODE_APPROVED/);
    assert.equal(loadEnv({ ...base, STRIPE_SECRET_KEY: 'sk_live_abc', STRIPE_LIVE_MODE_APPROVED: 'true' }).stripeMode, 'live');
    assert.equal(loadEnv(base).stripeMode, 'disabled');
  });

  it('requires TOTP encryption key and MFA for admins in production', () => {
    const base = { DATABASE_URL: 'postgres://x', JWT_ACCESS_SECRET: 'x'.repeat(40), NODE_ENV: 'production' };
    assert.throws(() => loadEnv(base), /TOTP_ENCRYPTION_KEY/);
    assert.throws(() => loadEnv({ ...base, TOTP_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'), ADMIN_REQUIRE_MFA: 'false' }), /ADMIN_REQUIRE_MFA/);
  });
});
