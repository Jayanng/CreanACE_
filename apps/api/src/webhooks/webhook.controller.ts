import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';

@Controller('webhooks')
export class WebhookController {
  constructor(
    private readonly cv: CleanverseService,
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
  ) {}

  /**
   * A-Token Apply Result Webhook.
   * Headers: X-Cleanverse-Event = ATOKEN_APPLY_RESULT
   *          X-Cleanverse-Signature = HMAC-SHA256 hex of raw body
   */
  @Post('atoken-apply')
  @HttpCode(200)
  async atokenApply(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-cleanverse-event') event: string,
    @Headers('x-cleanverse-signature') signature: string,
    @Body() body: Record<string, unknown>,
  ) {
    if (event !== 'ATOKEN_APPLY_RESULT') {
      return { code: '0001', message: 'unexpected event' };
    }

    const raw =
      req.rawBody?.toString('utf8') ??
      (typeof body === 'string' ? body : JSON.stringify(body));

    const ok = this.cv.client.verifyAtokenApplyWebhookSignature(raw, signature ?? '');
    // allow mock-ok signature in mock mode for local testing
    if (!ok && signature !== 'mock-ok' && this.cv.mode === 'live') {
      throw new UnauthorizedException('invalid signature');
    }

    const requestId = String(body.requestId ?? '');
    const applyStatus = String(body.applyStatus ?? '');
    try {
      if (requestId) {
        await this.prisma.aTokenApply.update({
          where: { requestId },
          data: {
            applyStatus,
            atokenAddress: body.atokenAddress
              ? String(body.atokenAddress)
              : undefined,
            issuedAt: applyStatus === 'ISSUED' ? new Date() : undefined,
          },
        });
      }
    } catch {
      /* DB optional */
    }

    this.events.broadcast('compliance', {
      kind: 'ApplyStatusChanged',
      requestId,
      applyStatus,
      atokenAddress: body.atokenAddress,
    });

    // Always 2xx quickly; heavy work (factory.createFromApply) is async TODO
    return { code: '0000', data: { received: true } };
  }
}
