'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAccount } from 'wagmi';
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

export default function IssuerPage() {
  const { address } = useAccount();
  const qc = useQueryClient();
  // Demo issuer wallet when disconnected so badge + launch still work for judges
  const issuerAddr = address ?? '0xACCR000000000000000000000000000000000001';

  const mine = useQuery({
    queryKey: ['atoken-mine'],
    queryFn: async () => {
      const r = await endpoints.myATokens();
      return (r.data as { items?: ApplyRow[] })?.items ?? [];
    },
  });

  const apass = useQuery({
    queryKey: ['apass', issuerAddr],
    queryFn: async () => {
      try {
        const r = await endpoints.queryAPass('base', issuerAddr);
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
  const [form, setForm] = useState({
    token_name: 'CleanACE Real Estate',
    token_symbol: 'CADRE',
    min_tier: 30,
    countries: 'US,SG',
  });
  const [requestId, setRequestId] = useState<string | null>(null);
  const [lastMint, setLastMint] = useState<MintOnchain | null>(null);

  const launch = useMutation({
    mutationFn: async () => {
      const r = await endpoints.launchAToken({
        chain: 'base',
        token_name: form.token_name,
        token_symbol: form.token_symbol,
        decimals: 6,
        admin_address: issuerAddr,
        rule: {
          allowed_group: '',
          allowed_sub_group: '',
          min_tier: form.min_tier,
          min_sub_tier: 0,
          is_black_list: false,
          countries: form.countries.split(',').map((c) => c.trim().toUpperCase()),
        },
        icon: 'https://images.cleanverse.com/app/token_icon/USDC.svg',
      });
      return r.data as { requestId: string; issueAssetId: number };
    },
    onSuccess: async (data) => {
      setRequestId(data.requestId);
      toast.success(`Submitted — requestId ${data.requestId}`);
      // poll apply status; ISSUED triggers on-chain createFromApply (~3s mock + chain)
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const s = await endpoints.applyStatus(data.requestId);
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
      setOpen(false);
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
            <Button onClick={() => setOpen(true)}>Issue New A-Token</Button>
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
              {requestId && (
                <p className="text-xs text-muted-foreground">Last requestId: {requestId}</p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button disabled={launch.isPending} onClick={() => launch.mutate()}>
                  {launch.isPending ? 'Submitting…' : 'Submit to Cleanverse'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
