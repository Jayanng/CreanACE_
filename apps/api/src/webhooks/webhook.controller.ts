import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Logger,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { ChainService } from '../chain/chain.service';

@Controller('webhooks')
export class WebhookController {
  private readonly log = new Logger(WebhookController.name);

  constructor(
    private readonly cv: CleanverseService,
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
    private readonly chain: ChainService,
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
    // allow mock-ok bypass only in non-live (mock/sandbox) mode
    const mockBypass = this.cv.mode !== 'live' && signature === 'mock-ok';
    if (!ok && !mockBypass) {
      throw new UnauthorizedException('invalid signature');
    }

    const requestId = String(body.requestId ?? '');
    const applyStatus = String(body.applyStatus ?? '');
    const atokenAddress = body.atokenAddress ? String(body.atokenAddress) : undefined;

    try {
      if (requestId) {
        await this.prisma.aTokenApply.update({
          where: { requestId },
          data: {
            applyStatus,
            atokenAddress,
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
      atokenAddress,
    });

    // Fire-and-forget on-chain mint/bind so webhook returns 2xx quickly
    if (applyStatus === 'ISSUED' && requestId) {
      void this.chain
        .mintOrBindOnIssued({
          requestId,
          atokenAddress,
          tokenName: body.tokenName ? String(body.tokenName) : undefined,
          tokenSymbol: body.tokenSymbol ? String(body.tokenSymbol) : undefined,
          mode: this.cv.mode,
        })
        .then(async (mint) => {
          this.events.broadcast('compliance', {
            kind: 'ATokenMinted',
            requestId,
            ...mint,
          });
          if (mint.token) {
            try {
              await this.prisma.aTokenApply.update({
                where: { requestId },
                data: {
                  atokenAddress: mint.token,
                  txHash: mint.txHash,
                  issuedAt: new Date(),
                },
              });
            } catch {
              /* ignore */
            }
          }
          this.log.log(`webhook mint ${requestId}: ${mint.action} ${mint.token ?? mint.reason}`);
        })
        .catch((e: Error) => this.log.warn(`webhook mint error: ${e.message}`));
    }

    return { code: '0000', data: { received: true } };
  }
}
