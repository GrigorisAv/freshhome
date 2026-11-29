import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { LEGAL_VERSIONS } from '@freshhome/shared';
import { client, makeSuperAdmin, registerUser, startTestApp, type TestContext, uniqueEmail } from './helpers.js';

let ctx: TestContext;
let api: ReturnType<typeof client>;

before(async () => {
  ctx = await startTestApp({ ADMIN_REQUIRE_MFA: 'false' });
  api = client(ctx.baseUrl);
});
after(() => ctx.close());

describe('legal: terms acceptance and operator details', () => {
  it('sign-up requires explicit acceptance and records which versions were accepted', async () => {
    const body = { email: uniqueEmail(), password: 'σωστό-άλογο-μπαταρία', displayName: 'Νίκη' };
    const refused = await api('POST', '/auth/register', { body });
    assert.equal(refused.status, 400);
    const refusedFalse = await api('POST', '/auth/register', { body: { ...body, acceptTerms: false } });
    assert.equal(refusedFalse.status, 400, 'a false/pre-filled value is not acceptance');

    const ok = await api('POST', '/auth/register', { body: { ...body, acceptTerms: true } });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.user.termsAcceptedVersion, LEGAL_VERSIONS.terms);
    const row = await ctx.prisma.user.findUniqueOrThrow({ where: { id: ok.body.user.id } });
    assert.deepEqual([row.termsVersion, row.privacyVersion, !!row.termsAcceptedAt], [LEGAL_VERSIONS.terms, LEGAL_VERSIONS.privacy, true]);
  });

  it('users without a recorded acceptance (e.g. created by an admin) can accept the current versions only', async () => {
    const u = await registerUser(api);
    await ctx.prisma.user.update({ where: { id: u.userId }, data: { termsVersion: null, privacyVersion: null, termsAcceptedAt: null } });
    assert.equal((await api('GET', '/me', { token: u.token })).body.user.termsAcceptedVersion, null);

    const old = await api('POST', '/me/legal/accept', { token: u.token, body: { termsVersion: '2020-01-01', privacyVersion: LEGAL_VERSIONS.privacy } });
    assert.deepEqual([old.status, old.body.code], [409, 'LEGAL_VERSION_OUTDATED']);
    const r = await api('POST', '/me/legal/accept', { token: u.token, body: { termsVersion: LEGAL_VERSIONS.terms, privacyVersion: LEGAL_VERSIONS.privacy } });
    assert.equal(r.status, 200);
    const row = await ctx.prisma.user.findUniqueOrThrow({ where: { id: u.userId } });
    assert.equal(row.termsVersion, LEGAL_VERSIONS.terms);
  });

  it('operator details are public, never invented, and missing ones are reported', async () => {
    const empty = await api('GET', '/app/legal');
    assert.equal(empty.status, 200);
    assert.equal(empty.body.operator.operatorName, '');
    assert.ok(empty.body.missing.includes('operatorName'));
    assert.ok(empty.body.missing.includes('vatNumber'));
    assert.deepEqual(empty.body.versions, LEGAL_VERSIONS);

    const admin = await registerUser(api, 'Admin');
    await makeSuperAdmin(ctx, admin.userId);
    const value = { operatorName: 'Δοκιμή Α.Ε.', address: 'Οδός Δοκιμής 1, Αθήνα', vatNumber: '000000000', email: 'legal@freshhome.test', hostingRegion: 'EU', emailProvider: 'Test SMTP', backupRetention: '7 ημέρες' };
    const set = await api('PUT', '/admin/settings/legal', { token: admin.token, body: { value } });
    assert.ok([200, 201].includes(set.status), JSON.stringify(set.body));
    const full = await api('GET', '/app/legal');
    assert.equal(full.body.operator.operatorName, 'Δοκιμή Α.Ε.');
    assert.deepEqual(full.body.missing, []);
  });
});
