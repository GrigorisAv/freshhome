import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PublicPlanDto } from '@freshhome/shared';
import type Stripe from 'stripe';
import { ENV, type Env } from '../config/env.js';
import { Errors } from '../common/errors.js';
import type { Prisma, SubscriptionStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EntitlementService, trialEmailHash } from './entitlement.service.js';
import { FamilyAccessService } from './family-access.service.js';
import { StripeService } from './stripe.service.js';

type Obj = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' ? v : v && typeof v === 'object' && 'id' in v ? String((v as Obj).id) : null);
const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);
const date = (v: unknown): Date | null => (typeof v === 'number' ? new Date(v * 1000) : null);

const STATUS_MAP: Record<string, SubscriptionStatus> = {
  incomplete: 'INCOMPLETE',
  incomplete_expired: 'INCOMPLETE_EXPIRED',
  trialing: 'TRIALING',
  active: 'ACTIVE',
  past_due: 'PAST_DUE',
  unpaid: 'UNPAID',
  canceled: 'CANCELED',
  paused: 'PAUSED',
};

@Injectable()
export class BillingService {
  private readonly logger = new Logger('Billing');

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
    private readonly entitlements: EntitlementService,
    private readonly family: FamilyAccessService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // ---------------------------------------------------------------- catalog

  async publicPlans(locale: 'el' | 'en'): Promise<PublicPlanDto[]> {
    const plans = await this.prisma.subscriptionPlan.findMany({
      where: { isPublic: true, isActive: true },
      include: { prices: { where: { isActive: true }, orderBy: [{ interval: 'asc' }, { version: 'desc' }] } },
      orderBy: { sortOrder: 'asc' },
    });
    return plans.map((p) => {
      // Latest active version per interval.
      const byInterval = new Map<string, (typeof p.prices)[number]>();
      for (const price of p.prices) if (!byInterval.has(price.interval)) byInterval.set(price.interval, price);
      return {
        code: p.code,
        tier: p.tier,
        name: locale === 'el' ? p.nameEl : p.nameEn,
        memberLimit: p.memberLimit,
        prices: [...byInterval.values()].map((pr) => ({
          id: pr.id,
          interval: pr.interval,
          amountCents: pr.amountCents,
          currency: pr.currency,
          trialDays: pr.trialDays,
          purchasable: !!pr.stripePriceId && this.stripe.mode !== 'disabled',
        })),
      };
    });
  }

  // ---------------------------------------------------------------- checkout & portal

  private async customerFor(userId: string): Promise<string> {
    const existing = await this.prisma.stripeCustomer.findUnique({ where: { userId } });
    if (existing) return existing.stripeCustomerId;
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const customer = await this.stripe.client.customers.create(
      { email: user.email, name: user.displayName, preferred_locales: [user.locale], metadata: { userId } },
      { idempotencyKey: `customer:${userId}` },
    );
    await this.prisma.stripeCustomer.create({ data: { userId, stripeCustomerId: customer.id } });
    return customer.id;
  }

  async createCheckout(userId: string, priceId: string): Promise<{ url: string; trialDays: number }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.emailVerifiedAt) throw Errors.emailNotVerified();
    const own = await this.entitlements.ownEntitlement(userId);
    if (own.access !== 'RESTRICTED' || own.subscription) throw Errors.alreadySubscribed();
    const price = await this.prisma.planPrice.findUnique({ where: { id: priceId }, include: { plan: true } });
    if (!price || !price.isActive || !price.plan.isActive || !price.plan.isPublic) throw Errors.priceNotConfigured();
    if (!price.stripePriceId) throw Errors.priceNotConfigured();

    const customer = await this.customerFor(userId);
    const trialDays = (await this.entitlements.isTrialEligible(userId, user.email)) ? price.trialDays : 0;
    const ownedHousehold = await this.prisma.householdMember.findFirst({ where: { userId, role: 'OWNER' }, orderBy: { joinedAt: 'asc' } });
    const base = this.env.APP_PUBLIC_URL.replace(/\/$/, '');
    const metadata = { userId, planId: price.planId, priceId: price.id, householdId: ownedHousehold?.householdId ?? '' };

    const session = await this.stripe.client.checkout.sessions.create(
      {
        mode: 'subscription',
        customer,
        client_reference_id: userId,
        line_items: [{ price: price.stripePriceId, quantity: 1 }],
        // Collect a payment method even for the free trial (it converts automatically unless cancelled).
        payment_method_collection: 'always',
        subscription_data: {
          metadata,
          ...(trialDays > 0
            ? { trial_period_days: trialDays, trial_settings: { end_behavior: { missing_payment_method: 'cancel' } } }
            : {}),
        },
        metadata,
        locale: user.locale === 'el' ? 'el' : 'en',
        allow_promotion_codes: true,
        billing_address_collection: 'auto',
        success_url: `${base}/billing?checkout=success`,
        cancel_url: `${base}/billing?checkout=cancelled`,
      },
      { idempotencyKey: `checkout:${userId}:${price.id}:${Math.floor(Date.now() / 60_000)}` },
    );
    if (!session.url) throw Errors.billingNotConfigured();
    return { url: session.url, trialDays };
  }

  async createPortal(userId: string, flow?: 'switch_plan'): Promise<{ url: string }> {
    const customer = await this.prisma.stripeCustomer.findUnique({ where: { userId } });
    if (!customer) throw Errors.noBillingAccount();
    // "Change plan" opens Stripe directly on the plan switch for the live subscription (Stripe shows any proration).
    const sub =
      flow === 'switch_plan'
        ? await this.prisma.subscription.findFirst({ where: { userId, status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE'] } }, orderBy: { createdAt: 'desc' } })
        : null;
    const session = await this.stripe.client.billingPortal.sessions.create({
      customer: customer.stripeCustomerId,
      return_url: `${this.env.APP_PUBLIC_URL.replace(/\/$/, '')}/billing`,
      ...(sub ? { flow_data: { type: 'subscription_update' as const, subscription_update: { subscription: sub.stripeSubscriptionId } } } : {}),
    });
    return { url: session.url };
  }

  async invoices(userId: string) {
    return this.prisma.paymentRecord.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { stripeInvoiceId: true, amountCents: true, amountRefundedCents: true, currency: true, status: true, paidAt: true, hostedInvoiceUrl: true, createdAt: true },
    });
  }

  // ---------------------------------------------------------------- webhooks

  /**
   * Idempotent, order-tolerant webhook processing. The event id is recorded first;
   * duplicates that were already processed are acknowledged without side effects.
   * Failures are recorded and re-thrown so Stripe retries.
   */
  async handleEvent(event: Stripe.Event): Promise<{ duplicate: boolean }> {
    const prior = await this.prisma.billingEvent.findUnique({ where: { id: event.id } });
    if (prior?.processedAt) return { duplicate: true };
    if (!prior) {
      try {
        await this.prisma.billingEvent.create({
          data: { id: event.id, type: event.type, livemode: event.livemode, stripeCreatedAt: new Date(event.created * 1000) },
        });
      } catch {
        // Concurrent delivery of the same event: the other request owns it.
        return { duplicate: true };
      }
    }
    try {
      if (event.livemode && this.stripe.mode !== 'live') {
        this.logger.warn(`Ignoring live-mode event ${event.id} while running in ${this.stripe.mode} mode`);
      } else {
        await this.apply(event);
      }
      await this.prisma.billingEvent.update({ where: { id: event.id }, data: { processedAt: new Date(), error: null } });
      return { duplicate: false };
    } catch (e) {
      await this.prisma.billingEvent.update({ where: { id: event.id }, data: { error: String(e instanceof Error ? e.message : e).slice(0, 1000) } });
      throw e;
    }
  }

  private async apply(event: Stripe.Event): Promise<void> {
    const obj = event.data.object as unknown as Obj;
    const at = new Date(event.created * 1000);
    switch (event.type) {
      case 'checkout.session.completed':
        return this.onCheckoutCompleted(obj);
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
      case 'customer.subscription.paused':
      case 'customer.subscription.resumed':
        return this.upsertSubscription(obj, at);
      case 'customer.subscription.trial_will_end':
        await this.upsertSubscription(obj, at);
        return this.notifySubscriber(obj, 'TRIAL_ENDING');
      case 'invoice.paid':
      case 'invoice.payment_succeeded':
        return this.upsertInvoice(obj, 'PAID', event.livemode);
      case 'invoice.payment_failed':
        await this.upsertInvoice(obj, 'FAILED', event.livemode);
        return this.notifyByCustomer(str(obj['customer']), 'PAYMENT_FAILED');
      case 'charge.refunded':
        return this.onRefund(obj);
      case 'charge.dispute.created':
        return this.onDispute(obj);
      case 'payout.created':
      case 'payout.updated':
      case 'payout.paid':
      case 'payout.failed':
      case 'payout.canceled':
        return this.upsertPayout(obj, event.livemode);
      default:
        return;
    }
  }

  private async userIdForCustomer(customerId: string | null, metadata?: Obj): Promise<string | null> {
    const fromMeta = metadata && typeof metadata['userId'] === 'string' ? (metadata['userId'] as string) : null;
    if (fromMeta) return fromMeta;
    if (!customerId) return null;
    return (await this.prisma.stripeCustomer.findUnique({ where: { stripeCustomerId: customerId } }))?.userId ?? null;
  }

  private async onCheckoutCompleted(s: Obj): Promise<void> {
    const userId = str(s['client_reference_id']);
    const customer = str(s['customer']);
    if (userId && customer) {
      await this.prisma.stripeCustomer.upsert({ where: { userId }, create: { userId, stripeCustomerId: customer }, update: {} });
    }
    // Access is granted by the subscription events, never by this redirect-adjacent event alone.
  }

  async upsertSubscription(s: Obj, eventAt: Date): Promise<void> {
    const stripeSubscriptionId = str(s['id'])!;
    const metadata = (s['metadata'] ?? {}) as Obj;
    const userId = await this.userIdForCustomer(str(s['customer']), metadata);
    if (!userId) throw new Error(`No user for subscription ${stripeSubscriptionId}`);

    const items = ((s['items'] as Obj | undefined)?.['data'] as Obj[] | undefined) ?? [];
    const item = items[0] ?? {};
    const stripePriceId = str(item['price']);
    const price = stripePriceId ? await this.prisma.planPrice.findUnique({ where: { stripePriceId } }) : null;
    const planId = price?.planId ?? (typeof metadata['planId'] === 'string' ? (metadata['planId'] as string) : null);
    if (!planId) throw new Error(`Unknown price ${stripePriceId} on ${stripeSubscriptionId}`);

    const status = STATUS_MAP[String(s['status'])] ?? 'INCOMPLETE';
    // Newer API versions put the period on the item; older ones on the subscription.
    const periodStart = date(s['current_period_start']) ?? date(item['current_period_start']);
    const periodEnd = date(s['current_period_end']) ?? date(item['current_period_end']);
    const existing = await this.prisma.subscription.findUnique({ where: { stripeSubscriptionId } });
    if (existing && existing.lastEventAt > eventAt) return; // out-of-order: a newer state is already stored

    // Compare the owner's plan before and after, so a family that loses (or regains) Family is handled.
    const previous = await this.family.before(userId);
    const delinquent = status === 'PAST_DUE' || status === 'UNPAID';
    const data = {
      userId,
      planId,
      priceId: price?.id ?? null,
      householdId: (typeof metadata['householdId'] === 'string' && metadata['householdId']) || existing?.householdId || null,
      status,
      cancelAtPeriodEnd: s['cancel_at_period_end'] === true,
      trialStart: date(s['trial_start']),
      trialEnd: date(s['trial_end']),
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      canceledAt: date(s['canceled_at']),
      endedAt: date(s['ended_at']),
      pastDueSince: delinquent ? (existing?.pastDueSince ?? eventAt) : null,
      lastEventAt: eventAt,
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.subscription.upsert({ where: { stripeSubscriptionId }, create: { stripeSubscriptionId, ...data }, update: data });
      if (data.trialStart) {
        const user = await tx.user.findUnique({ where: { id: userId } });
        if (user) await tx.trialUsage.upsert({ where: { emailHash: trialEmailHash(user.email) }, create: { emailHash: trialEmailHash(user.email) }, update: {} });
      }
    });
    await this.family.afterChange(userId, previous);
  }

  private invoiceSubscriptionId(inv: Obj): string | null {
    const direct = str(inv['subscription']);
    if (direct) return direct;
    const parent = inv['parent'] as Obj | null | undefined;
    const details = parent?.['subscription_details'] as Obj | undefined;
    return str(details?.['subscription']);
  }

  private invoicePaymentIntent(inv: Obj): string | null {
    const direct = str(inv['payment_intent']);
    if (direct) return direct;
    const payments = ((inv['payments'] as Obj | undefined)?.['data'] as Obj[] | undefined) ?? [];
    const payment = payments[0]?.['payment'] as Obj | undefined;
    return str(payment?.['payment_intent']);
  }

  private async upsertInvoice(inv: Obj, status: 'PAID' | 'FAILED', livemode: boolean): Promise<void> {
    const stripeInvoiceId = str(inv['id'])!;
    const userId = await this.userIdForCustomer(str(inv['customer']));
    const amount = status === 'PAID' ? (num(inv['amount_paid']) ?? 0) : (num(inv['amount_due']) ?? 0);
    const taxes = (inv['total_taxes'] as Array<{ amount: number }> | undefined)?.reduce((s, t) => s + t.amount, 0) ?? num(inv['tax']);
    const data = {
      userId,
      stripeSubscriptionId: this.invoiceSubscriptionId(inv),
      stripePaymentIntentId: this.invoicePaymentIntent(inv),
      amountCents: amount,
      taxCents: taxes ?? null,
      currency: String(inv['currency'] ?? 'eur').toUpperCase(),
      status,
      paidAt: status === 'PAID' ? (date((inv['status_transitions'] as Obj | undefined)?.['paid_at']) ?? new Date()) : null,
      hostedInvoiceUrl: (inv['hosted_invoice_url'] as string | null | undefined) ?? null,
      livemode,
    };
    const existing = await this.prisma.paymentRecord.findUnique({ where: { stripeInvoiceId } });
    // A later failure notice must not overwrite a recorded payment.
    if (existing?.status === 'PAID' && status === 'FAILED') return;
    await this.prisma.paymentRecord.upsert({ where: { stripeInvoiceId }, create: { stripeInvoiceId, ...data }, update: data });
  }

  private async onRefund(charge: Obj): Promise<void> {
    const pi = str(charge['payment_intent']);
    if (!pi) return;
    const refunded = num(charge['amount_refunded']) ?? 0;
    const amount = num(charge['amount']) ?? 0;
    await this.prisma.paymentRecord.updateMany({
      where: { stripePaymentIntentId: pi },
      data: { amountRefundedCents: refunded, status: refunded >= amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED' },
    });
  }

  private async onDispute(dispute: Obj): Promise<void> {
    const pi = str(dispute['payment_intent']);
    if (pi) await this.prisma.paymentRecord.updateMany({ where: { stripePaymentIntentId: pi }, data: { status: 'DISPUTED' } });
  }

  private async upsertPayout(p: Obj, livemode: boolean): Promise<void> {
    const id = str(p['id'])!;
    const data = {
      amountCents: num(p['amount']) ?? 0,
      currency: String(p['currency'] ?? 'eur').toUpperCase(),
      status: String(p['status'] ?? 'unknown'),
      arrivalDate: date(p['arrival_date']),
      failureMessage: (p['failure_message'] as string | null | undefined) ?? null,
      livemode,
    };
    await this.prisma.payoutRecord.upsert({ where: { id }, create: { id, ...data }, update: data });
  }

  private async notifySubscriber(s: Obj, kind: 'TRIAL_ENDING'): Promise<void> {
    const userId = await this.userIdForCustomer(str(s['customer']), (s['metadata'] ?? {}) as Obj);
    if (!userId) return;
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return;
    const trialEnd = date(s['trial_end']);
    const when = trialEnd ? new Intl.DateTimeFormat('en-GB', { timeZone: user.timezone, day: '2-digit', month: '2-digit', year: 'numeric' }).format(trialEnd) : '';
    const recent = await this.prisma.notification.findFirst({ where: { userId, kind: 'TRIAL_REMINDER', createdAt: { gt: new Date(Date.now() - 36 * 3600_000) } } });
    if (recent) return; // the scheduler's 3-day reminder already said this
    const el = user.locale === 'el';
    await this.prisma.notification.create({
      data: {
        userId,
        kind,
        title: el ? 'Η δωρεάν δοκιμή σας λήγει σύντομα' : 'Your free trial ends soon',
        body: el
          ? `Η δοκιμή λήγει στις ${when}. Αν δεν την ακυρώσετε, η συνδρομή θα ανανεωθεί αυτόματα.`
          : `Your trial ends on ${when}. Unless you cancel, your subscription renews automatically.`,
        data: { trialEnd: trialEnd?.toISOString() ?? null, url: '/billing' } as Prisma.InputJsonValue,
      },
    });
  }

  private async notifyByCustomer(customerId: string | null, kind: 'PAYMENT_FAILED'): Promise<void> {
    const userId = await this.userIdForCustomer(customerId);
    if (!userId) return;
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return;
    const el = user.locale === 'el';
    await this.prisma.notification.create({
      data: {
        userId,
        kind,
        title: el ? 'Η πληρωμή δεν ολοκληρώθηκε' : 'Payment failed',
        body: el
          ? `Ενημερώστε τον τρόπο πληρωμής σας. Η πρόσβαση συνεχίζεται για ${this.env.PAYMENT_GRACE_DAYS} ημέρες.`
          : `Please update your payment method. Access continues for ${this.env.PAYMENT_GRACE_DAYS} days.`,
      },
    });
  }
}
