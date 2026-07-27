import { Module } from '@nestjs/common';
import { ATokenController } from './atoken.controller';
import { ATokenService } from './atoken.service';
import { EventsModule } from '../events/events.module';

@Module({
  imports: [EventsModule],
  controllers: [ATokenController],
  providers: [ATokenService],
  exports: [ATokenService],
})
export class ATokenModule {}
