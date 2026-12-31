import { Controller, Get, Module, Param } from '@nestjs/common';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PriceImportService } from './price-import.service.js';
import { PricesService } from './prices.service.js';

@Controller()
export class PricesController {
  constructor(private readonly prices: PricesService) {}

  /** Which supermarket chain is cheapest for this list's items, with substitutes for missing products. */
  @Get('lists/:listId/price-comparison')
  compare(@CurrentUser() u: AuthUser, @Param('listId', new ZodPipe(z.uuid())) listId: string) {
    return this.prices.compareList(u.userId, listId);
  }
}

@Module({ controllers: [PricesController], providers: [PricesService, PriceImportService], exports: [PriceImportService] })
export class PricesModule {}
