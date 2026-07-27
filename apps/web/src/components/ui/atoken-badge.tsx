'use client';

import { Badge } from './badge';
import { Shield } from 'lucide-react';

export function ATokenBadge({
  requestId,
  flowType,
  applyStatus,
  countries,
}: {
  requestId?: string;
  flowType?: string;
  applyStatus?: string;
  countries?: string[];
}) {
  const title = [
    requestId && `requestId: ${requestId}`,
    flowType && `flow: ${flowType}`,
    applyStatus && `status: ${applyStatus}`,
    countries?.length && `countries: ${countries.join(', ')}`,
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <Badge
      title={title}
      className="gap-1 border-teal-200 bg-teal-50 text-teal-800"
    >
      <Shield className="h-3 w-3" />
      A-Token
      {applyStatus && <span className="opacity-80">{applyStatus}</span>}
    </Badge>
  );
}
