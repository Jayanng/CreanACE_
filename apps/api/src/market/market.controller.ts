import { Body, Controller, Get, Post } from '@nestjs/common';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';

const DEMO_OFFERS = [
  {
    offerId: 1001,
    tokenAddr: '0xATOKREALESTATE010000000000000000000001',
    seller: '0xACCR000000000000000000000000000000000001',
    amount: '1000000000',
    pricePerUnit: '1.05',
    quote: 'USDC',
    active: true,
  },
  {
    offerId: 1002,
    tokenAddr: '0xATOKINVOICE01000000000000000000000002',
    seller: '0xACCR000000000000000000000000000000000001',
    amount: '500000000',
    pricePerUnit: '0.98',
    quote: 'USDC',
    active: true,
  },
];

@Controller('market')
export class MarketController {
  constructor(
    private readonly cv: CleanverseService,
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
  ) {}

  private async audit(
    kind: string,
    payload: Record<string, unknown>,
    allowed?: boolean,
  ) {
    try {
      await this.prisma.auditEvent.create({
        data: {
          kind,
          payload: { ...payload, allowed },
          blockNumber: 0,
          txHash: `0xsim${Date.now().toString(16)}`,
        },
      });
    } catch {
      /* DB optional */
    }
    this.events.broadcast('compliance', { kind, ...payload, allowed });
  }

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
    await this.audit(
      'VerifyAPass',
      {
        chain: body.chain,
        atoken: body.atoken,
        address: body.address,
        code: data.code,
        message: data.message,
      },
      data.code === 4,
    );
    return { code: '0000', data };
  }

  @Get('offers')
  async listOffers() {
    try {
      let items = await this.prisma.offer.findMany({ where: { active: true } });
      if (items.length === 0) {
        for (const o of DEMO_OFFERS) {
          await this.prisma.offer.upsert({
            where: { offerId: o.offerId },
            create: o,
            update: { active: true },
          });
        }
        items = await this.prisma.offer.findMany({ where: { active: true } });
      }
      return { code: '0000', data: items };
    } catch {
      return { code: '0000', data: DEMO_OFFERS };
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
    @Body()
    body: {
      offerId?: number;
      buyer: string;
      amount: string;
      chain?: string;
      tokenAddr?: string;
    },
  ) {
    const chain = body.chain ?? 'base';
    let tokenAddr = body.tokenAddr;

    try {
      if (body.offerId != null) {
        const offer = await this.prisma.offer.findUnique({
          where: { offerId: body.offerId },
        });
        if (offer) tokenAddr = offer.tokenAddr;
      }
    } catch {
      /* ignore */
    }

    if (!tokenAddr) {
      return { code: '0001', message: 'tokenAddr or offerId required', data: null };
    }

    // Pre-check buyer with the same Cooperate path as the EligibilityPill
    // (POST /verify_apass). Nested data.code is the verdict, not outer envelope.
    const verdict = await this.cv.client.verifyAPass(chain, tokenAddr, body.buyer);
    await this.audit(
      'MarketTake',
      {
        chain,
        tokenAddr,
        buyer: body.buyer,
        amount: body.amount,
        offerId: body.offerId,
        code: verdict.code,
        message: verdict.message,
        magickLink: verdict.magickLink,
        layer: 'api+verify_apass',
        note:
          'On-chain SecondaryMarket.takeOffer re-checks via ComplianceEngine when called from a wallet',
      },
      verdict.code === 4,
    );

    if (verdict.code !== 4) {
      return {
        code: '0002',
        message: verdict.message,
        data: {
          taken: false,
          verdict,
          reasonCode: verdict.code,
          // 1 AToken not found · 2 No A-Pass · 3 Frozen/expired/under-tier · 4 OK
        },
      };
    }

    // Soft settlement for demo speed; production uses SecondaryMarket.takeOffer
    // with ERC-20 approvals. Offer book still gates on Cleanverse first.
    try {
      if (body.offerId != null) {
        await this.prisma.offer.update({
          where: { offerId: body.offerId },
          data: { active: false },
        });
      }
    } catch {
      /* ignore */
    }

    return {
      code: '0000',
      data: {
        taken: true,
        ...body,
        tokenAddr,
        chain,
        verdict,
        settlement: 'soft',
        secondaryMarket: '0x76cD8D8B56231F01A311e87bF16E51fD19C4C782',
        settledAt: new Date().toISOString(),
      },
    };
  }
}
