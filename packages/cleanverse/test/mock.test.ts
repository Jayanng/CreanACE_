import { describe, expect, it, beforeEach } from 'vitest';
import { createCleanverse, createMockAdapter } from '../src/index';
import { DEMO_WALLETS, SEED_ATOKENS } from '../src/fixtures';
import { ApiError, NeedsOverrideError } from '../src/errors';

const RE_TOKEN = SEED_ATOKENS['atok-real-estate-01'].address;

describe('createCleanverse factory', () => {
  it('defaults to mock', () => {
    const cv = createCleanverse();
    expect(cv).toBeDefined();
    expect(typeof cv.verifyAPass).toBe('function');
  });
});

describe('mock adapter', () => {
  let cv: ReturnType<typeof createMockAdapter>;

  beforeEach(() => {
    cv = createMockAdapter();
  });

  it('generateAPass then queryAPass returns tier/subTier/group/countries', async () => {
    const wallet = '0xDEAD000000000000000000000000000000000099';
    const gen = await cv.generateAPass({
      customerId: 'CUSTTESTWALLET1',
      expirationTime: 1893456000,
      wallet: { chain: 'base', address: wallet },
      identityDataList: [
        {
          idType: 'PASSPORT',
          fullName: 'Test User',
          issuingCountryISO2: 'US',
        },
      ],
      subTier: 2,
      subGroup: 'XY',
    });

    expect(gen.cvRecordId).toBeTruthy();
    expect(typeof gen.tier).toBe('number');

    const rec = await cv.queryAPass('base', wallet);
    expect(rec.tier).toBe(50);
    expect(rec.subTier).toBe(2);
    expect(rec.subGroup).toBe('XY');
    expect(rec.countries).toContain('US');
    expect(rec.status).toBe(1);
  });

  it('verifyAPass returns code=4 for accredited wallet passing rules', async () => {
    const result = await cv.verifyAPass('base', RE_TOKEN, DEMO_WALLETS.ACCR);
    expect(result.code).toBe(4);
    expect(result.message.toLowerCase()).toMatch(/success|allowed/);
  });

  it('verifyAPass returns code=2 for wallet without A-Pass', async () => {
    const result = await cv.verifyAPass('base', RE_TOKEN, DEMO_WALLETS.NONE);
    expect(result.code).toBe(2);
  });

  it('verifyAPass returns code=3 for under-tier (strictly greater rule)', async () => {
    // UTIER has tier=30, token min_tier=30 → must REJECT (tier > 30 required)
    const result = await cv.verifyAPass('base', RE_TOKEN, DEMO_WALLETS.UTIER);
    expect(result.code).toBe(3);
    expect(result.message.toLowerCase()).toMatch(/tier|cannot transfer/);
  });

  it('verifyAPass returns code=1 for unknown A-Token', async () => {
    const result = await cv.verifyAPass(
      'base',
      '0x0000000000000000000000000000000000000000',
      DEMO_WALLETS.ACCR,
    );
    expect(result.code).toBe(1);
  });

  it('verifyAPass returns code=3 after updateStatus freezes wallet', async () => {
    const before = await cv.verifyAPass('base', RE_TOKEN, DEMO_WALLETS.REVO);
    expect(before.code).toBe(4);

    await cv.updateStatus({
      status: '2',
      wallet: { chain: 'base', address: DEMO_WALLETS.REVO },
      blacklistReason: 'demo freeze',
    });

    const after = await cv.verifyAPass('base', RE_TOKEN, DEMO_WALLETS.REVO);
    expect(after.code).toBe(3);

    // restore
    await cv.updateStatus({
      status: '1',
      wallet: { chain: 'base', address: DEMO_WALLETS.REVO },
    });
    const restored = await cv.verifyAPass('base', RE_TOKEN, DEMO_WALLETS.REVO);
    expect(restored.code).toBe(4);
  });

  it('queryApplyStatus transitions PENDING -> APPROVED -> ISSUED for launchAToken', async () => {
    const { requestId, issueAssetId } = await cv.launchAToken({
      chain: 'base',
      token_name: 'Test RE',
      token_symbol: 'TRE01',
      decimals: 6,
      admin_address: DEMO_WALLETS.ACCR,
      rule: {
        allowed_group: '',
        allowed_sub_group: '',
        min_tier: 30,
        min_sub_tier: 0,
        is_black_list: false,
        countries: ['US', 'SG'],
      },
      icon: 'https://images.cleanverse.com/app/token_icon/USDC.svg',
    });

    expect(requestId.startsWith('IA')).toBe(true);
    expect(issueAssetId).toBeGreaterThan(0);

    const t0 = await cv.queryApplyStatus(requestId);
    expect(['PENDING', 'APPROVED', 'ISSUING', 'ISSUED']).toContain(t0.applyStatus);

    // wait for ~3s transition to ISSUED
    await new Promise((r) => setTimeout(r, 3200));
    const t1 = await cv.queryApplyStatus(requestId);
    expect(t1.applyStatus).toBe('ISSUED');
    expect(t1.atokenAddress).toBeTruthy();
  }, 10_000);

  it('createRampWidgetUrl rejects reused quoteToken with sub-code [RM_007]', async () => {
    const quote = await cv.queryRampQuote({
      buyOrSell: 'BUY',
      fiatCurrency: 'USD',
      cryptoCurrency: 'USDC',
      amount: '100',
      chain: 'base',
      wallet: DEMO_WALLETS.ACCR,
    });
    expect(quote.quoteToken).toBeTruthy();

    const first = await cv.createRampWidgetUrl({ quoteToken: quote.quoteToken });
    expect(first.widgetUrl).toBeTruthy();
    expect(first.orderId).toBeTruthy();

    try {
      await cv.createRampWidgetUrl({ quoteToken: quote.quoteToken });
      expect.fail('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      const err = e as ApiError;
      expect(err.subCode).toBe('RM_007');
      expect(err.message).toMatch(/\[RM_007\]/);
    }
  });

  it('generateAPass throws NeedsOverrideError when group exists without override', async () => {
    const wallet = DEMO_WALLETS.ACCR;
    await expect(
      cv.generateAPass({
        customerId: 'CUST0000ACCR99',
        expirationTime: 1893456000,
        wallet: { chain: 'base', address: wallet },
      }),
    ).rejects.toBeInstanceOf(NeedsOverrideError);
  });
});
