/**
 * Transactional e-mail over a provider's HTTPS API (MAIL_DRIVER=api).
 *
 * Why: Railway blocks outbound SMTP (ports 25/465/587) on its Trial and Hobby
 * plans; HTTPS (443) always works. Same message, same branded template, same
 * retry and logging rules as SMTP; only the transport differs.
 *
 * Request shapes are kept in one pure function so they can be unit-tested
 * without network access. `npm run mail:test` sends a real message with the
 * configured provider and explains any error.
 */
export const MAIL_API_PROVIDERS = ['brevo', 'resend', 'postmark'] as const;
export type MailApiProvider = (typeof MAIL_API_PROVIDERS)[number];

export interface ApiMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
}

export interface ApiRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** "FreshHome <no-reply@x.gr>" → { name: "FreshHome", email: "no-reply@x.gr" }; a bare address has no name. */
export function parseAddress(value: string): { name?: string; email: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(value);
  if (!m) return { email: value.trim() };
  const name = m[1]!.trim();
  return name ? { name, email: m[2]!.trim() } : { email: m[2]!.trim() };
}

export function buildApiRequest(provider: MailApiProvider, apiKey: string, m: ApiMessage): ApiRequest {
  const json = { 'content-type': 'application/json', accept: 'application/json' };
  switch (provider) {
    case 'brevo': // https://developers.brevo.com — POST /v3/smtp/email
      return {
        url: 'https://api.brevo.com/v3/smtp/email',
        headers: { ...json, 'api-key': apiKey },
        body: {
          sender: parseAddress(m.from),
          to: [{ email: m.to }],
          subject: m.subject,
          textContent: m.text,
          ...(m.html ? { htmlContent: m.html } : {}),
          ...(m.replyTo ? { replyTo: parseAddress(m.replyTo) } : {}),
        },
      };
    case 'resend': // https://resend.com/docs — POST /emails
      return {
        url: 'https://api.resend.com/emails',
        headers: { ...json, authorization: `Bearer ${apiKey}` },
        body: { from: m.from, to: [m.to], subject: m.subject, text: m.text, ...(m.html ? { html: m.html } : {}), ...(m.replyTo ? { reply_to: m.replyTo } : {}) },
      };
    case 'postmark': // https://postmarkapp.com/developer — POST /email, transactional "outbound" stream
      return {
        url: 'https://api.postmarkapp.com/email',
        headers: { ...json, 'x-postmark-server-token': apiKey },
        body: {
          From: m.from,
          To: m.to,
          Subject: m.subject,
          TextBody: m.text,
          ...(m.html ? { HtmlBody: m.html } : {}),
          ...(m.replyTo ? { ReplyTo: m.replyTo } : {}),
          MessageStream: 'outbound',
        },
      };
  }
}

/** Sends one message; throws with the provider's status and error text (never the key or the body). */
export async function sendViaApi(provider: MailApiProvider, apiKey: string, m: ApiMessage, fetchImpl: typeof fetch = fetch): Promise<void> {
  const req = buildApiRequest(provider, apiKey, m);
  let res: Response;
  try {
    res = await fetchImpl(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    const cause = (e as { cause?: { code?: string; message?: string } }).cause;
    throw new Error(`${provider} API not reachable: ${(e as Error).message}${cause ? ` (${cause.code ?? cause.message})` : ''}`);
  }
  if (res.ok) return;
  const detail = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
  throw new Error(`${provider} API answered ${res.status}${detail ? `: ${detail}` : ''}`);
}

/** Plain-language hint for the most common setup mistakes (used by `npm run mail:test`). */
export function explainApiError(message: string): string {
  if (/\bIP\b|ip address/i.test(message)) return 'The provider blocked this server\u2019s IP address. Turn off IP restrictions for this key (Brevo: Security \u2192 Authorised IPs); Railway has no fixed IP.';
  if (/ 403\b|not (been )?verified|domain.*verif|sender.*(not|invalid)|unauthorized sender/i.test(message)) return 'The sender address or its domain is not verified with the provider. Verify the domain (SPF/DKIM) or use a verified sender in MAIL_FROM.';
  if (/ 401\b|unauthori[sz]ed|invalid api key|incorrect api token|key not found/i.test(message)) return 'The API key is wrong, revoked, or for another account. Create a new key and update MAIL_API_KEY.';
  if (/ 4(00|22)\b/.test(message)) return 'The provider rejected the message. Check MAIL_FROM and MAIL_REPLY_TO are valid addresses.';
  if (/ 429\b|rate|quota|limit/i.test(message)) return 'Sending limit reached on your provider plan. Wait, or raise the limit.';
  if (/timeout|aborted|ENOTFOUND|ECONNREFUSED|fetch failed/i.test(message)) return 'Could not reach the provider over HTTPS. Check the server has internet access.';
  return 'See the provider dashboard (activity / logs) for details.';
}
