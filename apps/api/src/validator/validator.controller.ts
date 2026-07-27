import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { CleanverseService } from '../cleanverse/cleanverse.service';

@Controller('validator')
export class ValidatorController {
  constructor(private readonly cv: CleanverseService) {}

  @Post('register')
  async register(@Body() body: unknown) {
    return { code: '0000', data: await this.cv.client.validatorRegister(body as never) };
  }

  @Post('grant')
  async grant(@Body() body: unknown) {
    return { code: '0000', data: await this.cv.client.validatorGrant(body as never) };
  }

  @Post('set_rule')
  async setRule(@Body() body: unknown) {
    return { code: '0000', data: await this.cv.client.validatorSetRule(body as never) };
  }

  @Post('add_rule')
  async addRule(@Body() body: unknown) {
    return { code: '0000', data: await this.cv.client.validatorAddRule(body as never) };
  }

  @Post('remove_rule')
  async removeRule(
    @Body() body: { chain: string; contractAddress: string; index: number },
  ) {
    return {
      code: '0000',
      data: await this.cv.client.validatorRemoveRule(
        body.chain,
        body.contractAddress,
        body.index,
      ),
    };
  }

  @Post('set_paused')
  async setPaused(
    @Body() body: { chain: string; contractAddress: string; paused: boolean },
  ) {
    return {
      code: '0000',
      data: await this.cv.client.validatorSetPaused(
        body.chain,
        body.contractAddress,
        body.paused,
      ),
    };
  }

  @Get('rules')
  async rules(
    @Query('chain') chain: string,
    @Query('contractAddress') contractAddress: string,
  ) {
    return {
      code: '0000',
      data: await this.cv.client.validatorRules(chain, contractAddress),
    };
  }

  @Get('is_paused')
  async isPaused(
    @Query('chain') chain: string,
    @Query('contractAddress') contractAddress: string,
  ) {
    return {
      code: '0000',
      data: await this.cv.client.validatorIsPaused(chain, contractAddress),
    };
  }

  @Get('is_register')
  async isRegister(
    @Query('chain') chain: string,
    @Query('contractAddress') contractAddress: string,
  ) {
    return {
      code: '0000',
      data: await this.cv.client.validatorIsRegistered(chain, contractAddress),
    };
  }

  @Post('verify')
  async verify(
    @Body() body: { chain: string; contractAddress: string; address: string },
  ) {
    return {
      code: '0000',
      data: await this.cv.client.validatorVerify(
        body.chain,
        body.contractAddress,
        body.address,
      ),
    };
  }
}
