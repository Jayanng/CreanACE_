import { Global, Module } from '@nestjs/common';
import { CleanverseService } from './cleanverse.service';

@Global()
@Module({
  providers: [CleanverseService],
  exports: [CleanverseService],
})
export class CleanverseModule {}
