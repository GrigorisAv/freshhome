import { Inject, Injectable } from '@nestjs/common';
import Stripe from 'stripe';
import { ENV, type Env } from '../config/env.js';
import { Errors } from '../common/errors.js';

/**
 * Thin holder for the Stripe SDK. Payments are "disabled" until STRIPE_SECRET_KEY
 * is set; live keys additionally require STRIPE_LIVE_MODE_APPROVED=true (checked
 * at boot in loadEnv). No card data ever touches this server — Stripe Checkout
 * and the Customer Portal collect it.
 */
@Injectable()
export class StripeService {
  private instance: Stripe | null = null;

  constructor(@Inject(ENV) private readonly env: Env) {}

  get mode(): Env['stripeMode'] {
    return this.env.stripeMode;
  }

  get client(): Stripe {
    if (!this.env.STRIPE_SECRET_KEY) throw Errors.billingNotConfigured();
    this.instance ??= new Stripe(this.env.STRIPE_SECRET_KEY, {
      appInfo: { name: 'FreshHome', version: '0.2.0' },
      maxNetworkRetries: 2,
    });
    return this.instance;
  }

  /** Verifies the Stripe-Signature header against the raw request body. */
  constructEvent(rawBody: Buffer, signature: string | undefined): Stripe.Event {
    if (!this.env.STRIPE_WEBHOOK_SECRET || !this.env.STRIPE_SECRET_KEY) throw Errors.billingNotConfigured();
    if (!signature) throw Errors.webhookSignature();
    try {
      return this.client.webhooks.constructEvent(rawBody, signature, this.env.STRIPE_WEBHOOK_SECRET);
    } catch {
      throw Errors.webhookSignature();
    }
  }
}
