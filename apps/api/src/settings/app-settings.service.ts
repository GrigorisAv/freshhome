import { Controller, Get, Inject, Injectable } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../auth/auth.decorators.js';
import { LEGAL_OPERATOR_FIELDS, LEGAL_REQUIRED_FIELDS, LEGAL_VERSIONS, type LegalInfoDto, type LegalOperatorDto } from '@freshhome/shared';
import { ENV, type Env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface PublicAppConfig {
  maintenance: { enabled: boolean; message: string };
  registrationOpen: boolean;
  /** Subscriptions switched on? Off: a private app, the PWA hides every plan and payment screen. */
  billingEnabled: boolean;
  announcement: string;
  support: { email: string };
  legal: { privacyUrl: string; termsUrl: string };
}

const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * Admin-editable platform settings, enforced server-side. Cached briefly; the admin
 * service invalidates the cache on every change so it takes effect immediately.
 */
@Injectable()
export class AppSettingsService {
  private cache: { at: number; value: PublicAppConfig } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  invalidate(): void {
    this.cache = null;
  }

  async config(): Promise<PublicAppConfig> {
    if (this.cache && Date.now() - this.cache.at < 15_000) return this.cache.value;
    const rows = await this.prisma.appSetting.findMany({
      where: { key: { in: ['maintenance', 'registration', 'announcement', 'support', 'legal'] } },
    });
    const s = Object.fromEntries(rows.map((r) => [r.key, obj(r.value)]));
    const value: PublicAppConfig = {
      maintenance: { enabled: s['maintenance']?.['enabled'] === true, message: str(s['maintenance']?.['message']) },
      // Until the administrator decides, a private app (billing off) is invite-only: only people
      // with a pending e-mail invitation can sign up. A paid app is open by default.
      registrationOpen: typeof s['registration']?.['open'] === 'boolean' ? s['registration']['open'] === true : this.env.BILLING_ENABLED,
      billingEnabled: this.env.BILLING_ENABLED,
      announcement: str(s['announcement']?.['text']),
      support: { email: str(s['support']?.['email']) },
      legal: { privacyUrl: str(s['legal']?.['privacyUrl']), termsUrl: str(s['legal']?.['termsUrl']) },
    };
    this.cache = { at: Date.now(), value };
    return value;
  }

  /** Operator details for the legal texts, exactly as the administrator entered them (never invented). */
  async legal(): Promise<LegalInfoDto> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: 'legal' } });
    const v = obj(row?.value);
    const operator = Object.fromEntries(LEGAL_OPERATOR_FIELDS.map((k) => [k, str(v[k]).trim()])) as unknown as LegalOperatorDto;
    return { operator, versions: LEGAL_VERSIONS, missing: LEGAL_REQUIRED_FIELDS.filter((k) => !operator[k]) };
  }
}

@Public()
@SkipThrottle()
@Controller('app')
export class AppConfigController {
  constructor(private readonly settings: AppSettingsService) {}

  @Get('config')
  config() {
    return this.settings.config();
  }

  /** Public: the Terms and Privacy pages are readable before signing up. */
  @Get('legal')
  legal() {
    return this.settings.legal();
  }
}
