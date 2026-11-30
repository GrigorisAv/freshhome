import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadEnv } from '../src/config/env.js';
import { buildApiRequest, explainApiError, parseAddress, sendViaApi } from '../src/mail/http-providers.js';
import { MailService } from '../src/mail/mail.service.js';

const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://x', JWT_ACCESS_SECRET: 'q7Gm2v9Lk4Xr8Tz1Wb6Nc3Hs5Jd0Fp9Ya2Ue7Ri4Ox1Kt6Mz' };
const msg = { from: 'FreshHome <no-reply@freshhome.test>', to: 'a@b.test', subject: 'Θέμα', text: 'link: https://x.test/t', html: '<p>link</p>', replyTo: 'support@freshhome.test' };

describe('e-mail over HTTPS API (MAIL_DRIVER=api)', () => {
  it('parses "Name <address>" and bare addresses', () => {
    assert.deepEqual(parseAddress('FreshHome <no-reply@x.gr>'), { name: 'FreshHome', email: 'no-reply@x.gr' });
    assert.deepEqual(parseAddress('"Fresh Home" <a@x.gr>'), { name: 'Fresh Home', email: 'a@x.gr' });
    assert.deepEqual(parseAddress(' a@x.gr '), { email: 'a@x.gr' });
  });

  it('builds the Brevo, Resend and Postmark requests with text, HTML and reply-to', () => {
    const b = buildApiRequest('brevo', 'xkeysib-k', msg);
    assert.equal(b.url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(b.headers['api-key'], 'xkeysib-k');
    assert.deepEqual(b.body, { sender: { name: 'FreshHome', email: 'no-reply@freshhome.test' }, to: [{ email: 'a@b.test' }], subject: 'Θέμα', textContent: msg.text, htmlContent: msg.html, replyTo: { email: 'support@freshhome.test' } });

    const r = buildApiRequest('resend', 're_k', msg);
    assert.equal(r.url, 'https://api.resend.com/emails');
    assert.equal(r.headers['authorization'], 'Bearer re_k');
    assert.deepEqual(r.body, { from: msg.from, to: ['a@b.test'], subject: 'Θέμα', text: msg.text, html: msg.html, reply_to: msg.replyTo });

    const p = buildApiRequest('postmark', 'pm-k', { ...msg, replyTo: undefined });
    assert.equal(p.url, 'https://api.postmarkapp.com/email');
    assert.equal(p.headers['x-postmark-server-token'], 'pm-k');
    assert.equal(p.body['MessageStream'], 'outbound');
    assert.equal(p.body['TextBody'], msg.text);
    assert.ok(!('ReplyTo' in p.body));
  });

  it('a provider error throws with its status and text, never the key', async () => {
    const fake = (async () => new Response('{"code":"unauthorized","message":"Key not found"}', { status: 401 })) as typeof fetch;
    await assert.rejects(sendViaApi('brevo', 'xkeysib-secret', msg, fake), (e: Error) => {
      assert.match(e.message, /brevo API answered 401: .*Key not found/);
      assert.ok(!e.message.includes('xkeysib-secret'));
      assert.match(explainApiError(e.message), /API key is wrong/);
      return true;
    });
    const ok = (async () => new Response('{"messageId":"<1@x>"}', { status: 201 })) as typeof fetch;
    await sendViaApi('brevo', 'k', msg, ok);
  });

  it('explains the usual setup mistakes', () => {
    assert.match(explainApiError('brevo API answered 401: We have detected you are using an unrecognised IP address'), /IP/);
    assert.match(explainApiError('resend API answered 403: The freshhome.gr domain is not verified'), /not verified/);
    assert.match(explainApiError('postmark API answered 429: rate'), /limit/);
  });

  it('configuration: a broken e-mail setting turns e-mail off (with the reason) instead of crashing the app', () => {
    const off = (vars: Record<string, string>) => {
      const env = loadEnv({ ...base, MAIL_DRIVER: 'api', ...vars });
      assert.equal(env.MAIL_DRIVER, 'disabled');
      return env.mailConfigError ?? '';
    };
    assert.match(off({ MAIL_API_PROVIDER: 'brevo' }), /MAIL_API_KEY is missing or empty/);
    assert.match(off({ MAIL_API_PROVIDER: 'brevo', MAIL_API_KEY: '   ' }), /MAIL_API_KEY is missing or empty/);
    assert.match(off({ MAIL_API_KEY: 'k' }), /MAIL_API_PROVIDER is missing/);
    assert.match(off({ MAIL_API_PROVIDER: 'mailchimp', MAIL_API_KEY: 'k' }), /MAIL_API_PROVIDER is "mailchimp"/);
    assert.match(off({ MAIL_API_PROVIDER: 'brevo', MAIL_API_KEY: 'xsmtpsib-abc' }), /does not look like a Brevo API key/);
    assert.ok(!off({ MAIL_API_PROVIDER: 'brevo' }).includes('xkeysib'), 'never echoes a key value');
    assert.equal(new MailService(loadEnv({ ...base, MAIL_DRIVER: 'api', MAIL_API_PROVIDER: 'brevo' })).transport, null, 'nothing is sent');
  });

  it('configuration: values pasted with spaces, quotes or capitals are cleaned', () => {
    const env = loadEnv({ ...base, MAIL_DRIVER: 'api', MAIL_API_PROVIDER: ' Brevo\n', MAIL_API_KEY: ' "xkeysib-abc" \n' });
    assert.equal(env.MAIL_DRIVER, 'api');
    assert.equal(env.MAIL_API_PROVIDER, 'brevo');
    assert.equal(env.MAIL_API_KEY, 'xkeysib-abc');
    assert.equal(env.mailConfigError, undefined);
    assert.ok(new MailService(env).transport, 'the API transport is installed');
  });

  it('configuration: production still refuses a placeholder sender', () => {
    assert.throws(
      () => loadEnv({ ...base, NODE_ENV: 'production', TOTP_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'), MAIL_DRIVER: 'api', MAIL_API_PROVIDER: 'resend', MAIL_API_KEY: 'k' }),
      /MAIL_FROM/,
    );
  });
});
