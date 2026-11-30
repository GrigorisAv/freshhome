import { Inject, Injectable, Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { ENV, type Env } from '../config/env.js';
import { sendViaApi } from './http-providers.js';
import { type EmailContent, renderEmail } from './template.js';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Replaceable in tests: delivers one message or throws. */
export type MailTransport = (mail: OutgoingMail & { from: string; replyTo?: string }) => Promise<void>;

/**
 * Transactional e-mail (verification, password reset, invitations, activation).
 *
 * Drivers: `log` (development: printed to the console, never in production),
 * `smtp` (any provider: Brevo, Postmark, Amazon SES, Mailgun, Resend…; TLS required),
 * `api` (the provider's HTTPS API: Brevo, Resend, Postmark; for hosts that block SMTP, like Railway Hobby),
 * `disabled`. A failed delivery is logged and retried once, but never breaks the
 * request that triggered it: the user can always ask for the e-mail again.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger('Mail');
  /** Last messages, kept in memory for integration tests in non-production envs. */
  readonly outbox: OutgoingMail[] = [];
  transport: MailTransport | null = null;

  constructor(@Inject(ENV) private readonly env: Env) {
    if (env.mailConfigError) this.logger.error(`${env.mailConfigError} Fix it in the hosting variables and redeploy; nothing else is affected.`);
    if (env.MAIL_DRIVER === 'smtp') {
      const smtp: Transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE ?? env.SMTP_PORT === 465,
        requireTLS: !(env.SMTP_SECURE ?? env.SMTP_PORT === 465), // STARTTLS is mandatory: credentials and links never travel in clear text
        auth: { user: env.SMTP_USER!, pass: env.SMTP_PASS! },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
      this.transport = async (m) => {
        await smtp.sendMail({ from: m.from, to: m.to, subject: m.subject, text: m.text, ...(m.html ? { html: m.html } : {}), ...(m.replyTo ? { replyTo: m.replyTo } : {}) });
      };
    } else if (env.MAIL_DRIVER === 'api') {
      this.transport = (m) => sendViaApi(env.MAIL_API_PROVIDER!, env.MAIL_API_KEY!, m);
    }
  }

  get isDeliveryConfigured(): boolean {
    return this.env.MAIL_DRIVER !== 'disabled';
  }

  /** Renders the standard branded layout (HTML + plain text) and sends it. */
  async sendTemplate(to: string, subject: string, content: EmailContent): Promise<void> {
    const { html, text } = renderEmail(content);
    await this.send({ to, subject, text, html });
  }

  async send(mail: OutgoingMail): Promise<void> {
    if (this.env.MAIL_DRIVER === 'disabled') {
      this.logger.warn(`Mail delivery disabled; dropped "${mail.subject}"`);
      return;
    }
    if (this.env.NODE_ENV !== 'production') {
      this.outbox.push(mail);
      if (this.outbox.length > 50) this.outbox.shift();
    }
    if (this.env.MAIL_DRIVER === 'log' && !this.transport) {
      this.logger.log(`[dev mail] to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
      return;
    }
    const message = { ...mail, from: this.env.MAIL_FROM, ...(this.env.MAIL_REPLY_TO ? { replyTo: this.env.MAIL_REPLY_TO } : {}) };
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await this.transport!(message);
        // Never log the body: it contains one-time links.
        this.logger.log(`sent "${mail.subject}" to ${mask(mail.to)}`);
        return;
      } catch (e) {
        this.logger.error(`delivery failed (attempt ${attempt}) "${mail.subject}" to ${mask(mail.to)}: ${(e as Error).message}`);
        if (attempt === 1) await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }
}

/** m***@example.com — enough to debug, without writing full addresses to logs. */
const mask = (email: string) => email.replace(/^(.).*(@.*)$/, '$1***$2');
