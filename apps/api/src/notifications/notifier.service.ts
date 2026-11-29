import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PushPayload } from '@freshhome/shared';
import webpush from 'web-push';
import { ENV, type Env } from '../config/env.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export type PushSender = (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string) => Promise<{ statusCode: number }>;

/**
 * Delivers a notification: always to the in-app inbox, and as Web Push to every
 * browser the user enabled (when VAPID keys are configured). Expired endpoints
 * (404/410) are removed. Push content is short and never includes prices or health data.
 */
@Injectable()
export class NotifierService {
  private readonly log = new Logger('Notifier');
  /** Replaceable in tests; defaults to the real web-push sender. */
  sender: PushSender;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {
    if (env.WEB_PUSH_PUBLIC_KEY && env.WEB_PUSH_PRIVATE_KEY) {
      webpush.setVapidDetails(env.WEB_PUSH_SUBJECT, env.WEB_PUSH_PUBLIC_KEY, env.WEB_PUSH_PRIVATE_KEY);
    }
    this.sender = (sub, payload) => webpush.sendNotification(sub, payload, { TTL: 12 * 3600, urgency: 'normal' });
  }

  get pushConfigured(): boolean {
    return !!(this.env.WEB_PUSH_PUBLIC_KEY && this.env.WEB_PUSH_PRIVATE_KEY);
  }

  get publicKey(): string | null {
    return this.pushConfigured ? this.env.WEB_PUSH_PUBLIC_KEY! : null;
  }

  async notify(input: { userId: string; householdId?: string | null; kind: string; title: string; body: string; url: string; data?: Record<string, unknown> }): Promise<{ id: string; pushed: number }> {
    const n = await this.prisma.notification.create({
      data: {
        userId: input.userId,
        householdId: input.householdId ?? null,
        kind: input.kind,
        title: input.title.slice(0, 160),
        body: input.body.slice(0, 500),
        data: { ...(input.data ?? {}), url: input.url } as Prisma.InputJsonValue,
      },
    });
    const pushed = await this.push(input.userId, { title: input.title, body: input.body, url: input.url, tag: input.kind });
    return { id: n.id, pushed };
  }

  async push(userId: string, payload: PushPayload): Promise<number> {
    if (!this.pushConfigured) return 0;
    const subs = await this.prisma.pushSubscription.findMany({ where: { userId } });
    let ok = 0;
    for (const s of subs) {
      try {
        await this.sender({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload));
        ok += 1;
        await this.prisma.pushSubscription.update({ where: { id: s.id }, data: { lastUsedAt: new Date() } });
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await this.prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
        } else {
          this.log.warn(`push failed (${status ?? 'network'}) for subscription ${s.id}`);
        }
      }
    }
    return ok;
  }
}
