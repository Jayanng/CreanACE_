'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAccount, useWriteContract } from 'wagmi';
import { parseUnits } from 'viem';
import { toast } from 'sonner';
import Link from 'next/link';
import { endpoints } from '@/lib/api';
import { MONAD_TESTNET_ID } from '@/lib/wagmi';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/page-header';
import { EmptyState, LoadingBlock } from '@/components/loading-block';
import { TxLink } from '@/components/ui/tx-link';
import { useInstitutionRole } from '@/components/role-picker';

type Holding = {
  symbol: string;
  name: string;
  tokenAddr: string;
  chain: string;
  balance: string;
  decimals: number;
  valueUsd: string;
};

const ERC20_TRANSFER_ABI = [
  {
    name: 'transfer',
    type: 'function' as const,
    stateMutability: 'nonpayable' as const,
    inputs: [
      { name: 'to', type: 'address' as const },
      { name: 'amount', type: 'uint256' as const },
    ],
    outputs: [{ name: '', type: 'bool' as const }],
  },
] as const;

function fmtBalance(raw: string, decimals: number) {
  const n = Number(raw) / 10 ** decimals;
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export default function PortfolioPage() {
  const { address, chainId } = useAccount();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<Holding | null>(null);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('10');
  const { writeContractAsync } = useWriteContract();
  const { role } = useInstitutionRole();

  // Fiat off-ramp ("Cash out") — gated to Issue Member role
  const [cashOut, setCashOut] = useState<Holding | null>(null);
  const [cashAmount, setCashAmount] = useState('100');
  const [widgetUrl, setWidgetUrl] = useState<string | null>(null);

  const portfolio = useQuery({
    queryKey: ['portfolio', address],
    queryFn: async () => {
      if (!address) return { address: null, totalValueUsd: '0', holdings: [] };
      const r = await endpoints.portfolio(address);
      return r.data as {
        address: string | null;
        totalValueUsd: string;
        holdings: Holding[];
      };
    },
    enabled: !!address,
  });

  const holdings = portfolio.data?.holdings ?? [];
  const total = portfolio.data?.totalValueUsd ?? '0';

  const transfer = useMutation({
    mutationFn: async () => {
      if (!selected) throw new Error('Select a holding');
      if (!address) throw new Error('Connect your wallet');
      if (!to || !/^0x[0-9a-fA-F]{40}$/.test(to)) throw new Error('Enter a valid recipient address');
      if (chainId !== MONAD_TESTNET_ID) {
        throw new Error(
          `Wrong network (chainId ${chainId ?? 'unknown'}). Switch MetaMask to Monad Testnet (${MONAD_TESTNET_ID}).`,
        );
      }

      // Pre-check: verify_apass for both from and to
      const r = await endpoints.transfer({
        chain: 'monad-testnet',
        atoken: selected.tokenAddr,
        from: address,
        to,
        amount: String(Math.floor(Number(amount) * 10 ** selected.decimals)),
      });
      if (r.code !== '0000') {
        throw new Error((r as { message?: string }).message ?? 'Transfer blocked by compliance');
      }

      // Wallet signs the actual on-chain transfer — force Monad (not Ethereum)
      const txHash = await writeContractAsync({
        chainId: MONAD_TESTNET_ID,
        address: selected.tokenAddr as `0x${string}`,
        abi: ERC20_TRANSFER_ABI,
        functionName: 'transfer',
        args: [
          to as `0x${string}`,
          parseUnits(amount, selected.decimals),
        ],
      });

      return { txHash, toVerdict: (r.data as { toVerdict?: { code: number } })?.toVerdict };
    },
    onSuccess: (data) => {
      toast.success(`Transfer submitted — verify_apass code ${data.toVerdict?.code ?? 4}`, {
        description: (
          <span>
            <TxLink hash={data.txHash} label="View tx" />
          </span>
        ) as unknown as string,
      });
      qc.invalidateQueries({ queryKey: ['portfolio', address] });
      qc.invalidateQueries({ queryKey: ['compliance-activity'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const ramp = useMutation({
    mutationFn: async () => {
      if (!cashOut) throw new Error('Select a holding');
      if (!address) throw new Error('Connect your wallet');
      if (role !== 'issue_member') throw new Error('Cash-out requires Issue Member role');

      // Step 1: get quote (binds amount to quoteToken).
      // The fiat provider settles the crypto leg in a supported asset+network
      // (USDC on Base for EVM wallets) — it does not list monad-testnet or the
      // bespoke A-Token symbol, so those are mapped to the settlement pair here.
      const quoteRes = await endpoints.rampQuote({
        buyOrSell: 'SELL',
        fiatCurrency: 'USD',
        cryptoCurrency: 'USDC',
        amount: cashAmount,
        chain: 'base',
        wallet: address,
      });
      const quote = quoteRes.data as { quoteToken: string };
      if (!quote.quoteToken) throw new Error('No ramp quote returned');

      // Step 2: create widget URL (amounts pre-bound via quoteToken).
      // wallet.chain must equal the quoted network (base) or Cleanverse
      // rejects with RM_008.
      const widgetRes = await endpoints.rampWidget({
        quoteToken: quote.quoteToken,
        wallet: { address, chain: 'base' },
      });
      const widgetData = widgetRes.data as { widgetUrl?: string };
      if (!widgetData.widgetUrl) throw new Error('No widget URL returned');

      setWidgetUrl(widgetData.widgetUrl);
      return widgetData.widgetUrl;
    },
    onSuccess: (url) => {
      toast.success('Ramp widget ready — complete purchase in iframe.');
    },
    onError: (e: Error) => {
      toast.error(e.message);
      setCashOut(null);
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Portfolio"
        description={
          <>
            Holdings with compliance-gated transfers (
            <code className="text-xs">POST /verify_apass</code> on recipient, then wallet signs).
          </>
        }
        action={
          <Button asChild variant="outline" size="sm">
            <Link href="/marketplace">Marketplace</Link>
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-4">
        {[
          { label: 'Total Value', value: `$${Number(total).toLocaleString()}` },
          { label: 'Unrealized P&L', value: '+2.4%' },
          { label: 'A-Tokens Held', value: String(holdings.length) },
          { label: 'Pending Settlements', value: '0' },
        ].map((l) => (
          <Card key={l.label}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-muted-foreground">{l.label}</CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">{l.value}</CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Holdings</CardTitle>
          {address ? (
            <p className="font-mono text-xs text-muted-foreground">{address}</p>
          ) : (
            <p className="text-xs text-amber-600">Connect your wallet to see holdings.</p>
          )}
        </CardHeader>
        <CardContent>
          {!address ? (
            <EmptyState
              title="Wallet not connected"
              body="Connect MetaMask to view your A-Token holdings."
            />
          ) : portfolio.isLoading ? (
            <LoadingBlock rows={2} />
          ) : holdings.length === 0 ? (
            <EmptyState
              title="No A-Token holdings"
              body="Browse the marketplace or issue an asset first."
              action={
                <Button asChild size="sm">
                  <Link href="/marketplace">Browse Marketplace</Link>
                </Button>
              }
            />
          ) : (
            <div className="space-y-2">
              {holdings.map((h) => (
                <button
                  key={h.tokenAddr}
                  type="button"
                  onClick={() => setSelected(h)}
                  className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left text-sm transition hover:bg-slate-50 ${
                    selected?.tokenAddr === h.tokenAddr ? 'border-teal-300 bg-teal-50/40' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{h.name}</div>
                    <div className="mt-0.5 flex items-center gap-2 font-mono text-xs text-muted-foreground">
                      <span>{h.symbol}</span>
                      <TxLink address={h.tokenAddr} />
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="font-semibold">
                        {fmtBalance(h.balance, h.decimals)} {h.symbol}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        ${Number(h.valueUsd).toLocaleString()}
                      </div>
                    </div>
                    {role === 'issue_member' && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCashOut(h);
                          setWidgetUrl(null);
                        }}
                      >
                        Cash out
                      </Button>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {selected && (
        <Card className="border-teal-100">
          <CardHeader>
            <CardTitle className="text-base">Transfer · {selected.symbol}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Recipient is checked with <code>verify_apass</code> first. If eligible, MetaMask
              signs the on-chain transfer.
            </p>
            <label className="block text-sm">
              Recipient address
              <input
                type="text"
                className="mt-1 w-full rounded-xl border px-3 py-2 font-mono text-xs"
                placeholder="0x…"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-sm"
              placeholder="Amount"
            />
            <Button disabled={transfer.isPending} onClick={() => transfer.mutate()}>
              {transfer.isPending ? 'Checking compliance…' : 'Send (compliance check + sign)'}
            </Button>
          </CardContent>
        </Card>
      )}

      {cashOut && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="w-full max-w-2xl">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">Cash Out · {cashOut.symbol}</CardTitle>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setCashOut(null);
                    setWidgetUrl(null);
                  }}
                >
                  Close
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {role !== 'issue_member' && (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Fiat off-ramp (SELL side) is gated to <strong>Issue Member</strong> role. Switch
                  your institution role to access this feature.
                </p>
              )}
              {!widgetUrl ? (
                <>
                  <p className="text-xs text-muted-foreground">
                    Cash out to fiat via Cleanverse Ramp. Settles in USDC on Base (the fiat
                    provider&apos;s supported off-ramp pair). Step 1: quote (binds amount to
                    quoteToken). Step 2: widget URL (embedded iframe, amounts pre-bound).
                  </p>
                  <label className="block text-sm">
                    Amount (USDC)
                    <input
                      type="number"
                      value={cashAmount}
                      onChange={(e) => setCashAmount(e.target.value)}
                      className="mt-1 w-full rounded-xl border px-3 py-2"
                      placeholder="100"
                    />
                  </label>
                  <Button
                    disabled={ramp.isPending || role !== 'issue_member'}
                    onClick={() => ramp.mutate()}
                    className="w-full"
                  >
                    {ramp.isPending ? 'Fetching quote…' : 'Get Ramp Widget'}
                  </Button>
                </>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    Complete the off-ramp in the iframe below. Amounts are pre-bound via quoteToken.
                  </p>
                  <iframe
                    src={widgetUrl}
                    className="h-[500px] w-full rounded-xl border"
                    title="Cleanverse Ramp Widget"
                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                  />
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
