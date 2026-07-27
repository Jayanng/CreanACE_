'use client';

import { useAccount } from 'wagmi';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

export default function PortfolioPage() {
  const { isConnected } = useAccount();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Portfolio</h1>
        <p className="text-muted-foreground">Your A-Token holdings and transfer actions.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        {['Total Value', 'Unrealized P&L', 'A-Tokens Held', 'Pending Settlements'].map((l) => (
          <Card key={l}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-muted-foreground">{l}</CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">—</CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Holdings</CardTitle>
        </CardHeader>
        <CardContent>
          {!isConnected ? (
            <p className="text-sm text-muted-foreground">Connect a wallet to view holdings.</p>
          ) : (
            <div className="flex flex-col items-start gap-3 py-8 text-center">
              <p className="text-sm text-muted-foreground">
                You don&apos;t hold any A-Tokens yet.
              </p>
              <Button asChild>
                <Link href="/marketplace">Browse Marketplace</Link>
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
