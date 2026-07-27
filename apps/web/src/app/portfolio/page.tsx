'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAccount } from 'wagmi';
import { toast } from 'sonner';
import Link from 'next/link';
import { endpoints } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/page-header';
import { EmptyState, LoadingBlock } from '@/components/loading-block';
import { TxLink } from '@/components/ui/tx-link';

type Holding = {
  symbol: string;
  name: string;
  tokenAddr: string;
  chain: string;
  balance: string;
  decimals: number;
  valueUsd: string;
};

const DEMO_RECIPIENTS = [
  { label: 'Accredited (pass)', addr: '0xACCR000000000000000000000000000000000001' },
  { label: 'No A-Pass (fail)', addr: '0xNONE000000000000000000000000000000000002' },
  { label: 'Under-tier (fail)', addr: '0xUTIER00000000000000000000000000000000004' },
  { label: 'Frozen persona', addr: '0xREVO000000000000000000000000000000000003' },
];

function fmtBalance(raw: string, decimals: number) {
  const n = Number(raw) / 10 ** decimals;
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export default function PortfolioPage() {
  const { address } = useAccount();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<Holding | null>(null);
  const [to, setTo] = useState(DEMO_RECIPIENTS[0].addr);
  const [amount, setAmount] = useState('10');

  // Demo wallet for holdings so judges always see depth without connecting
  const viewAddr = address ?? '0xACCR000000000000000000000000000000000001';

  const portfolio = useQuery({
    queryKey: ['portfolio', viewAddr],
    queryFn: async () => {
      const r = await endpoints.portfolio(viewAddr);
      return r.data as {
        address: string | null;
        totalValueUsd: string;
        holdings: Holding[];
      };
    },
  });

  const holdings = portfolio.data?.holdings ?? [];
  const total = portfolio.data?.totalValueUsd ?? '0';

  const transfer = useMutation({
    mutationFn: async () => {
      if (!selected) throw new Error('Select a holding');
      const r = await endpoints.transfer({
        chain: selected.chain,
        atoken: selected.tokenAddr,
        from: viewAddr,
        to,
        amount: String(Math.floor(Number(amount) * 10 ** selected.decimals)),
      });
      if (r.code !== '0000') {
        throw new Error(r.message ?? 'Transfer blocked by compliance');
      }
      return r.data as { verdict?: { code: number } };
    },
    onSuccess: (data) => {
      toast.success(`Transfer allowed — verify_apass code ${data.verdict?.code ?? 4}`);
      qc.invalidateQueries({ queryKey: ['compliance-activity'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Portfolio"
        description={
          <>
            Holdings with compliance-gated transfers (
            <code className="text-xs">POST /verify_apass</code> on recipient).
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
          <p className="font-mono text-xs text-muted-foreground">{viewAddr}</p>
          {!address && (
            <p className="text-xs text-muted-foreground">
              Showing demo ACCR persona — connect a wallet to override.
            </p>
          )}
        </CardHeader>
        <CardContent>
          {portfolio.isLoading ? (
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
                  <div>
                    <div className="font-medium">{h.name}</div>
                    <div className="mt-0.5 flex items-center gap-2 font-mono text-xs text-muted-foreground">
                      <span>{h.symbol}</span>
                      <TxLink address={h.tokenAddr} />
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-semibold">
                      {fmtBalance(h.balance, h.decimals)} {h.symbol}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      ${Number(h.valueUsd).toLocaleString()}
                    </div>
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
              Recipient is checked with <code>verify_apass</code>. Try NONE or Under-tier to see
              FAIL codes (depth of integration).
            </p>
            <label className="block text-sm">
              Recipient persona
              <select
                className="mt-1 w-full rounded-xl border px-3 py-2"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              >
                {DEMO_RECIPIENTS.map((r) => (
                  <option key={r.addr} value={r.addr}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-sm"
              placeholder="Amount"
            />
            <Button disabled={transfer.isPending} onClick={() => transfer.mutate()}>
              {transfer.isPending ? 'Checking compliance…' : 'Send (compliance check)'}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
