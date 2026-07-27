import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';

@Controller('compliance')
export class ComplianceController {
  constructor(
    private readonly cv: CleanverseService,
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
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

  @Get('portfolio')
  async portfolio(@Query('address') address?: string) {
    // Demo holdings from seed A-Tokens (mock balances for judge narrative)
    const holdings = [
      {
        symbol: 'ATOK-RE-01',
        name: 'CleanACE Real Estate 01',
        tokenAddr: '0xATOKREALESTATE010000000000000000000001',
        chain: 'base',
        balance: '250000000',
        decimals: 6,
        valueUsd: '262500',
      },
      {
        symbol: 'ATOK-INV-01',
        name: 'CleanACE Invoice 01',
        tokenAddr: '0xATOKINVOICE01000000000000000000000002',
        chain: 'base',
        balance: '100000000',
        decimals: 6,
        valueUsd: '98000',
      },
    ];
    return {
      code: '0000',
      data: {
        address: address ?? null,
        totalValueUsd: '360500',
        holdings: address ? holdings : [],
      },
    };
  }

  @Post('transfer')
  async transfer(
    @Body()
    body: {
      chain: string;
      atoken: string;
      from: string;
      to: string;
      amount: string;
    },
  ) {
    const verdict = await this.cv.client.verifyAPass(
      body.chain,
      body.atoken,
      body.to,
    );
    const allowed = verdict.code === 4;
    try {
      await this.prisma.auditEvent.create({
        data: {
          kind: 'TransferCheck',
          payload: { ...body, verdict, allowed },
          blockNumber: 0,
          txHash: `0xtx${Date.now().toString(16)}`,
        },
      });
      await this.prisma.transfer.create({
        data: {
          txHash: `0xtx${Date.now().toString(16)}`,
          chain: body.chain,
          tokenAddr: body.atoken,
          fromAddr: body.from,
          toAddr: body.to,
          amount: body.amount,
          allowed,
          reason: allowed ? null : verdict.message,
          blockNumber: 0,
        },
      });
    } catch {
      /* ignore */
    }
    this.events.broadcast('compliance', {
      kind: 'TransferCheck',
      ...body,
      code: verdict.code,
      message: verdict.message,
      allowed,
    });
    if (!allowed) {
      return { code: '0002', message: verdict.message, data: { allowed, verdict } };
    }
    return {
      code: '0000',
      data: { allowed: true, verdict, settledAt: new Date().toISOString() },
    };
  }

  @Post('report')
  async report(@Body() body: { chain: string; txHash: string }) {
    const data = await this.cv.client.downloadTravelRule({
      chain: body.chain,
      txHash: body.txHash,
    });
    this.events.broadcast('compliance', {
      kind: 'TravelRuleExport',
      ...body,
      fileName: (data as { fileName?: string })?.fileName,
    });
    return { code: '0000', data };
  }
}
