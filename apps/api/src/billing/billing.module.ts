import { Global, Module } from '@nestjs/common';
import { BillingController } from './billing.controller.js';
import { BillingService } from './billing.service.js';
import { EntitlementService } from './entitlement.service.js';
import { FamilyAccessService } from './family-access.service.js';
import { StripeService } from './stripe.service.js';

@Global()
@Module({
  controllers: [BillingController],
  providers: [BillingService, EntitlementService, StripeService, FamilyAccessService],
  exports: [BillingService, EntitlementService, StripeService, FamilyAccessService],
})
export class BillingModule {}
