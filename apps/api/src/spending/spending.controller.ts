import { Body, Controller, Delete, Get, Module, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { addPurchaseSchema, setBudgetSchema, spendingQuerySchema, updatePurchaseSchema } from '@freshhome/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { SpendingService } from './spending.service.js';

@Controller()
export class SpendingController {
  constructor(private readonly spending: SpendingService) {}

  @Get('households/:householdId/spending')
  summary(@CurrentUser() u: AuthUser, @Param('householdId') householdId: string, @Query(new ZodPipe(spendingQuerySchema)) q: z.output<typeof spendingQuerySchema>) {
    return this.spending.summary(u.userId, householdId, q.period, q.offset);
  }

  @Put('households/:householdId/budget')
  budget(@CurrentUser() u: AuthUser, @Param('householdId') householdId: string, @Body(new ZodPipe(setBudgetSchema)) b: z.output<typeof setBudgetSchema>) {
    return this.spending.setBudget(u.userId, householdId, b.period, b.amountCents);
  }

  @Post('households/:householdId/purchases')
  add(@CurrentUser() u: AuthUser, @Param('householdId') householdId: string, @Body(new ZodPipe(addPurchaseSchema)) b: z.output<typeof addPurchaseSchema>) {
    return this.spending.addPurchase(u.userId, householdId, b);
  }

  @Patch('purchases/:id')
  update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(updatePurchaseSchema)) b: z.output<typeof updatePurchaseSchema>) {
    return this.spending.updatePurchase(u.userId, id, b);
  }

  @Delete('purchases/:id')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.spending.deletePurchase(u.userId, id);
  }
}

@Module({ controllers: [SpendingController], providers: [SpendingService], exports: [SpendingService] })
export class SpendingModule {}
