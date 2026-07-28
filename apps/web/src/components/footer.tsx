'use client';

import Link from 'next/link';
import { useAccount } from 'wagmi';
import { MONAD_EXPLORER } from '@/lib/explorer';
import { isAdminAddress } from '@/lib/admin';

export function Footer() {
  const { address } = useAccount();
  const admin = isAdminAddress(address);

  return (
    <footer className="mt-16 border-t bg-slate-50/80">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-medium text-slate-800">CleanACE</p>
          <p className="mt-0.5">Real-world assets, born compliant · Monad Testnet · Cleanverse v5.6</p>
        </div>
        <div className="flex flex-wrap gap-4">
          {admin && (
            <Link href="/compliance" className="hover:text-brand">
              Compliance
            </Link>
          )}
          <Link href="/issuer" className="hover:text-brand">
            Issuer
          </Link>
          <Link href="/marketplace" className="hover:text-brand">
            Marketplace
          </Link>
          <a href={MONAD_EXPLORER} target="_blank" rel="noreferrer" className="hover:text-brand">
            MonadVision ↗
          </a>
          <a
            href="https://docs.cleanverse.com"
            target="_blank"
            rel="noreferrer"
            className="hover:text-brand"
          >
            Cleanverse docs ↗
          </a>
        </div>
      </div>
    </footer>
  );
}
