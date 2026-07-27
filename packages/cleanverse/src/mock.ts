import { createHmac, randomBytes } from 'node:crypto';
import { ApiError, NeedsOverrideError } from './errors';
import {
  DEMO_CHAIN,
  DEMO_WALLETS,
  SEED_APASS,
  SEED_ATOKEN_BY_ADDRESS,
  SEED_ATOKENS,
} from './fixtures';
import type {
  APassRecord,
  ATokenApplyRow,
  ApplyStatus,
  CleanverseAdapter,
  ComplianceRule,
  CreateRampWidgetInput,
  DepositAddressResult,
  DownloadTravelRuleInput,
  FaucetInput,
  GenerateAPassInput,
  GenerateAPassResult,
  LaunchATokenInput,
  LaunchWrappedATokenInput,
  ListMyATokensInput,
  Paginated,
  QueryAPassListInput,
  QueryInstitutionTxsInput,
  QueryTxsInput,
  RampCrypto,
  RampCountry,
  RampFiat,
  RampOrder,
  RampPaymentMethod,
  RampQuote,
  RampQuoteInput,
  RegisterATokenInput,
  RegisterWrappedATokenInput,
  RuleMutationInput,
  TxResult,
  UpdateStatusInput,
  UpdateStatusResult,
  ValidatorAddRuleInput,
  ValidatorGrantInput,
  ValidatorRegisterInput,
  ValidatorSetRuleInput,
  VerifyAPassResult,
  WhitelistInput,
  WhitelistRemoveInput,
  WhitelistResult,
} from './types';

type ApplyRow = ApplyStatus & {
  createdAt: number;
  issueAssetId?: number;
  wrappedIssueAssetId?: number;
  issueAssetRegisterId?: number;
  wrappedAssetRegisterId?: number;
};

type QuoteEntry = {
  token: string;
  expiresAt: number;
  used: boolean;
  input: RampQuoteInput;
};

type MockEvent =
  | { type: 'APassFrozen'; wallet: string; chain: string }
  | { type: 'APassRestored'; wallet: string; chain: string }
  | { type: 'ApplyStatusChanged'; requestId: string; applyStatus: string };

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function randId(prefix: string) {
  return `${prefix}${Date.now()}${randomBytes(3).toString('hex').toUpperCase()}`;
}

function normalizeAddr(a: string) {
  return a.toLowerCase();
}

/** Strictly greater: tier > min_tier AND subTier > min_sub_tier when constrained. */
function passesRule(record: APassRecord, rule: ComplianceRule): { ok: boolean; reason: string } {
  if (record.status === 2) return { ok: false, reason: 'A-Pass frozen' };
  if (record.expirationTime < nowSec()) return { ok: false, reason: 'A-Pass expired' };

  // Cleanverse: allowed only if tier > min_tier (NOT >=)
  if (!(record.tier > rule.min_tier)) {
    return {
      ok: false,
      reason: `tier ${record.tier} not greater than min_tier ${rule.min_tier}`,
    };
  }
  if (!(record.subTier > rule.min_sub_tier)) {
    return {
      ok: false,
      reason: `subTier ${record.subTier} not greater than min_sub_tier ${rule.min_sub_tier}`,
    };
  }
  if (rule.allowed_group && record.group !== rule.allowed_group) {
    return { ok: false, reason: `group mismatch (need ${rule.allowed_group})` };
  }
  if (rule.allowed_sub_group && record.subGroup !== rule.allowed_sub_group) {
    return { ok: false, reason: `subGroup mismatch (need ${rule.allowed_sub_group})` };
  }

  const countries = rule.countries ?? [];
  if (countries.length > 0) {
    const userCountries = record.countries.map((c) => c.toUpperCase());
    const ruleCountries = countries.map((c) => c.toUpperCase());
    const intersects = userCountries.some((c) => ruleCountries.includes(c));
    if (rule.is_black_list) {
      if (intersects) return { ok: false, reason: 'country on blacklist' };
    } else if (!intersects) {
      return { ok: false, reason: 'country not on whitelist' };
    }
  }

  return { ok: true, reason: 'Transfer allowed' };
}

export function createMockAdapter(): CleanverseAdapter {
  const apass = new Map<string, APassRecord>(
    Object.entries(SEED_APASS).map(([k, v]) => [k, { ...v, countries: [...v.countries] }]),
  );

  type TokenState = {
    address: string;
    symbol: string;
    name: string;
    rules: ComplianceRule[];
    paused: boolean;
  };

  const cloneRules = (rules: ComplianceRule[]): ComplianceRule[] =>
    rules.map((r) => ({
      ...r,
      countries: r.countries ? [...r.countries] : undefined,
    }));

  const tokens = new Map<string, TokenState>(
    Object.values(SEED_ATOKENS).map((t) => [
      t.address.toLowerCase(),
      {
        address: t.address,
        symbol: t.symbol,
        name: t.name,
        rules: cloneRules(t.rules),
        paused: t.paused,
      },
    ]),
  );

  const applies = new Map<string, ApplyRow>();
  const quotes = new Map<string, QuoteEntry>();
  const orders = new Map<string, RampOrder>();
  const validatorPools = new Map<
    string,
    { rules: ComplianceRule[]; paused: boolean; registered: boolean }
  >();
  const events: MockEvent[] = [];
  const whitelist = new Map<string, Set<string>>();

  function advanceApply(row: ApplyRow): ApplyStatus {
    const elapsed = Date.now() - row.createdAt;
    let status = row.applyStatus;
    if (status === 'PENDING' && elapsed >= 1000) status = 'APPROVED';
    if ((status === 'APPROVED' || status === 'PENDING') && elapsed >= 2000) status = 'ISSUING';
    if (elapsed >= 3000) {
      status = 'ISSUED';
      if (!row.atokenAddress) {
        // synthetic address = deterministic from requestId for mock mode join key
        row.atokenAddress = `0x${Buffer.from(row.requestId).toString('hex').slice(0, 40).padEnd(40, '0')}`;
        tokens.set(row.atokenAddress.toLowerCase(), {
          address: row.atokenAddress,
          symbol: row.tokenSymbol ?? 'ATOK',
          name: row.tokenName ?? 'Mock A-Token',
          rules: [
            {
              allowed_group: '',
              allowed_sub_group: '',
              min_tier: 30,
              min_sub_tier: 0,
              is_black_list: false,
              countries: ['US', 'SG'],
            },
          ],
          paused: false,
        });
      }
    }
    if (row.applyStatus !== status) {
      row.applyStatus = status;
      events.push({
        type: 'ApplyStatusChanged',
        requestId: row.requestId,
        applyStatus: status,
      });
    }
    return { ...row };
  }

  const adapter: CleanverseAdapter = {
    async generateAPass(input: GenerateAPassInput): Promise<GenerateAPassResult> {
      const key = normalizeAddr(input.wallet.address);
      const existing = apass.get(key);
      if (existing && !input.override) {
        if (input.allowOverride) {
          return adapter.generateAPass({ ...input, override: true });
        }
        throw new NeedsOverrideError();
      }

      const countries = (input.identityDataList ?? [])
        .map((i) => i.issuingCountryISO2.toUpperCase())
        .filter(Boolean);
      const uniqueCountries = [...new Set(countries.length ? countries : ['US'])];

      const record: APassRecord = {
        customerId: input.customerId,
        cvRecordId: `CV_${randomBytes(6).toString('hex')}`,
        tier: 50,
        subTier: input.subTier ?? 1,
        group: '',
        subGroup: input.subGroup ?? '',
        status: 1,
        expirationTime: input.expirationTime,
        countries: uniqueCountries,
        chain: String(input.wallet.chain),
        address: input.wallet.address,
      };
      apass.set(key, record);

      return {
        customerId: record.customerId,
        cvRecordId: record.cvRecordId,
        tier: record.tier,
        wallet: {
          operate: 'update',
          address: input.wallet.address,
          chain: String(input.wallet.chain),
          txHash: `0x${randomBytes(32).toString('hex')}`,
        },
      };
    },

    async updateStatus(input: UpdateStatusInput): Promise<UpdateStatusResult> {
      const key = normalizeAddr(input.wallet.address);
      const rec = apass.get(key);
      if (!rec) {
        throw new ApiError({ code: '0002', message: 'A-Pass not found' });
      }
      const status = Number(input.status);
      rec.status = status;
      apass.set(key, rec);
      events.push({
        type: status === 2 ? 'APassFrozen' : 'APassRestored',
        wallet: input.wallet.address,
        chain: String(input.wallet.chain),
      });
      return { txHash: `0x${randomBytes(32).toString('hex')}` };
    },

    async queryAPass(chain, address): Promise<APassRecord> {
      const rec = apass.get(normalizeAddr(address));
      if (!rec) {
        throw new ApiError({ code: '0002', message: 'A-Pass not found' });
      }
      return { ...rec, chain: String(chain), address };
    },

    async queryAPassList(input: QueryAPassListInput): Promise<Paginated<APassRecord>> {
      let items = [...apass.values()];
      if (input.address) {
        const r = apass.get(normalizeAddr(input.address));
        items = r ? [r] : [];
      }
      if (input.customerId) {
        items = items.filter((i) => i.customerId === input.customerId);
      }
      return { items, total: items.length, page: input.page ?? 1, pageSize: input.pageSize ?? 20 };
    },

    async verifyAPass(chain, atoken, userAddress): Promise<VerifyAPassResult> {
      void chain;
      const token = tokens.get(normalizeAddr(atoken));
      // also allow looking up seed tokens by known addresses
      const seedTok =
        token ??
        SEED_ATOKEN_BY_ADDRESS[normalizeAddr(atoken)] ??
        Object.values(SEED_ATOKENS).find(
          (t) => t.address.toLowerCase() === normalizeAddr(atoken),
        );

      if (!seedTok && !token) {
        return {
          code: 1,
          message: 'AToken not found',
          magickLink: 'https://member.cleanverse.com/register',
        };
      }

      const tok = token ?? {
        ...seedTok!,
        rules: seedTok!.rules,
        paused: seedTok!.paused,
      };

      if (tok.paused) {
        return { code: 3, message: 'A-Token is paused' };
      }

      const rec = apass.get(normalizeAddr(userAddress));
      if (!rec) {
        return {
          code: 2,
          message: 'User does not have APass',
          magickLink: 'https://member.cleanverse.com/register',
        };
      }

      for (const rule of tok.rules) {
        const { ok, reason } = passesRule(rec, rule);
        if (!ok) {
          return { code: 3, message: `APass exists but cannot transfer AToken: ${reason}` };
        }
      }

      return { code: 4, message: 'Success - user has valid APass and transfer is allowed' };
    },

    async queryDepositAddress(_chain, address): Promise<DepositAddressResult> {
      return {
        address,
        depositUSDCWallet: address,
        depositUSDTWallet: address,
      };
    },

    async launchAToken(input: LaunchATokenInput) {
      const requestId = randId('IA');
      const issueAssetId = applies.size + 100;
      const row: ApplyRow = {
        requestId,
        flowType: 'LAUNCH',
        applyStatus: 'PENDING',
        chain: input.chain,
        tokenSymbol: input.token_symbol,
        tokenName: input.token_name,
        createdAt: Date.now(),
        issueAssetId,
      };
      applies.set(requestId, row);
      // register provisional rules under a placeholder until ISSUED
      return { requestId, issueAssetId };
    },

    async registerAToken(input: RegisterATokenInput) {
      const requestId = randId('IAR');
      const issueAssetRegisterId = applies.size + 200;
      applies.set(requestId, {
        requestId,
        flowType: 'REGISTER_ATOKEN',
        applyStatus: 'PENDING',
        chain: input.chain,
        atokenAddress: input.atoken_address,
        createdAt: Date.now(),
        issueAssetRegisterId,
      });
      return { requestId, issueAssetRegisterId };
    },

    async launchWrappedAToken(input: LaunchWrappedATokenInput) {
      const requestId = randId('WA');
      const wrappedIssueAssetId = applies.size + 300;
      applies.set(requestId, {
        requestId,
        flowType: 'LAUNCH_WRAPPED',
        applyStatus: 'PENDING',
        chain: input.chain,
        tokenSymbol: input.token_symbol,
        tokenName: input.token_name,
        originTokenAddress: input.origin_token_address,
        createdAt: Date.now(),
        wrappedIssueAssetId,
      });
      return { requestId, wrappedIssueAssetId };
    },

    async registerWrappedAToken(input: RegisterWrappedATokenInput) {
      const requestId = randId('WAR');
      const wrappedAssetRegisterId = applies.size + 400;
      applies.set(requestId, {
        requestId,
        flowType: 'REGISTER_WRAPPED',
        applyStatus: 'PENDING',
        chain: input.chain,
        atokenAddress: input.atoken_address,
        originTokenAddress: input.origin_token_address,
        createdAt: Date.now(),
        wrappedAssetRegisterId,
      });
      return { requestId, wrappedAssetRegisterId };
    },

    async queryApplyStatus(requestId: string): Promise<ApplyStatus> {
      const row = applies.get(requestId);
      if (!row) {
        // Guard: real API may return data as string "{}"
        throw new ApiError({ code: '0002', message: 'requestId not found', data: '{}' });
      }
      return advanceApply(row);
    },

    async listMyATokens(input: ListMyATokensInput): Promise<Paginated<ATokenApplyRow>> {
      const items: ATokenApplyRow[] = [...applies.values()].map((r) => advanceApply(r));
      // include seed tokens as ISSUED
      for (const t of Object.values(SEED_ATOKENS)) {
        items.push({
          requestId: `SEED_${t.symbol}`,
          flowType: 'LAUNCH',
          applyStatus: 'ISSUED',
          chain: DEMO_CHAIN,
          atokenAddress: t.address,
          tokenSymbol: t.symbol,
          tokenName: t.name,
        });
      }
      return {
        items,
        total: items.length,
        page: input.page ?? 1,
        pageSize: input.pageSize ?? 20,
      };
    },

    async addATokenRule(input: RuleMutationInput): Promise<TxResult> {
      const t = tokens.get(normalizeAddr(input.atoken));
      if (!t) throw new ApiError({ code: '0002', message: 'AToken not found' });
      t.rules.push({
        ...input.rule,
        countries: input.rule.countries ? [...input.rule.countries] : undefined,
      });
      return { txHash: `0x${randomBytes(32).toString('hex')}`, success: true };
    },

    async queryATokenRules(_chain, atoken): Promise<ComplianceRule[]> {
      const t =
        tokens.get(normalizeAddr(atoken)) ?? SEED_ATOKEN_BY_ADDRESS[normalizeAddr(atoken)];
      if (!t) throw new ApiError({ code: '0002', message: 'AToken not found' });
      return t.rules.map((r) => ({ ...r }));
    },

    async removeATokenRule(_chain, atoken, index): Promise<TxResult> {
      const t = tokens.get(normalizeAddr(atoken));
      if (!t) throw new ApiError({ code: '0002', message: 'AToken not found' });
      if (index < 0 || index >= t.rules.length) {
        throw new ApiError({ code: '0001', message: 'Invalid rule index' });
      }
      t.rules.splice(index, 1);
      return { txHash: `0x${randomBytes(32).toString('hex')}`, success: true };
    },

    async isATokenPaused(_chain, atoken) {
      const t =
        tokens.get(normalizeAddr(atoken)) ?? SEED_ATOKEN_BY_ADDRESS[normalizeAddr(atoken)];
      return t?.paused ?? false;
    },

    async setATokenPaused(_chain, atoken, paused) {
      const t = tokens.get(normalizeAddr(atoken));
      if (!t) {
        // allow pausing seed tokens by cloning into mutable map
        const seed = SEED_ATOKEN_BY_ADDRESS[normalizeAddr(atoken)];
        if (!seed) throw new ApiError({ code: '0002', message: 'AToken not found' });
        tokens.set(normalizeAddr(atoken), {
          address: seed.address,
          symbol: seed.symbol,
          name: seed.name,
          rules: cloneRules(seed.rules),
          paused,
        });
      } else {
        t.paused = paused;
      }
      return { txHash: `0x${randomBytes(32).toString('hex')}`, success: true };
    },

    async addInstitutionalWhitelist(input: WhitelistInput): Promise<WhitelistResult> {
      const key = `${input.chain}:${input.symbol ?? input.assetAddress ?? 'default'}`;
      const set = whitelist.get(key) ?? new Set();
      for (const w of input.walletAddresses) set.add(normalizeAddr(w));
      whitelist.set(key, set);
      return { success: true, txHash: `0x${randomBytes(32).toString('hex')}` };
    },

    async removeInstitutionalWhitelist(input: WhitelistRemoveInput): Promise<WhitelistResult> {
      const key = `${input.chain}:${input.symbol ?? input.assetAddress ?? 'default'}`;
      const set = whitelist.get(key);
      if (set && input.walletAddresses) {
        for (const w of input.walletAddresses) set.delete(normalizeAddr(w));
      }
      return { success: true };
    },

    async restoreInstitutionalWhitelist(input: WhitelistRemoveInput): Promise<WhitelistResult> {
      void input;
      return { success: true };
    },

    async validatorGrant(_input: ValidatorGrantInput): Promise<TxResult> {
      return { success: true, txHash: `0x${randomBytes(32).toString('hex')}` };
    },

    async validatorRegister(input: ValidatorRegisterInput): Promise<TxResult> {
      const key = normalizeAddr(input.contractAddress);
      validatorPools.set(key, {
        registered: true,
        paused: false,
        rules: input.rule ? [input.rule] : [],
      });
      return { success: true, txHash: `0x${randomBytes(32).toString('hex')}` };
    },

    async validatorIsRegistered(_chain, contractAddress) {
      return validatorPools.get(normalizeAddr(contractAddress))?.registered ?? false;
    },

    async validatorSetRule(input: ValidatorSetRuleInput): Promise<TxResult> {
      const pool = validatorPools.get(normalizeAddr(input.contractAddress));
      if (!pool) throw new ApiError({ code: '0002', message: 'Validator pool not registered' });
      pool.rules = [...input.rules];
      return { success: true };
    },

    async validatorAddRule(input: ValidatorAddRuleInput): Promise<TxResult> {
      const pool = validatorPools.get(normalizeAddr(input.contractAddress));
      if (!pool) throw new ApiError({ code: '0002', message: 'Validator pool not registered' });
      pool.rules.push(input.rule);
      return { success: true };
    },

    async validatorRemoveRule(_chain, contractAddress, index) {
      const pool = validatorPools.get(normalizeAddr(contractAddress));
      if (!pool) throw new ApiError({ code: '0002', message: 'Validator pool not registered' });
      pool.rules.splice(index, 1);
      return { success: true };
    },

    async validatorRules(_chain, contractAddress) {
      return validatorPools.get(normalizeAddr(contractAddress))?.rules ?? [];
    },

    async validatorVerify(chain, contractAddress, userAddress) {
      const pool = validatorPools.get(normalizeAddr(contractAddress));
      if (!pool?.registered) return { valid: false };
      if (pool.paused) return { valid: false };
      const rec = apass.get(normalizeAddr(userAddress));
      if (!rec) return { valid: false };
      for (const rule of pool.rules) {
        if (!passesRule(rec, rule).ok) return { valid: false };
      }
      void chain;
      return { valid: true };
    },

    async validatorIsPaused(_chain, contractAddress) {
      return validatorPools.get(normalizeAddr(contractAddress))?.paused ?? false;
    },

    async validatorSetPaused(_chain, contractAddress, paused) {
      const pool = validatorPools.get(normalizeAddr(contractAddress));
      if (!pool) throw new ApiError({ code: '0002', message: 'Validator pool not registered' });
      pool.paused = paused;
      return { success: true };
    },

    async queryDepositATokenList(_chain, filter) {
      let tokensList = Object.values(SEED_ATOKENS).map((t) => ({
        symbol: t.symbol,
        address: t.address,
        accesscore_address: '0xACCESSCORE00000000000000000000000001',
        decimals: 6,
        name: t.name,
      }));
      if (filter?.symbol) {
        tokensList = tokensList.filter(
          (t) => t.symbol?.toLowerCase() === filter.symbol!.toLowerCase(),
        );
      }
      if (filter?.address) {
        tokensList = tokensList.filter(
          (t) => t.address?.toLowerCase() === filter.address!.toLowerCase(),
        );
      }
      return { tokens: tokensList };
    },

    async queryInstitutionWhitelist(_chain, _symbol) {
      return { addresses: [...(whitelist.get(`${_chain}:${_symbol ?? 'default'}`) ?? [])] };
    },

    async queryTxs(_input: QueryTxsInput) {
      return { items: [], total: 0 };
    },

    async queryInstitutionTxs(_input: QueryInstitutionTxsInput) {
      return { items: [], total: 0 };
    },

    async downloadTravelRule(input: DownloadTravelRuleInput) {
      return {
        downloadUrl: `https://example.cleanverse.local/travel-rule/${input.txHash}.pdf`,
        fileName: `travel-rule-${input.txHash.slice(0, 10)}.pdf`,
      };
    },

    async faucet(input: FaucetInput) {
      return {
        tx_hash: `0x${randomBytes(32).toString('hex')}`,
        amount: '1000000',
      };
    },

    async queryRampCountries(): Promise<RampCountry[]> {
      return [
        { code: 'US', name: 'United States' },
        { code: 'SG', name: 'Singapore' },
      ];
    },

    async queryRampFiatCurrencies(): Promise<RampFiat[]> {
      return [
        { code: 'USD', name: 'US Dollar' },
        { code: 'SGD', name: 'Singapore Dollar' },
      ];
    },

    async queryRampCryptoCurrencies(): Promise<RampCrypto[]> {
      return [
        { symbol: 'USDC', chain: 'base' },
        { symbol: 'USDT', chain: 'base' },
      ];
    },

    async queryRampPaymentMethods(): Promise<RampPaymentMethod[]> {
      return [
        { id: 'card', name: 'Card' },
        { id: 'bank', name: 'Bank Transfer' },
      ];
    },

    async queryRampQuote(input: RampQuoteInput): Promise<RampQuote> {
      const quoteToken = `qt_${randomBytes(12).toString('hex')}`;
      const expiresAt = Date.now() + 15 * 60 * 1000;
      quotes.set(quoteToken, { token: quoteToken, expiresAt, used: false, input });
      return {
        quoteToken,
        fiatAmount: String(input.amount),
        cryptoAmount: String(input.amount),
        expiresAt,
        rate: '1.0',
      };
    },

    async createRampWidgetUrl(input: CreateRampWidgetInput) {
      const q = quotes.get(input.quoteToken);
      if (!q || q.used || q.expiresAt < Date.now()) {
        throw new ApiError({
          code: '0002',
          message: '[RM_007] quote token not found, expired, already used, or not issued',
          subCode: 'RM_007',
        });
      }
      q.used = true;
      const orderId = `ord_${randomBytes(8).toString('hex')}`;
      orders.set(orderId, {
        orderId,
        status: 'CREATED',
        buyOrSell: q.input.buyOrSell,
        wallet: q.input.wallet,
        chain: q.input.chain,
      });
      return {
        orderId,
        widgetUrl: `https://ramp.cleanverse.local/widget?orderId=${orderId}`,
      };
    },

    async queryRampOrder(orderId: string): Promise<RampOrder> {
      const o = orders.get(orderId);
      if (!o) {
        throw new ApiError({
          code: '0002',
          message: '[RM_005] order not found',
          subCode: 'RM_005',
        });
      }
      return o;
    },

    verifyAtokenApplyWebhookSignature(rawBody: string, signatureHex: string): boolean {
      // mock: accept signatures that match hmac of body with fixed mock key, or "mock-ok"
      if (signatureHex === 'mock-ok') return true;
      const key = Buffer.from('mock-cleanverse-key-32bytes-long!!');
      const expected = createHmac('sha256', key).update(rawBody, 'utf8').digest('hex');
      return expected.toLowerCase() === signatureHex.toLowerCase();
    },
  };

  // expose events for tests / WS bus wiring
  (adapter as CleanverseAdapter & { _drainEvents: () => MockEvent[] })._drainEvents = () => {
    const copy = [...events];
    events.length = 0;
    return copy;
  };

  // ensure seed tokens are in mutable map
  for (const t of Object.values(SEED_ATOKENS)) {
    if (!tokens.has(t.address.toLowerCase())) {
      tokens.set(t.address.toLowerCase(), {
        ...t,
        rules: t.rules.map((r) => ({ ...r, countries: r.countries ? [...r.countries] : undefined })),
      });
    }
  }

  void DEMO_WALLETS;
  return adapter;
}
