import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { APassBadge } from '@/components/ui/apass-badge';
import { ATokenBadge } from '@/components/ui/atoken-badge';

const steps = [
  { title: 'Verify', body: 'Issue or verify an A-Pass (CVI) on the target chain.' },
  { title: 'Issue', body: 'Launch an A-Token with tier / group / country rules.' },
  { title: 'Trade', body: 'Every transfer is pre-checked via verify_apass.' },
  { title: 'Audit', body: 'Export Travel Rule reports and live compliance feed.' },
];

const features = [
  'Compliance by default',
  'Programmable A-Token rules',
  'Institutional deposit whitelist',
  'Travel Rule export',
  'Instant freeze',
  'Auditor-ready reports',
];

export default function LandingPage() {
  return (
    <div className="space-y-16">
      <section className="grid items-center gap-10 lg:grid-cols-2">
        <div className="space-y-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-brand">
            Cleanverse × Monad
          </p>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            Real-world assets, born compliant.
          </h1>
          <p className="text-lg text-muted-foreground">
            CleanACE issues <strong>CVA</strong> (Cleanverse Verified Assets — the Cooperate
            API <strong>A-Token</strong>), gated by <strong>CVI / A-Pass</strong>. Compliance
            runs on every state change — off-chain and on Monad.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/issuer">Start Issuing</Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/marketplace">Explore Marketplace</Link>
            </Button>
          </div>
        </div>
        <div className="relative flex min-h-[220px] items-center justify-center gap-4 rounded-2xl border bg-gradient-to-br from-teal-50 to-white p-8 shadow-sm">
          <APassBadge tier={50} subTier={1} subGroup="AB" status={1} />
          <ATokenBadge applyStatus="ISSUED" flowType="LAUNCH" countries={['US', 'SG']} />
        </div>
      </section>

      <p className="text-center text-sm text-muted-foreground">
        Built on Monad Testnet · Powered by Cleanverse A-Pass · A-Token
      </p>

      <section>
        <h2 className="mb-6 text-2xl font-semibold">How it works</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <Card key={s.title}>
              <CardHeader>
                <CardTitle className="text-base">
                  <span className="mr-2 text-brand">{i + 1}.</span>
                  {s.title}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">{s.body}</CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-6 text-2xl font-semibold">Depth of integration</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <Card key={f}>
              <CardContent className="p-4 text-sm font-medium">{f}</CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="rounded-2xl bg-brand px-8 py-10 text-center text-white">
        <h2 className="text-2xl font-semibold">Ready to issue your first A-Token?</h2>
        <p className="mt-2 text-white/80">Connect a wallet and open the Issuer Hub.</p>
        <Button asChild variant="secondary" className="mt-6" size="lg">
          <Link href="/issuer">Go to Issuer Hub</Link>
        </Button>
      </section>
    </div>
  );
}
