import { useEffect, useMemo, useState } from 'react';
import { getDashboard, getRequest, getUsageAnalytics, listAccounts, listRequests } from '../api';
import { useResource, resolveSurfaceState } from '../hooks';
import type { AccountView, DashboardView, Page, RequestDetail, RequestItem, UsageAnalytics } from '../types';
import { eventSummary, exclusionSummary } from '../copy';
import { fmtCount, fmtPercent, fmtTime, fmtTokens } from '../format';
import { accountStatus, CapacityMeter, StatusBadge } from '../components/status';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog';
import type { LiveSnapshot, Navigate } from '../App';
import { LayoutGrid, List } from 'lucide-react';
import { cn } from '../lib/utils';

interface DashboardProps {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  startAuthorization: (accountId?: string) => Promise<unknown>;
  setAttention: (value: { count: number; loadedNote: boolean }) => void;
  setPoolSummary: (value: string | null) => void;
}

const VIEW_KEY = 'grok-pool.dashboard-view';
type AccountsViewMode = 'cards' | 'list';

function storedView(): AccountsViewMode {
  try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'cards'; } catch { return 'cards'; }
}

/* ---------------- KPI row ---------------- */

function Kpi({ metricKey, label, value, sub, quality, tone }: { metricKey: string; label: string; value: string; sub: string; quality?: string; tone?: 'warn' | 'ok' }) {
  return (
    <div data-metric={metricKey} className="rounded-xl border bg-card p-4 shadow-xs">
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</span>
        {quality ? <span className="font-mono text-[10px] text-muted-foreground">{quality}</span> : null}
      </div>
      <div className={cn('mt-1 font-mono text-2xl font-semibold tabular-nums', tone === 'warn' ? 'text-amber-800 dark:text-amber-400' : '')} data-quality={quality ?? 'derived'}>{value}</div>
      <div className="mt-0.5 truncate text-xs text-muted-foreground">{sub}</div>
    </div>
  );
}

/* ---------------- request state chip ---------------- */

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

/* ---------------- request detail dialog (light; full table lives in §8-5) ---------------- */

export function RequestDialog({ requestId, onClose }: { requestId: string | null; onClose: () => void }) {
  const [detail, setDetail] = useState<RequestDetail | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    if (!requestId) { setDetail(null); setFailure(null); return; }
    let cancelled = false;
    getRequest(requestId).then(outcome => { if (!cancelled) setDetail(outcome.data); })
      .catch(() => { if (!cancelled) setFailure('Request detail is unavailable right now.'); });
    return () => { cancelled = true; };
  }, [requestId]);
  return (
    <Dialog open={requestId !== null} onOpenChange={(open: boolean) => { if (!open) onClose(); }}>
      <DialogContent data-surface="request-dialog" className="max-w-lg font-sans">
        <DialogHeader>
          <DialogTitle className="font-mono text-sm">{requestId}</DialogTitle>
          <DialogDescription>
            {detail ? <>{detail.routeClass} · <RequestStateChip state={detail.state} /> · received {fmtTime(detail.receivedAt)}</> : failure ?? 'Loading…'}
          </DialogDescription>
        </DialogHeader>
        {detail ? (
          <div className="space-y-3 text-sm">
            <div>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Attempts</h3>
              {detail.attempts.length === 0 ? <p className="text-muted-foreground">No attempts recorded.</p> : (
                <ul className="space-y-1">
                  {detail.attempts.map(attempt => (
                    <li key={attempt.id} className="flex items-center gap-2 font-mono text-xs">
                      <span className="text-muted-foreground">#{attempt.ordinal}</span>
                      <RequestStateChip state={attempt.state} />
                      <span className="privacy-blur">{attempt.account ?? 'unassigned'}</span>
                      {attempt.failureClass ? <span className="text-red-500">{attempt.failureClass}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Timeline{detail.timelineCompleteness === 'retention-gap' ? ' · retention gap' : ''}</h3>
              {detail.timeline.length === 0 ? <p className="text-muted-foreground">No timeline events retained.</p> : (
                <ul className="max-h-48 space-y-0.5 overflow-y-auto font-mono text-xs">
                  {detail.timeline.map(event => (
                    <li key={event.id} className="flex gap-2">
                      <span className="text-muted-foreground">{fmtTime(event.occurredAt)}</span>
                      <span>{event.type}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- page ---------------- */

export function DashboardV3Page({ navigate, live, snapshotTick, startAuthorization, setAttention, setPoolSummary }: DashboardProps) {
  const windowStart = useMemo(() => new Date(Date.now() - 24 * 3_600_000).toISOString(), []);
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => { const timer = window.setInterval(() => setRefreshTick(value => value + 1), 5_000); return () => window.clearInterval(timer); }, []);

  const dashboard = useResource<DashboardView>('dash:dashboard', signal => getDashboard(signal), [snapshotTick, live.reconcileTick, refreshTick]);
  const accounts = useResource<Page<AccountView>>('dash:accounts', () => listAccounts({ limit: 50, sort: 'state' }), [snapshotTick, live.reconcileTick, live.accountsTick, refreshTick]);
  const usage = useResource<UsageAnalytics>(`dash:usage:${windowStart}`, () => getUsageAnalytics({ groupBy: 'model', observedFrom: windowStart }), [snapshotTick, live.reconcileTick]);
  const requests = useResource<Page<RequestItem>>('dash:requests', () => listRequests({ limit: 20 }), [snapshotTick, live.reconcileTick, refreshTick]);

  const [view, setView] = useState<AccountsViewMode>(storedView);
  const switchView = (mode: AccountsViewMode) => { setView(mode); try { localStorage.setItem(VIEW_KEY, mode); } catch { /* storage unavailable */ } };
  const [openRequest, setOpenRequest] = useState<string | null>(null);

  const items = accounts.data?.items ?? [];
  const statusCounts = useMemo(() => {
    const counts = { active: 0, paused: 0, limited: 0, exceeded: 0, reauth: 0, deactivated: 0 };
    for (const account of items) counts[accountStatus(account).key] += 1;
    return counts;
  }, [items]);
  const attention = statusCounts.reauth + statusCounts.limited + statusCounts.exceeded;
  useEffect(() => {
    setAttention({ count: attention, loadedNote: typeof accounts.data?.total === 'number' && accounts.data.total > items.length });
  }, [attention, accounts.data, items.length, setAttention]);

  const dashData = dashboard.data;
  useEffect(() => {
    if (!dashData || items.length === 0) return;
    const requestsPart = dashData.requests.lastHour !== null ? ` · ${fmtCount(dashData.requests.lastHour)} req/hr` : '';
    setPoolSummary(`${items.length} accounts · ${statusCounts.active} serving${attention > 0 ? ` · ${attention} need attention` : ''}${requestsPart}`);
  }, [dashData, items.length, statusCounts.active, attention, setPoolSummary]);

  const totals = usage.data?.series.reduce((acc, series) => {
    for (const [category, cell] of Object.entries(series.values)) {
      const bucket = acc[category] ?? { value: 0 };
      if (cell.value !== null) bucket.value += cell.value;
      acc[category] = bucket;
    }
    return acc;
  }, {} as Record<string, { value: number }>) ?? {};

  const pageState = resolveSurfaceState(accounts, { isEmpty: page => page.items.length === 0 });
  const requestItems = requests.data?.items ?? [];

  return (
    <div data-surface="dashboard" data-surface-state={pageState} data-data-source={accounts.simulated ? 'fixture' : 'live'} className="font-sans">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg font-semibold tracking-tight">Dashboard</h1>
          <span className="text-sm text-muted-foreground">{items.length} account{items.length === 1 ? '' : 's'} · {statusCounts.active} serving{attention > 0 ? ` · ${attention} need attention` : ''}</span>
        </div>
      </div>

      <div data-surface="dashboard-kpis" className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi metricKey="serving" label="Serving" value={items.length ? `${statusCounts.active}/${items.length}` : '—'}
          sub={`${attention} need attention · ${statusCounts.deactivated + statusCounts.paused} off`} quality="derived" tone={attention > 0 ? 'warn' : 'ok'} />
        <Kpi metricKey="requests" label="Req / hr" value={dashData?.requests.lastHour === null || !dashData ? 'unknown' : fmtCount(dashData.requests.lastHour)}
          sub={`err ${dashData?.requests.errorRate === null || !dashData ? 'unknown' : fmtPercent(dashData.requests.errorRate)}`} quality={dashData?.requests.quality ?? 'unknown'} />
        <Kpi metricKey="tokens" label="Tokens / 24h" value={usage.data && totals.total ? fmtTokens(totals.total.value) : 'unknown'}
          sub={usage.data ? `in ${fmtTokens(totals.input?.value ?? null)} · out ${fmtTokens(totals.output?.value ?? null)}` : '—'} quality={usage.data?.quality ?? 'unknown'} />
        <Kpi metricKey="sessions" label="Sessions" value={dashData?.sessions.active === null || !dashData ? 'unknown' : String(dashData.sessions.active)}
          sub="active conversations" quality={dashData?.sessions.quality ?? 'unknown'} />
      </div>

      {pageState === 'empty' ? (
        <div className="rounded-xl border bg-card p-8 text-center">
          <h2 className="text-base font-semibold">The pool is empty</h2>
          <p className="mt-1 text-sm text-muted-foreground">Add your first Grok account and it starts serving traffic within a minute.</p>
          <Button className="mt-4" onClick={() => void startAuthorization()}>Add account</Button>
        </div>
      ) : (
        <>
          <div data-surface="dashboard-accounts" data-view={view} className="mb-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Accounts</h2>
              <div className="flex items-center gap-1 rounded-md border p-0.5" role="group" aria-label="Accounts view">
                <button type="button" data-action="viewCards" aria-pressed={view === 'cards'} onClick={() => switchView('cards')}
                  className={cn('flex size-7 items-center justify-center rounded [&_svg]:size-4', view === 'cards' ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}><LayoutGrid /><span className="sr-only">Card view</span></button>
                <button type="button" data-action="viewList" aria-pressed={view === 'list'} onClick={() => switchView('list')}
                  className={cn('flex size-7 items-center justify-center rounded [&_svg]:size-4', view === 'list' ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}><List /><span className="sr-only">List view</span></button>
              </div>
            </div>
            {view === 'cards' ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map(account => {
                  const status = accountStatus(account);
                  const summary = exclusionSummary(account);
                  return (
                    <button key={account.id} type="button" data-account-id={account.id} onClick={() => navigate(`/accounts?selected=${encodeURIComponent(account.id)}`)}
                      className="flex flex-col gap-1.5 rounded-xl border bg-card p-3 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-sm motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                      <span className="flex items-center justify-between gap-2">
                        <span className="privacy-blur truncate text-sm font-medium">{account.label ?? account.id}</span>
                        <StatusBadge status={status.key} title={status.title} />
                      </span>
                      <CapacityMeter capacityClass={account.scheduling?.capacityClass ?? account.capacity?.capacityClass} resetAt={account.capacity?.resetAt} />
                      <span className="truncate text-xs text-muted-foreground">{summary ?? `load ${account.scheduling ? `${account.scheduling.active} / ${account.scheduling.limit ?? '—'}` : '—'}`}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border bg-card">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Account</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium">Capacity</th><th className="px-3 py-2 text-right font-medium">Load</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map(account => {
                      const status = accountStatus(account);
                      return (
                        <tr key={account.id} data-account-id={account.id} className="cursor-pointer border-b last:border-b-0 hover:bg-accent/50"
                          onClick={() => navigate(`/accounts?selected=${encodeURIComponent(account.id)}`)}>
                          <td className="px-3 py-2"><span className="privacy-blur font-medium">{account.label ?? account.id}</span><div className="privacy-blur font-mono text-xs text-muted-foreground">{account.id}</div></td>
                          <td className="px-3 py-2"><StatusBadge status={status.key} title={status.title} /></td>
                          <td className="px-3 py-2"><CapacityMeter capacityClass={account.scheduling?.capacityClass ?? account.capacity?.capacityClass} resetAt={account.capacity?.resetAt} /></td>
                          <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">{account.scheduling ? `${account.scheduling.active} / ${account.scheduling.limit ?? '—'}` : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
            <div data-surface="dashboard-requests" data-surface-state={resolveSurfaceState(requests, { isEmpty: page => page.items.length === 0 })} className="rounded-xl border bg-card shadow-xs">
              <div className="flex items-center justify-between px-3 py-2">
                <h2 className="text-sm font-semibold">Recent requests</h2>
                <a className="text-xs text-primary hover:underline" href="/activity/requests" onClick={event => { event.preventDefault(); navigate('/activity/requests'); }}>All requests →</a>
              </div>
              {requestItems.length === 0 ? (
                <p className="px-3 pb-3 text-sm text-muted-foreground">No requests in the retained window.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y text-left text-xs uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-1.5 font-medium">Time</th><th className="px-3 py-1.5 font-medium">Route class</th><th className="px-3 py-1.5 font-medium">State</th><th className="px-3 py-1.5 font-medium">Request</th>
                    </tr>
                  </thead>
                  <tbody>
                    {requestItems.map(item => (
                      <tr key={item.id} data-request-id={item.id} className="cursor-pointer border-b last:border-b-0 hover:bg-accent/50" onClick={() => setOpenRequest(item.id)}>
                        <td className="px-3 py-1.5 font-mono text-xs tabular-nums">{fmtTime(item.receivedAt)}</td>
                        <td className="px-3 py-1.5 font-mono text-xs">{item.routeClass}</td>
                        <td className="px-3 py-1.5"><RequestStateChip state={item.state} /></td>
                        <td className="max-w-0 truncate px-3 py-1.5 font-mono text-xs text-muted-foreground">{item.id}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div data-surface="dashboard-events" data-surface-state={live.state === 'disconnected' ? 'disconnected' : live.events.length ? 'ready' : 'empty'} className="rounded-xl border bg-card shadow-xs">
              <div className="flex items-center justify-between px-3 py-2">
                <h2 className="text-sm font-semibold">Event stream</h2>
                <span className="font-mono text-[10px] text-muted-foreground">{live.events.length ? `${live.events.length} recent` : 'ambient'}</span>
              </div>
              {live.events.length === 0 ? (
                <p className="px-3 pb-3 text-sm text-muted-foreground">Listening — new events appear here as the pool works.</p>
              ) : (
                <div className="max-h-80 overflow-y-auto px-3 pb-2" role="region" aria-label="Event stream" tabIndex={0}>
                  {live.events.map(event => {
                    const summary = eventSummary(event);
                    return (
                      <div key={`${event.cursor}-${event.sequence}`} data-event-type={event.type} className="flex items-baseline gap-2 py-0.5 text-xs">
                        <span className="shrink-0 font-mono tabular-nums text-muted-foreground">{fmtTime(event.occurredAt)}</span>
                        {summary.href ? (
                          <a className="truncate text-foreground hover:underline" href={summary.href} onClick={click => { click.preventDefault(); navigate(summary.href!); }}>{summary.text}</a>
                        ) : <span className="truncate">{summary.text}</span>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}
      <RequestDialog requestId={openRequest} onClose={() => setOpenRequest(null)} />
    </div>
  );
}
