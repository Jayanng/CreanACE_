import { Module } from '@nestjs/common';
import { IndexerService } from './indexer.service';
import { EventsModule } from '../events/events.module';

@Module({
  imports: [EventsModule],
  providers: [IndexerService],
  exports: [IndexerService],
})
export class IndexerModule {}
