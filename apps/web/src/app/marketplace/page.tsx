'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useAccount } from 'wagmi';
import { endpoints } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ATokenBadge } from '@/components/ui/atoken-badge';
import { EligibilityPill } from '@/components/ui/eligibility-pill';

type Asset = {
  requestId: string;
  tokenName?: string;
  tokenSymbol?: string;
  applyStatus: string;
  atokenAddress?: string;
  chain?: string;
};

export default function MarketplacePage() {
  const { address } = useAccount();
  const [selected, setSelected] = useState<Asset | null>(null);

  const assets = useQuery({
    queryKey: ['marketplace-assets'],
    queryFn: async () => {
      const r = await endpoints.myATokens();
      const items = ((r.data as { items?: Asset[] })?.items ?? []).filter(
        (i) => i.applyStatus === 'ISSUED' || i.requestId.startsWith('SEED_'),
      );
      return items;
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Marketplace</h1>
        <p className="text-muted-foreground">
          Trade A-Tokens with live eligibility via <code className="text-xs">POST /verify_apass</code>
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(assets.data ?? []).map((a) => (
          <Card
            key={a.requestId}
            className="cursor-pointer transition hover:shadow-md"
            onClick={() => setSelected(a)}
          >
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="text-base">
                  {a.tokenName ?? a.tokenSymbol ?? 'A-Token'}
                </CardTitle>
                <ATokenBadge applyStatus={a.applyStatus} requestId={a.requestId} />
              </div>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <div>Chain: {a.chain ?? '—'}</div>
              <div className="truncate font-mono text-xs">{a.atokenAddress ?? '—'}</div>
            </CardContent>
          </Card>
        ))}
        {!assets.isLoading && (assets.data ?? []).length === 0 && (
          <p className="text-sm text-muted-foreground">No issued A-Tokens yet.</p>
        )}
      </div>

      {selected && (
        <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md border-l bg-white shadow-xl">
          <div className="flex h-full flex-col p-6">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-xl font-semibold">
                  {selected.tokenName ?? selected.tokenSymbol}
                </h2>
                <ATokenBadge applyStatus={selected.applyStatus} requestId={selected.requestId} />
              </div>
              <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
                Close
              </Button>
            </div>
            <div className="mt-6 space-y-4">
              <div>
                <p className="mb-2 text-sm font-medium">Eligibility</p>
                <EligibilityPill
                  chain={selected.chain ?? 'base'}
                  atoken={selected.atokenAddress ?? ''}
                  address={address}
                />
              </div>
              <div className="rounded-2xl border p-4">
                <p className="text-sm font-medium">Trade panel</p>
                <input
                  type="number"
                  placeholder="Amount"
                  className="mt-2 w-full rounded-xl border px-3 py-2 text-sm"
                />
                <Button className="mt-3 w-full" disabled={!address}>
                  Execute trade
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
