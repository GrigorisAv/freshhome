/**
 * Transactional e-mail layout: one short message, one button, the same link as plain
 * text (for clients that block buttons), and a footer saying why the e-mail was sent.
 * Inline styles and tables only, so it renders in Gmail, Outlook and Apple Mail.
 * Every dynamic value is HTML-escaped (names come from users).
 */
export interface EmailContent {
  lang: 'el' | 'en';
  /** Shown in the inbox preview line. */
  preheader: string;
  greeting: string;
  paragraphs: string[];
  action?: { label: string; url: string };
  /** Small print under the button, e.g. "valid for 1 hour". */
  note?: string;
  /** Why the person got this e-mail. */
  reason: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const GREEN = '#16A34A';
const GREEN_DARK = '#15803D';
const TEXT = '#17211B';
const MUTED = '#5B6472';

export function renderEmail(c: EmailContent): { html: string; text: string } {
  const button = c.action
    ? `<tr><td style="padding:8px 0 8px 0"><table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="border-radius:10px;background:${GREEN}"><a href="${esc(c.action.url)}" style="display:inline-block;padding:14px 24px;font-family:Inter,Segoe UI,Arial,sans-serif;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:10px">${esc(c.action.label)}</a></td></tr></table></td></tr>
<tr><td style="padding:8px 0 0 0;font-size:13px;line-height:1.5;color:${MUTED}">${c.lang === 'el' ? 'Αν το κουμπί δεν λειτουργεί, αντιγράψτε αυτόν τον σύνδεσμο:' : 'If the button does not work, copy this link:'}<br><a href="${esc(c.action.url)}" style="color:${GREEN_DARK};word-break:break-all">${esc(c.action.url)}</a></td></tr>`
    : '';
  const html = `<!doctype html>
<html lang="${c.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>FreshHome</title></head>
<body style="margin:0;padding:0;background:#F7F8F5">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(c.preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F7F8F5"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:16px;border:1px solid #E5E7EB">
<tr><td style="padding:28px 28px 8px 28px;font-family:Inter,Segoe UI,Arial,sans-serif;font-size:20px;font-weight:700;color:${GREEN_DARK}">FreshHome</td></tr>
<tr><td style="padding:8px 28px 28px 28px;font-family:Inter,Segoe UI,Arial,sans-serif;color:${TEXT}">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0">
<tr><td style="padding:0 0 12px 0;font-size:16px;line-height:1.6;font-weight:600">${esc(c.greeting)}</td></tr>
${c.paragraphs.map((p) => `<tr><td style="padding:0 0 12px 0;font-size:16px;line-height:1.6">${esc(p)}</td></tr>`).join('\n')}
${button}
${c.note ? `<tr><td style="padding:16px 0 0 0;font-size:14px;line-height:1.5;color:${MUTED}">${esc(c.note)}</td></tr>` : ''}
</table></td></tr></table>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px"><tr><td style="padding:16px 28px;font-family:Inter,Segoe UI,Arial,sans-serif;font-size:12px;line-height:1.5;color:${MUTED};text-align:center">${esc(c.reason)}</td></tr></table>
</td></tr></table></body></html>`;

  const text = [c.greeting, '', ...c.paragraphs.flatMap((p) => [p, '']), ...(c.action ? [`${c.action.label}: ${c.action.url}`, ''] : []), ...(c.note ? [c.note, ''] : []), '—', c.reason].join('\n');
  return { html, text };
}
