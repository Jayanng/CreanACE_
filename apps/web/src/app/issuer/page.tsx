'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAccount, useSignMessage } from 'wagmi';
import { useState } from 'react';
import { toast } from 'sonner';
import { endpoints } from '@/lib/api';
import { addressUrl, txUrl } from '@/lib/explorer';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { APassBadge } from '@/components/ui/apass-badge';
import { ATokenBadge } from '@/components/ui/atoken-badge';
import { TxLink } from '@/components/ui/tx-link';
import { PageHeader } from '@/components/page-header';
import { EmptyState, LoadingBlock } from '@/components/loading-block';

type ApplyRow = {
  requestId: string;
  tokenSymbol?: string;
  tokenName?: string;
  applyStatus: string;
  flowType?: string;
  chain?: string;
  atokenAddress?: string;
};

type MintOnchain = {
  action?: string;
  token?: string;
  txHash?: string;
  reason?: string;
};

const DEFAULT_ICON = 'https://images.cleanverse.com/app/token_icon/USDC.svg';

type FlowKey = 'LAUNCH' | 'LAUNCH_WRAPPED' | 'REGISTER' | 'REGISTER_WRAPPED';

const FLOWS: {
  key: FlowKey;
  label: string;
  hint: string;
  needsOrigin: boolean;
  isRegister: boolean;
}[] = [
  {
    key: 'LAUNCH',
    label: 'Launch',
    hint: 'Deploy a fresh compliant A-Token (CVA) with rules at issuance.',
    needsOrigin: false,
    isRegister: false,
  },
  {
    key: 'LAUNCH_WRAPPED',
    label: 'Launch Wrapped',
    hint: 'Wrap an existing ERC-20 into a compliant A-Token by origin address.',
    needsOrigin: true,
    isRegister: false,
  },
  {
    key: 'REGISTER',
    label: 'Register Existing',
    hint: 'Register a deployed A-Token you own — signs proof of ownership.',
    needsOrigin: false,
    isRegister: true,
  },
  {
    key: 'REGISTER_WRAPPED',
    label: 'Register Wrapped',
    hint: 'Register a deployed wrapped A-Token by A-Token + origin address.',
    needsOrigin: true,
    isRegister: true,
  },
];

export default function IssuerPage() {
  const { address } = useAccount();
  const qc = useQueryClient();
  const issuerAddr = address;
  const { signMessageAsync } = useSignMessage();

  const mine = useQuery({
    queryKey: ['atoken-mine'],
    queryFn: async () => {
      const r = await endpoints.myATokens();
      return (r.data as { items?: ApplyRow[] })?.items ?? [];
    },
  });

  const apass = useQuery({
    queryKey: ['apass', issuerAddr],
    enabled: !!issuerAddr,
    queryFn: async () => {
      try {
        const r = await endpoints.queryAPass('monad-testnet', issuerAddr!);
        return r.data as {
          tier?: number;
          subTier?: number;
          status?: number;
          subGroup?: string;
          cvRecordId?: string;
        } | null;
      } catch {
        return null;
      }
    },
  });

  const [open, setOpen] = useState(false);
  const [flow, setFlow] = useState<FlowKey>('LAUNCH');
  const [form, setForm] = useState({
    token_name: 'CleanACE Real Estate',
    token_symbol: 'CADRE',
    min_tier: 30,
    countries: 'US,SG',
    origin_token_address: '',
    atoken_address: '',
  });
  const [requestId, setRequestId] = useState<string | null>(null);
  const [lastMint, setLastMint] = useState<MintOnchain | null>(null);

  const active = FLOWS.find((f) => f.key === flow)!;
  const CHAIN = 'monad-testnet';

  // Shared poll → ISSUED → on-chain mint. Reused by every flow so behaviour is identical.
  async function pollUntilIssued(rid: string) {
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const s = await endpoints.applyStatus(rid);
      const body = s.data as {
        applyStatus?: string;
        atokenAddress?: string;
        onchain?: MintOnchain;
      };
      if (body.applyStatus === 'ISSUED') {
        const mint = body.onchain;
        setLastMint(mint ?? { token: body.atokenAddress });
        if (mint?.txHash && txUrl(mint.txHash)) {
          toast.success(`ISSUED + on-chain ${mint.action ?? 'mint'}`, {
            description: mint.token,
            action: {
              label: 'Tx',
              onClick: () => window.open(txUrl(mint.txHash)!, '_blank'),
            },
          });
        } else if (mint?.token && addressUrl(mint.token)) {
          toast.success('A-Token ISSUED on-chain', {
            description: mint.token,
            action: {
              label: 'Token',
              onClick: () => window.open(addressUrl(mint.token)!, '_blank'),
            },
          });
        } else {
          toast.success('A-Token ISSUED');
        }
        break;
      }
    }
    qc.invalidateQueries({ queryKey: ['atoken-mine'] });
    qc.invalidateQueries({ queryKey: ['compliance-activity'] });
  }

  const launch = useMutation({
    mutationFn: async () => {
      const rule = {
        allowed_group: '',
        allowed_sub_group: '',
        min_tier: form.min_tier,
        min_sub_tier: 0,
        is_black_list: false,
        countries: form.countries.split(',').map((c) => c.trim().toUpperCase()).filter(Boolean),
      };

      if (flow === 'LAUNCH') {
        const r = await endpoints.launchAToken({
          chain: CHAIN,
          token_name: form.token_name,
          token_symbol: form.token_symbol,
          decimals: 6,
          admin_address: issuerAddr!,
          rule,
          icon: DEFAULT_ICON,
        });
        return (r.data as { requestId: string }).requestId;
      }

      if (flow === 'LAUNCH_WRAPPED') {
        if (!/^0x[0-9a-fA-F]{40}$/.test(form.origin_token_address))
          throw new Error('Enter a valid origin token address');
        const r = await endpoints.launchWrappedAToken({
          chain: CHAIN,
          token_name: form.token_name,
          token_symbol: form.token_symbol,
          decimals: 6,
          admin_address: issuerAddr!,
          origin_token_address: form.origin_token_address,
          origin_token_icon: DEFAULT_ICON,
          rule,
          icon: DEFAULT_ICON,
        });
        return (r.data as { requestId: string }).requestId;
      }

      // Register flows — prove ownership with EIP-191 personal_sign over
      // lowercase `${chain}${atoken_address}` (Cooperate API owner_signature spec).
      if (!/^0x[0-9a-fA-F]{40}$/.test(form.atoken_address))
        throw new Error('Enter a valid A-Token address');
      const message = `${CHAIN}${form.atoken_address.toLowerCase()}`;
      const owner_signature = await signMessageAsync({ message });

      if (flow === 'REGISTER') {
        const r = await endpoints.registerAToken({
          chain: CHAIN,
          atoken_address: form.atoken_address,
          owner_signature,
          atoken_icon: DEFAULT_ICON,
        });
        return (r.data as { requestId: string }).requestId;
      }

      // REGISTER_WRAPPED
      if (!/^0x[0-9a-fA-F]{40}$/.test(form.origin_token_address))
        throw new Error('Enter a valid origin token address');
      const r = await endpoints.registerWrappedAToken({
        chain: CHAIN,
        atoken_address: form.atoken_address,
        origin_token_address: form.origin_token_address,
        owner_signature,
        atoken_icon: DEFAULT_ICON,
      });
      return (r.data as { requestId: string }).requestId;
    },
    onSuccess: async (rid) => {
      setRequestId(rid);
      toast.success(`Submitted — requestId ${rid}`);
      setOpen(false);
      await pollUntilIssued(rid);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const items = mine.data ?? [];
  const issued = items.filter((i) => i.applyStatus === 'ISSUED').length;
  const pass = apass.data;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Issuer Hub"
        description={
          <>
            Launch A-Tokens via Cleanverse <code className="text-xs">POST /atoken/launch</code>.
            On ISSUED, the API mints via <code className="text-xs">ATokenFactory</code> on Monad.
          </>
        }
        action={
          <div className="flex items-center gap-3">
            <APassBadge
              tier={pass?.tier}
              subTier={pass?.subTier}
              subGroup={pass?.subGroup}
              status={pass?.status ?? 1}
              state={pass?.tier != null ? 'verified' : 'unverified'}
            />
        <Button disabled={!address} onClick={() => setOpen(true)}>Issue New A-Token</Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-4">
        {[
          { label: 'A-Tokens Issued', value: issued },
          { label: 'TVL', value: '—' },
          { label: 'Holders', value: '—' },
          { label: 'Compliance Score', value: '100' },
        ].map((s) => (
          <Card key={s.label}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {s.label}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">{s.value}</CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Your A-Tokens</CardTitle>
        </CardHeader>
        <CardContent>
          {mine.isLoading && <LoadingBlock rows={3} />}
          {!mine.isLoading && items.length === 0 && (
            <EmptyState
              title="No A-Tokens yet"
              body="Issue your first compliant RWA — mock mode returns ISSUED in a few seconds, then mints on Monad."
              action={
                <Button size="sm" onClick={() => setOpen(true)}>
                  Issue New A-Token
                </Button>
              }
            />
          )}
          <div className="divide-y">
            {items.map((row) => (
              <div
                key={row.requestId}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium">
                    {row.tokenName ?? row.tokenSymbol ?? row.requestId}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{row.chain}</span>
                    {row.atokenAddress ? (
                      <TxLink address={row.atokenAddress} />
                    ) : (
                      <span>—</span>
                    )}
                  </div>
                </div>
                <ATokenBadge
                  requestId={row.requestId}
                  flowType={row.flowType}
                  applyStatus={row.applyStatus}
                />
              </div>
            ))}
          </div>

          {lastMint && (
            <div className="mt-4 space-y-1 rounded-2xl border bg-teal-50/50 p-3 text-xs">
              <div className="font-medium text-teal-900">Last on-chain mint (Monad)</div>
              {lastMint.action && (
                <div>
                  action: <span className="font-mono">{lastMint.action}</span>
                </div>
              )}
              {lastMint.token && (
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">token</span>
                  <TxLink address={lastMint.token} />
                </div>
              )}
              {lastMint.txHash && (
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">tx</span>
                  <TxLink hash={lastMint.txHash} />
                </div>
              )}
              {lastMint.reason && !lastMint.token && (
                <p className="text-amber-800">{lastMint.reason}</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="w-full max-w-lg">
            <CardHeader>
              <CardTitle>Issue A-Token wizard</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {/* Flow selector — 4 Cooperate API issuance flows */}
              <div className="grid grid-cols-2 gap-2">
                {FLOWS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setFlow(f.key)}
                    className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                      flow === f.key
                        ? 'border-teal-400 bg-teal-50 font-medium text-teal-900'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{active.hint}</p>

              {/* Launch/wrapped flows deploy a new token → collect metadata + rules */}
              {!active.isRegister && (
                <>
                  <label className="block text-sm">
                    Token name
                    <input
                      className="mt-1 w-full rounded-xl border px-3 py-2"
                      value={form.token_name}
                      onChange={(e) => setForm({ ...form, token_name: e.target.value })}
                    />
                  </label>
                  <label className="block text-sm">
                    Symbol
                    <input
                      className="mt-1 w-full rounded-xl border px-3 py-2"
                      value={form.token_symbol}
                      onChange={(e) => setForm({ ...form, token_symbol: e.target.value })}
                    />
                  </label>
                  <label className="block text-sm">
                    min_tier (strictly greater)
                    <input
                      type="number"
                      className="mt-1 w-full rounded-xl border px-3 py-2"
                      value={form.min_tier}
                      onChange={(e) => setForm({ ...form, min_tier: Number(e.target.value) })}
                    />
                  </label>
                  <label className="block text-sm">
                    countries (comma ISO)
                    <input
                      className="mt-1 w-full rounded-xl border px-3 py-2"
                      value={form.countries}
                      onChange={(e) => setForm({ ...form, countries: e.target.value })}
                    />
                  </label>
                </>
              )}

              {/* Register flows need the deployed A-Token address (proof of ownership signed on submit) */}
              {active.isRegister && (
                <label className="block text-sm">
                  A-Token address
                  <input
                    className="mt-1 w-full rounded-xl border px-3 py-2 font-mono text-xs"
                    placeholder="0x…"
                    value={form.atoken_address}
                    onChange={(e) => setForm({ ...form, atoken_address: e.target.value })}
                  />
                </label>
              )}

              {/* Wrapped flows (launch or register) bind an origin ERC-20 */}
              {active.needsOrigin && (
                <label className="block text-sm">
                  Origin token address
                  <input
                    className="mt-1 w-full rounded-xl border px-3 py-2 font-mono text-xs"
                    placeholder="0x…"
                    value={form.origin_token_address}
                    onChange={(e) =>
                      setForm({ ...form, origin_token_address: e.target.value })
                    }
                  />
                </label>
              )}

              {active.isRegister && (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  On submit your wallet signs <code>{`${CHAIN}<atoken>`}</code> (EIP-191) to
                  prove ownership — no gas, no transfer.
                </p>
              )}

              {requestId && (
                <p className="text-xs text-muted-foreground">Last requestId: {requestId}</p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button disabled={!address || launch.isPending} onClick={() => launch.mutate()}>
                  {launch.isPending
                    ? active.isRegister
                      ? 'Sign & submit…'
                      : 'Submitting…'
                    : active.isRegister
                      ? 'Sign & register'
                      : 'Submit to Cleanverse'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
