import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function LoadingBlock({ className, rows = 3 }: { className?: string; rows?: number }) {
  return (
    <div className={cn('space-y-3', className)} aria-busy aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-12 animate-pulse rounded-xl bg-slate-100"
          style={{ opacity: 1 - i * 0.15 }}
        />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed bg-slate-50/60 px-6 py-10">
      <p className="text-sm font-medium text-slate-800">{title}</p>
      {body && <p className="max-w-md text-sm text-muted-foreground">{body}</p>}
      {action}
    </div>
  );
}
