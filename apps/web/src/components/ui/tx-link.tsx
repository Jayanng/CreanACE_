import { ExternalLink } from 'lucide-react';
import { addressUrl, shortHash, txUrl } from '@/lib/explorer';
import { cn } from '@/lib/utils';

type Props = {
  hash?: string | null;
  address?: string | null;
  label?: string;
  className?: string;
};

export function TxLink({ hash, address, label, className }: Props) {
  const href = hash ? txUrl(hash) : address ? addressUrl(address) : null;
  const text = label ?? (hash ? shortHash(hash) : address ? shortHash(address, 8) : '—');

  if (!href) {
    return (
      <span className={cn('font-mono text-xs text-muted-foreground', className)} title={hash ?? address ?? undefined}>
        {text}
      </span>
    );
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn(
        'inline-flex items-center gap-1 font-mono text-xs text-teal-700 underline-offset-2 hover:underline',
        className,
      )}
      title={hash ?? address ?? undefined}
    >
      {text}
      <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
    </a>
  );
}
