'use client';

import { useQuery } from '@tanstack/react-query';
import { endpoints } from '@/lib/api';
import { cn } from '@/lib/utils';

export function EligibilityPill({
  chain,
  atoken,
  address,
}: {
  chain: string;
  atoken: string;
  address?: string;
}) {
  const q = useQuery({
    queryKey: ['simulate', chain, atoken, address],
    queryFn: () =>
      endpoints.simulate({ chain, atoken, address: address! }) as Promise<{
        code: string;
        data: { code: 1 | 2 | 3 | 4; message: string; magickLink?: string };
      }>,
    enabled: Boolean(address && atoken),
    refetchInterval: 5000,
  });

  const code = q.data?.data?.code;
  const message = q.data?.data?.message;
  const magickLink = q.data?.data?.magickLink;

  const label =
    code === 4
      ? 'Transfer allowed'
      : code === 3
        ? 'A-Pass frozen or expired'
        : code === 2
          ? 'No A-Pass on this chain'
          : code === 1
            ? 'A-Token not found'
            : q.isLoading
              ? 'Checking…'
              : 'Connect wallet';

  return (
    <div className="space-y-1">
      <span
        className={cn(
          'inline-flex rounded-full px-3 py-1 text-xs font-medium',
          code === 4 && 'bg-emerald-100 text-emerald-800',
          code !== undefined && code !== 4 && 'bg-rose-100 text-rose-800',
          code === undefined && 'bg-slate-100 text-slate-600',
        )}
      >
        {label}
      </span>
      {message && code !== 4 && (
        <p className="text-xs text-muted-foreground">{message}</p>
      )}
      {magickLink && code === 2 && (
        <a
          href={magickLink}
          target="_blank"
          rel="noreferrer"
          className="block text-xs text-brand underline"
        >
          Register A-Pass
        </a>
      )}
    </div>
  );
}
