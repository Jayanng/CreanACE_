'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { endpoints } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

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

const DEMO_ATOKEN = '0xATOKREALESTATE010000000000000000000001';

export default function CompliancePage() {
  const [persona, setPersona] = useState<(typeof PERSONAS)[number]>(PERSONAS[0]);
  const [result, setResult] = useState<{
    code: number;
    message: string;
  } | null>(null);
  const [feed, setFeed] = useState<
    { t: number; text: string; ok?: boolean }[]
  >([
    {
      t: Date.now(),
      text: 'Compliance Console ready — mode from /healthz',
      ok: true,
    },
  ]);

  const health = useQuery({
    queryKey: ['healthz'],
    queryFn: () => endpoints.healthz(),
    refetchInterval: 10_000,
  });

  const simulate = useMutation({
    mutationFn: async () => {
      const r = await endpoints.simulate({
        chain: 'base',
        atoken: DEMO_ATOKEN,
        address: persona.wallet,
      });
      return r.data as { code: number; message: string };
    },
    onSuccess: (data) => {
      setResult(data);
      setFeed((f) => [
        {
          t: Date.now(),
          text: `Simulate ${persona.label} → code=${data.code}: ${data.message}`,
          ok: data.code === 4,
        },
        ...f,
      ]);
    },
  });

  const freeze = useMutation({
    mutationFn: async (status: '1' | '2') => {
      const r = await endpoints.updateStatus({
        status,
        wallet: { chain: 'base', address: PERSONAS[3].wallet },
        blacklistReason: status === '2' ? 'demo freeze' : undefined,
      });
      return { status, data: r.data };
    },
    onSuccess: ({ status }) => {
      const text =
        status === '2'
          ? 'A-Pass FROZEN — holdings locked'
          : 'A-Pass RESTORED — holdings unlocked';
      toast.message(text);
      setFeed((f) => [{ t: Date.now(), text, ok: status === '1' }, ...f]);
    },
  });

  const mode = health.data?.data?.cleanverseMode ?? '…';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-slate-50 px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            System Health
          </span>
          <Badge>Cleanverse: {mode}</Badge>
          <Badge className="bg-white">Chain: Monad / Base demo</Badge>
          <Badge className="bg-white">WS: polling fallback</Badge>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <Card>
            <CardHeader>
              <CardTitle>Live Activity Feed</CardTitle>
            </CardHeader>
            <CardContent className="max-h-[420px] space-y-2 overflow-y-auto">
              {feed.map((row) => (
                <div
                  key={row.t + row.text}
                  className="flex gap-3 rounded-xl border px-3 py-2 text-sm"
                >
                  <span className={row.ok ? 'text-emerald-600' : 'text-rose-600'}>
                    {row.ok ? '✓' : '✗'}
                  </span>
                  <div className="flex-1">
                    <div>{row.text}</div>
                    <div className="text-xs text-muted-foreground">
                      {new Date(row.t).toLocaleTimeString()}
                    </div>
                  </div>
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
                Target A-Token: ATOK-RE-01 (min_tier=30, whitelist US/SG/DE)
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
                  onClick={() => freeze.mutate('2')}
                >
                  Freeze A-Pass
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  onClick={() => freeze.mutate('1')}
                >
                  Restore
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Travel Rule</CardTitle>
            </CardHeader>
            <CardContent>
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  const r = await endpoints.travelRule({
                    chain: 'base',
                    txHash: '0xdemo',
                  });
                  toast.success(
                    `Report: ${(r.data as { fileName?: string })?.fileName ?? 'ok'}`,
                  );
                }}
              >
                Download sample PDF
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
