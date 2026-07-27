import type { APassRecord, ComplianceRule } from './types';

/**
 * Demo seed data shared by mock adapter, tests, and seed scripts.
 *
 * Wallet short labels:
 * - ACCR  tier 50 > min_tier 30 → passes strictly-greater rule
 * - NONE  no A-Pass
 * - REVO  accredited, freezable
 * - UTIER tier 30 == min_tier 30 → REJECTED (tier must be > min_tier)
 */

export const DEMO_WALLETS = {
  ACCR: '0xACCR000000000000000000000000000000000001',
  NONE: '0xNONE000000000000000000000000000000000002',
  REVO: '0xREVO000000000000000000000000000000000003',
  UTIER: '0xUTIER00000000000000000000000000000000004',
} as const;

export const DEMO_CHAIN = 'base' as const;

export const SEED_APASS: Record<string, APassRecord> = {
  [DEMO_WALLETS.ACCR.toLowerCase()]: {
    customerId: 'CUST0000ACCR01',
    cvRecordId: 'CV_ACCR_001',
    tier: 50,
    subTier: 1,
    group: '',
    subGroup: 'AB',
    status: 1,
    expirationTime: 1893456000, // 2030-01-01
    countries: ['US', 'SG'],
    chain: DEMO_CHAIN,
    address: DEMO_WALLETS.ACCR,
  },
  [DEMO_WALLETS.REVO.toLowerCase()]: {
    customerId: 'CUST0000REVO01',
    cvRecordId: 'CV_REVO_001',
    tier: 50,
    subTier: 1,
    group: '',
    subGroup: 'AB',
    status: 1,
    expirationTime: 1893456000,
    countries: ['US', 'SG'],
    chain: DEMO_CHAIN,
    address: DEMO_WALLETS.REVO,
  },
  [DEMO_WALLETS.UTIER.toLowerCase()]: {
    customerId: 'CUST000UTIER01',
    cvRecordId: 'CV_UTIER_001',
    tier: 30,
    subTier: 0,
    group: '',
    subGroup: '',
    status: 1,
    expirationTime: 1893456000,
    countries: ['US'],
    chain: DEMO_CHAIN,
    address: DEMO_WALLETS.UTIER,
  },
  // NONE intentionally absent
};

export const SEED_ATOKENS: Record<
  string,
  {
    address: string;
    symbol: string;
    name: string;
    rules: ComplianceRule[];
    paused: boolean;
  }
> = {
  'atok-real-estate-01': {
    address: '0xATOKREALESTATE010000000000000000000001',
    symbol: 'ATOK-RE-01',
    name: 'CleanACE Real Estate 01',
    rules: [
      {
        allowed_group: '',
        allowed_sub_group: '',
        min_tier: 30,
        min_sub_tier: 0,
        is_black_list: false,
        countries: ['US', 'SG', 'DE'],
      },
    ],
    paused: false,
  },
  'atok-invoice-01': {
    address: '0xATOKINVOICE01000000000000000000000002',
    symbol: 'ATOK-INV-01',
    name: 'CleanACE Invoice 01',
    rules: [
      {
        allowed_group: '',
        allowed_sub_group: '',
        min_tier: 20,
        min_sub_tier: 0,
        is_black_list: true,
        countries: ['KP', 'IR'],
      },
    ],
    paused: false,
  },
};

export const SEED_ATOKEN_BY_ADDRESS: Record<string, (typeof SEED_ATOKENS)[string]> =
  Object.fromEntries(
    Object.values(SEED_ATOKENS).map((t) => [t.address.toLowerCase(), t]),
  );

/** Human labels for Compliance Console persona dropdown */
export const DEMO_PERSONAS = [
  {
    id: 'accredited',
    label: 'Accredited-US',
    wallet: DEMO_WALLETS.ACCR,
    description: 'tier 50, countries US/SG — passes min_tier 30',
  },
  {
    id: 'none',
    label: 'Non-Accredited',
    wallet: DEMO_WALLETS.NONE,
    description: 'no A-Pass record',
  },
  {
    id: 'under_tier',
    label: 'Under-Tier',
    wallet: DEMO_WALLETS.UTIER,
    description: 'valid A-Pass tier=30 against min_tier=30 → rejected (strictly greater)',
  },
  {
    id: 'frozen',
    label: 'Frozen',
    wallet: DEMO_WALLETS.REVO,
    description: 'accredited but freezable via update_status',
  },
] as const;
