'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAccount, useConnect, useDisconnect, useSwitchChain } from 'wagmi';
import { useQuery } from '@tanstack/react-query';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { endpoints } from '@/lib/api';
import { isAdminAddress } from '@/lib/admin';
import { MONAD_TESTNET_ID, monadTestnet } from '@/lib/wagmi';

const links = [
  { href: '/', label: 'Home' },
  { href: '/issuer', label: 'Issuer' },
  { href: '/marketplace', label: 'Marketplace' },
  { href: '/portfolio', label: 'Portfolio' },
  { href: '/compliance', label: 'Compliance', adminOnly: true },
] as const;

export function Nav() {
  const pathname = usePathname();
  const { address, isConnected, chainId } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching } = useSwitchChain();
  const admin = isAdminAddress(address);
  const visibleLinks = links.filter((l) => !('adminOnly' in l && l.adminOnly) || admin);
  // Wrong network is the usual reason MetaMask shows "Ethereum" for a trade.
  const wrongNetwork = isConnected && chainId != null && chainId !== MONAD_TESTNET_ID;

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
          {visibleLinks.map((l) => (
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

          {isConnected ? (
            <div className="flex items-center gap-2">
              {wrongNetwork ? (
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={switching}
                  onClick={() => switchChain({ chainId: MONAD_TESTNET_ID })}
                  title={`Wallet is on chain ${chainId}; CleanACE needs Monad Testnet (${MONAD_TESTNET_ID})`}
                >
                  {switching ? 'Switching…' : 'Switch to Monad'}
                </Button>
              ) : (
                <span className="hidden rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800 sm:inline">
                  Monad · {MONAD_TESTNET_ID}
                </span>
              )}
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
              onClick={() =>
                connectors[0] &&
                connect({ connector: connectors[0], chainId: MONAD_TESTNET_ID })
              }
            >
              {isPending ? 'Connecting…' : 'Connect'}
            </Button>
          )}
        </div>
      </div>

      {wrongNetwork && (
        <div className="border-t border-amber-300 bg-amber-50 px-4 py-2 text-center text-xs text-amber-950">
          Your wallet is on the wrong network (chainId {chainId}
          {chainId === 1 ? ' · Ethereum mainnet' : ''}). CleanACE only uses{' '}
          <strong>{monadTestnet.name}</strong> (chainId {MONAD_TESTNET_ID}).{' '}
          <button
            type="button"
            className="font-semibold underline"
            disabled={switching}
            onClick={() => switchChain({ chainId: MONAD_TESTNET_ID })}
          >
            Switch now
          </button>
          {' · '}
          If MetaMask has never seen Monad, add network: RPC{' '}
          <code className="rounded bg-white/70 px-1">https://testnet-rpc.monad.xyz</code>, chainId{' '}
          <code className="rounded bg-white/70 px-1">{MONAD_TESTNET_ID}</code>, symbol MON.
        </div>
      )}

      {/* Mobile nav */}
      <nav className="flex gap-1 overflow-x-auto border-t px-2 py-1.5 md:hidden">
        {visibleLinks.map((l) => (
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
