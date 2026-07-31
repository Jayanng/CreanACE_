'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useAccount } from 'wagmi';
import { toast } from 'sonner';
import { endpoints } from '@/lib/api';
import { isAdminAddress, adminAddresses } from '@/lib/admin';
import { addressUrl, extractOnchainLinks, MONAD_CONTRACTS, MONAD_EXPLORER, txUrl } from '@/lib/explorer';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { TxLink } from '@/components/ui/tx-link';
import { PageHeader } from '@/components/page-header';

const PERSONAS = [
  {
    id: 'accredited',
    label: 'Accredited-US',
    wallet: '0xACCR000000000000000000000000000000000001',
  },
  {
    id: 'none',
    label: 'Non-Accredited',
    wallet: '0xNONE000000000000000000000000000000000002',
  },
  {
    id: 'under_tier',
    label: 'Under-Tier',
    wallet: '0xUTIER00000000000000000000000000000000004',
  },
  {
    id: 'frozen',
    label: 'Frozen / REVO',
    wallet: '0xREVO000000000000000000000000000000000003',
  },
] as const;


type FeedRow = {
  t: number;
  text: string;
  ok?: boolean;
  txHash?: string;
  bindTxHash?: string;
  chainWallet?: string;
  token?: string;
};

type OnchainUpdate = {
  txHash?: string;
  bindTxHash?: string;
  chainWallet?: string;
  skipped?: boolean;
  reason?: string;
};

// CVA token deployed by provision.mjs on Monad testnet
// Update this if you re-run provision.mjs and get a new token address
const DEMO_ATOKEN = process.env.NEXT_PUBLIC_DEMO_ATOKEN ?? '0xATOKREALESTATE010000000000000000000001';

export default function CompliancePage() {
  const { address, isConnected } = useAccount();
  const isAdmin = isAdminAddress(address);
  const qc = useQueryClient();
  const [persona, setPersona] = useState<(typeof PERSONAS)[number]>(PERSONAS[0]);
  const [result, setResult] = useState<{
    code: number;
    message: string;
  } | null>(null);
  const [lastOnchain, setLastOnchain] = useState<OnchainUpdate | null>(null);
  const [feed, setFeed] = useState<FeedRow[]>([
    {
      t: Date.now(),
      text: 'Compliance Console ready — activity + Monad freeze/mint txs',
      ok: true,
    },
  ]);

  const health = useQuery({
    queryKey: ['healthz'],
    queryFn: () => endpoints.healthz(),
    refetchInterval: 10_000,
    enabled: isAdmin,
  });

  const activity = useQuery({
    queryKey: ['compliance-activity'],
    queryFn: async () => {
      const r = await endpoints.activity();
      return (
        (r.data as Array<{
          kind: string;
          payload: Record<string, unknown>;
          createdAt: string;
          txHash: string;
        }>) ?? []
      );
    },
    refetchInterval: 4_000,
    enabled: isAdmin,
  });

  // Live validator ledger — transactions recorded by the Cleanverse Compliance
  // module (query_txs). This is the on-ledger source of truth, distinct from the
  // local audit-event feed above.
  const ledger = useQuery({
    queryKey: ['compliance-ledger'],
    queryFn: async () => {
      const r = await endpoints.ledgerTxs({ chain: 'monad-testnet', pageSize: 50 });
      return r.data?.items ?? [];
    },
    refetchInterval: 6_000,
    enabled: isAdmin,
  });

  // Per-institution ledger (query_institution_txs) — Service-Partner audit of
  // deposit/withdraw flows between an institution address and a user address.
  const [institution, setInstitution] = useState('');
  const [userAddr, setUserAddr] = useState('');
  const [txType, setTxType] = useState<'deposit' | 'withdraw'>('deposit');
  const [instQuery, setInstQuery] = useState<{
    institution: string;
    user: string;
    type: 'deposit' | 'withdraw';
  } | null>(null);
  const institutionTxs = useQuery({
    queryKey: ['compliance-institution-txs', instQuery],
    queryFn: async () => {
      const r = await endpoints.institutionTxs({
        chain: 'monad-testnet',
        institution: instQuery!.institution,
        user: instQuery!.user,
        type: instQuery!.type,
        pageSize: 50,
      });
      return {
        items: r.data?.items ?? [],
        total: r.data?.total,
        message: (r as { message?: string }).message,
      };
    },
    refetchInterval: 12_000,
    enabled: isAdmin && !!instQuery,
  });

  useEffect(() => {
    if (!activity.data?.length) return;
    const rows: FeedRow[] = activity.data.slice(0, 30).map((ev) => {
      const allowed = ev.payload?.allowed as boolean | undefined;
      const code = ev.payload?.code as number | undefined;
      const links = extractOnchainLinks(ev.payload);
      const tx = links.txHash || (txUrl(ev.txHash) ? ev.txHash : undefined);
      const msg =
        (ev.payload?.message as string) ||
        (ev.payload?.wallet as string) ||
        (links.token as string) ||
        ev.txHash;
      return {
        t: new Date(ev.createdAt).getTime(),
        text: `${ev.kind}${code != null ? ` code=${code}` : ''} — ${msg}`,
        ok: allowed !== false && (code == null || code === 4),
        txHash: tx,
        bindTxHash: links.bindTxHash,
        chainWallet: links.chainWallet,
        token: links.token,
      };
    });
    setFeed((prev) => {
      const boot = prev.filter((p) => p.text.includes('Compliance Console ready'));
      return [...boot.slice(0, 1), ...rows];
    });
  }, [activity.data]);

  const simulate = useMutation({
    mutationFn: async () => {
      const r = await endpoints.simulate({
        chain: 'monad-testnet',
        atoken: DEMO_ATOKEN,
        address: persona.wallet,
      });
      return r.data as { code: number; message: string };
    },
    onSuccess: (data) => {
      setResult(data);
      toast.message(`code ${data.code}: ${data.message}`);
      qc.invalidateQueries({ queryKey: ['compliance-activity'] });
    },
  });

  const freeze = useMutation({
    mutationFn: async (status: '1' | '2') => {
      const r = await endpoints.updateStatus({
        status,
        wallet: { chain: 'monad-testnet', address: PERSONAS[3].wallet },
        blacklistReason: status === '2' ? 'demo freeze' : undefined,
      });
      return {
        status,
        data: r.data as {
          txHash?: string;
          onchain?: OnchainUpdate;
        },
      };
    },
    onSuccess: ({ status, data }) => {
      const oc = data.onchain ?? {};
      setLastOnchain(oc);
      const label =
        status === '2'
          ? 'A-Pass FROZEN on Cleanverse + Monad'
          : 'A-Pass RESTORED on Cleanverse + Monad';
      const href = txUrl(oc.txHash ?? data.txHash);
      if (href) {
        toast.success(label, {
          description: `tx ${oc.txHash ?? data.txHash}`,
          action: {
            label: 'Explorer',
            onClick: () => window.open(href, '_blank'),
          },
        });
      } else if (oc.skipped) {
        toast.message(label, { description: oc.reason ?? 'on-chain skipped' });
      } else {
        toast.message(label);
      }
      qc.invalidateQueries({ queryKey: ['compliance-activity'] });
      setPersona(PERSONAS[3]);
    },
  });

  // Derive 24-hour allowed-vs-blocked buckets from activity feed for the chart
  const chartBuckets = useMemo(() => {
    const now = Date.now();
    const BUCKETS = 12; // 2-hour buckets over 24h
    const BUCKET_MS = (24 * 60 * 60 * 1000) / BUCKETS;
    const allowed = new Array<number>(BUCKETS).fill(0);
    const blocked = new Array<number>(BUCKETS).fill(0);
    for (const row of feed) {
      const age = now - row.t;
      if (age > 24 * 60 * 60 * 1000) continue;
      const idx = Math.min(BUCKETS - 1, Math.floor(age / BUCKET_MS));
      const bucket = BUCKETS - 1 - idx; // left = oldest, right = newest
      if (row.ok) allowed[bucket]++;
      else blocked[bucket]++;
    }
    return { allowed, blocked, labels: Array.from({ length: BUCKETS }, (_, i) => {
      const h = new Date(now - (BUCKETS - 1 - i) * BUCKET_MS).getHours();
      return `${h}:00`;
    })};
  }, [feed]);

  // Travel rule log: transfer/withdraw events from activity feed
  const travelLogs = useMemo(() => {
    if (!activity.data) return [];
    return activity.data
      .filter((ev) =>
        ['TransferCheck', 'TransferChecked', 'TravelRuleExport'].includes(ev.kind),
      )
      .slice(0, 20)
      .map((ev) => ({
        kind: ev.kind,
        txHash: ev.txHash,
        wallet: (ev.payload?.wallet ?? ev.payload?.from ?? '') as string,
        code: ev.payload?.code as number | undefined,
        createdAt: ev.createdAt,
      }));
  }, [activity.data]);

  const [auditPending, setAuditPending] = useState(false);

  const healthData = health.data?.data as
    | {
        cleanverseMode?: string;
        chainBridge?: boolean;
        signer?: string;
        block?: number;
        indexer?: { enabled?: boolean; lastProcessedBlock?: number };
        contracts?: Record<string, string>;
      }
    | undefined;
  const mode = healthData?.cleanverseMode ?? '…';
  const bridge = healthData?.chainBridge;
  const indexerOn = healthData?.indexer?.enabled;
  const idxBlock = healthData?.indexer?.lastProcessedBlock;

  // Admin-only: issuers/investors use Issuer · Marketplace · Portfolio.
  if (!isConnected || !isAdmin) {
    const allow = adminAddresses();
    return (
      <div className="space-y-6">
        <PageHeader
          title="Compliance Console"
          description="Admin-only ops console (freeze, simulate, audit). Not part of the issuer/investor product path."
        />
        <Card className="border-amber-300 bg-amber-50/50">
          <CardContent className="space-y-3 p-6 text-sm">
            <p className="font-medium text-amber-950">
              {!isConnected
                ? 'Connect the admin wallet to open Compliance.'
                : 'This wallet is not authorized for Compliance.'}
            </p>
            <p className="text-amber-900/80">
              Allowed admin
              {allow.length > 1 ? 's' : ''}:{' '}
              <code className="rounded bg-white/80 px-1.5 py-0.5 text-xs">
                {allow.join(', ')}
              </code>
            </p>
            {isConnected && address && (
              <p className="font-mono text-xs text-muted-foreground">
                Connected: {address}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Issuers → <strong>Issuer</strong>. Investors → <strong>Marketplace</strong> /{' '}
              <strong>Portfolio</strong>.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Compliance Console"
        description="Admin-only: persona simulation, freeze/restore with Monad txs, live audit feed."
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-slate-50 px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span
              className={`h-2 w-2 rounded-full ${bridge ? 'bg-emerald-500' : 'bg-amber-400'}`}
            />
            System Health
          </span>
          <Badge>Cleanverse: {mode}</Badge>
          <Badge className={bridge ? 'bg-emerald-50 text-emerald-900' : 'bg-white'}>
            Chain bridge: {bridge ? 'ON' : 'off'}
          </Badge>
          <Badge className={indexerOn ? 'bg-emerald-50 text-emerald-900' : 'bg-white'}>
            Indexer: {indexerOn ? `ON · #${idxBlock ?? '…'}` : 'off'}
          </Badge>
          <Badge className="bg-white">
            Tip block: {healthData?.block ?? '…'} · feed 4s
          </Badge>
          <a
            href={MONAD_EXPLORER}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-teal-700 underline-offset-2 hover:underline"
          >
            MonadVision ↗
          </a>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <Card>
            <CardHeader>
              <CardTitle>Live Activity Feed</CardTitle>
              <p className="text-xs text-muted-foreground">
                API audit events + chain indexer (TransferChecked / ATokenIssued / market) —
                tx links open MonadVision.
              </p>
            </CardHeader>
            <CardContent className="max-h-[480px] space-y-2 overflow-y-auto">
              {feed.map((row) => (
                <div
                  key={row.t + row.text}
                  className="flex gap-3 rounded-xl border px-3 py-2 text-sm"
                >
                  <span className={row.ok ? 'text-emerald-600' : 'text-rose-600'}>
                    {row.ok ? '✓' : '✗'}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div>{row.text}</div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span>{new Date(row.t).toLocaleTimeString()}</span>
                      {row.txHash && (
                        <span className="inline-flex items-center gap-1">
                          tx <TxLink hash={row.txHash} />
                        </span>
                      )}
                      {row.bindTxHash && (
                        <span className="inline-flex items-center gap-1">
                          bind <TxLink hash={row.bindTxHash} />
                        </span>
                      )}
                      {row.chainWallet && (
                        <span className="inline-flex items-center gap-1">
                          wallet <TxLink address={row.chainWallet} />
                        </span>
                      )}
                      {row.token && (
                        <span className="inline-flex items-center gap-1">
                          token <TxLink address={row.token} />
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Validator Ledger (live)</CardTitle>
                <Badge className={ledger.isFetching ? 'bg-emerald-50 text-emerald-900' : 'bg-white'}>
                  Cleanverse query_txs · {ledger.data?.length ?? 0} · 6s
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                On-ledger transactions from the Cleanverse Compliance module — the
                validator&apos;s source of truth. Download a per-tx Travel Rule report.
              </p>
            </CardHeader>
            <CardContent className="max-h-[360px] space-y-2 overflow-y-auto">
              {!ledger.data?.length ? (
                <p className="text-xs text-muted-foreground">
                  {ledger.isLoading
                    ? 'Loading validator ledger…'
                    : 'No ledger transactions yet — run a transfer or trade to populate.'}
                </p>
              ) : (
                ledger.data.map((tx) => (
                  <div
                    key={tx.txHash}
                    className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        {tx.type && <span className="font-medium">{tx.type}</span>}
                        <TxLink hash={tx.txHash} />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground">
                        {tx.from && (
                          <span className="inline-flex items-center gap-1">
                            from <TxLink address={tx.from} />
                          </span>
                        )}
                        {tx.to && (
                          <span className="inline-flex items-center gap-1">
                            to <TxLink address={tx.to} />
                          </span>
                        )}
                        {tx.amount && <span>amt {tx.amount}</span>}
                        {tx.timestamp && (
                          <span>{new Date(tx.timestamp * 1000).toLocaleTimeString()}</span>
                        )}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="shrink-0 text-xs"
                      onClick={async () => {
                        const r = await endpoints.travelRule({
                          chain: tx.chain || 'monad-testnet',
                          txHash: tx.txHash,
                        });
                        const d = r.data as { fileName?: string; downloadUrl?: string };
                        if (d?.downloadUrl) window.open(d.downloadUrl, '_blank');
                        toast.success(`Travel Rule: ${d?.fileName ?? tx.txHash}`);
                      }}
                    >
                      Travel Rule
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Institutional Ledger (live)</CardTitle>
                <Badge
                  className={
                    institutionTxs.isFetching
                      ? 'bg-emerald-50 text-emerald-900'
                      : 'bg-white'
                  }
                >
                  Cleanverse query_institution_txs
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Service-Partner audit of deposit/withdraw flows between an
                institution address and a user address. A deposit typically shows
                a transfer + mint; a withdraw shows a burn.
              </p>
              <form
                className="mt-2 space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (institution.trim() && userAddr.trim()) {
                    setInstQuery({
                      institution: institution.trim(),
                      user: userAddr.trim(),
                      type: txType,
                    });
                  }
                }}
              >
                <input
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder="0x institution address"
                  className="w-full rounded-xl border bg-white px-3 py-2 font-mono text-xs"
                />
                <input
                  value={userAddr}
                  onChange={(e) => setUserAddr(e.target.value)}
                  placeholder="0x user address"
                  className="w-full rounded-xl border bg-white px-3 py-2 font-mono text-xs"
                />
                <div className="flex gap-2">
                  <select
                    value={txType}
                    onChange={(e) =>
                      setTxType(e.target.value === 'withdraw' ? 'withdraw' : 'deposit')
                    }
                    className="rounded-xl border bg-white px-3 py-2 text-xs"
                  >
                    <option value="deposit">deposit</option>
                    <option value="withdraw">withdraw</option>
                  </select>
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    disabled={!institution.trim() || !userAddr.trim()}
                  >
                    Query institutional ledger
                  </Button>
                </div>
              </form>
            </CardHeader>
            <CardContent className="max-h-[360px] space-y-3 overflow-y-auto">
              {!instQuery ? (
                <p className="text-xs text-muted-foreground">
                  Enter an institution + user address and a type, then query to
                  load the audited deposit/withdraw ledger.
                </p>
              ) : institutionTxs.isLoading ? (
                <p className="text-xs text-muted-foreground">
                  Loading institutional ledger…
                </p>
              ) : !institutionTxs.data?.items.length ? (
                <p className="text-xs text-muted-foreground">
                  {institutionTxs.data?.message
                    ? `No groups — ${institutionTxs.data.message}`
                    : 'No transactions for this institution/user pair yet.'}
                </p>
              ) : (
                institutionTxs.data.items.map((group, gi) => (
                  <div key={gi} className="rounded-xl border">
                    <div className="flex items-center justify-between border-b bg-slate-50 px-3 py-1.5 text-xs">
                      <span className="font-medium">
                        {instQuery.type} group #{gi + 1}
                      </span>
                      <span className="text-muted-foreground">
                        {group.txs?.length ?? 0} tx
                      </span>
                    </div>
                    <div className="space-y-1 p-2">
                      {(group.txs ?? []).map((tx, ti) => (
                        <div
                          key={(tx.txHash ?? 'tx') + ti}
                          className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg px-2 py-1 text-xs hover:bg-slate-50"
                        >
                          {tx.type && <span className="font-medium">{tx.type}</span>}
                          {tx.symbol && (
                            <Badge className="bg-white text-[10px]">{tx.symbol}</Badge>
                          )}
                          {tx.txHash && <TxLink hash={tx.txHash} />}
                          {tx.fromAddress && (
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              from <TxLink address={tx.fromAddress} />
                              {tx.fromOrgName ? ` (${tx.fromOrgName})` : ''}
                            </span>
                          )}
                          {tx.toAddress && (
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              to <TxLink address={tx.toAddress} />
                            </span>
                          )}
                          {tx.amount && (
                            <span className="text-muted-foreground">amt {tx.amount}</span>
                          )}
                          {tx.status && (
                            <span
                              className={
                                tx.status === 'success'
                                  ? 'text-emerald-700'
                                  : 'text-amber-700'
                              }
                            >
                              {tx.status}
                            </span>
                          )}
                          {tx.blockTime && (
                            <span className="text-muted-foreground">
                              {new Date(tx.blockTime * 1000).toLocaleTimeString()}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Deployed contracts</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 sm:grid-cols-2">
              {Object.entries(healthData?.contracts ?? MONAD_CONTRACTS).map(([name, addr]) => (
                <div
                  key={name}
                  className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                >
                  <span className="font-medium">{name}</span>
                  <TxLink address={addr} />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4 lg:col-span-4">
          <Card className="border-amber-300 bg-amber-50/40">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">Demo Simulation</CardTitle>
                <Badge className="border-amber-400 bg-amber-100 text-amber-900">
                  JUDGES
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <label className="block text-sm">
                Persona
                <select
                  className="mt-1 w-full rounded-xl border bg-white px-3 py-2"
                  value={persona.id}
                  onChange={(e) =>
                    setPersona(PERSONAS.find((p) => p.id === e.target.value) ?? PERSONAS[0])
                  }
                >
                  {PERSONAS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="font-mono text-xs text-muted-foreground">{persona.wallet}</p>
              <p className="text-xs text-muted-foreground">
                Target A-Token: ATOK-RE-01 (min_tier=30). Codes: 4=pass, 1=no token, 2=ineligible,
                3=frozen. Freeze hits{' '}
                <a
                  className="text-teal-700 underline"
                  href={addressUrl(MONAD_CONTRACTS.ATokenRegistry) ?? '#'}
                  target="_blank"
                  rel="noreferrer"
                >
                  ATokenRegistry.setStatus
                </a>
                .
              </p>
              <Button
                className="w-full"
                disabled={simulate.isPending}
                onClick={() => simulate.mutate()}
              >
                Simulate Transfer
              </Button>
              {result && (
                <div
                  className={`rounded-2xl border p-4 text-center ${
                    result.code === 4
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-rose-300 bg-rose-50 text-rose-900'
                  }`}
                >
                  <div className="text-2xl font-bold">
                    {result.code === 4 ? 'PASS' : 'FAIL'}
                  </div>
                  <div className="text-sm">code={result.code}</div>
                  <div className="mt-1 text-xs">{result.message}</div>
                </div>
              )}
              <div className="flex gap-2">
                <Button
                  variant="destructive"
                  size="sm"
                  className="flex-1"
                  disabled={freeze.isPending}
                  onClick={() => freeze.mutate('2')}
                >
                  {freeze.isPending ? 'On-chain…' : 'Freeze A-Pass'}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  disabled={freeze.isPending}
                  onClick={() => freeze.mutate('1')}
                >
                  Restore
                </Button>
              </div>

              {lastOnchain && (
                <div className="space-y-1.5 rounded-2xl border bg-white p-3 text-xs">
                  <div className="font-medium text-slate-800">Last freeze/restore (Monad)</div>
                  {lastOnchain.skipped ? (
                    <p className="text-amber-800">Skipped: {lastOnchain.reason}</p>
                  ) : (
                    <>
                      {lastOnchain.txHash && (
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">setStatus</span>
                          <TxLink hash={lastOnchain.txHash} />
                        </div>
                      )}
                      {lastOnchain.bindTxHash && (
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">bindAPass</span>
                          <TxLink hash={lastOnchain.bindTxHash} />
                        </div>
                      )}
                      {lastOnchain.chainWallet && (
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">chain wallet</span>
                          <TxLink address={lastOnchain.chainWallet} />
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Allowed vs Blocked (24h)</CardTitle>
              <p className="text-xs text-muted-foreground">
                verify_apass outcomes from live activity feed — 2-hour buckets.
              </p>
            </CardHeader>
            <CardContent>
              {(() => {
                const { allowed, blocked, labels } = chartBuckets;
                const maxVal = Math.max(1, ...allowed.map((a, i) => a + blocked[i]));
                const W = 480;
                const H = 120;
                const PAD = { top: 8, right: 8, bottom: 24, left: 28 };
                const chartW = W - PAD.left - PAD.right;
                const chartH = H - PAD.top - PAD.bottom;
                const barW = Math.floor(chartW / labels.length) - 2;
                return (
                  <svg
                    viewBox={`0 0 ${W} ${H}`}
                    className="w-full"
                    aria-label="Allowed vs blocked compliance chart"
                  >
                    {/* Y-axis gridlines */}
                    {[0, 0.5, 1].map((frac) => {
                      const y = PAD.top + chartH * (1 - frac);
                      return (
                        <g key={frac}>
                          <line
                            x1={PAD.left}
                            x2={PAD.left + chartW}
                            y1={y}
                            y2={y}
                            stroke="#e2e8f0"
                            strokeWidth={1}
                          />
                          <text
                            x={PAD.left - 4}
                            y={y + 4}
                            textAnchor="end"
                            fontSize={9}
                            fill="#94a3b8"
                          >
                            {Math.round(maxVal * frac)}
                          </text>
                        </g>
                      );
                    })}
                    {/* Stacked bars */}
                    {labels.map((label, i) => {
                      const x = PAD.left + i * (chartW / labels.length) + 1;
                      const totalH = ((allowed[i] + blocked[i]) / maxVal) * chartH;
                      const allowedH = (allowed[i] / maxVal) * chartH;
                      const blockedH = totalH - allowedH;
                      const baseY = PAD.top + chartH;
                      return (
                        <g key={label}>
                          {/* blocked (red) on top */}
                          {blockedH > 0 && (
                            <rect
                              x={x}
                              y={baseY - totalH}
                              width={barW}
                              height={blockedH}
                              fill="#fca5a5"
                              rx={2}
                            />
                          )}
                          {/* allowed (teal) on bottom */}
                          {allowedH > 0 && (
                            <rect
                              x={x}
                              y={baseY - allowedH}
                              width={barW}
                              height={allowedH}
                              fill="#2dd4bf"
                              rx={2}
                            />
                          )}
                          {/* empty bar placeholder */}
                          {totalH === 0 && (
                            <rect
                              x={x}
                              y={baseY - 2}
                              width={barW}
                              height={2}
                              fill="#e2e8f0"
                              rx={1}
                            />
                          )}
                          {/* x-axis label every 3 buckets */}
                          {i % 3 === 0 && (
                            <text
                              x={x + barW / 2}
                              y={H - 4}
                              textAnchor="middle"
                              fontSize={8}
                              fill="#94a3b8"
                            >
                              {label}
                            </text>
                          )}
                        </g>
                      );
                    })}
                    {/* Legend */}
                    <rect x={PAD.left} y={PAD.top} width={8} height={8} fill="#2dd4bf" rx={1} />
                    <text x={PAD.left + 11} y={PAD.top + 7} fontSize={9} fill="#475569">
                      Allowed
                    </text>
                    <rect x={PAD.left + 58} y={PAD.top} width={8} height={8} fill="#fca5a5" rx={1} />
                    <text x={PAD.left + 71} y={PAD.top + 7} fontSize={9} fill="#475569">
                      Blocked
                    </text>
                  </svg>
                );
              })()}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">Travel Rule Logs</CardTitle>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={auditPending}
                  onClick={async () => {
                    setAuditPending(true);
                    try {
                      const r = await endpoints.travelRule({
                        chain: 'monad-testnet',
                        txHash: '0xaudit',
                      });
                      toast.success(
                        `Audit report: ${(r.data as { fileName?: string })?.fileName ?? 'generated'}`,
                      );
                      qc.invalidateQueries({ queryKey: ['compliance-activity'] });
                    } finally {
                      setAuditPending(false);
                    }
                  }}
                >
                  {auditPending ? 'Generating…' : 'Generate Institutional Audit Report'}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Recent transfer/withdraw events — download per-tx Travel Rule PDF.
              </p>
            </CardHeader>
            <CardContent>
              {travelLogs.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No transfer events yet — simulate a transfer or run a trade.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {travelLogs.map((log) => (
                    <div
                      key={log.txHash + log.createdAt}
                      className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-medium">{log.kind}</div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          {log.txHash && <TxLink hash={log.txHash} />}
                          {log.code != null && (
                            <span
                              className={
                                log.code === 4 ? 'text-emerald-700' : 'text-rose-700'
                              }
                            >
                              code={log.code}
                            </span>
                          )}
                          <span>{new Date(log.createdAt).toLocaleTimeString()}</span>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="shrink-0 text-xs"
                        onClick={async () => {
                          const r = await endpoints.travelRule({
                            chain: 'monad-testnet',
                            txHash: log.txHash ?? '0xdemo',
                          });
                          toast.success(
                            `PDF: ${(r.data as { fileName?: string })?.fileName ?? log.txHash}`,
                          );
                        }}
                      >
                        Download PDF
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
