'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAccount, useConnect, useDisconnect } from 'wagmi';
import { useQuery } from '@tanstack/react-query';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { endpoints } from '@/lib/api';
import { RolePicker } from '@/components/role-picker';

const links = [
  { href: '/', label: 'Home' },
  { href: '/issuer', label: 'Issuer' },
  { href: '/marketplace', label: 'Marketplace' },
  { href: '/portfolio', label: 'Portfolio' },
  { href: '/compliance', label: 'Compliance' },
];

export function Nav() {
  const pathname = usePathname();
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();

  const health = useQuery({
    queryKey: ['nav-healthz'],
    queryFn: () => endpoints.healthz(),
    refetchInterval: 15_000,
    retry: 1,
  });

  const bridge = health.data?.data?.chainBridge;
  const mode = health.data?.data?.cleanverseMode;

  return (
    <header className="sticky top-0 z-40 border-b bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4">
        <Link href="/" className="shrink-0 font-semibold tracking-tight text-brand">
          CleanACE
        </Link>
        <nav className="hidden flex-1 items-center gap-1 md:flex">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={cn(
                'rounded-xl px-3 py-1.5 text-sm text-muted-foreground transition hover:bg-accent hover:text-accent-foreground',
                pathname === l.href && 'bg-accent font-medium text-accent-foreground',
              )}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="relative ml-auto flex items-center gap-2">
          {mode && (
            <span
              className={cn(
                'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium sm:inline-flex',
                bridge
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-slate-50 text-slate-600',
              )}
              title={bridge ? 'On-chain freeze/mint enabled' : 'API up; chain bridge off'}
            >
              <span
                className={cn('h-1.5 w-1.5 rounded-full', bridge ? 'bg-emerald-500' : 'bg-slate-400')}
              />
              {mode}
              {bridge ? ' · chain' : ''}
              {health.data?.data?.indexer?.enabled ? ' · idx' : ''}
            </span>
          )}

          <RolePicker compact />

          {isConnected ? (
            <div className="flex items-center gap-2">
              <span className="hidden font-mono text-xs text-muted-foreground sm:inline">
                {address?.slice(0, 6)}…{address?.slice(-4)}
              </span>
              <Button variant="outline" size="sm" onClick={() => disconnect()}>
                Disconnect
              </Button>
            </div>
          ) : (
            <Button
              size="sm"
              disabled={isPending || !connectors[0]}
              onClick={() => connectors[0] && connect({ connector: connectors[0] })}
            >
              {isPending ? 'Connecting…' : 'Connect'}
            </Button>
          )}
        </div>
      </div>

      {/* Mobile nav */}
      <nav className="flex gap-1 overflow-x-auto border-t px-2 py-1.5 md:hidden">
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className={cn(
              'shrink-0 rounded-lg px-2.5 py-1 text-xs text-muted-foreground',
              pathname === l.href && 'bg-accent font-medium text-accent-foreground',
            )}
          >
            {l.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
