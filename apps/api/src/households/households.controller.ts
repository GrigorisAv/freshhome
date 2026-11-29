import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  createHouseholdSchema,
  createInvitationSchema,
  joinHouseholdSchema,
  updateHouseholdSchema,
  updateMemberRoleSchema,
} from '@freshhome/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { HouseholdsService } from './households.service.js';

const transferSchema = z.object({ userId: z.uuid() });
const CODE_LIMIT = { default: { limit: Number(process.env['AUTH_THROTTLE_LIMIT'] ?? 10), ttl: 60_000 } };

@Controller('households')
export class HouseholdsController {
  constructor(private readonly households: HouseholdsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.households.listForUser(user.userId);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(new ZodPipe(createHouseholdSchema)) body: z.output<typeof createHouseholdSchema>) {
    return this.households.create(user.userId, body);
  }

  /** Brute-force protection: invitation codes are throttled like credentials. */
  @Throttle(CODE_LIMIT)
  @Post('join')
  @HttpCode(200)
  join(@CurrentUser() user: AuthUser, @Body(new ZodPipe(joinHouseholdSchema)) body: z.output<typeof joinHouseholdSchema>) {
    return this.households.join(user.userId, body.code);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.households.get(user.userId, id);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodPipe(updateHouseholdSchema)) body: z.output<typeof updateHouseholdSchema>) {
    return this.households.update(user.userId, id, body);
  }

  // invitations (owner only)

  @Throttle(CODE_LIMIT)
  @Post(':id/invitations')
  invite(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodPipe(createInvitationSchema)) body: z.output<typeof createInvitationSchema>,
  ) {
    return this.households.createInvitation(user.userId, id, body);
  }

  @Get(':id/invitations')
  invitations(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.households.listInvitations(user.userId, id);
  }

  @Delete(':id/invitations/:invitationId')
  @HttpCode(204)
  revokeInvitation(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('invitationId') invitationId: string) {
    return this.households.revokeInvitation(user.userId, id, invitationId);
  }

  @Throttle(CODE_LIMIT)
  @Post(':id/invitations/:invitationId/resend')
  @HttpCode(200)
  resendInvitation(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('invitationId') invitationId: string) {
    return this.households.resendInvitation(user.userId, id, invitationId);
  }

  // membership

  @Patch(':id/members/:userId')
  updateRole(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('userId') memberId: string,
    @Body(new ZodPipe(updateMemberRoleSchema)) body: z.output<typeof updateMemberRoleSchema>,
  ) {
    return this.households.updateMemberRole(user.userId, id, memberId, body.role);
  }

  @Post(':id/transfer-ownership')
  @HttpCode(200)
  transfer(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodPipe(transferSchema)) body: z.output<typeof transferSchema>) {
    return this.households.transferOwnership(user.userId, id, body.userId);
  }

  @Delete(':id/membership')
  @HttpCode(204)
  leave(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.households.leave(user.userId, id);
  }

  @Delete(':id/members/:userId')
  @HttpCode(204)
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('userId') memberId: string) {
    return this.households.removeMember(user.userId, id, memberId);
  }
}
