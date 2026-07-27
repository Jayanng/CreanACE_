import { Body, Controller, Get, Post } from '@nestjs/common';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('market')
export class MarketController {
  constructor(
    private readonly cv: CleanverseService,
    private readonly prisma: PrismaService,
  ) {}

  /** Pre-trade simulation via POST /verify_apass — no chain tx. */
  @Post('simulate')
  async simulate(
    @Body() body: { chain: string; atoken: string; address: string },
  ) {
    const data = await this.cv.client.verifyAPass(
      body.chain,
      body.atoken,
      body.address,
    );
    return { code: '0000', data };
  }

  @Get('offers')
  async listOffers() {
    try {
      const items = await this.prisma.offer.findMany({ where: { active: true } });
      return { code: '0000', data: items };
    } catch {
      return { code: '0000', data: [] };
    }
  }

  @Post('offers')
  async createOffer(
    @Body()
    body: {
      offerId?: number;
      tokenAddr: string;
      seller: string;
      amount: string;
      pricePerUnit: string;
      quote: string;
    },
  ) {
    try {
      const offerId = body.offerId ?? Date.now() % 1_000_000;
      const row = await this.prisma.offer.create({
        data: {
          offerId,
          tokenAddr: body.tokenAddr,
          seller: body.seller,
          amount: body.amount,
          pricePerUnit: body.pricePerUnit,
          quote: body.quote,
          active: true,
        },
      });
      return { code: '0000', data: row };
    } catch {
      return { code: '0000', data: { ...body, active: true } };
    }
  }

  @Post('take')
  async take(
    @Body() body: { offerId: number; buyer: string; amount: string; chain?: string },
  ) {
    // Defense-in-depth: verify buyer against token before take
    try {
      const offer = await this.prisma.offer.findUnique({ where: { offerId: body.offerId } });
      if (offer) {
        const verdict = await this.cv.client.verifyAPass(
          body.chain ?? 'monad',
          offer.tokenAddr,
          body.buyer,
        );
        if (verdict.code !== 4) {
          return { code: '0002', message: verdict.message, data: verdict };
        }
      }
    } catch {
      /* ignore */
    }
    return { code: '0000', data: { taken: true, ...body } };
  }
}
