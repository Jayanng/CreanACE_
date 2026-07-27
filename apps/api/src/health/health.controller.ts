import { Controller, Get } from '@nestjs/common';
import { CleanverseService } from '../cleanverse/cleanverse.service';

@Controller()
export class HealthController {
  constructor(private readonly cv: CleanverseService) {}

  @Get('healthz')
  healthz() {
    return {
      code: '0000',
      data: {
        ok: true as const,
        chainId: Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? process.env.CHAIN_ID ?? 10143),
        block: 0,
        cleanverseMode: this.cv.mode,
      },
    };
  }
}
