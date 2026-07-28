import { fmtDateTime, fmtDuration, fmtId, fmtTime, fmtTokens } from '../format';
import type { RequestItem, RequestTokenCell } from '../types';
import { cn } from '../lib/utils';

/* Request Logs table (R2 batch 1, codex-lb parity): shared row layout for the Activity
 * requests table and the Dashboard "Request logs" section. Order is server-fixed newest-first
 * (codex-lb parity — no user-sortable columns). Missing values render "—", never zero;
 * an incomplete token rollup is marked "≈". */

const REQUEST_CHIPS: Record<string, string> = {
  completed: 'bg-emerald-500/15 border-emerald-500/20 text-emerald-800 dark:text-emerald-400',
  running: 'bg-sky-500/15 border-sky-500/20 text-sky-700 dark:text-sky-400',
  admitted: 'bg-sky-500/15 border-sky-500/20 text-sky-700 dark:text-sky-400',
  failed: 'bg-red-500/15 border-red-500/20 text-red-700 dark:text-red-400',
  cancelled: 'bg-zinc-500/15 border-zinc-500/20 text-zinc-700 dark:text-zinc-400',
};

export function RequestStateChip({ state }: { state: string }) {
  return (
    <span data-request-state={state}
      className={cn('inline-flex w-fit items-center rounded-full border px-2 py-0.5 font-mono text-xs', REQUEST_CHIPS[state] ?? 'bg-zinc-500/15 border-zinc-500/20 text-zinc-700 dark:text-zinc-400')}>
      {state || 'unknown'}
    </span>
  );
}

function TokensCell({ tokens }: { tokens: RequestItem['tokens'] }) {
  const total: RequestTokenCell = tokens.total;
  const detail = `in ${fmtTokens(tokens.input.value)} · out ${fmtTokens(tokens.output.value)} · reasoning ${fmtTokens(tokens.reasoning.value)}`;
  return (
    <div className="whitespace-nowrap text-right font-mono text-sm tabular-nums" title={detail}>
      <div>{total.value === null ? '—' : `${total.complete ? '' : '≈'}${fmtTokens(total.value)}`}</div>
      {tokens.cached.value !== null && tokens.cached.value > 0 ? (
        <div className="text-xs text-muted-foreground">{fmtTokens(tokens.cached.value)} cached</div>
      ) : null}
    </div>
  );
}

// codex-lb parity plan badge; tones cover its known tiers, anything else gets the neutral chip.
const PLAN_CHIPS: Record<string, string> = {
  free: 'bg-zinc-500/15 border-zinc-500/20 text-zinc-700 dark:text-zinc-400',
  plus: 'bg-sky-500/15 border-sky-500/20 text-sky-700 dark:text-sky-400',
  team: 'bg-violet-500/15 border-violet-500/20 text-violet-700 dark:text-violet-400',
  pro: 'bg-emerald-500/15 border-emerald-500/20 text-emerald-800 dark:text-emerald-400',
};

function PlanCell({ account }: { account: RequestItem['account'] }) {
  if (!account || !account.plan) return <span className="font-mono text-sm text-muted-foreground">—</span>;
  return (
    <span data-plan={account.plan} title={`quality: ${account.planQuality}`}
      className={cn('inline-flex w-fit items-center rounded-full border px-2 py-0.5 font-mono text-xs', PLAN_CHIPS[account.plan.toLowerCase()] ?? 'bg-zinc-500/15 border-zinc-500/20 text-zinc-700 dark:text-zinc-400')}>
      {account.plan}
    </span>
  );
}

function AccountCell({ item }: { item: RequestItem }) {
  if (!item.account) return <span className="text-sm text-muted-foreground">Unassigned</span>;
  return (
    <span className="flex min-w-0 items-baseline gap-1 text-sm" title={item.account.pseudonym}>
      <span className="privacy-blur truncate font-medium">{item.account.label ?? item.account.pseudonym}</span>
      {item.accountCount > 1 ? <span className="shrink-0 text-muted-foreground">+{item.accountCount - 1}</span> : null}
    </span>
  );
}

export function RequestLogsTable({ items, onOpen }: { items: RequestItem[]; onOpen: (id: string) => void }) {
  return (
    <div className="overflow-x-auto" role="region" aria-label="Request logs" tabIndex={0}>
      <table className="w-full min-w-[1040px] table-fixed text-sm">
        <colgroup>
          <col className="w-24" /><col className="w-44" /><col className="w-20" /><col className="w-36" /><col className="w-28" />
          <col className="w-28" /><col className="w-20" /><col className="w-28" /><col className="w-24" /><col />
        </colgroup>
        <thead>
          <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
            <th className="px-3 py-3 font-medium">Time</th>
            <th className="px-3 py-3 font-medium">Account</th>
            <th className="px-3 py-3 font-medium">Plan</th>
            <th className="px-3 py-3 font-medium">Model</th>
            <th className="px-3 py-3 font-medium">Route</th>
            <th className="px-3 py-3 font-medium">State</th>
            <th className="px-3 py-3 text-right font-medium">Tries</th>
            <th className="px-3 py-3 text-right font-medium">Tokens</th>
            <th className="px-3 py-3 text-right font-medium">Duration</th>
            <th className="px-3 py-3 font-medium">Request</th>
          </tr>
        </thead>
        <tbody>
          {items.map(item => (
            <tr key={item.id} data-request-id={item.id} className="cursor-pointer border-b last:border-b-0 hover:bg-accent/50"
              onClick={() => onOpen(item.id)}>
              <td className="whitespace-nowrap px-3 py-3 font-mono text-sm tabular-nums" title={fmtDateTime(item.receivedAt)}>
                <div>{fmtTime(item.receivedAt)}</div>
                <div className="text-xs text-muted-foreground">{item.receivedAt.slice(0, 10)}</div>
              </td>
              <td className="px-3 py-3"><AccountCell item={item} /></td>
              <td className="px-3 py-3"><PlanCell account={item.account} /></td>
              <td className="truncate px-3 py-3 font-mono text-sm" title={item.model ?? undefined}>
                {item.model ?? <span className="text-muted-foreground">—</span>}
                {item.modelCount > 1 ? <span className="text-muted-foreground"> +{item.modelCount - 1}</span> : null}
              </td>
              <td className="truncate px-3 py-3 font-mono text-sm text-muted-foreground">{item.routeClass}</td>
              <td className="px-3 py-3">
                <RequestStateChip state={item.state} />
                {item.failureClass ? <div className="mt-0.5 truncate font-mono text-xs text-red-600 dark:text-red-400" title={item.failureClass}>{item.failureClass}</div> : null}
              </td>
              <td className="px-3 py-3 text-right font-mono text-sm tabular-nums">{item.attemptCount > 0 ? item.attemptCount : '—'}</td>
              <td className="px-3 py-3"><TokensCell tokens={item.tokens} /></td>
              <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-sm tabular-nums">{fmtDuration(item.durationMs)}</td>
              <td className="truncate px-3 py-3 font-mono text-sm text-muted-foreground" title={item.id}>{fmtId(item.id, 16)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
