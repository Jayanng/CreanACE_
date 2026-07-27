'use client';

import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

export type InstitutionRole = 'issue_member' | 'gateway_member' | 'service_partner';

const ROLES: { id: InstitutionRole; label: string; hint: string }[] = [
  {
    id: 'issue_member',
    label: 'Issue Member',
    hint: 'A-Pass, A-Token launch, validator, ramp',
  },
  {
    id: 'gateway_member',
    label: 'Gateway Member',
    hint: 'A-Pass + common queries',
  },
  {
    id: 'service_partner',
    label: 'Service Partner',
    hint: 'Common queries only',
  },
];

const STORAGE_KEY = 'cleanace.institutionRole';

export function useInstitutionRole() {
  const [role, setRoleState] = useState<InstitutionRole | null>(null);

  useEffect(() => {
    try {
      const v = localStorage.getItem(STORAGE_KEY) as InstitutionRole | null;
      if (v && ROLES.some((r) => r.id === v)) setRoleState(v);
    } catch {
      /* ignore */
    }
  }, []);

  const setRole = (r: InstitutionRole) => {
    setRoleState(r);
    try {
      localStorage.setItem(STORAGE_KEY, r);
    } catch {
      /* ignore */
    }
  };

  return { role, setRole, roles: ROLES };
}

/** Compact chip + optional open panel for judge onboarding step C */
export function RolePicker({ compact = false }: { compact?: boolean }) {
  const { role, setRole, roles } = useInstitutionRole();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!role) setOpen(true);
  }, [role]);

  if (compact && role && !open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hidden rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-900 lg:inline-flex"
        title="Institution role (demo)"
      >
        {roles.find((r) => r.id === role)?.label ?? role}
      </button>
    );
  }

  if (!open && role) return null;

  return (
    <div
      className={cn(
        'rounded-2xl border bg-white p-4 shadow-sm',
        compact && 'absolute right-4 top-16 z-50 w-80',
      )}
    >
      <div className="mb-2 flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold">Institution role</p>
          <p className="text-xs text-muted-foreground">
            Demo only — gates which Cleanverse modules you would call (not on-chain tier).
          </p>
        </div>
        {role && (
          <button
            type="button"
            className="text-xs text-muted-foreground underline"
            onClick={() => setOpen(false)}
          >
            Close
          </button>
        )}
      </div>
      <div className="space-y-2">
        {roles.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => {
              setRole(r.id);
              setOpen(false);
            }}
            className={cn(
              'w-full rounded-xl border px-3 py-2 text-left text-sm transition hover:border-teal-300 hover:bg-teal-50/50',
              role === r.id && 'border-teal-400 bg-teal-50',
            )}
          >
            <div className="font-medium">{r.label}</div>
            <div className="text-xs text-muted-foreground">{r.hint}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
