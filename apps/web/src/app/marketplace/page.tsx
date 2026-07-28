'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAccount, useWriteContract } from 'wagmi';
import { parseUnits } from 'viem';
import { toast } from 'sonner';
import { endpoints } from '@/lib/api';
import { MONAD_TESTNET_ID } from '@/lib/wagmi';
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
  flowType?: string;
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

const ERC20_APPROVE_ABI = [
  {
    name: 'approve',
    type: 'function' as const,
    stateMutability: 'nonpayable' as const,
    inputs: [
      { name: 'spender', type: 'address' as const },
      { name: 'amount', type: 'uint256' as const },
    ],
    outputs: [{ name: '', type: 'bool' as const }],
  },
] as const;

const MARKET_TAKE_ABI = [
  {
    name: 'takeOffer',
    type: 'function' as const,
    stateMutability: 'nonpayable' as const,
    inputs: [
      { name: 'offerId', type: 'uint256' as const },
      { name: 'amount', type: 'uint256' as const },
    ],
    outputs: [],
  },
] as const;

function MarketplaceInner() {
  const { address, chainId } = useAccount();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<Asset | null>(null);
  const [amount, setAmount] = useState('100');

  const [step, setStep] = useState<'idle' | 'approving' | 'taking'>('idle');

  const { writeContractAsync } = useWriteContract();

  // URL-synced filters — shareable/bookmarkable, no extra deps (native Next router)
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const q = searchParams.get('q') ?? '';
  const wrappedOnly = searchParams.get('wrapped') === '1';
  const sort = searchParams.get('sort') ?? 'name';

  function setFilter(key: string, value: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (value === null || value === '') params.delete(key);
    else params.set(key, value);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const assets = useQuery({
    queryKey: ['marketplace-assets'],
    queryFn: async () => {
      const r = await endpoints.myATokens();
      const items = ((r.data as { items?: Asset[] })?.items ?? []).filter(
        (i) => i.applyStatus === 'ISSUED',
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

  /** Open offers that aren't already represented as an ISSUED asset card (demo listings). */
  const orphanOffers = useMemo(() => {
    const issued = new Set(
      (assets.data ?? [])
        .map((a) => a.atokenAddress?.toLowerCase())
        .filter(Boolean) as string[],
    );
    return (offers.data ?? []).filter(
      (o) => o.active && !issued.has(o.tokenAddr.toLowerCase()),
    );
  }, [assets.data, offers.data]);

  function selectOffer(o: Offer) {
    // Treat offer as the selected tradeable asset so take() has a concrete offerId.
    setSelected({
      requestId: `offer-${o.offerId}`,
      tokenName: `Offer #${o.offerId}`,
      tokenSymbol: 'CVA',
      applyStatus: 'ISSUED',
      atokenAddress: o.tokenAddr,
      chain: 'monad-testnet',
    });
  }

  // Apply URL filters to the asset list (additive — raw query untouched)
  const filteredAssets = useMemo(() => {
    let list = assets.data ?? [];
    if (q.trim()) {
      const needle = q.trim().toLowerCase();
      list = list.filter(
        (a) =>
          (a.tokenName ?? '').toLowerCase().includes(needle) ||
          (a.tokenSymbol ?? '').toLowerCase().includes(needle) ||
          (a.atokenAddress ?? '').toLowerCase().includes(needle),
      );
    }
    if (wrappedOnly) {
      list = list.filter((a) => (a.flowType ?? '').toUpperCase().includes('WRAPPED'));
    }
    const sorted = [...list];
    if (sort === 'name') {
      sorted.sort((a, b) =>
        (a.tokenName ?? a.tokenSymbol ?? '').localeCompare(b.tokenName ?? b.tokenSymbol ?? ''),
      );
    } else if (sort === 'symbol') {
      sorted.sort((a, b) => (a.tokenSymbol ?? '').localeCompare(b.tokenSymbol ?? ''));
    }
    return sorted;
  }, [assets.data, q, wrappedOnly, sort]);

  const take = useMutation({
    mutationFn: async () => {
      if (!selected?.atokenAddress) throw new Error('No asset selected');
      if (!address) throw new Error('Connect your wallet to trade');
      if (chainId !== MONAD_TESTNET_ID) {
        throw new Error(
          `Wrong network (chainId ${chainId ?? 'unknown'}). Switch MetaMask to Monad Testnet (${MONAD_TESTNET_ID}) — use the banner “Switch to Monad”.`,
        );
      }
      if (!matchingOffer) {
        throw new Error(
          'No active market offer for this token. Select a row under “Open offers” — newly issued tokens have no listing until someone posts an offer.',
        );
      }
      if (matchingOffer.offerId == null || matchingOffer.pricePerUnit == null) {
        throw new Error('Offer is missing offerId or price — cannot build the trade.');
      }

      // Step 1: API pre-check (verify_apass) — returns contract addresses if eligible
      const r = await endpoints.takeOffer({
        offerId: matchingOffer.offerId,
        buyer: address,
        amount,
        chain: 'monad-testnet',
        tokenAddr: selected.atokenAddress,
      });
      if (r.code !== '0000') {
        throw new Error((r as { message?: string }).message ?? 'Trade blocked by A-Pass verification');
      }
      const meta = r.data as {
        eligible: boolean;
        offerId?: number;
        tokenAddr: string;
        amount: string;
        pricePerUnit?: string;
        secondaryMarket?: string;
        mockUsdc?: string;
        verdict: { code: number };
      };

      const offerId = meta.offerId ?? matchingOffer.offerId;
      if (offerId == null || Number.isNaN(Number(offerId))) {
        throw new Error('Trade response missing offerId — cannot call takeOffer.');
      }
      if (!meta.secondaryMarket || !meta.mockUsdc) {
        throw new Error('Trade response missing SecondaryMarket / MockUSDC addresses.');
      }

      const tokenAmt = parseUnits(amount, 6);
      // pricePerUnit is 1e18-scaled quote per 1 whole token unit (6 decimals raw).
      const priceRaw = meta.pricePerUnit ?? matchingOffer.pricePerUnit;
      let price: bigint;
      try {
        price = BigInt(priceRaw);
      } catch {
        throw new Error(`Invalid pricePerUnit: ${String(priceRaw)}`);
      }
      if (price <= 0n) throw new Error('Offer price must be > 0');
      const cost = (tokenAmt * price) / 10n ** 18n;
      // Approve with 10% buffer (min 1 if cost rounds to 0 for tiny sizes)
      const approveCost = cost === 0n ? 1n : (cost * 110n) / 100n;

      // Step 2: Approve MockUSDC spend — force Monad so MetaMask doesn't default to Ethereum
      setStep('approving');
      const approveTx = await writeContractAsync({
        chainId: MONAD_TESTNET_ID,
        address: meta.mockUsdc as `0x${string}`,
        abi: ERC20_APPROVE_ABI,
        functionName: 'approve',
        args: [meta.secondaryMarket as `0x${string}`, approveCost],
      });
      toast.info('Approval submitted — waiting for confirmation…', { id: 'approve' });

      // Step 3: takeOffer
      setStep('taking');
      const takeTx = await writeContractAsync({
        chainId: MONAD_TESTNET_ID,
        address: meta.secondaryMarket as `0x${string}`,
        abi: MARKET_TAKE_ABI,
        functionName: 'takeOffer',
        args: [BigInt(offerId), tokenAmt],
      });

      return { approveTx, takeTx, verdict: meta.verdict };
    },
    onSuccess: (data) => {
      setStep('idle');
      toast.dismiss('approve');
      toast.success(`Trade settled on-chain — verify_apass code ${data.verdict?.code ?? 4}`, {
        description: (
          <span>
            <TxLink address={data.takeTx} label="View tx" />
          </span>
        ) as unknown as string,
      });
      qc.invalidateQueries({ queryKey: ['market-offers'] });
      qc.invalidateQueries({ queryKey: ['compliance-activity'] });
      qc.invalidateQueries({ queryKey: ['portfolio'] });
    },
    onError: (e: Error) => {
      setStep('idle');
      toast.dismiss('approve');
      toast.error(e.message);
    },
  });

  const stepLabel = step === 'approving'
    ? 'Step 1/2: Approving USDC…'
    : step === 'taking'
    ? 'Step 2/2: Submitting trade…'
    : 'Execute trade';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Marketplace"
        description={
          <>
            Trade A-Tokens with live eligibility. Every take runs{' '}
            <code className="text-xs">POST /verify_apass</code> then signs on-chain via your wallet.
          </>
        }
        action={
          <Button asChild variant="outline" size="sm">
            <Link href="/issuer">Issue A-Token</Link>
          </Button>
        }
      />

      {/* URL-synced filters — state lives in the query string (shareable links) */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-slate-50 px-4 py-3">
        <input
          type="text"
          value={q}
          onChange={(e) => setFilter('q', e.target.value)}
          placeholder="Search name, symbol, or address…"
          className="min-w-[200px] flex-1 rounded-xl border bg-white px-3 py-2 text-sm"
        />
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={wrappedOnly}
            onChange={(e) => setFilter('wrapped', e.target.checked ? '1' : null)}
          />
          Wrapped only
        </label>
        <select
          value={sort}
          onChange={(e) => setFilter('sort', e.target.value)}
          className="rounded-xl border bg-white px-3 py-2 text-sm"
        >
          <option value="name">Sort: Name</option>
          <option value="symbol">Sort: Symbol</option>
        </select>
        {(q || wrappedOnly || sort !== 'name') && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.replace(pathname, { scroll: false })}
          >
            Clear
          </Button>
        )}
      </div>

      {assets.isLoading ? (
        <LoadingBlock rows={3} />
      ) : (assets.data ?? []).length === 0 ? (
        <EmptyState
          title="No issued A-Tokens yet"
          body="Launch one from the Issuer Hub first."
          action={
            <Button asChild size="sm">
              <Link href="/issuer">Go to Issuer</Link>
            </Button>
          }
        />
      ) : filteredAssets.length === 0 ? (
        <EmptyState
          title="No assets match your filters"
          body="Try clearing the search or wrapped-only toggle."
          action={
            <Button variant="outline" size="sm" onClick={() => router.replace(pathname, { scroll: false })}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredAssets.map((a) => (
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
                <div>Chain: {a.chain ?? 'monad-testnet'}</div>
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
        <Card className="border-teal-200 bg-teal-50/30">
          <CardHeader>
            <CardTitle className="text-base">Open offers — click to buy</CardTitle>
            <p className="text-xs text-muted-foreground">
              Live SecondaryMarket listings. You need an A-Pass, MockUSDC, and Monad Testnet.
              Newly issued tokens without a listing cannot be claimed yet.
            </p>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(offers.data ?? []).map((o) => {
              const selectedHere =
                matchingOffer?.offerId === o.offerId ||
                selected?.atokenAddress?.toLowerCase() === o.tokenAddr.toLowerCase();
              return (
                <button
                  type="button"
                  key={o.offerId}
                  onClick={() => selectOffer(o)}
                  className={`flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border bg-white px-3 py-2 text-left transition hover:border-teal-300 hover:shadow-sm ${
                    selectedHere ? 'border-teal-400 ring-2 ring-teal-100' : ''
                  }`}
                >
                  <span className="font-medium text-teal-900">#{o.offerId}</span>
                  <TxLink address={o.tokenAddr} />
                  <span className="font-medium">
                    {(Number(o.pricePerUnit) / 1e18).toFixed(4)} {o.quote}
                  </span>
                  <span className="text-xs text-muted-foreground">Buy →</span>
                </button>
              );
            })}
            {orphanOffers.length > 0 && (
              <p className="pt-1 text-[11px] text-muted-foreground">
                {orphanOffers.length} listing(s) are demo market tokens (not from your Issuer list).
              </p>
            )}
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
                <p className="mb-2 text-sm font-medium">Eligibility (connected wallet)</p>
                <EligibilityPill
                  chain="monad-testnet"
                  atoken={selected.atokenAddress ?? ''}
                  address={address}
                />
              </div>
              <div className="rounded-2xl border p-4">
                <p className="text-sm font-medium">Trade panel</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  <code>POST /market/take</code> → <code>POST /verify_apass</code> → MetaMask signs{' '}
                  <code>approve</code> + <code>takeOffer</code>.
                </p>
                {!address && (
                  <p className="mt-2 text-xs text-amber-600">Connect your wallet to trade.</p>
                )}
                {!matchingOffer && (
                  <p className="mt-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                    No open offer for this token. Close this panel and pick a listing under{' '}
                    <strong>Open offers</strong>, or wait until a seller lists it.
                  </p>
                )}
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="Amount"
                  className="mt-3 w-full rounded-xl border px-3 py-2 text-sm"
                />
                {matchingOffer && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Offer #{matchingOffer.offerId} @{' '}
                    {(Number(matchingOffer.pricePerUnit) / 1e18).toFixed(4)} {matchingOffer.quote}
                  </p>
                )}
                <Button
                  className="mt-3 w-full"
                  disabled={!address || take.isPending || !matchingOffer}
                  onClick={() => take.mutate()}
                >
                  {take.isPending ? stepLabel : matchingOffer ? 'Execute trade' : 'No offer to take'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function MarketplacePage() {
  return (
    <Suspense fallback={<LoadingBlock rows={3} />}>
      <MarketplaceInner />
    </Suspense>
  );
}
