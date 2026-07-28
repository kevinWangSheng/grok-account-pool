import { useEffect, useMemo, useState } from 'react';
import { getDashboard, getRequest, listAccounts, listRequests } from '../api';
import { useResource, resolveSurfaceState } from '../hooks';
import type {
  AccountView, DashboardQuotaAccount, DashboardTimeframe, DashboardView, Page,
  QuotaWindowView, RequestDetail, RequestItem,
} from '../types';
import { exclusionSummary } from '../copy';
import { fmtCount, fmtDateTime, fmtDuration, fmtPercent, fmtTime, fmtTokens } from '../format';
import { accountStatus, accountStatusEdge, CapacityMeter, StatusBadge } from '../components/status';
import { RequestLogsTable, RequestStateChip } from '../components/request-logs';
import { CreditsDonut, DASH_CHART_COLORS, KpiCard, UsageBar, type DonutSlice } from '../components/dashboard-cards';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog';
import type { LiveSnapshot, Navigate } from '../App';
import { ChevronRight, LayoutGrid, List, RefreshCw } from 'lucide-react';
import { cn } from '../lib/utils';

interface DashboardProps {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  startAuthorization: (accountId?: string) => Promise<unknown>;
  setAttention: (value: { count: number; loadedNote: boolean }) => void;
  setPoolSummary: (value: string | null) => void;
  /** Optional: feeds the StatusBar "obs" display without new API calls there. */
  setLastObserved?: (value: string | null) => void;
}

const VIEW_KEY = 'grok-pool.dashboard-view';
const TIMEFRAME_KEY = 'grok-pool.dashboard-timeframe';
const SORT_KEY = 'grok-pool.dashboard-accounts-sort';
type AccountsViewMode = 'cards' | 'list';
type SortKey = 'label' | 'state';
interface SortSpec { key: SortKey; dir: 'asc' | 'desc' }
const TIMEFRAMES: DashboardTimeframe[] = ['1d', '7d', '30d'];

function storedView(): AccountsViewMode {
  try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'cards'; } catch { return 'cards'; }
}

function storedTimeframe(): DashboardTimeframe {
  try {
    const raw = localStorage.getItem(TIMEFRAME_KEY);
    return TIMEFRAMES.includes(raw as DashboardTimeframe) ? raw as DashboardTimeframe : '7d';
  } catch { return '7d'; }
}

function storedSort(): SortSpec | null {
  try {
    const raw = localStorage.getItem(SORT_KEY);
    if (!raw) return null;
    const [key, dir] = raw.split(':');
    if ((key === 'label' || key === 'state') && (dir === 'asc' || dir === 'desc')) return { key, dir };
    return null;
  } catch { return null; }
}

/** "resets in 7d" countdown text for observed quota windows. Display-only. */
function resetCountdown(resetAt: string | null | undefined): string | null {
  if (!resetAt) return null;
  const remaining = Date.parse(resetAt) - Date.now();
  if (!Number.isFinite(remaining)) return null;
  if (remaining <= 0) return 'reset due';
  const minutes = Math.round(remaining / 60_000);
  if (minutes < 60) return `resets in ${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `resets in ${hours}h`;
  return `resets in ${Math.round(hours / 24)}d`;
}

const capitalize = (value: string): string => (value.length === 0 ? value : value[0].toUpperCase() + value.slice(1));

/* ---------------- request state chip (moved to components/request-logs; re-exported for existing imports) ---------------- */

export { RequestStateChip } from '../components/request-logs';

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
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg border bg-muted/30 p-2.5 font-mono text-xs">
              <span className="text-muted-foreground">Account</span>
              <span className="privacy-blur truncate" title={detail.account?.pseudonym}>{detail.account ? detail.account.label ?? detail.account.pseudonym : 'Unassigned'}</span>
              <span className="text-muted-foreground">Model</span>
              <span className="truncate">{detail.model ?? '—'}{detail.modelCount > 1 ? ` +${detail.modelCount - 1}` : ''}</span>
              <span className="text-muted-foreground">Duration</span>
              <span className="tabular-nums">{fmtDuration(detail.durationMs)}</span>
              <span className="text-muted-foreground">Tokens</span>
              <span className="tabular-nums">
                {detail.tokens.total.value === null ? '—' : `${detail.tokens.total.complete ? '' : '≈'}${fmtTokens(detail.tokens.total.value)}`}
                {detail.tokens.cached.value !== null && detail.tokens.cached.value > 0 ? ` · ${fmtTokens(detail.tokens.cached.value)} cached` : ''}
              </span>
            </div>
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

/* ---------------- credits donuts + pace (R2 §2) ---------------- */

const paceNum = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const paceObj = (value: unknown): Record<string, unknown> | null => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null);

function windowForKind(account: DashboardQuotaAccount, periodKind: string | null): QuotaWindowView | null {
  if (account.currentWindow && account.currentWindow.periodKind === periodKind) return account.currentWindow;
  return account.windows.find(window => window.periodKind === periodKind) ?? null;
}

function CreditsSection({ dash }: { dash: DashboardView }) {
  const groups = dash.quota.aggregate.groups.filter(group => group.accountsIncluded > 0);
  const quotaReason = dash.unavailable.find(entry => entry.field === 'quota')?.reason
    ?? dash.quota.accounts.find(account => account.reason !== null)?.reason
    ?? 'No quota observations are available for this pool yet.';
  const prerequisites = dash.projections.prerequisites;
  const pace = paceObj(dash.projections.pace);
  const absolute = paceObj(pace?.absolute);
  const depletion = dash.projections.depletion;

  return (
    <div data-surface="dashboard-credits" className="mb-4 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr))]">
      {groups.length === 0 ? (
        <div data-metric="credits-unavailable" className="rounded-xl border bg-card p-5 shadow-xs lg:col-span-2">
          <h2 className="text-sm font-semibold">Credits</h2>
          <p className="mt-2 text-sm text-muted-foreground">{quotaReason}</p>
        </div>
      ) : groups.map(group => {
        const rows = dash.quota.accounts.map((account, accountIndex) => ({ account, accountIndex, window: windowForKind(account, group.periodKind) }));
        const observed = rows.filter(row => row.window?.used?.value !== null && row.window?.used?.value !== undefined);
        const missing = rows.filter(row => row.window?.used?.value === null || row.window?.used?.value === undefined);
        const slices: DonutSlice[] = observed.map(row => ({
          accountIndex: row.accountIndex,
          name: row.account.label ?? row.account.account,
          value: row.window!.used!.value!,
        }));
        const title = group.periodKind ? capitalize(group.periodKind) : 'Observed window';
        // The ring reads as "used vs capacity": per-account used slices plus a muted
        // remainder slice, so the center "remaining/capacity" matches the visual.
        const ringSlices: DonutSlice[] = group.remaining !== null && group.limit !== null && group.remaining > 0
          ? [...slices, { accountIndex: -1, name: 'Remaining', value: group.remaining, track: true }]
          : slices;
        return (
          <div key={group.periodKind ?? 'window'} data-metric="credits-donut" data-period-kind={group.periodKind ?? 'unknown'}
            className="rounded-xl border bg-card p-5 shadow-xs">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold">{title} credits</h2>
              {group.unit ? <span className="font-mono text-[11px] text-muted-foreground">{group.unit}</span> : null}
            </div>
            {slices.length > 0 ? (
              <CreditsDonut slices={ringSlices}
                centerTop={fmtCount(group.remaining)}
                centerBottom={`of ${fmtCount(group.limit)} remaining`}
                label={`${title} credits by account: ${fmtCount(group.remaining)} of ${fmtCount(group.limit)} remaining`} />
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">{quotaReason}</p>
            )}
            <ul className="mt-1 space-y-1.5">
              {observed.map(row => (
                <li key={row.account.account} className="flex items-center gap-2 text-sm">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: DASH_CHART_COLORS[row.accountIndex % DASH_CHART_COLORS.length] }} />
                  <span className="privacy-blur min-w-0 flex-1 truncate">{row.account.label ?? row.account.account}</span>
                  <span className="font-mono text-xs tabular-nums">{fmtCount(row.window!.used!.value)}</span>
                  <span className="text-xs text-muted-foreground">used</span>
                </li>
              ))}
            </ul>
            {missing.length > 0 ? (
              <ul className="mt-2 space-y-1 border-t pt-2">
                {missing.map(row => (
                  <li key={row.account.account} className="flex items-baseline gap-2 text-sm text-muted-foreground">
                    <span className="privacy-blur shrink-0">{row.account.label ?? row.account.account}</span>
                    <span className="min-w-0 truncate" title={row.account.reason ?? undefined}>{row.account.reason ?? 'No observed window for this period.'}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="mt-3 border-t pt-2.5 text-xs text-muted-foreground">
              Total {fmtCount(group.limit)} · {group.usedPercent === null ? '—' : fmtPercent(group.usedPercent, 0)} used
            </p>
            {/* Screen-reader table mirror of the donut */}
            <table className="sr-only">
              <caption>{title} credit usage per account</caption>
              <thead><tr><th scope="col">Account</th><th scope="col">Used</th></tr></thead>
              <tbody>
                {observed.map(row => (
                  <tr key={row.account.account}><td>{row.account.label ?? row.account.account}</td><td>{fmtCount(row.window!.used!.value)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}

      {prerequisites.satisfied ? (
        <div data-metric="pace" className="flex flex-col rounded-xl border bg-card p-5 shadow-xs">
          <h2 className="text-sm font-semibold">Pace &amp; depletion</h2>
          <dl className="mb-3 mt-2 divide-y divide-border/70 text-sm">
            {paceNum(pace?.scheduledUsedPercent) !== null ? (
              <div className="flex justify-between gap-2 py-1.5"><dt className="text-muted-foreground">Scheduled used</dt><dd className="font-mono text-xs tabular-nums">{fmtPercent(paceNum(pace?.scheduledUsedPercent))}</dd></div>
            ) : null}
            {paceNum(pace?.paceDeltaPercent) !== null ? (
              <div className="flex justify-between gap-2 py-1.5"><dt className="text-muted-foreground">Pace delta</dt><dd className="font-mono text-xs tabular-nums">{fmtPercent(paceNum(pace?.paceDeltaPercent))}</dd></div>
            ) : null}
            {paceNum(pace?.throttleToSchedulePercent) !== null ? (
              <div className="flex justify-between gap-2 py-1.5"><dt className="text-muted-foreground">Throttle to schedule</dt><dd className="font-mono text-xs tabular-nums">{fmtPercent(paceNum(pace?.throttleToSchedulePercent))}</dd></div>
            ) : null}
            {absolute ? (
              <div className="flex justify-between gap-2 py-1.5">
                <dt className="text-muted-foreground">Credits</dt>
                <dd className="text-right font-mono text-xs tabular-nums">
                  {fmtCount(paceNum(absolute.used))}/{fmtCount(paceNum(absolute.total))} · {fmtCount(paceNum(absolute.remaining))} remaining{typeof absolute.unit === 'string' ? ` ${absolute.unit}` : ''}
                </dd>
              </div>
            ) : null}
          </dl>
          {depletion ? (
            <p className="mt-auto border-t pt-2.5 text-sm">
              <span className="privacy-blur font-medium">{depletion.label ?? depletion.account}</span>
              {' — '}
              {depletion.projectedExhaustionAt !== null && depletion.exhaustsBeforeReset !== false
                ? <>projected exhaustion {fmtDateTime(depletion.projectedExhaustionAt)}</>
                : 'No exhaustion before reset'}
              {depletion.burnRatePercentPerHour !== null ? <span className="text-muted-foreground"> · {fmtPercent(depletion.burnRatePercentPerHour, 2)}/hr</span> : null}
            </p>
          ) : (
            <p className="mt-auto border-t pt-2.5 text-sm text-muted-foreground">No exhaustion before reset</p>
          )}
        </div>
      ) : (
        <div data-metric="pace" data-quality={dash.projections.quality.quality} className="rounded-xl border bg-card p-5 shadow-xs">
          <h2 className="text-sm font-semibold">Pace &amp; depletion</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {prerequisites.missing[0]?.reason ?? 'needs ≥2 observations'}
          </p>
        </div>
      )}
    </div>
  );
}

/* ---------------- page ---------------- */

export function DashboardV3Page({ navigate, live, snapshotTick, startAuthorization, setAttention, setPoolSummary, setLastObserved }: DashboardProps) {
  // 5s poll: accounts + requests (cooldown self-heal — must stay).
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => { const timer = window.setInterval(() => setRefreshTick(value => value + 1), 5_000); return () => window.clearInterval(timer); }, []);
  // 30s poll + manual refresh: dashboard snapshot (atomic swap via useResource).
  const [dashTick, setDashTick] = useState(0);
  useEffect(() => { const timer = window.setInterval(() => setDashTick(value => value + 1), 30_000); return () => window.clearInterval(timer); }, []);

  const [timeframe, setTimeframe] = useState<DashboardTimeframe>(storedTimeframe);
  const pickTimeframe = (next: DashboardTimeframe) => {
    setTimeframe(next);
    try { localStorage.setItem(TIMEFRAME_KEY, next); } catch { /* storage unavailable */ }
  };

  const dashboard = useResource<DashboardView>(`dash:dashboard:${timeframe}`,
    signal => getDashboard({ timeframe, signal }), [snapshotTick, live.reconcileTick, dashTick, timeframe]);
  const accounts = useResource<Page<AccountView>>('dash:accounts', () => listAccounts({ limit: 50, sort: 'state' }), [snapshotTick, live.reconcileTick, live.accountsTick, refreshTick]);
  // Newest-first (codex-lb parity): the backend default sort is ascending receivedAt, which
  // rendered the OLDEST retained requests here — the R2 walkthrough's "wrong order" defect.
  // This is an overview, not a log viewer: 8 newest rows, full cursor pagination
  // lives on the Activity page ("All requests →").
  const requests = useResource<Page<RequestItem>>('dash:requests', () => listRequests({ limit: 8, sort: '-receivedAt' }), [snapshotTick, live.reconcileTick, refreshTick]);

  const [view, setView] = useState<AccountsViewMode>(storedView);
  const switchView = (mode: AccountsViewMode) => { setView(mode); try { localStorage.setItem(VIEW_KEY, mode); } catch { /* storage unavailable */ } };
  const [sort, setSort] = useState<SortSpec | null>(storedSort);
  const toggleSort = (key: SortKey) => {
    setSort(current => {
      const next: SortSpec = current?.key === key
        ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: 'asc' };
      try { localStorage.setItem(SORT_KEY, `${next.key}:${next.dir}`); } catch { /* storage unavailable */ }
      return next;
    });
  };
  const [openRequest, setOpenRequest] = useState<string | null>(null);

  const items = accounts.data?.items ?? [];
  const statusCounts = useMemo(() => {
    const counts = { active: 0, paused: 0, limited: 0, exceeded: 0, reauth: 0, deactivated: 0 };
    for (const account of items) counts[accountStatus(account).key] += 1;
    return counts;
  }, [items]);
  const attention = statusCounts.reauth + statusCounts.limited + statusCounts.exceeded;
  const unavailableCount = items.length - statusCounts.active;
  useEffect(() => {
    setAttention({ count: attention, loadedNote: typeof accounts.data?.total === 'number' && accounts.data.total > items.length });
  }, [attention, accounts.data, items.length, setAttention]);

  const dashData = dashboard.data;
  useEffect(() => {
    if (!dashData || items.length === 0) return;
    const requestsPart = dashData.requests.lastHour !== null ? ` · ${fmtCount(dashData.requests.lastHour)} req/hr` : '';
    setPoolSummary(`${items.length} accounts · ${statusCounts.active} serving${attention > 0 ? ` · ${attention} need attention` : ''}${requestsPart}`);
  }, [dashData, items.length, statusCounts.active, attention, setPoolSummary]);
  useEffect(() => { setLastObserved?.(dashData?.observedAt ?? null); }, [dashData, setLastObserved]);

  const sortedItems = useMemo(() => {
    if (!sort) return items;
    const keyOf = (account: AccountView) => (sort.key === 'label' ? (account.label ?? account.id) : accountStatus(account).key);
    return [...items].sort((left, right) => {
      const compared = keyOf(left).localeCompare(keyOf(right));
      return sort.dir === 'asc' ? compared : -compared;
    });
  }, [items, sort]);

  const quotaByAccount = useMemo(() => {
    const map = new Map<string, DashboardQuotaAccount>();
    for (const row of dashData?.quota.accounts ?? []) map.set(row.account, row);
    return map;
  }, [dashData]);

  const pageState = resolveSurfaceState(accounts, { isEmpty: page => page.items.length === 0 });
  const requestItems = requests.data?.items ?? [];

  /* ---- KPI derivations (display-only; no arithmetic beyond percent-change/format) ---- */
  const dq = dashData;
  const requestsValue = !dq ? '—' : dq.requests.total === null ? 'Unknown' : fmtCount(dq.requests.total);
  const requestsSub = !dq ? '—' : dq.requests.lastHour === null ? 'last hour unknown' : `${fmtCount(dq.requests.lastHour)} last hour`;

  const cachedPct = dq && dq.tokens.cached !== null && dq.tokens.total !== null && dq.tokens.total > 0
    ? (dq.tokens.cached / dq.tokens.total) * 100 : null;
  const tokensValue = !dq ? '—' : dq.tokens.total === null ? 'Unknown' : fmtTokens(dq.tokens.total);
  const tokensSub = !dq ? '—'
    : cachedPct !== null ? `Cached: ${fmtTokens(dq.tokens.cached)} (${fmtPercent(cachedPct)})`
      : `in ${fmtTokens(dq.tokens.input)} · out ${fmtTokens(dq.tokens.output)}`;
  const tokensDetail = dq
    ? `in ${fmtTokens(dq.tokens.input)} · out ${fmtTokens(dq.tokens.output)} · reasoning ${fmtTokens(dq.tokens.reasoning)} · cached ${fmtTokens(dq.tokens.cached)} · total ${fmtTokens(dq.tokens.total)}`
    : undefined;

  const creditGroup = dq?.quota.aggregate.groups.find(group => group.accountsIncluded > 0) ?? null;
  const creditsObserved = creditGroup !== null && creditGroup.used !== null && creditGroup.limit !== null;
  const creditsReason = dq
    ? dq.unavailable.find(entry => entry.field === 'quota')?.reason
      ?? dq.quota.accounts.find(account => account.reason !== null)?.reason
      ?? 'No quota observations yet'
    : '—';
  const creditsValue = !dq ? '—' : creditsObserved ? `${fmtCount(creditGroup!.used)}/${fmtCount(creditGroup!.limit)}` : '--';
  const creditsSub = !dq ? '—'
    : creditsObserved ? `${creditGroup!.periodKind ?? 'observed window'}${creditGroup!.unit ? ` · ${creditGroup!.unit}` : ''}`
      : creditsReason;

  const depletion = dq?.projections.depletion ?? null;
  const projectionsReady = dq?.projections.prerequisites.satisfied === true;
  let burnValue = '—';
  let burnSub = '—';
  if (dq) {
    if (projectionsReady && depletion) {
      if (depletion.projectedExhaustionAt !== null && depletion.exhaustsBeforeReset !== false) {
        burnValue = fmtDateTime(depletion.projectedExhaustionAt);
        burnSub = depletion.burnRatePercentPerHour === null ? 'burn rate unknown' : `${fmtPercent(depletion.burnRatePercentPerHour, 2)}/hr`;
      } else {
        burnValue = 'No exhaustion before reset';
        burnSub = depletion.burnRatePercentPerHour === null ? 'burn rate unknown' : `${fmtPercent(depletion.burnRatePercentPerHour, 2)}/hr`;
      }
    } else if (projectionsReady) {
      burnValue = '--';
      burnSub = 'No exhaustion projected';
    } else {
      burnValue = '--';
      burnSub = dq.projections.prerequisites.missing[0]?.reason ?? 'needs ≥2 observations';
    }
  }

  // M08 errorRate is a 0-1 ratio; fmtPercent expects percent units (display-only conversion).
  const errorValue = !dq ? '—' : dq.requests.errorRate === null ? 'Unknown' : fmtPercent(dq.requests.errorRate * 100);
  const errorSub = !dq ? '—' : dq.requests.topError ? `Top: ${dq.requests.topError.class}` : '—';

  return (
    <div data-surface="dashboard" data-surface-state={pageState} data-data-source={accounts.simulated ? 'fixture' : 'live'} className="font-sans">
      <div data-surface="dashboard-header" className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <div className="flex items-center gap-0.5 rounded-full bg-muted p-1" role="group" aria-label="Timeframe">
          {TIMEFRAMES.map(key => (
            <button key={key} type="button" data-action={`timeframe-${key}`} aria-pressed={timeframe === key}
              onClick={() => pickTimeframe(key)}
              className={cn('rounded-full px-2.5 py-1 font-mono text-xs leading-none outline-none transition-colors focus-visible:ring-ring/50 focus-visible:ring-[3px]',
                timeframe === key ? 'bg-background font-semibold text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}>
              {key}
            </button>
          ))}
        </div>
        <span data-metric="last-observed" className="text-xs text-muted-foreground">
          Observed {dashData?.observedAt ? fmtTime(dashData.observedAt) : '—'}
        </span>
        <Button type="button" variant="outline" size="sm" data-action="dashboard-refresh" className="ml-auto"
          onClick={() => setDashTick(value => value + 1)}>
          <RefreshCw />Refresh
        </Button>
      </div>

      {/* KPI strip (R2 §1): one instrument panel with hairline dividers, not five
          separate boxes; wraps instead of overflowing at 390px */}
      <div data-surface="dashboard-kpis" className="mb-4 grid gap-px overflow-hidden rounded-xl border bg-border shadow-xs sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <KpiCard metricKey="requests" label="Requests" value={requestsValue} sub={requestsSub}
          quality={dq?.requests.quality.quality ?? 'unknown'} points={dq?.trends.requests}
          sparkColor="var(--chart-1)" comparison={dq?.comparison.requests} canCompare={dq?.comparison.canCompare} />
        <KpiCard metricKey="tokens" label="Tokens" value={tokensValue} sub={tokensSub} detailTitle={tokensDetail}
          quality={dq?.tokens.quality.quality ?? 'unknown'} points={dq?.trends.tokens}
          sparkColor="var(--chart-2)" comparison={dq?.comparison.tokens} canCompare={dq?.comparison.canCompare} />
        <KpiCard metricKey="credits" label="Credits" value={creditsValue} sub={creditsSub}
          quality={dq?.quota.quality.quality ?? 'unknown'} />
        <KpiCard metricKey="burn" label="Burn projection" value={burnValue} sub={burnSub}
          quality={dq?.projections.quality.quality ?? 'unknown'} />
        <KpiCard metricKey="error-rate" label="Error rate" value={errorValue} sub={errorSub}
          quality={dq?.requests.quality.quality ?? 'unknown'} points={dq?.trends.errorRate}
          sparkColor="var(--chart-5)" comparison={dq?.comparison.errors} canCompare={dq?.comparison.canCompare} badUp />
      </div>

      {pageState === 'empty' ? (
        <div className="rounded-xl border bg-card p-8 text-center">
          <h2 className="text-base font-semibold">The pool is empty</h2>
          <p className="mt-1 text-sm text-muted-foreground">Add your first Grok account and it starts serving traffic within a minute.</p>
          <Button className="mt-4" onClick={() => void startAuthorization()}>Add account</Button>
        </div>
      ) : (
        <>
          {/* Credits donuts + pace render independently of accounts/requests (partial sections). */}
          {dashData ? <CreditsSection dash={dashData} /> : (
            <div data-surface="dashboard-credits" data-surface-state="loading" className="mb-4 rounded-xl border bg-card p-5 shadow-xs">
              <h2 className="text-sm font-semibold">Credits</h2>
              <p className="mt-2 text-sm text-muted-foreground">Loading quota snapshot…</p>
            </div>
          )}

          <div data-surface="dashboard-accounts" data-view={view} className="mb-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-3">
                <h2 className="text-sm font-semibold">Accounts</h2>
                <span data-metric="account-counts" className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span>{items.length} registered</span>
                  <span aria-hidden="true" className="text-border">·</span>
                  <span className="flex items-center gap-1"><span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />{statusCounts.active} active</span>
                  <span aria-hidden="true" className="text-border">·</span>
                  <span className={unavailableCount > 0 ? 'flex items-center gap-1 text-amber-700 dark:text-amber-400' : 'flex items-center gap-1'}>
                    {unavailableCount > 0 ? <span aria-hidden="true" className="size-1.5 rounded-full bg-amber-500" /> : null}{unavailableCount} unavailable
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-0.5 rounded-full bg-muted p-1" role="group" aria-label="Accounts view">
                <button type="button" data-action="viewCards" aria-pressed={view === 'cards'} onClick={() => switchView('cards')}
                  className={cn('flex size-7 items-center justify-center rounded-full transition-colors [&_svg]:size-4', view === 'cards' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}><LayoutGrid /><span className="sr-only">Card view</span></button>
                <button type="button" data-action="viewList" aria-pressed={view === 'list'} onClick={() => switchView('list')}
                  className={cn('flex size-7 items-center justify-center rounded-full transition-colors [&_svg]:size-4', view === 'list' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}><List /><span className="sr-only">List view</span></button>
              </div>
            </div>
            {view === 'cards' ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {items.map(account => {
                  const status = accountStatus(account);
                  const summary = exclusionSummary(account);
                  const quotaRow = quotaByAccount.get(account.id);
                  const win = quotaRow?.currentWindow ?? null;
                  const usedPercent = win?.usedPercent?.value ?? null;
                  const creditsCell = win && win.used?.value !== null && win.used?.value !== undefined && win.limit?.value !== null && win.limit?.value !== undefined
                    ? `${fmtCount(win.used.value)}/${fmtCount(win.limit.value)}` : null;
                  return (
                    <button key={account.id} type="button" data-account-id={account.id} onClick={() => navigate(`/accounts?selected=${encodeURIComponent(account.id)}`)}
                      className={cn('group flex flex-col gap-2 rounded-xl border border-l-2 bg-card p-4 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0', accountStatusEdge(status.key))}>
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="privacy-blur truncate text-sm font-semibold">{account.label ?? account.id}</span>
                          <Badge variant="secondary" data-plan={account.plan ?? 'none'} title={`plan quality: ${account.planQuality}`}
                            className="shrink-0 font-mono text-[10px]">{account.plan ?? '—'}</Badge>
                        </span>
                        <StatusBadge status={status.key} title={status.title} />
                      </span>
                      {usedPercent !== null ? (
                        <UsageBar usedPercent={usedPercent} suffix={resetCountdown(win?.resetAt)} />
                      ) : (
                        <CapacityMeter capacityClass={account.scheduling?.capacityClass ?? account.capacity?.capacityClass} resetAt={account.capacity?.resetAt} />
                      )}
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-muted-foreground">
                          {creditsCell ? `credits ${creditsCell}` : summary ?? `load ${account.scheduling ? `${account.scheduling.active} / ${account.scheduling.limit ?? '—'}` : '—'}`}
                        </span>
                        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/40 transition-colors group-hover:text-primary" />
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border bg-card">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-2 font-medium" aria-sort={sort?.key === 'label' ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                        <button type="button" data-action="sort-label" className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-foreground" onClick={() => toggleSort('label')}>
                          Account{sort?.key === 'label' ? <span aria-hidden="true">{sort.dir === 'asc' ? '↑' : '↓'}</span> : null}
                        </button>
                      </th>
                      <th className="px-3 py-2 font-medium">Plan</th>
                      <th className="px-3 py-2 font-medium" aria-sort={sort?.key === 'state' ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                        <button type="button" data-action="sort-state" className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-foreground" onClick={() => toggleSort('state')}>
                          Status{sort?.key === 'state' ? <span aria-hidden="true">{sort.dir === 'asc' ? '↑' : '↓'}</span> : null}
                        </button>
                      </th>
                      <th className="px-3 py-2 font-medium">Usage</th>
                      <th className="px-3 py-2 font-medium">Capacity</th>
                      <th className="px-3 py-2 text-right font-medium">Load</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedItems.map(account => {
                      const status = accountStatus(account);
                      const quotaRow = quotaByAccount.get(account.id);
                      const win = quotaRow?.currentWindow ?? null;
                      const usedPercent = win?.usedPercent?.value ?? null;
                      const creditsCell = win && win.used?.value !== null && win.used?.value !== undefined && win.limit?.value !== null && win.limit?.value !== undefined
                        ? `${fmtCount(win.used.value)}/${fmtCount(win.limit.value)}` : null;
                      return (
                        <tr key={account.id} data-account-id={account.id} className="cursor-pointer border-b last:border-b-0 hover:bg-accent/50"
                          onClick={() => navigate(`/accounts?selected=${encodeURIComponent(account.id)}`)}>
                          <td className="px-3 py-2"><span className="privacy-blur font-medium">{account.label ?? account.id}</span><div className="privacy-blur font-mono text-xs text-muted-foreground">{account.id}</div></td>
                          <td className="px-3 py-2">
                            <Badge variant="secondary" data-plan={account.plan ?? 'none'} title={`plan quality: ${account.planQuality}`}
                              className="font-mono text-[10px]">{account.plan ?? '—'}</Badge>
                          </td>
                          <td className="px-3 py-2"><StatusBadge status={status.key} title={status.title} /></td>
                          <td className="px-3 py-2">
                            {usedPercent !== null ? (
                              <div className="flex flex-col gap-0.5">
                                <UsageBar usedPercent={usedPercent} suffix={resetCountdown(win?.resetAt)} />
                                {creditsCell ? <span className="font-mono text-xs tabular-nums text-muted-foreground">{creditsCell}</span> : null}
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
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

          {/* R2 batch 1: the internal event-catalog stream was operator-noise here; codex-lb's
              corresponding section is the Request Logs table, so that is what renders now. */}
          <div data-surface="dashboard-requests" data-surface-state={resolveSurfaceState(requests, { isEmpty: page => page.items.length === 0 })} className="overflow-hidden rounded-xl border bg-card shadow-xs">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="text-sm font-semibold">Request logs</h2>
              <span className="flex items-center gap-3">
                {requestItems.length > 0 ? (
                  <span className="text-xs text-muted-foreground">
                    latest {requestItems.length}{typeof requests.data?.total === 'number' && requests.data.total > requestItems.length ? ` of ${fmtCount(requests.data.total)}` : ''}
                  </span>
                ) : null}
                <a className="flex items-center gap-1 text-xs font-medium text-primary no-underline hover:underline" href="/activity/requests" onClick={event => { event.preventDefault(); navigate('/activity/requests'); }}>
                  All requests<ChevronRight aria-hidden="true" className="size-3.5" />
                </a>
              </span>
            </div>
            {requestItems.length === 0 ? (
              <p className="px-4 py-6 text-sm text-muted-foreground">No requests in the retained window.</p>
            ) : (
              <RequestLogsTable items={requestItems} onOpen={setOpenRequest} />
            )}
          </div>
        </>
      )}
      <RequestDialog requestId={openRequest} onClose={() => setOpenRequest(null)} />
    </div>
  );
}
