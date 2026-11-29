import { Body, Controller, Get, Module, Param, Post, Put, Query } from '@nestjs/common';
import { allergenWatchSchema, linkBarcodeSchema } from '@freshhome/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { InventoryModule } from '../inventory/inventory.controller.js';
import { NutritionService } from './nutrition.service.js';
import { OffClient } from './off.client.js';

@Controller()
export class NutritionController {
  constructor(private readonly nutrition: NutritionService) {}

  @Get('households/:householdId/products/lookup')
  lookup(@CurrentUser() u: AuthUser, @Param('householdId') householdId: string, @Query('code', new ZodPipe(z.string().trim().min(1).max(32))) code: string) {
    return this.nutrition.lookup(u.userId, householdId, code);
  }

  @Post('households/:householdId/barcodes')
  link(@CurrentUser() u: AuthUser, @Param('householdId') householdId: string, @Body(new ZodPipe(linkBarcodeSchema)) b: z.output<typeof linkBarcodeSchema>) {
    return this.nutrition.link(u.userId, householdId, b);
  }

  @Get('households/:householdId/nutrition')
  overview(@CurrentUser() u: AuthUser, @Param('householdId') householdId: string) {
    return this.nutrition.overview(u.userId, householdId);
  }

  @Get('me/allergen-watch')
  getWatch(@CurrentUser() u: AuthUser) {
    return this.nutrition.getWatch(u.userId);
  }

  @Put('me/allergen-watch')
  setWatch(@CurrentUser() u: AuthUser, @Body(new ZodPipe(allergenWatchSchema)) b: z.output<typeof allergenWatchSchema>) {
    return this.nutrition.setWatch(u.userId, b.consent, b.allergens);
  }
}

@Module({ imports: [InventoryModule], controllers: [NutritionController], providers: [NutritionService, OffClient], exports: [OffClient] })
export class NutritionModule {}
