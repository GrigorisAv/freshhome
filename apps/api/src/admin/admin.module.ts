import { Global, Module } from '@nestjs/common';
import { PricesModule } from '../prices/prices.controller.js';
import { AppConfigController, AppSettingsService } from '../settings/app-settings.service.js';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { AuditService } from './audit.service.js';

@Global()
@Module({
  imports: [PricesModule],
  controllers: [AdminController, AppConfigController],
  providers: [AdminService, AuditService, AppSettingsService],
  exports: [AuditService, AppSettingsService],
})
export class AdminModule {}
