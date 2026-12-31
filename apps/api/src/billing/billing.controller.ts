import { Body, Controller, Get, Headers, HttpCode, Inject, Post, Query, Req } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { checkoutSchema, portalSchema } from '@freshhome/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser, Public } from '../auth/auth.decorators.js';
import { ENV, type Env } from '../config/env.js';
import { Errors } from '../common/errors.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { BillingService } from './billing.service.js';
import { EntitlementService } from './entitlement.service.js';
import { FamilyAccessService } from './family-access.service.js';
import { StripeService } from './stripe.service.js';

@Controller('billing')
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly entitlements: EntitlementService,
    private readonly stripe: StripeService,
    private readonly family: FamilyAccessService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** With billing switched off (private app) every payment endpoint is simply not there. */
  private requireBilling(): void {
    if (!this.env.BILLING_ENABLED) throw Errors.notFound();
  }

  /** Public pricing (complimentary plans are never public). */
  @Public()
  @Get('plans')
  plans(@Query('locale') locale?: string) {
    if (!this.env.BILLING_ENABLED) return [];
    return this.billing.publicPlans(locale === 'en' ? 'en' : 'el');
  }

  @Public()
  @Get('status')
  status() {
    return { payments: this.env.BILLING_ENABLED ? this.stripe.mode : 'disabled', billingEnabled: this.env.BILLING_ENABLED };
  }

  /** The server's authoritative view of what this account may use. */
  @Get('entitlement')
  entitlement(@CurrentUser() user: AuthUser) {
    return this.entitlements.forUser(user.userId);
  }

  @Post('checkout')
  @HttpCode(200)
  checkout(@CurrentUser() user: AuthUser, @Body(new ZodPipe(checkoutSchema)) body: z.output<typeof checkoutSchema>) {
    this.requireBilling();
    return this.billing.createCheckout(user.userId, body.priceId);
  }

  /** Stripe Customer Portal: payment methods, plan changes (with proration preview), cancellation, invoices. */
  @Post('portal')
  @HttpCode(200)
  portal(@CurrentUser() user: AuthUser, @Body(new ZodPipe(portalSchema)) body: z.output<typeof portalSchema>) {
    this.requireBilling();
    return this.billing.createPortal(user.userId, body.flow);
  }

  /** What a switch to Personal would mean for this household — shown to the owner before anything changes. */
  @Get('downgrade-preview')
  downgradePreview(@CurrentUser() user: AuthUser, @Query('householdId', new ZodPipe(z.uuid())) householdId: string) {
    this.requireBilling();
    return this.family.preview(user.userId, householdId);
  }

  @Get('invoices')
  invoices(@CurrentUser() user: AuthUser) {
    this.requireBilling();
    return this.billing.invoices(user.userId);
  }

  @Public()
  @SkipThrottle()
  @Post('webhook')
  @HttpCode(200)
  async webhook(@Req() req: RawBodyRequest<Request>, @Headers('stripe-signature') signature?: string) {
    this.requireBilling();
    if (!req.rawBody) throw Errors.webhookSignature();
    const event = this.stripe.constructEvent(req.rawBody, signature);
    const r = await this.billing.handleEvent(event);
    return { received: true, duplicate: r.duplicate };
  }
}
