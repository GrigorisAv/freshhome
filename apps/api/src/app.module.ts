import { type DynamicModule, Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { JwtAuthGuard } from './auth/jwt-auth.guard.js';
import { BillingModule } from './billing/billing.module.js';
import { AllExceptionsFilter } from './common/http-exception.filter.js';
import { ENV, type Env } from './config/env.js';
import { HealthController } from './health/health.controller.js';
import { HouseholdsModule } from './households/households.module.js';
import { ListsModule } from './lists/lists.controller.js';
import { NotificationsModule, NotifierModule } from './notifications/notifications.controller.js';
import { NutritionModule } from './nutrition/nutrition.controller.js';
import { PricesModule } from './prices/prices.controller.js';
import { PrismaService } from './prisma/prisma.service.js';
import { UsersController } from './users/users.controller.js';

@Global()
@Module({})
class CoreModule {
  static register(env: Env): DynamicModule {
    return {
      module: CoreModule,
      providers: [{ provide: ENV, useValue: env }, PrismaService],
      exports: [ENV, PrismaService],
    };
  }
}

@Module({})
export class AppModule {
  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        CoreModule.register(env),
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: env.THROTTLE_LIMIT }]),
        AuthModule,
        BillingModule,
        HouseholdsModule,
        ListsModule,
        NotifierModule,
        NotificationsModule,
        NutritionModule,
        PricesModule,
        AdminModule,
      ],
      controllers: [HealthController, UsersController],
      providers: [
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    };
  }
}
