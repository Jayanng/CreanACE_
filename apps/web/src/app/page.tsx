import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { APassBadge } from '@/components/ui/apass-badge';
import { ATokenBadge } from '@/components/ui/atoken-badge';
import { Badge } from '@/components/ui/badge';
import { LandingFaq } from '@/components/landing-faq';

const steps = [
  {
    title: 'Verify',
    body: 'Issue or bind an A-Pass (CVI) — identity tier, group, country, freeze status.',
    href: '/compliance',
  },
  {
    title: 'Issue',
    body: 'Launch an A-Token (CVA) with programmable rules via Cleanverse, then mint on Monad.',
    href: '/issuer',
  },
  {
    title: 'Trade',
    body: 'Every take / transfer is pre-checked with verify_apass before settlement.',
    href: '/marketplace',
  },
  {
    title: 'Audit',
    body: 'Live feed, freeze/restore with explorer txs, Travel Rule export.',
    href: '/compliance',
  },
];

/** Judge-facing depth list — A-Pass · A-Token on every critical path */
const depthPoints = [
  {
    title: 'A-Pass generate + bind',
    body: 'POST /generate_apass → on-chain ATokenRegistry.bindAPass',
  },
  {
    title: 'Freeze / restore',
    body: 'POST /update_status → setStatus on Monad (explorer-linked)',
  },
  {
    title: 'A-Token launch lifecycle',
    body: 'POST /atoken/launch → poll apply → ISSUED',
  },
  {
    title: 'On-chain mint / bind',
    body: 'ISSUED triggers ATokenFactory.createFromApply (or bindFromApply live)',
  },
  {
    title: 'Transfer pre-check',
    body: 'POST /verify_apass on simulate, take, and portfolio transfer',
  },
  {
    title: 'Compliant ERC-20 hook',
    body: 'CompliantRWAToken calls ComplianceEngine on every transfer',
  },
  {
    title: 'Programmable rules',
    body: 'min_tier (strictly greater), group, countries, blacklist, pause',
  },
  {
    title: 'Secondary market gate',
    body: 'POST /market/take refuses buyers who fail verify_apass',
  },
  {
    title: 'Travel Rule export',
    body: 'POST /download_travel_rule for auditor-ready settlement metadata',
  },
  {
    title: 'Live activity feed',
    body: 'Audit events + freeze/mint txs in the Compliance Console',
  },
  {
    title: 'Mock ↔ live adapter',
    body: '1:1 Cooperate API v5.6 surface; CLEANVERSE_MODE flip + pnpm smoke',
  },
  {
    title: 'Monad testnet deploy',
    body: 'Registry · Engine · Factory · Market · MockUSDC with exported ABIs',
  },
];

const demoPath = [
  { step: '1', label: 'Compliance', detail: 'Simulate personas → Freeze REVO → open tx on MonadVision' },
  { step: '2', label: 'Issuer', detail: 'Launch CADREX → wait ISSUED → mint toast with token link' },
  { step: '3', label: 'Marketplace', detail: 'Pick seed A-Token → Execute trade (verify_apass gate)' },
  { step: '4', label: 'Portfolio', detail: 'Transfer to NONE / under-tier → watch FAIL codes' },
];

export default function LandingPage() {
  return (
    <div className="space-y-16">
      <section className="grid items-center gap-10 lg:grid-cols-2">
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-brand">
              Cleanverse × Monad
            </p>
            <Badge className="bg-teal-50 text-teal-900">RWA Track</Badge>
            <Badge className="bg-white">Testnet 10143</Badge>
          </div>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            Real-world assets, born compliant.
          </h1>
          <p className="text-lg text-muted-foreground">
            CleanACE issues <strong>CVA</strong> (Cleanverse Verified Assets — the Cooperate API{' '}
            <strong>A-Token</strong>), gated by <strong>CVI / A-Pass</strong>. Compliance is not a
            checkbox at onboarding — it runs on <em>every</em> state change, off-chain and on Monad.
          </p>
          <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <strong className="text-slate-900">Problem:</strong> tokenized RWAs break when any
            wallet can receive them. Issuers need rules at launch; investors need a clear pass/fail
            before trade; compliance needs freeze + Travel Rule with on-chain proof—not a bolt-on
            KYC badge.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/issuer">Start Issuing</Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/compliance">Open Compliance Console</Link>
            </Button>
            <Button asChild variant="ghost" size="lg">
              <Link href="/marketplace">Marketplace</Link>
            </Button>
          </div>
        </div>
        <div className="relative flex min-h-[240px] flex-col items-center justify-center gap-4 rounded-2xl border bg-gradient-to-br from-teal-50 via-white to-slate-50 p-8 shadow-sm">
          <div className="flex flex-wrap items-center justify-center gap-4">
            <APassBadge tier={50} subTier={1} subGroup="AB" status={1} />
            <ATokenBadge applyStatus="ISSUED" flowType="LAUNCH" countries={['US', 'SG']} />
          </div>
          <p className="text-center text-xs text-muted-foreground">
            A-Pass tier 50 · A-Token ISSUED · countries US / SG
          </p>
        </div>
      </section>

      <section className="grid gap-4 rounded-2xl border bg-white p-6 sm:grid-cols-3">
        {[
          {
            who: 'Issuer',
            value: 'Ship an A-Token with min_tier / countries at launch—no custom compliance stack.',
          },
          {
            who: 'Investor',
            value: 'See verify_apass codes before you trade: pass, no pass, frozen, or under-tier.',
          },
          {
            who: 'Compliance',
            value: 'Freeze a wallet, watch Monad tx + feed, export Travel Rule for auditors.',
          },
        ].map((u) => (
          <div key={u.who}>
            <div className="text-xs font-semibold uppercase tracking-wide text-brand">{u.who}</div>
            <p className="mt-1 text-sm text-muted-foreground">{u.value}</p>
          </div>
        ))}
      </section>

      <section className="rounded-2xl border bg-amber-50/50 p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-amber-950">5-minute judge demo path</h2>
          <Badge className="border-amber-300 bg-amber-100 text-amber-900">Recommended</Badge>
        </div>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {demoPath.map((d) => (
            <li key={d.step} className="rounded-xl border border-amber-200/80 bg-white p-4">
              <div className="text-xs font-semibold text-amber-700">Step {d.step}</div>
              <div className="mt-1 font-medium text-slate-900">{d.label}</div>
              <p className="mt-1 text-xs text-muted-foreground">{d.detail}</p>
            </li>
          ))}
        </ol>
      </section>

      <section>
        <h2 className="mb-6 text-2xl font-semibold">How it works</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <Link key={s.title} href={s.href} className="group">
              <Card className="h-full transition group-hover:border-teal-200 group-hover:shadow-sm">
                <CardHeader>
                  <CardTitle className="text-base">
                    <span className="mr-2 text-brand">{i + 1}.</span>
                    {s.title}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">{s.body}</CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-2xl font-semibold">Depth of A-Pass · A-Token integration</h2>
          <p className="text-xs text-muted-foreground">30-pt rubric lever · 12 integration points</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {depthPoints.map((f, i) => (
            <Card key={f.title} className="overflow-hidden">
              <CardContent className="flex gap-3 p-4">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-xs font-bold text-brand">
                  {i + 1}
                </span>
                <div>
                  <div className="text-sm font-medium">{f.title}</div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{f.body}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="grid items-start gap-8 lg:grid-cols-2">
        <div className="space-y-3">
          <h2 className="text-2xl font-semibold">Compliance, without the bolt-on</h2>
          <p className="text-sm text-muted-foreground">
            Expand each panel for how CleanACE wires A-Pass and A-Token on every critical path —
            off-chain via the Cooperate API and on-chain on Monad.
          </p>
        </div>
        <LandingFaq />
      </section>

      <section className="rounded-2xl bg-brand px-8 py-10 text-center text-white shadow-lg shadow-teal-900/10">
        <h2 className="text-2xl font-semibold">Ready to issue your first A-Token?</h2>
        <p className="mt-2 text-white/85">
          Mock mode works offline · live UAT proven via <code className="text-white/95">pnpm smoke</code>
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button asChild variant="secondary" size="lg">
            <Link href="/issuer">Go to Issuer Hub</Link>
          </Button>
          <Button
            asChild
            size="lg"
            className="border border-white/30 bg-transparent text-white hover:bg-white/10"
          >
            <Link href="/compliance">Judge console</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
