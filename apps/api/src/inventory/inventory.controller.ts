import { Body, Controller, Get, HttpCode, Module, Param, Patch, Post, Put } from '@nestjs/common';
import { addBatchSchema, consumeBatchSchema, discardBatchSchema, listCheckoutSchema, updateBatchSchema, updateProductRuleSchema } from '@freshhome/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { SpendingModule } from '../spending/spending.controller.js';
import { CheckoutService } from './checkout.service.js';
import { InventoryService } from './inventory.service.js';

@Controller()
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly checkouts: CheckoutService,
  ) {}

  @Get('households/:householdId/inventory')
  get(@CurrentUser() u: AuthUser, @Param('householdId') householdId: string) {
    return this.inventory.inventory(u.userId, householdId);
  }

  @Post('households/:householdId/inventory')
  add(@CurrentUser() u: AuthUser, @Param('householdId') householdId: string, @Body(new ZodPipe(addBatchSchema)) b: z.output<typeof addBatchSchema>) {
    return this.inventory.addBatch(u.userId, householdId, b);
  }

  @Patch('inventory/:batchId')
  update(@CurrentUser() u: AuthUser, @Param('batchId') batchId: string, @Body(new ZodPipe(updateBatchSchema)) b: z.output<typeof updateBatchSchema>) {
    return this.inventory.updateBatch(u.userId, batchId, b);
  }

  @Post('inventory/:batchId/consume')
  @HttpCode(200)
  consume(@CurrentUser() u: AuthUser, @Param('batchId') batchId: string, @Body(new ZodPipe(consumeBatchSchema)) b: z.output<typeof consumeBatchSchema>) {
    return this.inventory.consume(u.userId, batchId, b);
  }

  @Post('inventory/:batchId/discard')
  @HttpCode(200)
  discard(@CurrentUser() u: AuthUser, @Param('batchId') batchId: string, @Body(new ZodPipe(discardBatchSchema)) b: z.output<typeof discardBatchSchema>) {
    return this.inventory.discard(u.userId, batchId, b);
  }

  @Post('inventory-transactions/:transactionId/undo')
  @HttpCode(200)
  undo(@CurrentUser() u: AuthUser, @Param('transactionId') transactionId: string) {
    return this.inventory.undo(u.userId, transactionId);
  }

  @Put('products/:productId/minimum')
  minimum(@CurrentUser() u: AuthUser, @Param('productId') productId: string, @Body(new ZodPipe(updateProductRuleSchema)) b: z.output<typeof updateProductRuleSchema>) {
    return this.inventory.setMinimum(u.userId, productId, b.minimumQuantity);
  }

  @Post('lists/:listId/checkout')
  @HttpCode(200)
  checkout(@CurrentUser() u: AuthUser, @Param('listId') listId: string, @Body(new ZodPipe(listCheckoutSchema)) b: z.output<typeof listCheckoutSchema>) {
    return this.checkouts.checkout(u.userId, listId, b);
  }
}

@Module({ imports: [SpendingModule], controllers: [InventoryController], providers: [InventoryService, CheckoutService], exports: [InventoryService] })
export class InventoryModule {}
