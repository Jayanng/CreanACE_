import { hmacSha256Hex } from './crypto';
import { ApiError, NeedsOverrideError } from './errors';
import { CooperateHttp } from './http';
import type {
  APassRecord,
  ATokenApplyRow,
  ApplyStatus,
  CleanverseAdapter,
  CleanverseConfig,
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

/** Parse tier which the API returns as a STRING. */
function parseTier(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') return Number(raw);
  return 0;
}

/**
 * Map app/internal chain ids onto Cooperate API chain names.
 * Cleanverse live rejects `monad-testnet` ("chain is not supported yet") but
 * accepts `monad`. Keep the app's internal name for on-chain / UI, normalize
 * only at the live HTTP boundary.
 */
function toCooperateChain(chain: string | undefined | null): string {
  const c = String(chain ?? '').trim();
  if (!c) return c;
  const lower = c.toLowerCase();
  if (lower === 'monad-testnet' || lower === 'monad_testnet') return 'monad';
  return c;
}

/** Shallow-copy payloads that carry a top-level `chain` field. */
function withCooperateChain<T extends { chain?: string }>(input: T): T {
  if (!input?.chain) return input;
  return { ...input, chain: toCooperateChain(input.chain) };
}

function normalizeAPass(data: Record<string, unknown>, chain?: string, address?: string): APassRecord {
  const countriesRaw = data.countries ?? data.countryTags ?? [];
  const countries = Array.isArray(countriesRaw)
    ? countriesRaw.map(String)
    : typeof countriesRaw === 'string'
      ? countriesRaw.split(',').filter(Boolean)
      : [];

  return {
    customerId: String(data.customerId ?? ''),
    cvRecordId: String(data.cvRecordId ?? ''),
    tier: parseTier(data.tier),
    subTier: Number(data.subTier ?? 0),
    group: String(data.group ?? ''),
    subGroup: String(data.subGroup ?? ''),
    status: Number(data.status ?? 1),
    expirationTime: Number(data.expirationTime ?? 0),
    currentKycHash: data.currentKycHash ? String(data.currentKycHash) : undefined,
    countries,
    chain: chain ?? (data.chain ? String(data.chain) : undefined),
    address: address ?? (data.address ? String(data.address) : undefined),
  };
}

/** query_apply_status `data` can be the string "{}" — guard parse. */
function parseApplyData(data: unknown, requestId: string): ApplyStatus {
  let d: Record<string, unknown> = {};
  if (typeof data === 'string') {
    try {
      const parsed = JSON.parse(data);
      if (parsed && typeof parsed === 'object') d = parsed as Record<string, unknown>;
    } catch {
      d = {};
    }
  } else if (data && typeof data === 'object') {
    d = data as Record<string, unknown>;
  }

  return {
    requestId: String(d.requestId ?? requestId),
    flowType: d.flowType ? String(d.flowType) : undefined,
    applyStatus: String(d.applyStatus ?? 'PENDING'),
    chain: d.chain ? String(d.chain) : undefined,
    atokenAddress: d.atokenAddress ? String(d.atokenAddress) : undefined,
    originTokenAddress: d.originTokenAddress ? String(d.originTokenAddress) : undefined,
    tokenSymbol: d.tokenSymbol ? String(d.tokenSymbol) : undefined,
    tokenName: d.tokenName ? String(d.tokenName) : undefined,
    txHash: d.txHash ? String(d.txHash) : undefined,
    rejectReason: d.rejectReason ? String(d.rejectReason) : undefined,
    issueErrorMsg: d.issueErrorMsg ? String(d.issueErrorMsg) : undefined,
    callbackUrl: d.callbackUrl ? String(d.callbackUrl) : undefined,
    callbackStatus: d.callbackStatus ? String(d.callbackStatus) : undefined,
    callbackAttempts:
      d.callbackAttempts !== undefined ? Number(d.callbackAttempts) : undefined,
    callbackLastError: d.callbackLastError ? String(d.callbackLastError) : undefined,
    issueAssetId: d.issueAssetId !== undefined ? Number(d.issueAssetId) : undefined,
  };
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export function createRealAdapter(config: CleanverseConfig = {}): CleanverseAdapter {
  const baseUrl =
    config.baseUrl ||
    process.env.CLEANVERSE_BASE_URL ||
    'https://uatapi.cleanverse.com/api/cooperate';
  const apiId = config.apiId || process.env.CLEANVERSE_API_ID || '';
  const apiKey = config.apiKey || process.env.CLEANVERSE_API_KEY;

  if (!apiId) {
    throw new Error('CLEANVERSE_API_ID is required for live mode');
  }

  const http = new CooperateHttp({ baseUrl, apiId, apiKey });

  const adapter: CleanverseAdapter = {
    async generateAPass(input: GenerateAPassInput): Promise<GenerateAPassResult> {
      const { allowOverride, ...raw } = input;
      const body = {
        ...raw,
        wallet: {
          ...raw.wallet,
          chain: toCooperateChain(raw.wallet.chain),
        },
      };
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/generate_apass',
        body,
        false,
      );

      if (String(res.code) === '1000') {
        if (allowOverride || body.override) {
          const retry = await http.postEncrypted<Record<string, unknown>>('/generate_apass', {
            ...body,
            override: true,
          });
          const d = (retry.data ?? {}) as Record<string, unknown>;
          const wallet = d.wallet as Record<string, unknown> | undefined;
          return {
            customerId: String(d.customerId ?? body.customerId),
            cvRecordId: String(d.cvRecordId ?? ''),
            tier: parseTier(d.tier),
            wallet: wallet
              ? {
                  operate: wallet.operate ? String(wallet.operate) : undefined,
                  address: String(wallet.address ?? body.wallet.address),
                  chain: String(wallet.chain ?? body.wallet.chain),
                  txHash: wallet.txHash ? String(wallet.txHash) : undefined,
                  depositUSDCWallet: wallet.depositUSDCWallet
                    ? String(wallet.depositUSDCWallet)
                    : undefined,
                  depositUSDTWallet: wallet.depositUSDTWallet
                    ? String(wallet.depositUSDTWallet)
                    : undefined,
                }
              : undefined,
          };
        }
        throw new NeedsOverrideError(res.message);
      }

      if (String(res.code) !== '0000') {
        throw new ApiError({
          code: String(res.code),
          message: res.message ?? 'generate_apass failed',
          data: res.data,
        });
      }

      const d = (res.data ?? {}) as Record<string, unknown>;
      const wallet = d.wallet as Record<string, unknown> | undefined;
      return {
        customerId: String(d.customerId ?? body.customerId),
        cvRecordId: String(d.cvRecordId ?? ''),
        tier: parseTier(d.tier),
        wallet: wallet
          ? {
              operate: wallet.operate ? String(wallet.operate) : undefined,
              address: String(wallet.address ?? body.wallet.address),
              chain: String(wallet.chain ?? body.wallet.chain),
              txHash: wallet.txHash ? String(wallet.txHash) : undefined,
            }
          : undefined,
      };
    },

    async updateStatus(input: UpdateStatusInput): Promise<UpdateStatusResult> {
      const payload = {
        ...input,
        wallet: {
          ...input.wallet,
          chain: toCooperateChain(input.wallet.chain),
        },
      };
      const res = await http.postEncrypted<Record<string, unknown>>('/update_status', payload);
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { txHash: d.txHash ? String(d.txHash) : undefined };
    },

    async queryAPass(chain, address): Promise<APassRecord> {
      const res = await http.postPlain<Record<string, unknown>>('/query_apass', {
        chain: toCooperateChain(chain),
        address,
      });
      return normalizeAPass((res.data ?? {}) as Record<string, unknown>, String(chain), address);
    },

    async queryAPassList(input: QueryAPassListInput): Promise<Paginated<APassRecord>> {
      const res = await http.postPlain<unknown>('/query_apass_list', input);
      const data = res.data;
      let items: APassRecord[] = [];
      if (Array.isArray(data)) {
        items = data.map((row) => normalizeAPass(row as Record<string, unknown>));
      } else if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>;
        const list = (obj.list ?? obj.items ?? obj.records ?? []) as unknown[];
        items = Array.isArray(list)
          ? list.map((row) => normalizeAPass(row as Record<string, unknown>))
          : [];
      }
      return { items, total: items.length };
    },

    async verifyAPass(chain, atoken, userAddress): Promise<VerifyAPassResult> {
      // Outer code = call success; nested data.code = verification verdict
      const res = await http.postPlain<Record<string, unknown>>(
        '/verify_apass',
        { chain: toCooperateChain(chain), atoken, address: userAddress },
        false,
      );
      if (String(res.code) !== '0000') {
        throw new ApiError({
          code: String(res.code),
          message: res.message ?? 'verify_apass failed',
          data: res.data,
        });
      }
      const d = (res.data ?? {}) as Record<string, unknown>;
      const code = Number(d.code) as 1 | 2 | 3 | 4;
      return {
        code: ([1, 2, 3, 4] as const).includes(code as 1 | 2 | 3 | 4) ? code : 1,
        message: String(d.message ?? res.message ?? ''),
        magickLink: d.magickLink ? String(d.magickLink) : undefined,
      };
    },

    async queryDepositAddress(chain, address): Promise<DepositAddressResult> {
      const res = await http.postPlain<Record<string, unknown>>('/query_deposit_address', {
        chain: toCooperateChain(chain),
        address,
      });
      const d = (res.data ?? {}) as Record<string, unknown>;
      return {
        address: d.address ? String(d.address) : address,
        depositUSDCWallet: d.depositUSDCWallet ? String(d.depositUSDCWallet) : undefined,
        depositUSDTWallet: d.depositUSDTWallet ? String(d.depositUSDTWallet) : undefined,
        depositUSDCAccount: d.depositUSDCAccount ? String(d.depositUSDCAccount) : undefined,
        depositUSDTAccount: d.depositUSDTAccount ? String(d.depositUSDTAccount) : undefined,
        apassAddress: d.apassAddress ? String(d.apassAddress) : undefined,
      };
    },

    async launchAToken(input: LaunchATokenInput) {
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/atoken/launch',
        withCooperateChain(input),
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return {
        requestId: String(d.requestId ?? ''),
        issueAssetId: Number(d.issueAssetId ?? 0),
      };
    },

    async registerAToken(input: RegisterATokenInput) {
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/atoken/register_atoken',
        withCooperateChain(input),
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return {
        requestId: String(d.requestId ?? ''),
        issueAssetRegisterId: Number(d.issueAssetRegisterId ?? d.issueAssetId ?? 0),
      };
    },

    async launchWrappedAToken(input: LaunchWrappedATokenInput) {
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/atoken/launch_wrapped_atoken',
        withCooperateChain(input),
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return {
        requestId: String(d.requestId ?? ''),
        wrappedIssueAssetId: Number(d.wrappedIssueAssetId ?? d.issueAssetId ?? 0),
      };
    },

    async registerWrappedAToken(input: RegisterWrappedATokenInput) {
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/atoken/register_wrapped_atoken',
        withCooperateChain(input),
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return {
        requestId: String(d.requestId ?? ''),
        wrappedAssetRegisterId: Number(d.wrappedAssetRegisterId ?? d.issueAssetId ?? 0),
      };
    },

    /**
     * Poll GET /atoken/query_apply_status/{requestId} with exponential backoff up to 60s.
     * Returns latest status (does not require terminal state unless already terminal).
     */
    async queryApplyStatus(requestId: string): Promise<ApplyStatus> {
      const deadline = Date.now() + 60_000;
      let delay = 1000;
      let last: ApplyStatus = {
        requestId,
        applyStatus: 'PENDING',
      };

      while (Date.now() < deadline) {
        const res = await http.get<unknown>(
          `/atoken/query_apply_status/${requestId}`,
          false,
        );
        if (String(res.code) === '0000') {
          last = parseApplyData(res.data, requestId);
          const terminal = ['ISSUED', 'REJECTED', 'ISSUE_FAILED'];
          if (terminal.includes(String(last.applyStatus))) return last;
        }
        await sleep(delay);
        delay = Math.min(delay * 1.5, 8000);
      }
      return last;
    },

    async listMyATokens(input: ListMyATokensInput): Promise<Paginated<ATokenApplyRow>> {
      // GET with query params only — no body encryption
      const qs = new URLSearchParams();
      if (input.chain) qs.set('chain', toCooperateChain(input.chain));
      if (input.page !== undefined) qs.set('page', String(input.page));
      if (input.pageSize !== undefined) qs.set('pageSize', String(input.pageSize));
      const path = `/atoken/list_my_atokens${qs.toString() ? `?${qs}` : ''}`;
      const res = await http.get<unknown>(path);
      const data = res.data;
      let items: ATokenApplyRow[] = [];
      if (Array.isArray(data)) {
        items = data.map((row) =>
          parseApplyData(row, String((row as Record<string, unknown>).requestId ?? '')),
        );
      } else if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>;
        const list = (obj.list ?? obj.items ?? []) as unknown[];
        items = Array.isArray(list)
          ? list.map((row) =>
              parseApplyData(row, String((row as Record<string, unknown>).requestId ?? '')),
            )
          : [];
      }
      return { items, total: items.length };
    },

    async addATokenRule(input: RuleMutationInput): Promise<TxResult> {
      const res = await http.postEncrypted<Record<string, unknown>>('/atoken/add_rule', {
        chain: toCooperateChain(input.chain),
        atoken: input.atoken,
        rule: input.rule,
      });
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { txHash: d.txHash ? String(d.txHash) : undefined, success: true };
    },

    async queryATokenRules(chain, atoken): Promise<ComplianceRule[]> {
      const res = await http.postPlain<unknown>('/atoken/rules', {
        chain: toCooperateChain(chain),
        atoken,
      });
      const data = res.data;
      if (Array.isArray(data)) return data as ComplianceRule[];
      if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>;
        if (Array.isArray(obj.rules)) return obj.rules as ComplianceRule[];
      }
      return [];
    },

    async removeATokenRule(chain, atoken, index): Promise<TxResult> {
      const res = await http.postEncrypted<Record<string, unknown>>('/atoken/remove_rule', {
        chain: toCooperateChain(chain),
        atoken,
        index,
      });
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { txHash: d.txHash ? String(d.txHash) : undefined, success: true };
    },

    async isATokenPaused(chain, atoken) {
      const res = await http.postPlain<Record<string, unknown>>('/atoken/is_paused', {
        chain: toCooperateChain(chain),
        atoken,
      });
      const d = res.data as Record<string, unknown> | boolean | null;
      if (typeof d === 'boolean') return d;
      if (d && typeof d === 'object') return Boolean(d.paused ?? d.is_paused ?? d.isPaused);
      return false;
    },

    async setATokenPaused(chain, atoken, paused) {
      const res = await http.postEncrypted<Record<string, unknown>>('/atoken/set_paused', {
        chain: toCooperateChain(chain),
        atoken,
        paused,
      });
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { txHash: d.txHash ? String(d.txHash) : undefined, success: true };
    },

    async addInstitutionalWhitelist(input: WhitelistInput): Promise<WhitelistResult> {
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/atoken/add_whitelist_for_institutional',
        withCooperateChain(input),
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { txHash: d.txHash ? String(d.txHash) : undefined, success: true };
    },

    async removeInstitutionalWhitelist(input: WhitelistRemoveInput): Promise<WhitelistResult> {
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/atoken/remove_whitelist_for_institutional',
        withCooperateChain(input),
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { txHash: d.txHash ? String(d.txHash) : undefined, success: true };
    },

    async restoreInstitutionalWhitelist(input: WhitelistRemoveInput): Promise<WhitelistResult> {
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/atoken/restore_whitelist_for_institutional',
        withCooperateChain(input),
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { txHash: d.txHash ? String(d.txHash) : undefined, success: true };
    },

    async validatorGrant(input: ValidatorGrantInput): Promise<TxResult> {
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/validator/grant',
        withCooperateChain(input),
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { txHash: d.txHash ? String(d.txHash) : undefined, success: true };
    },

    async validatorRegister(input: ValidatorRegisterInput): Promise<TxResult> {
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/validator/register',
        withCooperateChain(input),
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { txHash: d.txHash ? String(d.txHash) : undefined, success: true };
    },

    async validatorIsRegistered(chain, contractAddress) {
      const res = await http.postPlain<Record<string, unknown>>('/validator/is_register', {
        chain: toCooperateChain(chain),
        contractAddress,
      });
      const d = res.data as Record<string, unknown> | boolean | null;
      if (typeof d === 'boolean') return d;
      if (d && typeof d === 'object') {
        return Boolean(d.is_register ?? d.isRegistered ?? d.registered);
      }
      return false;
    },

    async validatorSetRule(input: ValidatorSetRuleInput): Promise<TxResult> {
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/validator/set_rule',
        withCooperateChain(input),
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { txHash: d.txHash ? String(d.txHash) : undefined, success: true };
    },

    async validatorAddRule(input: ValidatorAddRuleInput): Promise<TxResult> {
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/validator/add_rule',
        withCooperateChain(input),
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { txHash: d.txHash ? String(d.txHash) : undefined, success: true };
    },

    async validatorRemoveRule(chain, contractAddress, index) {
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/validator/remove_rule',
        { chain: toCooperateChain(chain), contractAddress, index },
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { txHash: d.txHash ? String(d.txHash) : undefined, success: true };
    },

    async validatorRules(chain, contractAddress) {
      const res = await http.postPlain<unknown>('/validator/rules', {
        chain: toCooperateChain(chain),
        contractAddress,
      });
      const data = res.data;
      if (Array.isArray(data)) return data as ComplianceRule[];
      if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>;
        if (Array.isArray(obj.rules)) return obj.rules as ComplianceRule[];
      }
      return [];
    },

    async validatorVerify(chain, contractAddress, userAddress) {
      const res = await http.postPlain<Record<string, unknown>>('/validator/verify', {
        chain: toCooperateChain(chain),
        contractAddress,
        address: userAddress,
      });
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { valid: Boolean(d.valid) };
    },

    async validatorIsPaused(chain, contractAddress) {
      const res = await http.postPlain<Record<string, unknown>>('/validator/is_paused', {
        chain: toCooperateChain(chain),
        contractAddress,
      });
      const d = res.data as Record<string, unknown> | boolean | null;
      if (typeof d === 'boolean') return d;
      if (d && typeof d === 'object') return Boolean(d.paused ?? d.is_paused);
      return false;
    },

    async validatorSetPaused(chain, contractAddress, paused) {
      const res = await http.postEncrypted<Record<string, unknown>>(
        '/validator/set_paused',
        { chain: toCooperateChain(chain), contractAddress, paused },
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return { txHash: d.txHash ? String(d.txHash) : undefined, success: true };
    },

    async queryDepositATokenList(chain, filter) {
      const res = await http.postPlain<unknown>('/query_deposit_atoken_list', {
        chain: toCooperateChain(chain),
        ...filter,
      });
      const data = res.data;
      if (Array.isArray(data)) return { tokens: data as never[] };
      if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>;
        const list = (obj.list ?? obj.tokens ?? obj.items ?? []) as unknown[];
        return { tokens: list as never[] };
      }
      return { tokens: [] };
    },

    async queryInstitutionWhitelist(chain, symbol) {
      const res = await http.postPlain<unknown>('/query_institution_white_list', {
        chain: toCooperateChain(chain),
        symbol,
      });
      const data = res.data;
      if (Array.isArray(data)) return { addresses: data.map(String) };
      if (data && typeof data === 'object') {
        return data as { addresses?: string[]; items?: unknown[] };
      }
      return {};
    },

    async queryTxs(input: QueryTxsInput): Promise<Paginated<import('./types').TxRow>> {
      const res = await http.postPlain<unknown>('/query_txs', input);
      const data = res.data;
      if (Array.isArray(data)) return { items: data as never[], total: data.length };
      if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>;
        const list = (obj.list ?? obj.items ?? []) as unknown[];
        return { items: list as never[], total: list.length };
      }
      return { items: [] };
    },

    async queryInstitutionTxs(input: QueryInstitutionTxsInput) {
      // Service-Partner audit of deposit/withdraw flows between an institution
      // and a user (POST /query_institution_txs). Required: institutionAddress,
      // userAddress, type (deposit|withdraw). Chain normalized (camelCase → snake).
      const res = await http.postPlain<unknown>('/query_institution_txs', {
        chain: toCooperateChain(input.chain ?? 'monad-testnet'),
        institutionAddress: input.institutionAddress,
        userAddress: input.userAddress,
        type: input.type,
        ...(input.symbol ? { symbol: input.symbol } : {}),
        ...(input.startTime ? { startTime: input.startTime } : {}),
        ...(input.endTime ? { endTime: input.endTime } : {}),
        page: input.page ?? 1,
        pageSize: input.pageSize ?? 20,
      });
      const s = (v: unknown) => (v == null ? undefined : String(v));
      const n = (v: unknown) =>
        v == null || Number.isNaN(Number(v)) ? undefined : Number(v);
      const mapTx = (t: Record<string, unknown>) => ({
        chain: s(t.chain),
        symbol: s(t.symbol),
        txHash: s(t.tx_hash ?? t.txHash),
        fromAddress: s(t.from_address ?? t.fromAddress),
        fromOrgName: s(t.from_org_name ?? t.fromOrgName),
        toAddress: s(t.to_address ?? t.toAddress),
        amount: s(t.amount),
        feeAmount: s(t.fee_amount ?? t.feeAmount),
        type: s(t.type),
        blockNumber: n(t.block_number ?? t.blockNumber),
        blockTime: n(t.block_time ?? t.blockTime),
        status: s(t.status),
      });
      const data = res.data;
      if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>;
        const groups = (obj.tx_groups ?? obj.txGroups ?? obj.list ?? obj.items ?? []) as unknown[];
        const items = groups.map((g) => {
          const grp = (g ?? {}) as Record<string, unknown>;
          const txs = (grp.txs ?? []) as Record<string, unknown>[];
          return { txs: txs.map(mapTx) };
        });
        return {
          items: items as never[],
          total: n(obj.total_count ?? obj.totalCount) ?? items.length,
        };
      }
      return { items: [] };
    },

    async downloadTravelRule(input: DownloadTravelRuleInput) {
      const res = await http.postPlain<Record<string, unknown>>(
        '/download_travel_rule',
        input,
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return {
        downloadUrl: String(d.downloadUrl ?? d.url ?? ''),
        fileName: String(d.fileName ?? d.filename ?? 'travel-rule.pdf'),
      };
    },

    async faucet(input: FaucetInput) {
      const res = await http.postPlain<Record<string, unknown>>('/faucet', input);
      const d = (res.data ?? {}) as Record<string, unknown>;
      return {
        tx_hash: String(d.tx_hash ?? d.txHash ?? ''),
        amount: String(d.amount ?? '0'),
      };
    },

    async queryRampCountries(): Promise<RampCountry[]> {
      const res = await http.postPlain<unknown>('/query_ramp_countries', {});
      return Array.isArray(res.data) ? (res.data as RampCountry[]) : [];
    },

    async queryRampFiatCurrencies(): Promise<RampFiat[]> {
      const res = await http.postPlain<unknown>('/query_ramp_fiat_currencies', {});
      return Array.isArray(res.data) ? (res.data as RampFiat[]) : [];
    },

    async queryRampCryptoCurrencies(): Promise<RampCrypto[]> {
      const res = await http.postPlain<unknown>('/query_ramp_crypto_currencies', {});
      return Array.isArray(res.data) ? (res.data as RampCrypto[]) : [];
    },

    async queryRampPaymentMethods(): Promise<RampPaymentMethod[]> {
      const res = await http.postPlain<unknown>('/query_ramp_payment_methods', {});
      return Array.isArray(res.data) ? (res.data as RampPaymentMethod[]) : [];
    },

    async queryRampQuote(input: RampQuoteInput): Promise<RampQuote> {
      // Map to the documented /query_ramp_quote body: isBuyOrSell, network,
      // paymentMethod, and fiatAmount (BUY) / cryptoAmount (SELL). Chain is
      // normalized (monad-testnet → monad); Cleanverse rejects camelCase chains.
      const isBuyOrSell = input.buyOrSell;
      const amountNum = Number(input.amount);
      const body: Record<string, unknown> = {
        fiatCurrency: input.fiatCurrency,
        cryptoCurrency: input.cryptoCurrency,
        isBuyOrSell,
        network: toCooperateChain(input.chain),
        paymentMethod: input.paymentMethod ?? 'credit_debit_card',
      };
      if (isBuyOrSell === 'BUY') body.fiatAmount = amountNum;
      else body.cryptoAmount = amountNum;
      const res = await http.postPlain<Record<string, unknown>>(
        '/query_ramp_quote',
        body,
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return {
        quoteToken: String(d.quoteToken ?? ''),
        fiatAmount: d.fiatAmount !== undefined ? String(d.fiatAmount) : undefined,
        cryptoAmount: d.cryptoAmount !== undefined ? String(d.cryptoAmount) : undefined,
        expiresAt: d.expiresAt !== undefined ? Number(d.expiresAt) : undefined,
        rate:
          d.conversionPrice !== undefined
            ? String(d.conversionPrice)
            : d.rate !== undefined
            ? String(d.rate)
            : undefined,
      };
    },

    async createRampWidgetUrl(input: CreateRampWidgetInput) {
      // wallet.chain must match the quoted network; UAT also enforces userIp
      // ("cannot be empty") even though the spec marks it optional.
      const body: Record<string, unknown> = {
        quoteToken: input.quoteToken,
        wallet: {
          address: input.wallet.address,
          chain: toCooperateChain(input.wallet.chain),
        },
        userIp: input.userIp || '0.0.0.0',
      };
      if (input.email) body.email = input.email;
      const res = await http.postPlain<Record<string, unknown>>(
        '/create_ramp_widget_url',
        body,
      );
      const d = (res.data ?? {}) as Record<string, unknown>;
      return {
        orderId: String(d.orderId ?? ''),
        widgetUrl: String(d.widgetUrl ?? ''),
      };
    },

    async queryRampOrder(orderId: string): Promise<RampOrder> {
      const res = await http.postPlain<Record<string, unknown>>('/query_ramp_order', {
        orderId,
      });
      const d = (res.data ?? {}) as Record<string, unknown>;
      return {
        orderId: String(d.orderId ?? orderId),
        status: String(d.status ?? ''),
        buyOrSell: d.buyOrSell ? String(d.buyOrSell) : undefined,
        wallet: d.wallet ? String(d.wallet) : undefined,
        chain: d.chain ? String(d.chain) : undefined,
        payload: d,
      };
    },

    verifyAtokenApplyWebhookSignature(rawBody: string, signatureHex: string): boolean {
      if (!apiKey) return false;
      const expected = hmacSha256Hex(rawBody, undefined, apiKey);
      return expected.toLowerCase() === signatureHex.toLowerCase();
    },
  };

  return adapter;
}
