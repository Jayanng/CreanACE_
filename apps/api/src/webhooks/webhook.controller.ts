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
import { ATokenService } from '../atoken/atoken.service';

@Controller('webhooks')
export class WebhookController {
  private readonly log = new Logger(WebhookController.name);

  constructor(
    private readonly cv: CleanverseService,
    private readonly atoken: ATokenService,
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

    // Converge on the SINGLE idempotent issuance funnel shared with the poll
    // fallback (`ATokenService.applyStatus` → `handleIssued`). The service
    // applies the DB-status idempotency guard and mints synchronously via the
    // chain layer's own mint cache; we still return 2xx immediately because the
    // chain layer short-circuits duplicates and shares the in-flight promise.
    const result = await this.atoken.onIssuanceCallback(body);
    this.log.log(
      `webhook ${result.requestId ?? '?'}: ${result.status ?? 'n/a'} minted=${
        'minted' in result ? result.minted : false
      }`,
    );
    return { code: '0000', data: { received: true, ...result } };
  }
}
