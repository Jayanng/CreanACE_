import { Body, Controller, Get, Ip, Param, Post } from '@nestjs/common';
import { CleanverseService } from '../cleanverse/cleanverse.service';

@Controller('ramp')
export class RampController {
  constructor(private readonly cv: CleanverseService) {}

  @Post('countries')
  async countries() {
    return { code: '0000', data: await this.cv.client.queryRampCountries() };
  }

  @Post('fiat')
  async fiat() {
    return { code: '0000', data: await this.cv.client.queryRampFiatCurrencies() };
  }

  @Post('crypto')
  async crypto() {
    return { code: '0000', data: await this.cv.client.queryRampCryptoCurrencies() };
  }

  @Post('methods')
  async methods() {
    return { code: '0000', data: await this.cv.client.queryRampPaymentMethods() };
  }

  @Post('quote')
  async quote(@Body() body: unknown) {
    return { code: '0000', data: await this.cv.client.queryRampQuote(body as never) };
  }

  @Post('widget')
  async widget(
    @Body()
    body: {
      quoteToken: string;
      wallet: { address: string; chain: string };
      email?: string;
      userIp?: string;
    },
    @Ip() ip?: string,
  ) {
    // Prefer a caller-supplied IP; otherwise derive from the request. Strip the
    // IPv6-mapped-IPv4 prefix (::ffff:) and fall back for loopback (::1).
    const rawIp = body.userIp || ip || '';
    const userIp =
      rawIp.replace(/^::ffff:/, '').replace(/^::1$/, '127.0.0.1') || '0.0.0.0';
    return {
      code: '0000',
      data: await this.cv.client.createRampWidgetUrl({ ...body, userIp }),
    };
  }

  @Get('order/:orderId')
  async order(@Param('orderId') orderId: string) {
    return { code: '0000', data: await this.cv.client.queryRampOrder(orderId) };
  }
}
