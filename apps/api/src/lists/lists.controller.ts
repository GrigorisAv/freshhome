import { Body, Controller, Get, HttpCode, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { addItemSchema, createListSchema, duplicateListSchema, updateItemSchema, updateListSchema } from '@freshhome/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { InventoryModule } from '../inventory/inventory.controller.js';
import { ListsService } from './lists.service.js';

@Controller()
export class ListsController {
  constructor(private readonly lists: ListsService) {}

  @Get('households/:householdId/lists')
  all(@CurrentUser() u: AuthUser, @Param('householdId') householdId: string) {
    return this.lists.lists(u.userId, householdId);
  }

  @Post('households/:householdId/lists')
  create(@CurrentUser() u: AuthUser, @Param('householdId') householdId: string, @Body(new ZodPipe(createListSchema)) b: z.output<typeof createListSchema>) {
    return this.lists.create(u.userId, householdId, b.name);
  }

  @Get('households/:householdId/item-suggestions')
  suggest(@CurrentUser() u: AuthUser, @Param('householdId') householdId: string, @Query('q', new ZodPipe(z.string().max(60).default(''))) q: string) {
    return this.lists.suggestions(u.userId, householdId, q);
  }

  @Get('lists/:listId')
  get(@CurrentUser() u: AuthUser, @Param('listId') listId: string) {
    return this.lists.get(u.userId, listId);
  }

  @Patch('lists/:listId')
  update(@CurrentUser() u: AuthUser, @Param('listId') listId: string, @Body(new ZodPipe(updateListSchema)) b: z.output<typeof updateListSchema>) {
    return this.lists.update(u.userId, listId, b);
  }

  @Post('lists/:listId/duplicate')
  duplicate(@CurrentUser() u: AuthUser, @Param('listId') listId: string, @Body(new ZodPipe(duplicateListSchema)) b: z.output<typeof duplicateListSchema>) {
    return this.lists.duplicate(u.userId, listId, b.name);
  }

  @Post('lists/:listId/items')
  addItem(@CurrentUser() u: AuthUser, @Param('listId') listId: string, @Body(new ZodPipe(addItemSchema)) b: z.output<typeof addItemSchema>) {
    return this.lists.addItem(u.userId, listId, b);
  }

  @Post('lists/:listId/clear-purchased')
  @HttpCode(200)
  clear(@CurrentUser() u: AuthUser, @Param('listId') listId: string) {
    return this.lists.clearPurchased(u.userId, listId);
  }

  @Patch('list-items/:itemId')
  updateItem(@CurrentUser() u: AuthUser, @Param('itemId') itemId: string, @Body(new ZodPipe(updateItemSchema)) b: z.output<typeof updateItemSchema>) {
    return this.lists.updateItem(u.userId, itemId, b);
  }
}

@Module({ imports: [InventoryModule], controllers: [ListsController], providers: [ListsService] })
export class ListsModule {}
