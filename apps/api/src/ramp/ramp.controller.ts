import { Body, Controller, Get, Param, Post } from '@nestjs/common';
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
  async widget(@Body() body: { quoteToken: string }) {
    return {
      code: '0000',
      data: await this.cv.client.createRampWidgetUrl(body),
    };
  }

  @Get('order/:orderId')
  async order(@Param('orderId') orderId: string) {
    return { code: '0000', data: await this.cv.client.queryRampOrder(orderId) };
  }
}
