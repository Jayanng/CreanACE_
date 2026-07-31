import { z } from 'zod';

// ---- primitives ----

export const ChainSchema = z.enum([
  'solana',
  'base',
  'avalanche',
  'arbitrum',
  'ethereum',
  'polygon',
  'bsc',
  'monad',
  'hashkey',
  'platon',
]);
export type Chain = z.infer<typeof ChainSchema>;

export const HexSchema = z.string().regex(/^0x[0-9a-fA-F]+$/);
export type Hex = z.infer<typeof HexSchema>;

export const AesEnvelopeSchema = z.object({ data: z.string() });
export type AesEnvelope = z.infer<typeof AesEnvelopeSchema>;

// ---- wallet / identity ----

export const WalletSchema = z.object({
  chain: ChainSchema.or(z.string()),
  address: z.string(),
});
export type Wallet = z.infer<typeof WalletSchema>;

export const IdentityDataSchema = z.object({
  idType: z.enum([
    'ID_CARD',
    'PASSPORT',
    'DRIVER_LICENSE',
    'HK_MACAO_TAIWAN_PASS',
    'RESIDENCE_PERMIT',
  ]),
  fullName: z.string(),
  idNumber: z.string().optional(),
  validUntil: z.string().optional(),
  issuingCountryISO2: z.string().length(2),
});
export type IdentityData = z.infer<typeof IdentityDataSchema>;

export const BankAccountSchema = z.object({
  bankCountry: z.string(),
  bankName: z.string(),
  bankAccount: z.string().optional(),
  bankAccountType: z.string().optional(),
  balance: z.number().optional(),
  currency: z.string().optional(),
});
export type BankAccount = z.infer<typeof BankAccountSchema>;

// ---- A-Pass ----

export const APassRecordSchema = z.object({
  customerId: z.string(),
  cvRecordId: z.string(),
  /** Normalized to number in adapter; API often returns string */
  tier: z.number().int().min(0).max(99),
  subTier: z.number().int().min(0).max(99),
  group: z.string(),
  subGroup: z.string(),
  status: z.number().int(), // 1 Active, 2 Frozen
  expirationTime: z.number(), // Unix seconds
  currentKycHash: z.string().optional(),
  countries: z.array(z.string()),
  chain: z.string().optional(),
  address: z.string().optional(),
});
export type APassRecord = z.infer<typeof APassRecordSchema>;

export const GenerateAPassInputSchema = z.object({
  customerId: z.string().min(12),
  expirationTime: z.number(),
  wallet: WalletSchema,
  identityDataList: z.array(IdentityDataSchema).optional(),
  bankAccountList: z.array(BankAccountSchema).optional(),
  kycSource: z.string().optional(),
  kycId: z.string().optional(),
  subTier: z.number().optional(),
  subGroup: z.string().optional(),
  override: z.boolean().optional(),
  /** Adapter convenience: auto-retry once on code 1000 */
  allowOverride: z.boolean().optional(),
});
export type GenerateAPassInput = z.infer<typeof GenerateAPassInputSchema>;

export const GenerateAPassResultSchema = z.object({
  customerId: z.string(),
  cvRecordId: z.string(),
  tier: z.number(),
  wallet: z
    .object({
      operate: z.string().optional(),
      address: z.string(),
      chain: z.string(),
      txHash: z.string().optional(),
      depositUSDCWallet: z.string().optional(),
      depositUSDCAccount: z.string().optional(),
      depositUSDTWallet: z.string().optional(),
      depositUSDTAccount: z.string().optional(),
      apassAddress: z.string().optional(),
    })
    .optional(),
});
export type GenerateAPassResult = z.infer<typeof GenerateAPassResultSchema>;

export const UpdateStatusInputSchema = z.object({
  customerId: z.string().optional(),
  cvRecordId: z.string().optional(),
  status: z.enum(['1', '2']),
  blacklistReason: z.string().optional(),
  wallet: WalletSchema,
});
export type UpdateStatusInput = z.infer<typeof UpdateStatusInputSchema>;

export const UpdateStatusResultSchema = z.object({
  txHash: z.string().optional(),
});
export type UpdateStatusResult = z.infer<typeof UpdateStatusResultSchema>;

export const QueryAPassListInputSchema = z.object({
  chain: z.string().optional(),
  address: z.string().optional(),
  customerId: z.string().optional(),
  page: z.number().optional(),
  pageSize: z.number().optional(),
});
export type QueryAPassListInput = z.infer<typeof QueryAPassListInputSchema>;

/** Nested verify verdict — NOT the outer envelope code */
export const VerifyAPassResultSchema = z.object({
  code: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  message: z.string(),
  magickLink: z.string().optional(),
});
export type VerifyAPassResult = z.infer<typeof VerifyAPassResultSchema>;

export const DepositAddressResultSchema = z.object({
  address: z.string().optional(),
  depositUSDCWallet: z.string().optional(),
  depositUSDTWallet: z.string().optional(),
  depositUSDCAccount: z.string().optional(),
  depositUSDTAccount: z.string().optional(),
  apassAddress: z.string().optional(),
});
export type DepositAddressResult = z.infer<typeof DepositAddressResultSchema>;

// ---- Compliance rules ----

export const ComplianceRuleSchema = z.object({
  allowed_group: z.string(),
  allowed_sub_group: z.string(),
  min_tier: z.number().int().min(0).max(99),
  min_sub_tier: z.number().int().min(0).max(99),
  is_black_list: z.boolean().optional(),
  countries: z.array(z.string()).optional(),
});
export type ComplianceRule = z.infer<typeof ComplianceRuleSchema>;

// ---- A-Token apply / launch ----

export const FlowTypeSchema = z.enum([
  'LAUNCH',
  'LAUNCH_WRAPPED',
  'REGISTER_ATOKEN',
  'REGISTER_WRAPPED',
]);
export type FlowType = z.infer<typeof FlowTypeSchema>;

export const ApplyStatusValueSchema = z.enum([
  'PENDING',
  'APPROVED',
  'ISSUING',
  'ISSUED',
  'REJECTED',
  'ISSUE_FAILED',
]);
export type ApplyStatusValue = z.infer<typeof ApplyStatusValueSchema>;

export const ApplyStatusSchema = z.object({
  requestId: z.string(),
  flowType: FlowTypeSchema.or(z.string()).optional(),
  applyStatus: ApplyStatusValueSchema.or(z.string()),
  chain: z.string().optional(),
  atokenAddress: z.string().optional(),
  originTokenAddress: z.string().optional(),
  tokenSymbol: z.string().optional(),
  tokenName: z.string().optional(),
  txHash: z.string().optional(),
  rejectReason: z.string().optional(),
  issueErrorMsg: z.string().optional(),
  callbackUrl: z.string().optional(),
  callbackStatus: z.string().optional(),
  callbackAttempts: z.number().optional(),
  callbackLastError: z.string().optional(),
  issueAssetId: z.number().optional(),
});
export type ApplyStatus = z.infer<typeof ApplyStatusSchema>;

export const LaunchATokenInputSchema = z.object({
  chain: z.string(),
  token_name: z.string(),
  token_symbol: z.string(),
  decimals: z.number().int(),
  admin_address: z.string(),
  rule: ComplianceRuleSchema,
  icon: z.string(),
  callback_url: z.string().max(512).optional(),
});
export type LaunchATokenInput = z.infer<typeof LaunchATokenInputSchema>;

export const RegisterATokenInputSchema = z.object({
  chain: z.string(),
  atoken_address: z.string(),
  owner_signature: z.string(),
  atoken_icon: z.string(),
  callback_url: z.string().max(512).optional(),
});
export type RegisterATokenInput = z.infer<typeof RegisterATokenInputSchema>;

export const LaunchWrappedATokenInputSchema = z.object({
  chain: z.string(),
  token_name: z.string(),
  token_symbol: z.string(),
  decimals: z.number().int(),
  admin_address: z.string(),
  origin_token_address: z.string(),
  origin_token_icon: z.string().optional(),
  rule: ComplianceRuleSchema,
  icon: z.string(),
  callback_url: z.string().max(512).optional(),
});
export type LaunchWrappedATokenInput = z.infer<typeof LaunchWrappedATokenInputSchema>;

export const RegisterWrappedATokenInputSchema = z.object({
  chain: z.string(),
  atoken_address: z.string(),
  origin_token_address: z.string(),
  owner_signature: z.string(),
  atoken_icon: z.string(),
  rule: ComplianceRuleSchema.optional(),
  callback_url: z.string().max(512).optional(),
});
export type RegisterWrappedATokenInput = z.infer<typeof RegisterWrappedATokenInputSchema>;

export const ListMyATokensInputSchema = z.object({
  chain: z.string().optional(),
  page: z.number().optional(),
  pageSize: z.number().optional(),
});
export type ListMyATokensInput = z.infer<typeof ListMyATokensInputSchema>;

export const ATokenApplyRowSchema = ApplyStatusSchema.extend({
  issueAssetId: z.number().optional(),
  wrappedIssueAssetId: z.number().optional(),
});
export type ATokenApplyRow = z.infer<typeof ATokenApplyRowSchema>;

export const RuleMutationInputSchema = z.object({
  chain: z.string(),
  atoken: z.string(),
  rule: ComplianceRuleSchema,
});
export type RuleMutationInput = z.infer<typeof RuleMutationInputSchema>;

export const WhitelistInputSchema = z.object({
  chain: z.string(),
  symbol: z.string().optional(),
  assetAddress: z.string().optional(),
  walletAddresses: z.array(z.string()),
  atoken: z.string().optional(),
});
export type WhitelistInput = z.infer<typeof WhitelistInputSchema>;

export const WhitelistRemoveInputSchema = z.object({
  chain: z.string(),
  symbol: z.string().optional(),
  assetAddress: z.string().optional(),
  walletAddresses: z.array(z.string()).optional(),
  atoken: z.string().optional(),
});
export type WhitelistRemoveInput = z.infer<typeof WhitelistRemoveInputSchema>;

export const WhitelistResultSchema = z.object({
  txHash: z.string().optional(),
  success: z.boolean().optional(),
});
export type WhitelistResult = z.infer<typeof WhitelistResultSchema>;

export const TxResultSchema = z.object({
  txHash: z.string().optional(),
  success: z.boolean().optional(),
});
export type TxResult = z.infer<typeof TxResultSchema>;

// ---- Validator ----

export const ValidatorGrantInputSchema = z.object({
  chain: z.string(),
  contractAddress: z.string(),
  registrar: z.string(),
  owner_signature: z.string().optional(),
});
export type ValidatorGrantInput = z.infer<typeof ValidatorGrantInputSchema>;

export const ValidatorRegisterInputSchema = z.object({
  chain: z.string(),
  contractAddress: z.string(),
  rule: ComplianceRuleSchema.optional(),
  owner_signature: z.string().optional(),
});
export type ValidatorRegisterInput = z.infer<typeof ValidatorRegisterInputSchema>;

export const ValidatorSetRuleInputSchema = z.object({
  chain: z.string(),
  contractAddress: z.string(),
  rules: z.array(ComplianceRuleSchema),
  owner_signature: z.string().optional(),
});
export type ValidatorSetRuleInput = z.infer<typeof ValidatorSetRuleInputSchema>;

export const ValidatorAddRuleInputSchema = z.object({
  chain: z.string(),
  contractAddress: z.string(),
  rule: ComplianceRuleSchema,
  owner_signature: z.string().optional(),
});
export type ValidatorAddRuleInput = z.infer<typeof ValidatorAddRuleInputSchema>;

// ---- Common queries / txs ----

export const PaginatedSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    items: z.array(item),
    total: z.number().optional(),
    page: z.number().optional(),
    pageSize: z.number().optional(),
  });

export type Paginated<T> = {
  items: T[];
  total?: number;
  page?: number;
  pageSize?: number;
};

export const TxRowSchema = z.object({
  txHash: z.string(),
  chain: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  amount: z.string().optional(),
  token: z.string().optional(),
  timestamp: z.number().optional(),
  type: z.string().optional(),
});
export type TxRow = z.infer<typeof TxRowSchema>;

export const QueryTxsInputSchema = z.object({
  chain: z.string().optional(),
  address: z.string().optional(),
  page: z.number().optional(),
  pageSize: z.number().optional(),
});
export type QueryTxsInput = z.infer<typeof QueryTxsInputSchema>;

// Normalized institution↔user tx row (query_institution_txs). Cleanverse
// returns snake_case fields; the client maps them to this camelCase shape.
export const InstitutionTxRowSchema = z.object({
  chain: z.string().optional(),
  symbol: z.string().optional(),
  txHash: z.string().optional(),
  fromAddress: z.string().optional(),
  fromOrgName: z.string().optional(),
  toAddress: z.string().optional(),
  amount: z.string().optional(),
  feeAmount: z.string().optional(),
  type: z.string().optional(),
  blockNumber: z.number().optional(),
  blockTime: z.number().optional(),
  status: z.string().optional(),
});
export type InstitutionTxRow = z.infer<typeof InstitutionTxRowSchema>;

export const InstitutionTxGroupSchema = z.object({
  txs: z.array(InstitutionTxRowSchema).optional(),
});
export type InstitutionTxGroup = z.infer<typeof InstitutionTxGroupSchema>;

export const QueryInstitutionTxsInputSchema = z.object({
  chain: z.string().optional(),
  // Cleanverse audits deposit/withdraw flows between an institution and a user.
  institutionAddress: z.string(),
  userAddress: z.string(),
  type: z.enum(['deposit', 'withdraw']),
  symbol: z.string().optional(),
  startTime: z.number().optional(),
  endTime: z.number().optional(),
  page: z.number().optional(),
  pageSize: z.number().optional(),
});
export type QueryInstitutionTxsInput = z.infer<typeof QueryInstitutionTxsInputSchema>;

export const DownloadTravelRuleInputSchema = z.object({
  chain: z.string(),
  txHash: z.string(),
});
export type DownloadTravelRuleInput = z.infer<typeof DownloadTravelRuleInputSchema>;

export const FaucetInputSchema = z.object({
  chain: z.string(),
  address: z.string(),
  symbol: z.string().optional(),
});
export type FaucetInput = z.infer<typeof FaucetInputSchema>;

export const SupportedTokenListSchema = z.object({
  tokens: z.array(
    z.object({
      symbol: z.string().optional(),
      address: z.string().optional(),
      accesscore_address: z.string().optional(),
      decimals: z.number().optional(),
      name: z.string().optional(),
    }),
  ),
});
export type SupportedTokenList = z.infer<typeof SupportedTokenListSchema>;

export const InstitutionWhitelistSchema = z.object({
  addresses: z.array(z.string()).optional(),
  items: z.array(z.unknown()).optional(),
});
export type InstitutionWhitelist = z.infer<typeof InstitutionWhitelistSchema>;

// ---- Fiat Ramp ----

export const RampCountrySchema = z.object({
  code: z.string(),
  name: z.string().optional(),
});
export type RampCountry = z.infer<typeof RampCountrySchema>;

export const RampFiatSchema = z.object({
  code: z.string(),
  name: z.string().optional(),
});
export type RampFiat = z.infer<typeof RampFiatSchema>;

export const RampCryptoSchema = z.object({
  symbol: z.string(),
  chain: z.string().optional(),
  address: z.string().optional(),
});
export type RampCrypto = z.infer<typeof RampCryptoSchema>;

export const RampPaymentMethodSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
});
export type RampPaymentMethod = z.infer<typeof RampPaymentMethodSchema>;

export const RampQuoteInputSchema = z.object({
  buyOrSell: z.enum(['BUY', 'SELL']),
  fiatCurrency: z.string(),
  cryptoCurrency: z.string(),
  amount: z.string().or(z.number()),
  chain: z.string(),
  wallet: z.string(),
  paymentMethod: z.string().optional(),
});
export type RampQuoteInput = z.infer<typeof RampQuoteInputSchema>;

export const RampQuoteSchema = z.object({
  quoteToken: z.string(),
  fiatAmount: z.string().optional(),
  cryptoAmount: z.string().optional(),
  expiresAt: z.number().optional(),
  rate: z.string().optional(),
});
export type RampQuote = z.infer<typeof RampQuoteSchema>;

export const CreateRampWidgetInputSchema = z.object({
  quoteToken: z.string(),
  // wallet.chain MUST equal the quoted network (RM_008) — provider binds the
  // widget to the address that will receive/settle the crypto leg.
  wallet: z.object({ address: z.string(), chain: z.string() }),
  email: z.string().optional(),
  userIp: z.string().optional(),
  // amounts are bound to quoteToken — do not re-send side/amounts on widget create
});
export type CreateRampWidgetInput = z.infer<typeof CreateRampWidgetInputSchema>;

export const RampOrderSchema = z.object({
  orderId: z.string(),
  status: z.string(),
  buyOrSell: z.string().optional(),
  wallet: z.string().optional(),
  chain: z.string().optional(),
  payload: z.unknown().optional(),
});
export type RampOrder = z.infer<typeof RampOrderSchema>;

// ---- Adapter interface ----

export interface CleanverseAdapter {
  // A-Pass Management
  generateAPass(input: GenerateAPassInput): Promise<GenerateAPassResult>;
  updateStatus(input: UpdateStatusInput): Promise<UpdateStatusResult>;

  // Common Queries (A-Pass)
  queryAPass(chain: Chain | string, address: string): Promise<APassRecord>;
  queryAPassList(input: QueryAPassListInput): Promise<Paginated<APassRecord>>;
  verifyAPass(
    chain: Chain | string,
    atoken: string,
    userAddress: string,
  ): Promise<VerifyAPassResult>;
  queryDepositAddress(
    chain: Chain | string,
    address: string,
  ): Promise<DepositAddressResult>;

  // A-Token Management
  launchAToken(
    input: LaunchATokenInput,
  ): Promise<{ requestId: string; issueAssetId: number }>;
  registerAToken(
    input: RegisterATokenInput,
  ): Promise<{ requestId: string; issueAssetRegisterId: number }>;
  launchWrappedAToken(
    input: LaunchWrappedATokenInput,
  ): Promise<{ requestId: string; wrappedIssueAssetId: number }>;
  registerWrappedAToken(
    input: RegisterWrappedATokenInput,
  ): Promise<{ requestId: string; wrappedAssetRegisterId: number }>;
  queryApplyStatus(requestId: string): Promise<ApplyStatus>;
  listMyATokens(input: ListMyATokensInput): Promise<Paginated<ATokenApplyRow>>;

  addATokenRule(input: RuleMutationInput): Promise<TxResult>;
  queryATokenRules(chain: Chain | string, atoken: string): Promise<ComplianceRule[]>;
  removeATokenRule(
    chain: Chain | string,
    atoken: string,
    index: number,
  ): Promise<TxResult>;

  isATokenPaused(chain: Chain | string, atoken: string): Promise<boolean>;
  setATokenPaused(
    chain: Chain | string,
    atoken: string,
    paused: boolean,
  ): Promise<TxResult>;

  addInstitutionalWhitelist(input: WhitelistInput): Promise<WhitelistResult>;
  removeInstitutionalWhitelist(input: WhitelistRemoveInput): Promise<WhitelistResult>;
  restoreInstitutionalWhitelist(input: WhitelistRemoveInput): Promise<WhitelistResult>;

  // Validator Compliance
  validatorGrant(input: ValidatorGrantInput): Promise<TxResult>;
  validatorRegister(input: ValidatorRegisterInput): Promise<TxResult>;
  validatorIsRegistered(
    chain: Chain | string,
    contractAddress: string,
  ): Promise<boolean>;
  validatorSetRule(input: ValidatorSetRuleInput): Promise<TxResult>;
  validatorAddRule(input: ValidatorAddRuleInput): Promise<TxResult>;
  validatorRemoveRule(
    chain: Chain | string,
    contractAddress: string,
    index: number,
  ): Promise<TxResult>;
  validatorRules(
    chain: Chain | string,
    contractAddress: string,
  ): Promise<ComplianceRule[]>;
  validatorVerify(
    chain: Chain | string,
    contractAddress: string,
    userAddress: string,
  ): Promise<{ valid: boolean }>;
  validatorIsPaused(chain: Chain | string, contractAddress: string): Promise<boolean>;
  validatorSetPaused(
    chain: Chain | string,
    contractAddress: string,
    paused: boolean,
  ): Promise<TxResult>;

  // Common Queries (misc)
  queryDepositATokenList(
    chain: Chain | string,
    filter?: { symbol?: string; address?: string },
  ): Promise<SupportedTokenList>;
  queryInstitutionWhitelist(
    chain: Chain | string,
    symbol?: string,
  ): Promise<InstitutionWhitelist>;
  queryTxs(input: QueryTxsInput): Promise<Paginated<TxRow>>;
  queryInstitutionTxs(
    input: QueryInstitutionTxsInput,
  ): Promise<Paginated<InstitutionTxGroup>>;
  downloadTravelRule(
    input: DownloadTravelRuleInput,
  ): Promise<{ downloadUrl: string; fileName: string }>;
  faucet(input: FaucetInput): Promise<{ tx_hash: string; amount: string }>;

  // Fiat Ramp
  queryRampCountries(): Promise<RampCountry[]>;
  queryRampFiatCurrencies(): Promise<RampFiat[]>;
  queryRampCryptoCurrencies(): Promise<RampCrypto[]>;
  queryRampPaymentMethods(): Promise<RampPaymentMethod[]>;
  queryRampQuote(input: RampQuoteInput): Promise<RampQuote>;
  createRampWidgetUrl(
    input: CreateRampWidgetInput,
  ): Promise<{ orderId: string; widgetUrl: string }>;
  queryRampOrder(orderId: string): Promise<RampOrder>;

  // Webhook
  verifyAtokenApplyWebhookSignature(rawBody: string, signatureHex: string): boolean;
}

export type CleanverseMode = 'mock' | 'live';

export type CleanverseConfig = {
  mode?: CleanverseMode;
  baseUrl?: string;
  apiId?: string;
  apiKey?: string;
};
