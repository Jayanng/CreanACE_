import { Module } from '@nestjs/common';
import { ComplianceController } from './compliance.controller';
import { EventsModule } from '../events/events.module';

@Module({
  imports: [EventsModule],
  controllers: [ComplianceController],
})
export class ComplianceModule {}
