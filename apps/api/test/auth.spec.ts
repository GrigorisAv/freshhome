import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { client, registerUser, startTestApp, type TestContext, uniqueEmail } from './helpers.js';

let ctx: TestContext;
let api: ReturnType<typeof client>;

before(async () => {
  ctx = await startTestApp();
  api = client(ctx.baseUrl);
});
after(() => ctx.close());

describe('health', () => {
  it('liveness and readiness are public', async () => {
    assert.equal((await api('GET', '/health')).status, 200);
    const ready = await api('GET', '/health/ready');
    assert.equal(ready.status, 200);
    assert.equal(ready.body.database, 'up');
  });
});

describe('registration and login', () => {
  it('registers with normalized email, Greek default locale, and never returns the hash', async () => {
    const email = uniqueEmail('Maria').toUpperCase();
    const r = await api('POST', '/auth/register', {
      body: { email: `  ${email} `, password: 'σωστό-άλογο-μπαταρία', displayName: 'Μαρία', acceptTerms: true },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.email, email.toLowerCase());
    assert.equal(r.body.user.locale, 'el');
    assert.equal(r.body.user.passwordHash, undefined);
    assert.ok(r.body.accessToken && r.body.refreshToken);
  });

  it('rejects duplicate emails with a stable code', async () => {
    const u = await registerUser(api);
    const r = await api('POST', '/auth/register', { body: { email: u.email, password: 'another-long-password', displayName: 'X', acceptTerms: true } });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'EMAIL_TAKEN');
  });

  it('validates input and returns i18n issue keys', async () => {
    const r = await api('POST', '/auth/register', { body: { email: 'not-an-email', password: 'short', displayName: '' } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'VALIDATION_FAILED');
    const messages = r.body.issues.map((i: { message: string }) => i.message);
    assert.ok(messages.includes('validation.email'));
    assert.ok(messages.includes('validation.passwordTooShort'));
  });

  it('logs in, and gives the same error for wrong password and unknown user', async () => {
    const u = await registerUser(api);
    const ok = await api('POST', '/auth/login', { body: { email: u.email, password: u.password } });
    assert.equal(ok.status, 200);
    const wrong = await api('POST', '/auth/login', { body: { email: u.email, password: 'wrong-password!' } });
    const unknown = await api('POST', '/auth/login', { body: { email: uniqueEmail(), password: 'whatever-long' } });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.code, 'INVALID_CREDENTIALS');
    assert.equal(unknown.body.code, 'INVALID_CREDENTIALS');
  });

  it('protects routes without a valid access token', async () => {
    assert.equal((await api('GET', '/me')).status, 401);
    assert.equal((await api('GET', '/me', { token: 'garbage.token.value' })).status, 401);
  });
});

describe('refresh token rotation', () => {
  it('rotates, and reuse of a spent token revokes the whole family', async () => {
    const u = await registerUser(api);
    const r1 = await api('POST', '/auth/refresh', { body: { refreshToken: u.refreshToken } });
    assert.equal(r1.status, 200);
    assert.notEqual(r1.body.refreshToken, u.refreshToken);

    // Replay the original (stolen) token → rejected, and the new one dies too.
    const replay = await api('POST', '/auth/refresh', { body: { refreshToken: u.refreshToken } });
    assert.equal(replay.status, 401);
    const afterReuse = await api('POST', '/auth/refresh', { body: { refreshToken: r1.body.refreshToken } });
    assert.equal(afterReuse.status, 401);
  });

  it('logout revokes the session', async () => {
    const u = await registerUser(api);
    assert.equal((await api('POST', '/auth/logout', { body: { refreshToken: u.refreshToken } })).status, 204);
    assert.equal((await api('POST', '/auth/refresh', { body: { refreshToken: u.refreshToken } })).status, 401);
  });
});

describe('password reset', () => {
  it('accepts unknown emails identically and resets with a single-use token', async () => {
    const unknown = await api('POST', '/auth/forgot-password', { body: { email: uniqueEmail() } });
    assert.equal(unknown.status, 202);

    const u = await registerUser(api);
    const before = ctx.outbox.length;
    assert.equal((await api('POST', '/auth/forgot-password', { body: { email: u.email } })).status, 202);
    assert.equal(ctx.outbox.length, before + 1);
    const mail = ctx.outbox.at(-1)!;
    assert.equal(mail.to, u.email);
    assert.match(mail.subject, /Επαναφορά κωδικού/);
    const token = decodeURIComponent(/token=([^\s]+)/.exec(mail.text)![1]!);

    const newPassword = 'ένας-εντελώς-νέος-κωδικός';
    assert.equal((await api('POST', '/auth/reset-password', { body: { token, password: newPassword } })).status, 204);
    // Single use.
    assert.equal((await api('POST', '/auth/reset-password', { body: { token, password: newPassword } })).status, 400);
    // Old sessions are revoked; new password works; old one doesn't.
    assert.equal((await api('POST', '/auth/refresh', { body: { refreshToken: u.refreshToken } })).status, 401);
    assert.equal((await api('POST', '/auth/login', { body: { email: u.email, password: newPassword } })).status, 200);
    assert.equal((await api('POST', '/auth/login', { body: { email: u.email, password: u.password } })).status, 401);
  });
});

describe('sign in with Apple', () => {
  it('reports an honest unavailable state when not configured', async () => {
    const caps = await api('GET', '/auth/capabilities');
    assert.equal(caps.body.appleSignIn, false);
    const r = await api('POST', '/auth/apple', { body: { identityToken: 'x'.repeat(40) } });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, 'APPLE_SIGN_IN_NOT_CONFIGURED');
  });
});

describe('account', () => {
  it('updates profile, exports data, and deletes the account', async () => {
    const u = await registerUser(api);
    const upd = await api('PATCH', '/me', { token: u.token, body: { displayName: 'Μαρία Π.', locale: 'en' } });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.locale, 'en');

    const exp = await api('GET', '/me/export', { token: u.token });
    assert.equal(exp.status, 200);
    assert.equal(exp.body.profile.email, u.email);
    assert.equal(exp.body.profile.passwordHash, undefined);

    assert.equal((await api('DELETE', '/me', { token: u.token })).status, 204);
    assert.equal((await api('POST', '/auth/login', { body: { email: u.email, password: u.password } })).status, 401);
  });
});
