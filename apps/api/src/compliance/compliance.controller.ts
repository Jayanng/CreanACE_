import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('compliance')
export class ComplianceController {
  constructor(
    private readonly cv: CleanverseService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('activity')
  async activity(@Query('limit') limit?: string) {
    try {
      const items = await this.prisma.auditEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: Number(limit ?? 50),
      });
      return { code: '0000', data: items };
    } catch {
      return { code: '0000', data: [] };
    }
  }

  @Post('report')
  async report(@Body() body: { chain: string; txHash: string }) {
    const data = await this.cv.client.downloadTravelRule({
      chain: body.chain,
      txHash: body.txHash,
    });
    return { code: '0000', data };
  }
}
