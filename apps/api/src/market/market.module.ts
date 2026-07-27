import { Module } from '@nestjs/common';
import { MarketController } from './market.controller';
import { EventsModule } from '../events/events.module';

@Module({
  imports: [EventsModule],
  controllers: [MarketController],
})
export class MarketModule {}
