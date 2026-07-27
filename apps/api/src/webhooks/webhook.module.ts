import { Module } from '@nestjs/common';
import { WebhookController } from './webhook.controller';
import { EventsModule } from '../events/events.module';
import { ATokenModule } from '../atoken/atoken.module';

@Module({
  imports: [EventsModule, ATokenModule],
  controllers: [WebhookController],
})
export class WebhookModule {}
