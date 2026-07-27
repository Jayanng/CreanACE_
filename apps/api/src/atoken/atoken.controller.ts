import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ATokenService } from './atoken.service';

@Controller('atoken')
export class ATokenController {
  constructor(private readonly service: ATokenService) {}

  @Post('launch')
  async launch(@Body() body: unknown) {
    return { code: '0000', data: await this.service.launch(body as never) };
  }

  @Post('launch_wrapped')
  async launchWrapped(@Body() body: unknown) {
    return { code: '0000', data: await this.service.launchWrapped(body as never) };
  }

  @Post('register')
  async register(@Body() body: unknown) {
    return { code: '0000', data: await this.service.register(body as never) };
  }

  @Post('register_wrapped')
  async registerWrapped(@Body() body: unknown) {
    return { code: '0000', data: await this.service.registerWrapped(body as never) };
  }

  @Get('apply/:requestId')
  async apply(@Param('requestId') requestId: string) {
    return { code: '0000', data: await this.service.applyStatus(requestId) };
  }

  @Get('mine')
  async mine(
    @Query('chain') chain?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return {
      code: '0000',
      data: await this.service.listMine({
        chain,
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
      }),
    };
  }

  @Post('rule/add')
  async addRule(@Body() body: unknown) {
    return { code: '0000', data: await this.service.addRule(body as never) };
  }

  @Post('rule/remove')
  async removeRule(@Body() body: { chain: string; atoken: string; index: number }) {
    return {
      code: '0000',
      data: await this.service.removeRule(body.chain, body.atoken, body.index),
    };
  }

  @Get('rules')
  async rules(@Query('chain') chain: string, @Query('atoken') atoken: string) {
    return { code: '0000', data: await this.service.rules(chain, atoken) };
  }

  @Post('paused')
  async setPaused(@Body() body: { chain: string; atoken: string; paused: boolean }) {
    return {
      code: '0000',
      data: await this.service.setPaused(body.chain, body.atoken, body.paused),
    };
  }

  @Get('paused/:chain/:atoken')
  async isPaused(@Param('chain') chain: string, @Param('atoken') atoken: string) {
    return { code: '0000', data: await this.service.isPaused(chain, atoken) };
  }

  @Post('whitelist/add')
  async wlAdd(@Body() body: unknown) {
    return { code: '0000', data: await this.service.whitelistAdd(body as never) };
  }

  @Post('whitelist/remove')
  async wlRemove(@Body() body: unknown) {
    return { code: '0000', data: await this.service.whitelistRemove(body as never) };
  }

  @Post('whitelist/restore')
  async wlRestore(@Body() body: unknown) {
    return { code: '0000', data: await this.service.whitelistRestore(body as never) };
  }
}
