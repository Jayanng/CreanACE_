import { Module } from '@nestjs/common';
import { APassController } from './apass.controller';
import { APassService } from './apass.service';
import { EventsModule } from '../events/events.module';

@Module({
  imports: [EventsModule],
  controllers: [APassController],
  providers: [APassService],
})
export class APassModule {}
