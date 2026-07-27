'use client';

import { Badge } from './badge';
import { cn } from '@/lib/utils';
import { Check, Clock, Loader2, ShieldOff, X } from 'lucide-react';

export type APassBadgeProps = {
  tier?: number;
  subTier?: number;
  group?: string;
  subGroup?: string;
  status?: number;
  expirationTime?: number;
  state?: 'unverified' | 'verifying' | 'verified' | 'frozen' | 'expired';
};

function deriveState(p: APassBadgeProps): NonNullable<APassBadgeProps['state']> {
  if (p.state) return p.state;
  if (p.status === 2) return 'frozen';
  if (p.expirationTime && p.expirationTime < Math.floor(Date.now() / 1000)) return 'expired';
  if (p.tier !== undefined) return 'verified';
  return 'unverified';
}

const styles = {
  unverified: 'bg-slate-100 text-slate-700 border-slate-200',
  verifying: 'bg-amber-50 text-amber-800 border-amber-200 animate-pulse',
  verified: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  frozen: 'bg-rose-50 text-rose-800 border-rose-200',
  expired: 'bg-rose-50 text-rose-800 border-rose-200',
};

export function APassBadge(props: APassBadgeProps) {
  const state = deriveState(props);
  const Icon =
    state === 'verified'
      ? Check
      : state === 'verifying'
        ? Loader2
        : state === 'frozen'
          ? X
          : state === 'expired'
            ? Clock
            : ShieldOff;

  return (
    <Badge className={cn('gap-1', styles[state])}>
      <Icon className={cn('h-3 w-3', state === 'verifying' && 'animate-spin')} />
      A-Pass
      {state === 'verified' && props.tier !== undefined && (
        <span>
          t{props.tier}
          {props.subTier !== undefined ? `.${props.subTier}` : ''}
          {props.subGroup ? `/${props.subGroup}` : ''}
        </span>
      )}
      {state !== 'verified' && <span className="capitalize">{state}</span>}
    </Badge>
  );
}
