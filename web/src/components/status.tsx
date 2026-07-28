import { useEffect, useState } from 'react';
import type { AccountView } from '../types';
import { cn } from '../lib/utils';
import { fmtDateTime } from '../format';

/* REDESIGN_V3 §4 — the single resolved account status, 6-color codex-lb badge
   recipe (tinted bg + tinted border + colored text + leading dot). Derivation
   reuses the same precedence as copy.ts accountGroup so the nav badge, list and
   detail never disagree. */

export type AccountStatusKey = 'active' | 'paused' | 'limited' | 'exceeded' | 'reauth' | 'deactivated';

const STATUS_STYLES: Record<AccountStatusKey, { chip: string; dot: string; edge: string }> = {
  active: { chip: 'bg-emerald-500/15 border-emerald-500/20 text-emerald-800 dark:text-emerald-400', dot: 'bg-emerald-500', edge: 'border-l-emerald-500' },
  paused: { chip: 'bg-amber-500/15 border-amber-500/20 text-amber-800 dark:text-amber-400', dot: 'bg-amber-500', edge: 'border-l-amber-500' },
  limited: { chip: 'bg-orange-500/15 border-orange-500/20 text-orange-800 dark:text-orange-400', dot: 'bg-orange-500', edge: 'border-l-orange-500' },
  exceeded: { chip: 'bg-red-500/15 border-red-500/20 text-red-700 dark:text-red-400', dot: 'bg-red-500', edge: 'border-l-red-500' },
  reauth: { chip: 'bg-sky-500/15 border-sky-500/20 text-sky-700 dark:text-sky-400', dot: 'bg-sky-500', edge: 'border-l-sky-500' },
  deactivated: { chip: 'bg-zinc-500/15 border-zinc-500/20 text-zinc-700 dark:text-zinc-400', dot: 'bg-zinc-500', edge: 'border-l-zinc-400' },
};

export function accountStatusEdge(status: AccountStatusKey): string {
  return STATUS_STYLES[status].edge;
}

const STATUS_LABELS: Record<AccountStatusKey, string> = {
  active: 'active', paused: 'paused', limited: 'limited', exceeded: 'exceeded', reauth: 'reauth', deactivated: 'deactivated',
};

export function accountStatus(account: AccountView): { key: AccountStatusKey; label: string; title: string } {
  const title = `state: ${account.state} · auth: ${account.authorization} · health: ${account.health}`;
  const capacityClass = account.scheduling?.capacityClass ?? account.capacity?.capacityClass ?? 'unknown';
  let key: AccountStatusKey;
  if (account.state === 'disabled' || account.state === 'removed') key = 'deactivated';
  else if (account.state === 'draining') key = 'paused';
  else if (['reauthorization-required', 'invalid', 'revoked'].includes(account.authorization)) key = 'reauth';
  else if (capacityClass === 'quota-exhausted') key = 'exceeded';
  else if (account.health === 'cooldown' || capacityClass === 'rate-limit-or-exhaustion') key = 'limited';
  else if (account.scheduling && !account.scheduling.eligible) key = 'limited';
  else key = 'active';
  return { key, label: STATUS_LABELS[key], title };
}

/* M11-T06 — the same 6-class badge derived from the typed operator row
   (administrativeState/authorizationState/healthState/capacityClass). Pure
   presentation mapping of owner states; no scheduling logic is re-derived. */
export function operatorAccountStatus(row: import('../types').OperatorAccountRow): { key: AccountStatusKey; label: string; title: string } {
  const title = `state: ${row.administrativeState} · auth: ${row.authorizationState} · health: ${row.healthState} · scheduler: ${row.schedulerState}`;
  let key: AccountStatusKey;
  if (row.administrativeState === 'disabled' || row.administrativeState === 'removed') key = 'deactivated';
  else if (row.administrativeState === 'draining') key = 'paused';
  else if (['reauthorization-required', 'invalid', 'revoked'].includes(row.authorizationState)) key = 'reauth';
  else if (row.capacityClass === 'quota-exhausted') key = 'exceeded';
  else if (row.healthState === 'cooldown' || row.schedulerState === 'cooldown' || row.schedulerState === 'circuit-open' || row.schedulerState === 'half-open' || row.capacityClass === 'rate-limit-or-exhaustion') key = 'limited';
  else if (row.attentionReason !== null) key = 'limited';
  else key = 'active';
  return { key, label: STATUS_LABELS[key], title };
}

export function StatusBadge({ status, label, title, className }: { status: AccountStatusKey; label?: string; title?: string; className?: string }) {
  const style = STATUS_STYLES[status];
  return (
    <span data-status={status} title={title}
      className={cn('inline-flex w-fit shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', style.chip, className)}>
      <span aria-hidden="true" className={cn('size-1.5 rounded-full', style.dot)} />
      {label ?? STATUS_LABELS[status]}
    </span>
  );
}

/* REDESIGN_V3 §5 — capacity has no percentage: render the capacity CLASS as a
   colored level bar plus an explicit reset countdown. `unknown` shows as an
   explicit empty/dashed state, never a fabricated fill. */

const CAPACITY_LEVELS: Record<string, { level: 0 | 1 | 2 | 3; bar: string; track: string; label: string }> = {
  available: { level: 3, bar: 'bg-emerald-500', track: 'bg-emerald-500/15', label: 'available' },
  'concurrency-limited': { level: 2, bar: 'bg-amber-500', track: 'bg-amber-500/15', label: 'concurrency-limited' },
  'upstream-overload': { level: 2, bar: 'bg-orange-500', track: 'bg-orange-500/15', label: 'upstream-overload' },
  'plan-restricted': { level: 1, bar: 'bg-orange-500', track: 'bg-orange-500/15', label: 'plan-restricted' },
  'rate-limit-or-exhaustion': { level: 1, bar: 'bg-orange-500', track: 'bg-orange-500/15', label: 'rate-limited' },
  'authorization-invalid': { level: 1, bar: 'bg-sky-500', track: 'bg-sky-500/15', label: 'auth-invalid' },
  'quota-exhausted': { level: 0, bar: 'bg-red-500', track: 'bg-red-500/15', label: 'exhausted' },
};

function useCountdown(target: string | null | undefined): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!target) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [target]);
  if (!target) return null;
  const remaining = Date.parse(target) - now;
  if (!Number.isFinite(remaining)) return null;
  if (remaining <= 0) return 'imminent';
  const minutes = Math.round(remaining / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

export function CapacityMeter({ capacityClass, resetAt, className }: { capacityClass: string | null | undefined; resetAt?: string | null; className?: string }) {
  const spec = capacityClass ? CAPACITY_LEVELS[capacityClass] : undefined;
  const countdown = useCountdown(spec && spec.level < 3 ? resetAt : null);
  if (!spec) {
    return (
      <span data-capacity="unknown" className={cn('inline-flex items-center gap-2 text-xs text-muted-foreground', className)}>
        <span aria-hidden="true" className="flex h-1.5 w-16 items-center rounded-full border border-dashed border-border" />
        unknown
      </span>
    );
  }
  return (
    <span data-capacity={capacityClass} className={cn('inline-flex items-center gap-2 text-xs', className)} title={`capacity: ${capacityClass}${resetAt ? ` · resets ${fmtDateTime(resetAt)}` : ''}`}>
      <span aria-hidden="true" className={cn('flex h-1.5 w-16 overflow-hidden rounded-full', spec.track)}>
        <span className={cn('h-full rounded-full', spec.bar)} style={{ width: `${(spec.level / 3) * 100}%` }} />
      </span>
      <span className="text-muted-foreground">{spec.label}{countdown ? <span className="font-mono tabular-nums"> · reset {countdown}</span> : null}</span>
    </span>
  );
}
