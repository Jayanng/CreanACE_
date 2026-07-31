import { Body, Controller, Get, Post } from '@nestjs/common';
import { CleanverseService } from '../cleanverse/cleanverse.service';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { ChainService } from '../chain/chain.service';

@Controller('market')
export class MarketController {
  constructor(
    private readonly cv: CleanverseService,
    private readonly prisma: PrismaService,
    private readonly events: EventsGateway,
    private readonly chain: ChainService,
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
          // Off-chain compliance check (verify_apass) — no chain tx. On-chain
          // settlement events carry real hashes via the indexer.
          txHash: '',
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
    // Read live offers from SecondaryMarket contract; fall back to DB cache.
    const chainOffers = await this.chain.activeOffers();
    if (chainOffers.length > 0) {
      // Sync to DB so the indexer / audit trail stays consistent.
      for (const o of chainOffers) {
        try {
          await this.prisma.offer.upsert({
            where: { offerId: o.offerId },
            create: {
              offerId: o.offerId,
              tokenAddr: o.token,
              seller: o.seller,
              amount: o.amount,
              pricePerUnit: o.pricePerUnit,
              quote: o.quote,
              active: o.active,
            },
            update: { active: o.active },
          });
        } catch { /* DB optional */ }
      }
      // Resolve quote address → symbol for display.
      const USDC = this.chain.addresses.MockUSDC.toLowerCase();
      const items = chainOffers.map((o) => ({
        offerId: o.offerId,
        tokenAddr: o.token,
        seller: o.seller,
        amount: o.amount,
        pricePerUnit: o.pricePerUnit,
        quote: o.quote.toLowerCase() === USDC ? 'USDC' : o.quote,
        active: o.active,
      }));
      return { code: '0000', data: items };
    }
    // Fallback: DB cache (populated by indexer or prior chain reads).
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
    @Body()
    body: {
      offerId?: number;
      buyer: string;
      amount: string;
      chain?: string;
      tokenAddr?: string;
    },
  ) {
    const chain = body.chain ?? 'monad-testnet';
    let tokenAddr = body.tokenAddr;
    let offerId = body.offerId;
    let pricePerUnit: string | undefined;
    let quote: string | undefined;

    const chainOffers = await this.chain.activeOffers();

    // Resolve offer ↔ token so the browser always gets a concrete offerId for BigInt().
    if (offerId != null) {
      const match = chainOffers.find((o) => o.offerId === offerId && o.active);
      if (match) {
        tokenAddr = tokenAddr ?? match.token;
        pricePerUnit = match.pricePerUnit;
        quote = match.quote;
      }
    }
    if (tokenAddr && offerId == null) {
      const match = chainOffers.find(
        (o) => o.token.toLowerCase() === tokenAddr!.toLowerCase() && o.active,
      );
      if (match) {
        offerId = match.offerId;
        pricePerUnit = match.pricePerUnit;
        quote = match.quote;
      }
    }
    if (!tokenAddr && offerId != null) {
      try {
        const offer = await this.prisma.offer.findUnique({
          where: { offerId },
        });
        if (offer) {
          tokenAddr = offer.tokenAddr;
          pricePerUnit = offer.pricePerUnit;
          quote = offer.quote;
        }
      } catch {
        /* ignore */
      }
    }

    if (!tokenAddr) {
      return { code: '0001', message: 'tokenAddr or offerId required', data: null };
    }
    if (offerId == null) {
      return {
        code: '0001',
        message:
          'No active SecondaryMarket offer for this token. Pick an Open offer (or wait for a listing).',
        data: null,
      };
    }

    // Pre-check buyer eligibility (verify_apass). On-chain SecondaryMarket.takeOffer
    // re-checks via ComplianceEngine when the browser wallet calls it.
    const verdict = await this.cv.client.verifyAPass(chain, tokenAddr, body.buyer);

    // Fallback: bridge-minted A-Tokens (ATokenFactory.createFromApply) are real
    // on-chain CompliantRWATokens but are NOT registered with Cleanverse, so
    // verify_apass returns code 1 ("atoken not exist") for every buyer. In that
    // case, consult the authoritative on-chain gate — the SAME ComplianceEngine
    // .checkTransfer that _update enforces on takeOffer — instead of blocking.
    let onchainPreview: { ok: boolean; reason: string } | null = null;
    if (verdict.code === 1) {
      const tokenAmt = (() => {
        try {
          return BigInt(Math.trunc(Number(body.amount) * 1e6));
        } catch {
          return 0n;
        }
      })();
      onchainPreview = await this.chain.previewTransfer(
        tokenAddr,
        body.buyer,
        tokenAmt > 0n ? tokenAmt : 1n,
      );
    }
    const eligible = verdict.code === 4 || onchainPreview?.ok === true;

    await this.audit(
      'MarketTake',
      {
        chain,
        tokenAddr,
        buyer: body.buyer,
        amount: body.amount,
        offerId,
        code: verdict.code,
        message: verdict.message,
        magickLink: verdict.magickLink,
        onchainReason: onchainPreview?.reason,
        layer: onchainPreview
          ? 'api+verify_apass+onchain_checkTransfer'
          : 'api+verify_apass',
        note: 'Browser wallet calls SecondaryMarket.takeOffer; on-chain ComplianceEngine enforces final gate.',
      },
      eligible,
    );

    if (!eligible) {
      // Prefer the on-chain reason when we consulted it (more specific than
      // Cleanverse's generic "atoken not exist" for bridge-minted tokens).
      const message =
        onchainPreview && !onchainPreview.ok
          ? `On-chain compliance blocked transfer: ${onchainPreview.reason}`
          : verdict.message;
      return {
        code: '0002',
        message,
        data: {
          taken: false,
          verdict,
          reasonCode: verdict.code,
          onchainReason: onchainPreview?.reason,
        },
      };
    }

    // Return the data the browser wallet needs to call SecondaryMarket.takeOffer.
    return {
      code: '0000',
      data: {
        eligible: true,
        offerId,
        tokenAddr,
        amount: body.amount,
        pricePerUnit,
        quote,
        chain,
        verdict,
        secondaryMarket: this.chain.addresses.SecondaryMarket,
        mockUsdc: this.chain.addresses.MockUSDC,
      },
    };
  }
}
