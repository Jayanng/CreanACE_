import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { APassService } from './apass.service';

@Controller('apass')
export class APassController {
  constructor(private readonly service: APassService) {}

  @Post('generate')
  async generate(@Body() body: unknown) {
    const data = await this.service.generate(body as never);
    return { code: '0000', data };
  }

  @Post('update')
  async update(@Body() body: unknown) {
    const data = await this.service.update(body as never);
    return { code: '0000', data };
  }

  @Post('verify')
  async verify(@Body() body: { chain: string; atoken: string; address: string }) {
    const data = await this.service.verify(body.chain, body.atoken, body.address);
    return { code: '0000', data };
  }

  @Get(':chain/:addr')
  async query(@Param('chain') chain: string, @Param('addr') addr: string) {
    const data = await this.service.query(chain, addr);
    return { code: '0000', data };
  }

  @Post('list')
  async list(@Body() body: unknown) {
    const data = await this.service.list(body as never);
    return { code: '0000', data };
  }

  @Post('deposit')
  async deposit(@Body() body: { chain: string; address: string }) {
    const data = await this.service.deposit(body.chain, body.address);
    return { code: '0000', data };
  }
}
