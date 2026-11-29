import { Global, Module } from '@nestjs/common';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { HouseholdAccessService } from './household-access.service.js';
import { HouseholdsController } from './households.controller.js';
import { HouseholdsService } from './households.service.js';

@Global()
@Module({
  controllers: [HouseholdsController],
  providers: [HouseholdsService, HouseholdAccessService, RealtimeGateway],
  exports: [HouseholdAccessService, RealtimeGateway, HouseholdsService],
})
export class HouseholdsModule {}
