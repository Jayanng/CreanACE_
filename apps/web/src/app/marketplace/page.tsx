'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useAccount } from 'wagmi';
import { toast } from 'sonner';
import { endpoints } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ATokenBadge } from '@/components/ui/atoken-badge';
import { EligibilityPill } from '@/components/ui/eligibility-pill';
import { PageHeader } from '@/components/page-header';
import { EmptyState, LoadingBlock } from '@/components/loading-block';
import { TxLink } from '@/components/ui/tx-link';

type Asset = {
  requestId: string;
  tokenName?: string;
  tokenSymbol?: string;
  applyStatus: string;
  atokenAddress?: string;
  chain?: string;
};

type Offer = {
  offerId: number;
  tokenAddr: string;
  seller: string;
  amount: string;
  pricePerUnit: string;
  quote: string;
  active: boolean;
};

const DEMO_BUYERS = [
  { label: 'Accredited (pass)', addr: '0xACCR000000000000000000000000000000000001' },
  { label: 'No A-Pass (fail)', addr: '0xNONE000000000000000000000000000000000002' },
  { label: 'Under-tier (fail)', addr: '0xUTIER00000000000000000000000000000000004' },
];

export default function MarketplacePage() {
  const { address } = useAccount();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<Asset | null>(null);
  const [amount, setAmount] = useState('100');
  const [buyerOverride, setBuyerOverride] = useState(DEMO_BUYERS[0].addr);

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

  const offers = useQuery({
    queryKey: ['market-offers'],
    queryFn: async () => {
      const r = await endpoints.offers();
      return (r.data as Offer[]) ?? [];
    },
  });

  const matchingOffer = useMemo(() => {
    if (!selected?.atokenAddress) return null;
    const addr = selected.atokenAddress.toLowerCase();
    return (
      (offers.data ?? []).find((o) => o.tokenAddr.toLowerCase() === addr && o.active) ?? null
    );
  }, [selected, offers.data]);

  const buyer = buyerOverride || address || '';

  const take = useMutation({
    mutationFn: async () => {
      if (!selected?.atokenAddress) throw new Error('No asset selected');
      if (!buyer) throw new Error('Connect wallet or choose a demo buyer');
      const r = await endpoints.takeOffer({
        offerId: matchingOffer?.offerId,
        buyer,
        amount,
        chain: selected.chain ?? 'base',
        tokenAddr: selected.atokenAddress,
      });
      if (r.code !== '0000') {
        throw new Error(r.message ?? 'Trade blocked by A-Pass verification');
      }
      return r.data as { taken: boolean; settledAt?: string; verdict?: { code: number } };
    },
    onSuccess: (data) => {
      toast.success(
        `Trade settled — verify_apass code ${data.verdict?.code ?? 4}`,
        { description: data.settledAt },
      );
      qc.invalidateQueries({ queryKey: ['market-offers'] });
      qc.invalidateQueries({ queryKey: ['compliance-activity'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Marketplace"
        description={
          <>
            Trade A-Tokens with live eligibility. Every take runs{' '}
            <code className="text-xs">POST /verify_apass</code> before settlement.
          </>
        }
        action={
          <Button asChild variant="outline" size="sm">
            <Link href="/issuer">Issue A-Token</Link>
          </Button>
        }
      />

      {assets.isLoading ? (
        <LoadingBlock rows={3} />
      ) : (assets.data ?? []).length === 0 ? (
        <EmptyState
          title="No issued A-Tokens yet"
          body="Launch one from the Issuer Hub, or wait for seed assets to load from the mock adapter."
          action={
            <Button asChild size="sm">
              <Link href="/issuer">Go to Issuer</Link>
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(assets.data ?? []).map((a) => (
            <Card
              key={a.requestId}
              className={`cursor-pointer transition hover:border-teal-200 hover:shadow-md ${
                selected?.requestId === a.requestId ? 'border-teal-300 ring-2 ring-teal-100' : ''
              }`}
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
                <div className="truncate">
                  {a.atokenAddress ? (
                    <TxLink address={a.atokenAddress} />
                  ) : (
                    <span className="font-mono text-xs">—</span>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {(offers.data ?? []).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Open offers</CardTitle>
            <p className="text-xs text-muted-foreground">
              Seeded demo offers — take still enforces A-Pass eligibility.
            </p>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(offers.data ?? []).map((o) => (
              <div
                key={o.offerId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2"
              >
                <TxLink address={o.tokenAddr} />
                <span className="font-medium">
                  {o.pricePerUnit} {o.quote}
                </span>
                <span className="text-muted-foreground">#{o.offerId}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/20 backdrop-blur-[1px]">
          <div className="flex h-full w-full max-w-md flex-col border-l bg-white shadow-xl">
            <div className="flex items-start justify-between border-b p-6">
              <div className="space-y-2">
                <h2 className="text-xl font-semibold">
                  {selected.tokenName ?? selected.tokenSymbol}
                </h2>
                <ATokenBadge applyStatus={selected.applyStatus} requestId={selected.requestId} />
              </div>
              <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
                Close
              </Button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-6">
              <div>
                <p className="mb-2 text-sm font-medium">Eligibility (buyer)</p>
                <EligibilityPill
                  chain={selected.chain ?? 'base'}
                  atoken={selected.atokenAddress ?? ''}
                  address={buyer || undefined}
                />
              </div>
              <div className="rounded-2xl border p-4">
                <p className="text-sm font-medium">Trade panel</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  <code>POST /market/take</code> → <code>POST /verify_apass</code> before settle.
                </p>
                <label className="mt-3 block text-xs text-muted-foreground">
                  Buyer persona
                  <select
                    className="mt-1 w-full rounded-xl border px-3 py-2 text-sm text-foreground"
                    value={buyerOverride}
                    onChange={(e) => setBuyerOverride(e.target.value)}
                  >
                    {DEMO_BUYERS.map((b) => (
                      <option key={b.addr} value={b.addr}>
                        {b.label}
                      </option>
                    ))}
                    {address && (
                      <option value={address}>Connected wallet</option>
                    )}
                  </select>
                </label>
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="Amount"
                  className="mt-2 w-full rounded-xl border px-3 py-2 text-sm"
                />
                {matchingOffer && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Offer #{matchingOffer.offerId} @ {matchingOffer.pricePerUnit}{' '}
                    {matchingOffer.quote}
                  </p>
                )}
                <Button
                  className="mt-3 w-full"
                  disabled={!buyer || take.isPending}
                  onClick={() => take.mutate()}
                >
                  {take.isPending ? 'Checking A-Pass…' : 'Execute trade'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
