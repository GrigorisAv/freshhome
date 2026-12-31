import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { AppSettingsService } from '../src/settings/app-settings.service.js';
import { client, registerUser, startTestApp, type TestContext, uniqueEmail } from './helpers.js';

/**
 * Private app: BILLING_ENABLED=false (the default). Everyone has every feature for free,
 * payment endpoints are gone, and sign-up is invite-only until the administrator opens it.
 */
let ctx: TestContext;
let api: ReturnType<typeof client>;

const setRegistration = async (open: boolean | null) => {
  if (open === null) await ctx.prisma.appSetting.deleteMany({ where: { key: 'registration' } });
  else await ctx.prisma.appSetting.upsert({ where: { key: 'registration' }, create: { key: 'registration', value: { open } }, update: { value: { open } } });
  ctx.app.get(AppSettingsService).invalidate();
};

before(async () => {
  ctx = await startTestApp({ BILLING_ENABLED: 'false', FREE_MEMBER_LIMIT: '10' });
  api = client(ctx.baseUrl);
});
after(() => ctx.close());

describe('private app (billing off)', () => {
  it('app config says billing is off and sign-up is invite-only by default', async () => {
    await setRegistration(null);
    const r = await api('GET', '/app/config');
    assert.equal(r.status, 200);
    assert.equal(r.body.billingEnabled, false);
    assert.equal(r.body.registrationOpen, false);
    const s = await api('GET', '/billing/status');
    assert.deepEqual(s.body, { payments: 'disabled', billingEnabled: false });
    assert.deepEqual((await api('GET', '/billing/plans')).body, []);
  });

  it('a stranger cannot sign up; a person invited by e-mail can, and both have every feature for free', async () => {
    // The owner joined while sign-up was open (as the super admin's first account would be created by the CLI).
    await setRegistration(true);
    const owner = await registerUser(api, 'Γιώργος');
    await setRegistration(null);

    const ent = await api('GET', '/billing/entitlement', { token: owner.token });
    assert.equal(ent.body.access, 'FULL');
    assert.equal(ent.body.tier, 'FAMILY');
    assert.equal(ent.body.source, 'FREE');
    assert.equal(ent.body.memberLimit, 10);

    const stranger = await api('POST', '/auth/register', { body: { email: uniqueEmail('stranger'), password: 'σωστό-άλογο-μπαταρία', displayName: 'X', acceptTerms: true } });
    assert.equal(stranger.status, 403);
    assert.equal(stranger.body.code, 'REGISTRATION_CLOSED');

    const h = await api('POST', '/households', { token: owner.token, body: { name: 'Σπίτι' } });
    assert.equal(h.status, 201);
    const wifeEmail = uniqueEmail('wife');
    const inv = await api('POST', `/households/${h.body.id}/invitations`, { token: owner.token, body: { email: wifeEmail } });
    assert.equal(inv.status, 201, JSON.stringify(inv.body));

    const wife = await api('POST', '/auth/register', { body: { email: wifeEmail, password: 'σωστό-άλογο-μπαταρία', displayName: 'Μαρία', acceptTerms: true } });
    assert.equal(wife.status, 201, JSON.stringify(wife.body));
    const wifeEnt = await api('GET', '/billing/entitlement', { token: wife.body.accessToken });
    assert.equal(wifeEnt.body.access, 'FULL');
  });

  it('every payment endpoint is gone (404)', async () => {
    await setRegistration(true);
    const u = await registerUser(api);
    for (const [method, route, body] of [
      ['POST', '/billing/checkout', { priceId: '00000000-0000-4000-8000-000000000000', acceptRecurring: true }],
      ['POST', '/billing/portal', {}],
      ['GET', '/billing/invoices', undefined],
      ['GET', '/billing/downgrade-preview?householdId=00000000-0000-4000-8000-000000000000', undefined],
    ] as const) {
      const r = await api(method, route, { token: u.token, ...(body ? { body } : {}) });
      assert.equal(r.status, 404, `${method} ${route} → ${r.status}`);
    }
    const hook = await api('POST', '/billing/webhook', { body: {} });
    assert.equal(hook.status, 404);
  });

  it('the administrator can still open sign-up to everyone', async () => {
    await setRegistration(true);
    assert.equal((await api('GET', '/app/config')).body.registrationOpen, true);
    const r = await api('POST', '/auth/register', { body: { email: uniqueEmail('open'), password: 'σωστό-άλογο-μπαταρία', displayName: 'Y', acceptTerms: true } });
    assert.equal(r.status, 201);
  });
});
