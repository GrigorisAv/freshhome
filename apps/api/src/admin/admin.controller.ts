import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { emailSchema } from '@freshhome/shared';
import { z } from 'zod';
import { AdminOnly, type AuthUser, CurrentUser } from '../auth/auth.decorators.js';
import { AppError } from '../common/errors.js';
import { ZodPipe } from '../common/zod.pipe.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PriceImportService } from '../prices/price-import.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdminService, SETTING_KEYS } from './admin.service.js';
import { AuditService } from './audit.service.js';

const tier = z.enum(['PERSONAL', 'FAMILY']);
const optionalDate = z.iso.datetime().nullable().optional().transform((v) => (v === undefined ? undefined : v === null ? null : new Date(v)));
const page = z.coerce.number().int().min(1).default(1);
const pageSize = z.coerce.number().int().min(1).max(100).default(25);

const listUsersQuery = z.object({ search: z.string().max(100).optional(), status: z.string().optional(), access: z.string().optional(), page, pageSize });
const createCompSchema = z.object({
  fullName: z.string().trim().min(1).max(60),
  email: emailSchema,
  tier,
  expiresAt: optionalDate,
  note: z.string().max(500).optional(),
  sendInvite: z.boolean().default(true),
  locale: z.enum(['el', 'en']).default('el'),
});
const grantSchema = z.object({ tier, expiresAt: optionalDate, note: z.string().max(500).optional() });
const updateGrantSchema = z.object({ tier: tier.optional(), expiresAt: optionalDate });
const statusSchema = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']), reason: z.string().max(500).optional() });
const priceVersionSchema = z.object({
  planId: z.uuid(),
  interval: z.enum(['MONTH', 'YEAR']),
  amountCents: z.number().int().min(0).max(100_000),
  trialDays: z.number().int().min(0).max(90),
  stripePriceId: z.string().regex(/^price_[A-Za-z0-9]+$/).nullable().optional(),
});
const updatePriceSchema = z.object({ stripePriceId: z.string().regex(/^price_[A-Za-z0-9]+$/).nullable().optional(), isActive: z.boolean().optional() });
const updatePlanSchema = z.object({ isActive: z.boolean().optional(), isPublic: z.boolean().optional(), nameEl: z.string().max(60).optional(), nameEn: z.string().max(60).optional() });
const createPlanSchema = z.object({
  code: z.string().regex(/^[A-Z0-9_]{3,40}$/),
  tier,
  nameEl: z.string().min(1).max(60),
  nameEn: z.string().min(1).max(60),
  memberLimit: z.number().int().min(1).max(20),
  isPublic: z.boolean().default(true),
});
const settingSchema = z.object({ value: z.json() });
const priceImportQuery = z.object({
  source: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{1,40}$/).default('upload'),
  attribution: z.string().trim().min(1).max(200).default('Data for Greece (PosoKanei)'),
  fileName: z.string().trim().max(200).optional(),
});

@AdminOnly()
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly priceImport: PriceImportService,
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditService,
  ) {}

  /** Supermarket price data: what is loaded, and the latest imports. */
  @Get('price-import')
  async priceStatus() {
    const [chains, products, quotes, imports, newest] = await Promise.all([
      this.prisma.priceChain.count({ where: { quotes: { some: {} } } }),
      this.prisma.priceProduct.count({ where: { quotes: { some: {} } } }),
      this.prisma.priceQuote.count(),
      this.prisma.priceImport.findMany({ orderBy: { createdAt: 'desc' }, take: 10 }),
      this.prisma.priceQuote.aggregate({ _max: { observedOn: true } }),
    ]);
    return { chains, products, quotes, pricesAsOf: newest._max.observedOn?.toISOString().slice(0, 10) ?? null, imports };
  }

  /**
   * Uploads a price file (CSV, sent as text/csv). Columns are recognised by name in Greek or
   * English; bad rows are skipped and reported. See docs/PRICE_COMPARISON.md.
   */
  @Post('price-import')
  @HttpCode(200)
  async importPrices(
    @CurrentUser() a: AuthUser,
    @Body() body: unknown,
    @Query(new ZodPipe(priceImportQuery)) q: z.output<typeof priceImportQuery>,
  ) {
    if (typeof body !== 'string' || !body.trim()) throw new AppError(400, 'PRICE_IMPORT_EMPTY', 'Send the CSV file as text/csv');
    let result;
    try {
      result = await this.priceImport.importCsv(body, { source: q.source, attribution: q.attribution, fileName: q.fileName });
    } catch (e) {
      throw new AppError(400, 'PRICE_IMPORT_FAILED', (e as Error).message.slice(0, 500));
    }
    await this.auditLog.record({ actorId: a.userId, action: 'PRICES_IMPORTED', details: { source: q.source, fileName: q.fileName ?? null, rows: result.rows, prices: result.quotes, skipped: result.skipped } });
    return result;
  }

  @Get('overview')
  overview() {
    return this.admin.overview();
  }

  @Get('users')
  users(@Query(new ZodPipe(listUsersQuery)) q: z.output<typeof listUsersQuery>) {
    return this.admin.listUsers(q);
  }

  @Get('users/:id')
  user(@CurrentUser() a: AuthUser, @Param('id') id: string) {
    return this.admin.userDetail(a.userId, id);
  }

  @Post('users/:id/status')
  @HttpCode(200)
  status(@CurrentUser() a: AuthUser, @Param('id') id: string, @Body(new ZodPipe(statusSchema)) b: z.output<typeof statusSchema>) {
    return this.admin.setStatus(a.userId, id, b.status, b.reason);
  }

  @Post('users/:id/resend-activation')
  @HttpCode(200)
  resend(@CurrentUser() a: AuthUser, @Param('id') id: string) {
    return this.admin.resendActivation(a.userId, id);
  }

  @Post('complimentary-accounts')
  createComplimentary(@CurrentUser() a: AuthUser, @Body(new ZodPipe(createCompSchema)) b: z.output<typeof createCompSchema>) {
    return this.admin.createComplimentaryAccount(a.userId, b);
  }

  @Post('users/:id/complimentary')
  grant(@CurrentUser() a: AuthUser, @Param('id') id: string, @Body(new ZodPipe(grantSchema)) b: z.output<typeof grantSchema>) {
    return this.admin.grantComplimentary(a.userId, id, b);
  }

  @Patch('grants/:grantId')
  updateGrant(@CurrentUser() a: AuthUser, @Param('grantId') grantId: string, @Body(new ZodPipe(updateGrantSchema)) b: z.output<typeof updateGrantSchema>) {
    return this.admin.updateGrant(a.userId, grantId, b);
  }

  @Post('grants/:grantId/revoke')
  @HttpCode(200)
  revokeGrant(@CurrentUser() a: AuthUser, @Param('grantId') grantId: string) {
    return this.admin.revokeGrant(a.userId, grantId);
  }

  @Get('households')
  households(@Query(new ZodPipe(z.object({ page, pageSize, search: z.string().max(100).optional() }))) q: { page: number; pageSize: number; search?: string }) {
    return this.admin.listHouseholds(q.page, q.pageSize, q.search);
  }

  @Get('plans')
  plans() {
    return this.admin.listPlans();
  }

  @Post('plans')
  createPlan(@CurrentUser() a: AuthUser, @Body(new ZodPipe(createPlanSchema)) b: z.output<typeof createPlanSchema>) {
    return this.admin.createPlan(a.userId, b);
  }

  @Patch('plans/:planId')
  updatePlan(@CurrentUser() a: AuthUser, @Param('planId') planId: string, @Body(new ZodPipe(updatePlanSchema)) b: z.output<typeof updatePlanSchema>) {
    return this.admin.updatePlan(a.userId, planId, b);
  }

  @Post('prices')
  createPrice(@CurrentUser() a: AuthUser, @Body(new ZodPipe(priceVersionSchema)) b: z.output<typeof priceVersionSchema>) {
    return this.admin.createPriceVersion(a.userId, b);
  }

  @Patch('prices/:priceId')
  updatePrice(@CurrentUser() a: AuthUser, @Param('priceId') priceId: string, @Body(new ZodPipe(updatePriceSchema)) b: z.output<typeof updatePriceSchema>) {
    return this.admin.updatePrice(a.userId, priceId, b);
  }

  @Get('settings')
  settings() {
    return this.admin.getSettings();
  }

  @Put('settings/:key')
  setSetting(@CurrentUser() a: AuthUser, @Param('key', new ZodPipe(z.enum(SETTING_KEYS))) key: (typeof SETTING_KEYS)[number], @Body(new ZodPipe(settingSchema)) b: z.output<typeof settingSchema>) {
    return this.admin.setSetting(a.userId, key, b.value as Prisma.InputJsonValue);
  }

  @Get('audit')
  audit(@Query(new ZodPipe(z.object({ page, pageSize, targetUserId: z.uuid().optional() }))) q: { page: number; pageSize: number; targetUserId?: string }) {
    return this.admin.auditLogs(q.page, q.pageSize, q.targetUserId);
  }

  @Get('finance')
  finance() {
    return this.admin.financial();
  }
}
