'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAccount } from 'wagmi';
import { useState } from 'react';
import { toast } from 'sonner';
import { endpoints } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { APassBadge } from '@/components/ui/apass-badge';
import { ATokenBadge } from '@/components/ui/atoken-badge';

type ApplyRow = {
  requestId: string;
  tokenSymbol?: string;
  tokenName?: string;
  applyStatus: string;
  flowType?: string;
  chain?: string;
  atokenAddress?: string;
};

export default function IssuerPage() {
  const { address } = useAccount();
  const qc = useQueryClient();
  const mine = useQuery({
    queryKey: ['atoken-mine'],
    queryFn: async () => {
      const r = await endpoints.myATokens();
      return (r.data as { items?: ApplyRow[] })?.items ?? [];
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

  const launch = useMutation({
    mutationFn: async () => {
      const r = await endpoints.launchAToken({
        chain: 'base',
        token_name: form.token_name,
        token_symbol: form.token_symbol,
        decimals: 6,
        admin_address: address ?? '0x0000000000000000000000000000000000000001',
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
      // poll apply status briefly
      for (let i = 0; i < 5; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const s = await endpoints.applyStatus(data.requestId);
        const status = (s.data as { applyStatus?: string })?.applyStatus;
        if (status === 'ISSUED') {
          toast.success('A-Token ISSUED');
          break;
        }
      }
      qc.invalidateQueries({ queryKey: ['atoken-mine'] });
      setOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const items = mine.data ?? [];
  const issued = items.filter((i) => i.applyStatus === 'ISSUED').length;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Issuer Hub</h1>
          <p className="text-muted-foreground">
            Launch A-Tokens via Cleanverse <code className="text-xs">POST /atoken/launch</code>
          </p>
        </div>
        <div className="flex items-center gap-3">
          <APassBadge tier={address ? 50 : undefined} status={1} state={address ? 'verified' : 'unverified'} />
          <Button onClick={() => setOpen(true)}>Issue New A-Token</Button>
        </div>
      </div>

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
          {mine.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {!mine.isLoading && items.length === 0 && (
            <p className="text-sm text-muted-foreground">No A-Tokens yet. Issue one to start.</p>
          )}
          <div className="divide-y">
            {items.map((row) => (
              <div
                key={row.requestId}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
              >
                <div>
                  <div className="font-medium">
                    {row.tokenName ?? row.tokenSymbol ?? row.requestId}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {row.chain} · {row.atokenAddress?.slice(0, 10) ?? '—'}…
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
