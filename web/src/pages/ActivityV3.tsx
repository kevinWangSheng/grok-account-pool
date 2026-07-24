import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  downloadAttachment, getMigration, getSession, listMigrations, listRequests, listSessions,
  runDomainMutation, stateForError,
} from '../api';
import { useResource, resolveSurfaceState } from '../hooks';
import type { MigrationDetail, MigrationItem, Page, RequestItem, SessionDetail, SessionItem } from '../types';
import { lifecycleBadge, migrationBadge, type BadgeTone } from '../copy';
import { fmtDateTime, fmtId, fmtTime } from '../format';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { RequestDialog, RequestStateChip } from './DashboardV3';
import type { LiveSnapshot, Navigate } from '../App';
import { cn } from '../lib/utils';

export interface ActivityV3Props {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  scope: 'requests' | 'sessions';
  requestId?: string;
  sessionId?: string;
  migrationId?: string;
  sessionsSubview?: 'sessions' | 'migrations';
}

/* ---------------- shared chip styling (V3 codexlb recipe) ---------------- */

const TONE_CHIP: Record<BadgeTone, string> = {
  ok: 'bg-emerald-500/15 border-emerald-500/20 text-emerald-700 dark:text-emerald-400',
  warn: 'bg-amber-500/15 border-amber-500/20 text-amber-800 dark:text-amber-400',
  bad: 'bg-red-500/15 border-red-500/20 text-red-700 dark:text-red-400',
  mute: 'bg-zinc-500/15 border-zinc-500/20 text-zinc-700 dark:text-zinc-400',
  accent: 'bg-sky-500/15 border-sky-500/20 text-sky-700 dark:text-sky-400',
};

function LifecycleChip({ state }: { state: string }) {
  const badge = lifecycleBadge(state);
  return (
    <span data-session-state={state} title={badge.title}
      className={cn('inline-flex w-fit items-center rounded-full border px-2 py-0.5 font-mono text-xs', TONE_CHIP[badge.tone])}>
      {badge.label}
    </span>
  );
}

function MigrationChip({ state }: { state: string }) {
  const badge = migrationBadge(state);
  return (
    <span data-migration-state={state} title={badge.title}
      className={cn('inline-flex w-fit items-center rounded-full border px-2 py-0.5 font-mono text-xs', TONE_CHIP[badge.tone])}>
      {badge.label}
    </span>
  );
}

const pillGroupClass = 'flex items-center gap-1 rounded-md border p-0.5';
const pillButtonClass = (active: boolean) => cn('rounded px-2.5 py-1 text-sm font-medium transition-colors', active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground');
const selectClass = 'h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px]';

/* ================================================================== *
 * Requests — wide table (REDESIGN_V3 §5: content-free, no Model/Key/ *
 * IP/UA columns; Attempts/Account render '—' — the list DTO carries *
 * only id/turnId/routeClass/state/receivedAt).                       *
 * ================================================================== */

const STATE_OPTIONS = ['', 'admitted', 'running', 'completed', 'cancelled', 'failed'];
const ROUTE_OPTIONS = ['', 'model', 'model-auxiliary', 'management'];
const WINDOW_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All time' },
  { value: '1h', label: 'Last hour' },
  { value: '24h', label: 'Last 24h' },
  { value: '7d', label: 'Last 7 days' },
];
const ROWS_OPTIONS = [10, 20, 50];

function windowToObservedFrom(windowKey: string): string | null {
  const hours = windowKey === '1h' ? 1 : windowKey === '24h' ? 24 : windowKey === '7d' ? 24 * 7 : null;
  return hours === null ? null : new Date(Date.now() - hours * 3_600_000).toISOString();
}

function RequestsView({ navigate, live, snapshotTick, requestId }: { navigate: Navigate; live: LiveSnapshot; snapshotTick: number; requestId?: string }) {
  const [state, setState] = useState('');
  const [routeClass, setRouteClass] = useState('');
  const [windowKey, setWindowKey] = useState('');
  const [rows, setRows] = useState(20);
  // Account deep link from the account detail's Related resources (M10-T06
  // account-filtered collection); clearing returns to the unfiltered route.
  const accountFilter = useMemo(() => new URLSearchParams(location.search).get('account'), []);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [extraPages, setExtraPages] = useState<RequestItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const observedFrom = useMemo(() => windowToObservedFrom(windowKey), [windowKey]);
  const query = useMemo(() => ({
    limit: rows, sort: '-receivedAt',
    ...(state ? { state } : {}), ...(routeClass ? { routeClass } : {}),
    ...(observedFrom ? { observedFrom } : {}),
    ...(accountFilter ? { account: accountFilter } : {}),
  }), [state, routeClass, rows, observedFrom, accountFilter]);

  const list = useResource<Page<RequestItem>>(`activity:requests:${JSON.stringify(query)}`, () => listRequests(query), [snapshotTick, live.reconcileTick, query]);
  useEffect(() => { setExtraPages([]); setNextCursor(null); }, [query, snapshotTick, live.reconcileTick]);
  useEffect(() => { if (list.version) setNextCursor(list.data?.nextCursor ?? null); }, [list.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMore = useCallback(async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const outcome = await listRequests({ ...query, cursor: nextCursor });
      setExtraPages(current => {
        const seen = new Set([...(list.data?.items ?? []), ...current].map(item => item.id));
        return [...current, ...outcome.data.items.filter(item => !seen.has(item.id))];
      });
      setNextCursor(outcome.data.nextCursor);
    } finally { setLoadingMore(false); }
  }, [nextCursor, query, list.data]);

  const exportRequests = useCallback(async () => {
    setExporting(true); setNotice(null);
    try {
      const exportQuery: Record<string, string> = {};
      if (state) exportQuery.state = state;
      if (routeClass) exportQuery.routeClass = routeClass;
      if (observedFrom) exportQuery.observedFrom = observedFrom;
      if (accountFilter) exportQuery.account = accountFilter;
      const { filename, blob } = await downloadAttachment('requests', exportQuery);
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = href; anchor.download = filename;
      document.body.append(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1_000);
      setNotice({ tone: 'ok', text: `Exported content-free JSONL · ${filename}` });
    } catch (cause) {
      const mapped = stateForError(cause);
      setNotice({ tone: 'bad', text: mapped.problem?.code === 'export-limit-exceeded' ? 'Export exceeds the 10k-line / 25 MiB limit — narrow the filters and try again.' : `Couldn't export · ${mapped.message}` });
    } finally { setExporting(false); }
  }, [state, routeClass, observedFrom, accountFilter]);

  const items = useMemo(() => [...(list.data?.items ?? []), ...extraPages], [list.data, extraPages]);
  const listState = resolveSurfaceState(list, { isEmpty: page => page.items.length === 0 });
  const [openRequest, setOpenRequest] = useState<string | null>(requestId ?? null);
  useEffect(() => { setOpenRequest(requestId ?? null); }, [requestId]);
  const closeRequest = useCallback(() => { setOpenRequest(null); if (requestId) navigate('/activity/requests'); }, [requestId, navigate]);

  return (
    <div data-surface="activity-requests" data-surface-state={listState} data-data-source={list.simulated ? 'fixture' : 'live'} className="font-sans">
      {notice ? (
        <div role="status" className={cn('mb-3 rounded-lg border p-2.5 text-sm', notice.tone === 'ok' ? 'border-emerald-500/30 bg-emerald-500/10' : 'border-red-500/30 bg-red-500/10')}>{notice.text}</div>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {accountFilter ? (
          <span data-filter="account" className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium">
            account <span className="privacy-blur font-mono">{accountFilter}</span>
            <button type="button" aria-label="Clear account filter" data-action="clearAccountFilter" className="text-muted-foreground hover:text-foreground"
              onClick={() => navigate('/activity/requests')}>×</button>
          </span>
        ) : null}
        <select aria-label="Filter by state" data-action="filterState" value={state} onChange={event => setState(event.target.value)} className={selectClass}>
          {STATE_OPTIONS.map(option => <option key={option} value={option}>{option || 'All states'}</option>)}
        </select>
        <select aria-label="Filter by route class" data-action="filterRouteClass" value={routeClass} onChange={event => setRouteClass(event.target.value)} className={selectClass}>
          {ROUTE_OPTIONS.map(option => <option key={option} value={option}>{option || 'All route classes'}</option>)}
        </select>
        <select aria-label="Filter by time window" data-action="filterWindow" value={windowKey} onChange={event => setWindowKey(event.target.value)} className={selectClass}>
          {WINDOW_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <select aria-label="Rows per page" data-action="rowsPerPage" value={rows} onChange={event => setRows(Number(event.target.value))} className={selectClass}>
          {ROWS_OPTIONS.map(option => <option key={option} value={option}>{option} rows</option>)}
        </select>
        <Button variant="outline" size="sm" data-action="exportRequests" disabled={exporting} onClick={() => void exportRequests()}>
          {exporting ? 'Exporting…' : 'Export JSONL'}
        </Button>
        <span className="ml-auto font-mono text-[10px] text-muted-foreground">listRequests · content-free · cursor-paginated</span>
      </div>

      <div data-surface="requests-table" data-surface-state={listState} className="rounded-xl border bg-card shadow-xs">
        {listState === 'loading' ? (
          <div className="space-y-2 p-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-8 animate-pulse rounded-md bg-muted" />)}</div>
        ) : listState === 'empty' ? (
          <p className="p-6 text-center text-sm text-muted-foreground">No requests match this window. Requests appear here as soon as the pool serves traffic.</p>
        ) : !list.data ? (
          <div className="p-4 text-sm" role="alert">
            Couldn't load requests · {list.failure?.message ?? 'unknown failure'}
            <Button variant="outline" size="sm" className="mt-2 block" onClick={() => list.reload()}>Retry</Button>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full table-fixed text-sm">
                <colgroup>
                  <col className="w-28" /><col className="w-32" /><col className="w-28" /><col className="w-24" /><col className="w-36" /><col />
                </colgroup>
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="px-3 py-2 font-medium">Time</th>
                    <th className="px-3 py-2 font-medium">Route class</th>
                    <th className="px-3 py-2 font-medium">State</th>
                    <th className="px-3 py-2 font-medium">Attempts</th>
                    <th className="px-3 py-2 font-medium">Account</th>
                    <th className="px-3 py-2 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map(item => (
                    <tr key={item.id} data-request-id={item.id} className="cursor-pointer border-b last:border-b-0 hover:bg-accent/50"
                      onClick={() => navigate(`/activity/requests/${encodeURIComponent(item.id)}`)}>
                      <td className="px-3 py-1.5 font-mono text-xs tabular-nums" title={fmtDateTime(item.receivedAt)}>{fmtTime(item.receivedAt)}</td>
                      <td className="truncate px-3 py-1.5 font-mono text-xs">{item.routeClass}</td>
                      <td className="px-3 py-1.5"><RequestStateChip state={item.state} /></td>
                      <td className="px-3 py-1.5 font-mono text-xs text-muted-foreground">—</td>
                      <td className="px-3 py-1.5 font-mono text-xs text-muted-foreground">—</td>
                      <td className="truncate px-3 py-1.5 font-mono text-xs text-muted-foreground" title={item.id}>{fmtId(item.id, 16)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between gap-3 border-t px-3 py-2 text-xs text-muted-foreground">
              <span>{items.length} of {list.data.total ?? '?'} shown</span>
              {nextCursor ? <Button variant="outline" size="sm" data-action="loadMoreRequests" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? 'Loading…' : 'Load more'}</Button> : null}
            </div>
          </>
        )}
      </div>

      <RequestDialog requestId={openRequest} onClose={closeRequest} />
    </div>
  );
}

/* ================================================================== *
 * Sessions / Migrations                                               *
 * ================================================================== */

function usePagedList<T extends { id: string }>(key: string, fetcher: (query: Record<string, string | number>) => Promise<{ data: Page<T>; simulated: boolean }>, deps: unknown[]) {
  const [extra, setExtra] = useState<T[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const resource = useResource<Page<T>>(key, () => fetcher({ limit: 50 }), deps);
  useEffect(() => { setExtra([]); setCursor(null); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (resource.version) setCursor(resource.data?.nextCursor ?? null); }, [resource.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadMore = useCallback(async () => {
    if (!cursor) return;
    setBusy(true);
    try {
      const outcome = await fetcher({ limit: 50, cursor });
      setExtra(current => {
        const seen = new Set([...(resource.data?.items ?? []), ...current].map(item => item.id));
        return [...current, ...outcome.data.items.filter(item => !seen.has(item.id))];
      });
      setCursor(outcome.data.nextCursor);
    } finally { setBusy(false); }
  }, [cursor, fetcher, resource.data]);
  return { resource, items: useMemo(() => [...(resource.data?.items ?? []), ...extra], [resource.data, extra]), cursor, busy, loadMore };
}

function SubviewPills({ subview, navigate }: { subview: 'sessions' | 'migrations'; navigate: Navigate }) {
  return (
    <div className={pillGroupClass} role="group" aria-label="Sessions subview" data-sessions-subview={subview}>
      <button type="button" data-action="subviewSessions" aria-pressed={subview === 'sessions'} onClick={() => navigate('/activity/sessions')} className={pillButtonClass(subview === 'sessions')}>Sessions</button>
      <button type="button" data-action="subviewMigrations" aria-pressed={subview === 'migrations'} onClick={() => navigate('/activity/sessions/migrations')} className={pillButtonClass(subview === 'migrations')}>Migrations</button>
    </div>
  );
}

function SessionDialog({ sessionId, navigate, live, snapshotTick, onClose }: { sessionId: string | null; navigate: Navigate; live: LiveSnapshot; snapshotTick: number; onClose: () => void }) {
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    if (!sessionId) { setDetail(null); setFailure(null); return; }
    let cancelled = false;
    getSession(sessionId).then(outcome => { if (!cancelled) setDetail(outcome.data); })
      .catch(() => { if (!cancelled) setFailure('Session detail is unavailable right now.'); });
    return () => { cancelled = true; };
  }, [sessionId, snapshotTick, live.reconcileTick]);
  return (
    <Dialog open={sessionId !== null} onOpenChange={(open: boolean) => { if (!open) onClose(); }}>
      <DialogContent data-surface="session-dialog" className="max-w-lg font-sans">
        <DialogHeader>
          <DialogTitle className="font-mono text-sm">{sessionId}</DialogTitle>
          <DialogDescription>
            {detail ? <><LifecycleChip state={detail.state} /> · updated {fmtTime(detail.updatedAt)}</> : failure ?? 'Loading…'}
          </DialogDescription>
        </DialogHeader>
        {detail ? (
          <div className="space-y-3 text-sm">
            <div>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Binding</h3>
              {detail.binding ? (
                <p className="text-xs">
                  <a className="privacy-blur font-mono text-primary hover:underline" href={`/accounts?selected=${encodeURIComponent(detail.binding.account)}`}
                    onClick={event => { event.preventDefault(); navigate(`/accounts?selected=${encodeURIComponent(detail.binding!.account)}`); }}>{detail.binding.account}</a>
                  {' · '}{detail.binding.state}
                </p>
              ) : <p className="text-muted-foreground">Not bound to an account right now.</p>}
            </div>
            <div>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Turns</h3>
              {detail.turns.length === 0 ? <p className="text-muted-foreground">No turns recorded.</p> : (
                <ul className="space-y-1 font-mono text-xs">
                  {detail.turns.map(turn => <li key={turn.id}>{fmtId(turn.id, 10)} · {turn.operation} · {turn.state}</li>)}
                </ul>
              )}
            </div>
            {detail.recoveries.length ? (
              <div>
                <h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Recoveries</h3>
                <ul className="space-y-1 font-mono text-xs">
                  {detail.recoveries.map((recovery, index) => <li key={index}>{fmtId(recovery.turnId, 10)} · {recovery.previousState} → {recovery.recoveredState} · {recovery.reason}</li>)}
                </ul>
              </div>
            ) : null}
            <div>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Linked records</h3>
              <a className="text-primary hover:underline" href="/activity/sessions/migrations" onClick={event => { event.preventDefault(); navigate('/activity/sessions/migrations'); }}>Migrations ({detail.migrations.length}) →</a>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function SessionsSubview({ navigate, live, snapshotTick, sessionId }: { navigate: Navigate; live: LiveSnapshot; snapshotTick: number; sessionId?: string }) {
  // Account deep link from the account detail's Related resources (M10-T06
  // account-filtered collection); clearing returns to the unfiltered route.
  const accountFilter = useMemo(() => new URLSearchParams(location.search).get('account'), []);
  const { resource: list, items } = usePagedList<SessionItem>(`activity:sessions:${accountFilter ?? ''}`, q => listSessions(accountFilter ? { ...q, account: accountFilter } : q), [snapshotTick, live.reconcileTick]);
  const listState = resolveSurfaceState(list, { isEmpty: page => page.items.length === 0 });
  const [openSession, setOpenSession] = useState<string | null>(sessionId ?? null);
  useEffect(() => { setOpenSession(sessionId ?? null); }, [sessionId]);
  const close = useCallback(() => { setOpenSession(null); if (sessionId) navigate('/activity/sessions'); }, [sessionId, navigate]);

  return (
    <div data-surface="sessions-table" data-surface-state={listState} data-data-source={list.simulated ? 'fixture' : 'live'} className="rounded-xl border bg-card shadow-xs">
      {accountFilter ? (
        <div className="border-b px-3 py-2">
          <span data-filter="account" className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium">
            account <span className="privacy-blur font-mono">{accountFilter}</span>
            <button type="button" aria-label="Clear account filter" data-action="clearAccountFilter" className="text-muted-foreground hover:text-foreground"
              onClick={() => navigate('/activity/sessions')}>×</button>
          </span>
        </div>
      ) : null}
      {listState === 'loading' ? (
        <div className="space-y-2 p-3">{Array.from({ length: 5 }, (_, i) => <div key={i} className="h-8 animate-pulse rounded-md bg-muted" />)}</div>
      ) : listState === 'empty' ? (
        <p className="p-6 text-center text-sm text-muted-foreground">{accountFilter ? 'No sessions are bound to this account.' : 'No conversations are bound to the pool yet.'}</p>
      ) : !list.data ? (
        <div className="p-4 text-sm" role="alert">
          Couldn't load sessions · {list.failure?.message ?? 'unknown failure'}
          <Button variant="outline" size="sm" className="mt-2 block" onClick={() => list.reload()}>Retry</Button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2 font-medium">Id</th><th className="px-3 py-2 font-medium">State</th><th className="px-3 py-2 font-medium">Context</th><th className="px-3 py-2 font-medium">Ownership</th><th className="px-3 py-2 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody>
              {items.map(item => (
                <tr key={item.id} data-session-id={item.id} className="cursor-pointer border-b last:border-b-0 hover:bg-accent/50"
                  onClick={() => navigate(`/activity/sessions/${encodeURIComponent(item.id)}`)}>
                  <td className="px-3 py-1.5 font-mono text-xs" title={item.id}>{fmtId(item.id, 13)}</td>
                  <td className="px-3 py-1.5"><LifecycleChip state={item.state} /></td>
                  <td className="px-3 py-1.5 font-mono text-xs text-muted-foreground" title={`contextQuality: ${item.contextQuality}`}>{item.contextQuality}</td>
                  <td className="px-3 py-1.5 font-mono text-xs text-muted-foreground" title={`ownershipQuality: ${item.ownershipQuality}`}>{item.ownershipQuality}</td>
                  <td className="px-3 py-1.5 font-mono text-xs tabular-nums" title={fmtDateTime(item.updatedAt)}>{fmtTime(item.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <SessionDialog sessionId={openSession} navigate={navigate} live={live} snapshotTick={snapshotTick} onClose={close} />
    </div>
  );
}

function MigrationDialog({ migrationId, navigate, live, snapshotTick, onChanged, onClose }: { migrationId: string | null; navigate: Navigate; live: LiveSnapshot; snapshotTick: number; onChanged: () => void; onClose: () => void }) {
  const [detail, setDetail] = useState<MigrationDetail | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const reload = useCallback(() => {
    if (!migrationId) return;
    getMigration(migrationId).then(outcome => setDetail(outcome.data)).catch(() => setFailure('Migration detail is unavailable right now.'));
  }, [migrationId]);
  useEffect(() => {
    if (!migrationId) { setDetail(null); setFailure(null); setNotice(null); return; }
    let cancelled = false;
    getMigration(migrationId).then(outcome => { if (!cancelled) setDetail(outcome.data); })
      .catch(() => { if (!cancelled) setFailure('Migration detail is unavailable right now.'); });
    return () => { cancelled = true; };
  }, [migrationId, snapshotTick, live.reconcileTick, live.accountsTick]);

  const recover = useCallback(async () => {
    if (!detail) return;
    setPending(true); setNotice(null);
    try {
      const outcome = await runDomainMutation('recoverMigration', { path: { migrationId: detail.id }, body: {}, ifMatch: `revision-${detail.version}` });
      const result = outcome.data as { status?: string; domainStatus?: string };
      const status = result?.domainStatus ?? result?.status ?? 'succeeded';
      setNotice(status === 'recoverable'
        ? { tone: 'info', text: 'recoverMigration · still needs a manual step — review the history below.' }
        : { tone: 'ok', text: `Saved · recoverMigration · ${status}` });
      reload(); onChanged();
    } catch (cause) {
      setNotice({ tone: 'bad', text: `Couldn't recover · ${stateForError(cause).message}` });
    } finally { setPending(false); }
  }, [detail, reload, onChanged]);

  return (
    <Dialog open={migrationId !== null} onOpenChange={(open: boolean) => { if (!open) onClose(); }}>
      <DialogContent data-surface="migration-dialog" className="max-w-lg font-sans">
        <DialogHeader>
          <DialogTitle className="font-mono text-sm">{migrationId}</DialogTitle>
          <DialogDescription>
            {detail ? <><MigrationChip state={detail.state} /> · updated {fmtTime(detail.updatedAt)}</> : failure ?? 'Loading…'}
          </DialogDescription>
        </DialogHeader>
        {notice ? (
          <div role="status" className={cn('rounded-lg border p-2.5 text-sm', notice.tone === 'ok' ? 'border-emerald-500/30 bg-emerald-500/10' : notice.tone === 'bad' ? 'border-red-500/30 bg-red-500/10' : 'border-border bg-muted/50')}>{notice.text}</div>
        ) : null}
        {detail ? (
          <div className="space-y-3 text-sm">
            {detail.state === 'manual-action' ? (
              <div role="status" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm">
                <b>Needs a manual step.</b> The pool preserved the source binding and stopped automatic replay.
                <div className="mt-2">
                  <Button size="sm" data-action="recoverMigration" disabled={pending} onClick={() => void recover()}>{pending ? 'Recovering…' : 'Recover now'}</Button>
                </div>
              </div>
            ) : null}
            <div>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Route</h3>
              <p className="font-mono text-xs">
                <a className="privacy-blur text-primary hover:underline" href={`/accounts?selected=${encodeURIComponent(detail.sourceAccount)}`}
                  onClick={event => { event.preventDefault(); navigate(`/accounts?selected=${encodeURIComponent(detail.sourceAccount)}`); }}>{detail.sourceAccount}</a>
                {' → '}
                {detail.targetAccount ? (
                  <a className="privacy-blur text-primary hover:underline" href={`/accounts?selected=${encodeURIComponent(detail.targetAccount)}`}
                    onClick={event => { event.preventDefault(); navigate(`/accounts?selected=${encodeURIComponent(detail.targetAccount!)}`); }}>{detail.targetAccount}</a>
                ) : '—'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{detail.reason} · {detail.attemptCount} attempt{detail.attemptCount === 1 ? '' : 's'}</p>
              {detail.conversationId ? (
                <p className="mt-1 text-xs">
                  <a className="text-primary hover:underline" href={`/activity/sessions/${encodeURIComponent(detail.conversationId)}`}
                    onClick={event => { event.preventDefault(); navigate(`/activity/sessions/${encodeURIComponent(detail.conversationId!)}`); }}>Session {fmtId(detail.conversationId, 13)} →</a>
                </p>
              ) : null}
            </div>
            <div>
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">History</h3>
              {detail.history.length === 0 ? <p className="text-muted-foreground">No state transitions recorded.</p> : (
                <ul className="max-h-48 space-y-0.5 overflow-y-auto font-mono text-xs">
                  {detail.history.map((step, index) => (
                    <li key={index}>#{step.sequence} {step.from || '∅'} → {step.to} · {step.reason} · {fmtTime(step.occurredAt)}</li>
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

function MigrationsSubview({ navigate, live, snapshotTick, migrationId }: { navigate: Navigate; live: LiveSnapshot; snapshotTick: number; migrationId?: string }) {
  const { resource: list, items } = usePagedList<MigrationItem>('activity:migrations', q => listMigrations(q), [snapshotTick, live.reconcileTick, live.accountsTick]);
  const listState = resolveSurfaceState(list, { isEmpty: page => page.items.length === 0 });
  const [openMigration, setOpenMigration] = useState<string | null>(migrationId ?? null);
  useEffect(() => { setOpenMigration(migrationId ?? null); }, [migrationId]);
  const close = useCallback(() => { setOpenMigration(null); if (migrationId) navigate('/activity/sessions/migrations'); }, [migrationId, navigate]);

  return (
    <div data-surface="migrations-table" data-surface-state={listState} data-data-source={list.simulated ? 'fixture' : 'live'} className="rounded-xl border bg-card shadow-xs">
      {listState === 'loading' ? (
        <div className="space-y-2 p-3">{Array.from({ length: 5 }, (_, i) => <div key={i} className="h-8 animate-pulse rounded-md bg-muted" />)}</div>
      ) : listState === 'empty' ? (
        <p className="p-6 text-center text-sm text-muted-foreground">No recovery migrations yet.</p>
      ) : !list.data ? (
        <div className="p-4 text-sm" role="alert">
          Couldn't load migrations · {list.failure?.message ?? 'unknown failure'}
          <Button variant="outline" size="sm" className="mt-2 block" onClick={() => list.reload()}>Retry</Button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2 font-medium">Id</th><th className="px-3 py-2 font-medium">State</th><th className="px-3 py-2 font-medium">Route</th><th className="px-3 py-2 font-medium">Reason</th><th className="px-3 py-2 text-right font-medium">Tries</th><th className="px-3 py-2 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody>
              {items.map(item => (
                <tr key={item.id} data-migration-id={item.id} className="cursor-pointer border-b last:border-b-0 hover:bg-accent/50"
                  onClick={() => navigate(`/activity/sessions/migrations/${encodeURIComponent(item.id)}`)}>
                  <td className="px-3 py-1.5 font-mono text-xs" title={item.id}>{fmtId(item.id, 13)}</td>
                  <td className="px-3 py-1.5"><MigrationChip state={item.state} /></td>
                  <td className="px-3 py-1.5 font-mono text-xs text-muted-foreground">{fmtId(item.sourceAccount, 10)} → {item.targetAccount ? fmtId(item.targetAccount, 10) : '—'}</td>
                  <td className="px-3 py-1.5 font-mono text-xs text-muted-foreground">{item.reason}</td>
                  <td className="px-3 py-1.5 text-right font-mono text-xs tabular-nums">{item.attemptCount}</td>
                  <td className="px-3 py-1.5 font-mono text-xs tabular-nums" title={fmtDateTime(item.updatedAt)}>{fmtTime(item.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <MigrationDialog migrationId={openMigration} navigate={navigate} live={live} snapshotTick={snapshotTick} onChanged={() => list.reload()} onClose={close} />
    </div>
  );
}

function SessionsView({ navigate, live, snapshotTick, sessionId, migrationId, sessionsSubview }: { navigate: Navigate; live: LiveSnapshot; snapshotTick: number; sessionId?: string; migrationId?: string; sessionsSubview?: 'sessions' | 'migrations' }) {
  const subview = sessionsSubview ?? 'sessions';
  return (
    <div data-surface="activity-sessions" className="font-sans">
      <div className="mb-3 flex items-center justify-between gap-3">
        <SubviewPills subview={subview} navigate={navigate} />
        <span className="font-mono text-[10px] text-muted-foreground">{subview === 'migrations' ? 'listMigrations · getMigration' : 'listSessions · getSession'}</span>
      </div>
      {subview === 'migrations'
        ? <MigrationsSubview navigate={navigate} live={live} snapshotTick={snapshotTick} migrationId={migrationId} />
        : <SessionsSubview navigate={navigate} live={live} snapshotTick={snapshotTick} sessionId={sessionId} />}
    </div>
  );
}

/* ================================================================== *
 * Page                                                                *
 * ================================================================== */

export function ActivityV3Page({ navigate, live, snapshotTick, scope, requestId, sessionId, migrationId, sessionsSubview }: ActivityV3Props) {
  return (
    <div data-surface="activity" className="font-sans">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg font-semibold tracking-tight">Activity</h1>
          <span className="text-sm text-muted-foreground">Content-free envelopes — ids, states, and output boundaries only.</span>
        </div>
        <div className={pillGroupClass} role="group" aria-label="Activity scope" data-activity-scope={scope}>
          <button type="button" data-action="activityRequests" aria-pressed={scope === 'requests'} onClick={() => navigate('/activity/requests')} className={pillButtonClass(scope === 'requests')}>Requests</button>
          <button type="button" data-action="activitySessions" aria-pressed={scope === 'sessions'} onClick={() => navigate('/activity/sessions')} className={pillButtonClass(scope === 'sessions')}>Sessions</button>
        </div>
      </div>
      {scope === 'sessions'
        ? <SessionsView navigate={navigate} live={live} snapshotTick={snapshotTick} sessionId={sessionId} migrationId={migrationId} sessionsSubview={sessionsSubview} />
        : <RequestsView navigate={navigate} live={live} snapshotTick={snapshotTick} requestId={requestId} />}
    </div>
  );
}
