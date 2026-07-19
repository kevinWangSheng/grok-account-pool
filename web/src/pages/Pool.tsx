import { useCallback, useEffect, useMemo, useState } from 'react';
import { getDashboard, getHealth, getUsageAnalytics, listAccounts } from '../api';
import { useMediaQuery, useResource, resolveSurfaceState, type Resource } from '../hooks';
import type { AccountView, DashboardView, HealthView, LiveEvent, Page, UsageAnalytics } from '../types';
import { accountGroup, accountGroupReason, capacityLabel, eventSummary, exclusionSummary, resolvedStatus } from '../copy';
import { fmtClock, fmtCount, fmtPercent, fmtTime, fmtTokens } from '../format';
import { Badge, ConnectCli, EmptyState, FailureBlock, Pager, PartialBanner, ProvenanceFooter, Seg, SkeletonRows, StaleBanner } from '../components';
import type { LiveSnapshot, Navigate } from '../App';
import { AccountDetail, Notice } from './Accounts';

interface PoolProps {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  startAuthorization: (accountId?: string) => Promise<unknown>;
  setAttention: (value: { count: number; loadedNote: boolean }) => void;
  accountId?: string;
}

type FilterGroup = 'all' | 'serving' | 'attention' | 'off';
const FILTER_OPTIONS: Array<{ value: FilterGroup; label: string }> = [
  { value: 'all', label: 'All' }, { value: 'serving', label: 'Serving' }, { value: 'attention', label: 'Attention' }, { value: 'off', label: 'Off' },
];

export function attentionFromAccounts(accounts: AccountView[], total: number | null | undefined): { count: number; loadedNote: boolean; reauth: number; cooldown: number; excluded: number } {
  let reauth = 0; let cooldown = 0; let excluded = 0;
  for (const account of accounts) {
    const reason = accountGroupReason(account);
    if (reason === 'reauth') reauth += 1;
    else if (reason === 'cooldown') cooldown += 1;
    else if (reason === 'excluded') excluded += 1;
  }
  return { count: reauth + cooldown + excluded, loadedNote: typeof total === 'number' && total > accounts.length, reauth, cooldown, excluded };
}

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(value), ms); return () => window.clearTimeout(timer); }, [value, ms]);
  return debounced;
}

/* ---------------- metric strip ---------------- */

function Metric({ metricKey, label, value, display, quality, sub, tone }: { metricKey: string; label: string; value: number | string | null; display?: (value: number) => string; quality: string; sub: string; tone?: 'warn' | 'ok' }) {
  const unknown = quality === 'unknown' || value === null;
  const rendered = unknown ? 'unknown' : typeof value === 'number' ? (display ?? fmtCount)(value) : value;
  return (
    <div className="stat" data-metric={metricKey}>
      <div className="k">{label}{quality !== 'unknown' ? <em>{quality}</em> : null}</div>
      <div className={`v ${tone ?? ''}`} data-quality={quality}>{rendered}</div>
      <div className="sub">{sub}</div>
    </div>
  );
}

/* ---------------- short "why" for the verdict line ---------------- */

function shortReason(account: AccountView): string {
  const reason = accountGroupReason(account);
  if (reason === 'reauth') return 'sign-in expired';
  if (reason === 'cooldown') return 'cooling down';
  return exclusionSummary(account) ?? 'needs attention';
}

/* ---------------- accounts table (desktop) ---------------- */

function AccountRowCells({ account, navigate }: { account: AccountView; navigate: Navigate }) {
  const status = resolvedStatus(account);
  const scheduling = account.scheduling;
  const reason = exclusionSummary(account);
  const capacityClass = scheduling?.capacityClass ?? account.capacity?.capacityClass ?? 'unknown';
  const href = `/accounts/${encodeURIComponent(account.id)}`;
  const dormant = account.state === 'disabled' || account.state === 'removed';
  const rawTitle = `state: ${account.state} · auth: ${account.authorization} · health: ${account.health}`;
  const needsReauth = account.authorization === 'reauthorization-required' || account.authorization === 'invalid' || account.authorization === 'revoked';
  return (
    <>
      <td><span className="lbl">{account.label ?? account.id}</span><br /><span className="id" title={account.id} style={{ whiteSpace: 'nowrap' }}>{account.id}</span></td>
      <td><Badge tone={status.tone} label={status.label} title={rawTitle} /></td>
      <td className="mono">{capacityLabel(capacityClass)}</td>
      <td className="num">{dormant ? '—' : scheduling ? `${scheduling.active} / ${scheduling.limit ?? '—'}` : '—'}</td>
      <td className="whatdo">
        {reason ?? '—'}
        {needsReauth ? <> — <a className="rowlink" href={href} onClick={event => { event.preventDefault(); event.stopPropagation(); navigate(href); }}>reauthorize →</a></> : null}
      </td>
    </>
  );
}

function AccountCard({ account, navigate, selected }: { account: AccountView; navigate: Navigate; selected: boolean }) {
  const status = resolvedStatus(account);
  const scheduling = account.scheduling;
  const reason = exclusionSummary(account);
  const capacityClass = scheduling?.capacityClass ?? account.capacity?.capacityClass ?? 'unknown';
  const href = `/accounts/${encodeURIComponent(account.id)}`;
  const dormant = account.state === 'disabled' || account.state === 'removed';
  const needsReauth = account.authorization === 'reauthorization-required' || account.authorization === 'invalid' || account.authorization === 'revoked';
  const rawTitle = `state: ${account.state} · auth: ${account.authorization} · health: ${account.health}`;
  return (
    <div className={`acct-card ${selected ? 'selected' : ''}`} data-account-id={account.id} role="button" tabIndex={0}
      onClick={() => navigate(href)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigate(href); } }}>
      <div className="acct-card-head">
        <div><span className="lbl">{account.label ?? account.id}</span><div className="id" title={account.id}>{account.id}</div></div>
        <Badge tone={status.tone} label={status.label} title={rawTitle} />
      </div>
      <div className="acct-card-meta mono">{capacityLabel(capacityClass)} · load {dormant ? '—' : scheduling ? `${scheduling.active} / ${scheduling.limit ?? '—'}` : '—'}</div>
      {reason ? (
        <div className="acct-card-what">{reason}{needsReauth ? <> — <a className="rowlink" href={href} onClick={event => { event.preventDefault(); event.stopPropagation(); navigate(href); }}>reauthorize →</a></> : null}</div>
      ) : null}
    </div>
  );
}

/* ---------------- event stream (collapsible, G10) ---------------- */

function EventStream({ events, liveState, navigate }: { events: LiveEvent[]; liveState: string; navigate: Navigate }) {
  return (
    <details className="panel events" open data-surface="pool-events" data-surface-state={liveState === 'disconnected' ? 'disconnected' : events.length ? 'ready' : 'empty'}>
      <summary className="panel-head">
        <h2>Event stream</h2>
        <span className="prov">{events.length ? `${events.length} recent` : 'ambient'}</span>
      </summary>
      {events.length === 0 ? (
        <div className="state"><div className="glyph" aria-hidden="true">📡</div><h2>Listening for pool events</h2><p>Nothing has happened yet in the retained window. New events appear here as the pool works.</p></div>
      ) : (
        <div className="log" tabIndex={0} role="region" aria-label="Event stream">
          {events.map(event => {
            const summary = eventSummary(event);
            return (
              <div className="log-item" key={`${event.cursor}-${event.sequence}`} data-event-type={event.type} data-event-cursor={event.cursor}>
                <span className="t">{fmtTime(event.occurredAt)}</span>
                <span className="ty" title={event.type}>{event.type}</span>
                {summary.href ? (
                  <a className="msg" href={summary.href} onClick={click => { click.preventDefault(); navigate(summary.href!); }}>{summary.text}</a>
                ) : <span className="msg">{summary.text}</span>}
              </div>
            );
          })}
        </div>
      )}
      <div className="events-foot"><a href="/activity/log" onClick={event => { event.preventDefault(); navigate('/activity/log'); }}>Full log →</a></div>
    </details>
  );
}

function UsagePanel({ resource }: { resource: Resource<UsageAnalytics> }) {
  const state = resolveSurfaceState(resource, { isEmpty: analytics => analytics.series.length === 0 });
  const data = resource.data;
  return (
    <div className="panel" data-surface="pool-usage" data-surface-state={state}>
      <div className="panel-head"><h2>Usage · last 24 h</h2></div>
      {state === 'loading' ? <SkeletonRows rows={3} /> :
        !data ? <FailureBlock failure={resource.failure!} noun="usage analytics" onRetry={resource.reload} provenance="getUsageAnalytics" /> :
        data.series.length === 0 ? <div className="state"><div className="glyph" aria-hidden="true">👋</div><h2>No usage observed in 24 h</h2><p>Token observations appear here once accounts start serving traffic.</p></div> :
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
          <table>
            <thead><tr><th>Model</th><th className="num">Observations</th><th className="num">Tokens in</th><th className="num">Tokens out</th></tr></thead>
            <tbody>
              {data.series.map((series, index) => {
                const categories = Object.values(series.values);
                const observations = categories.reduce((sum, cell) => sum + cell.knownCount + cell.unknownCount, 0);
                const tokenCell = (category: string) => {
                  const value = series.values[category];
                  if (!value) return '—';
                  if (value.value === null) return <>{'—'} <span className="id">{value.unknownCount > 0 ? `+${value.unknownCount} unk` : 'unk'}</span></>;
                  return <>{fmtTokens(value.value)}{value.unknownCount > 0 ? <span className="id"> +{value.unknownCount} unk</span> : null}</>;
                };
                return (
                  <tr key={index}>
                    <td className="mono">{series.dimensions.model ?? 'unattributed'}</td>
                    <td className="num">{fmtCount(observations)}</td>
                    <td className="num">{tokenCell('input')}</td>
                    <td className="num">{tokenCell('output')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>}
    </div>
  );
}

function HealthPanel({ resource }: { resource: Resource<HealthView> }) {
  const state = resolveSurfaceState(resource);
  const data = resource.data;
  return (
    <div className="panel" data-surface="pool-health" data-surface-state={state}>
      <div className="panel-head"><h2>Health</h2></div>
      {state === 'loading' ? <SkeletonRows rows={3} /> :
        !data ? <FailureBlock failure={resource.failure!} noun="health" onRetry={resource.reload} provenance="getHealth" /> :
        <table>
          <tbody>
            <tr><td>Status</td><td><Badge tone={data.status === 'healthy' ? 'ok' : data.status === 'degraded' ? 'warn' : 'bad'} label={data.status} title={`health: ${data.status}`} /></td><td className="num">{data.ready ? 'ready' : 'not ready'}</td></tr>
            <tr><td>Active requests</td><td /><td className="num">{data.activeRequests ?? '—'}</td></tr>
            <tr>
              <td colSpan={2}>Degraded dependencies</td>
              <td className="num">{data.dependencies.length === 0 ? 'none' : data.dependencies.map(dependency => <span key={dependency.code} className="mono" title={`status: ${dependency.status}`}>{dependency.code} </span>)}</td>
            </tr>
          </tbody>
        </table>}
    </div>
  );
}

/* ---------------- Pool page ---------------- */

export function PoolPage({ navigate, live, snapshotTick, startAuthorization, setAttention, accountId }: PoolProps) {
  const windowStart = useMemo(() => new Date(Date.now() - 24 * 3_600_000).toISOString(), []);
  // Keep the pool live: a light periodic refresh lets self-healing account state (e.g. a
  // scheduler cooldown elapsing back to Serving) surface without a manual reload.
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => { const timer = window.setInterval(() => setRefreshTick(value => value + 1), 2_000); return () => window.clearInterval(timer); }, []);
  const dashboard = useResource<DashboardView>('pool:dashboard', signal => getDashboard(signal), [snapshotTick, live.reconcileTick, refreshTick]);
  const accounts = useResource<Page<AccountView>>('pool:accounts', () => listAccounts({ limit: 50, sort: 'state' }), [snapshotTick, live.reconcileTick, live.accountsTick, refreshTick]);
  const health = useResource<HealthView>('pool:health', signal => getHealth(signal), [snapshotTick, live.reconcileTick]);
  const usage = useResource<UsageAnalytics>(`pool:usage:${windowStart}`, () => getUsageAnalytics({ groupBy: 'model', observedFrom: windowStart }), [snapshotTick, live.reconcileTick]);

  const [filter, setFilter] = useState<FilterGroup>('all');
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput, 300).trim().toLowerCase();
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const [extraPages, setExtraPages] = useState<AccountView[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // Cursor pagination: irrelevant for the 2–10 account operator, but keeps large
  // pools / scale bounded. Resets on snapshot/reconcile, appends on Load more.
  useEffect(() => { setExtraPages([]); setNextCursor(null); }, [snapshotTick, live.reconcileTick]);
  useEffect(() => { if (accounts.version) setNextCursor(accounts.data?.nextCursor ?? null); }, [accounts.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadMore = useCallback(async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const outcome = await listAccounts({ limit: 50, sort: 'state', cursor: nextCursor });
      setExtraPages(current => {
        const seen = new Set([...(accounts.data?.items ?? []), ...current].map(item => item.id));
        return [...current, ...outcome.data.items.filter(item => !seen.has(item.id))];
      });
      setNextCursor(outcome.data.nextCursor);
    } finally { setLoadingMore(false); }
  }, [nextCursor, accounts.data]);

  const allItems = useMemo(() => [...(accounts.data?.items ?? []), ...extraPages], [accounts.data, extraPages]);
  const searched = useMemo(() => search ? allItems.filter(a => (a.label ?? '').toLowerCase().includes(search) || a.id.includes(search)) : allItems, [allItems, search]);
  const filtered = useMemo(() => filter === 'all' ? searched : searched.filter(account => accountGroup(account) === filter), [searched, filter]);
  const counts = useMemo(() => {
    const base = { all: allItems.length, serving: 0, attention: 0, off: 0 };
    for (const account of allItems) base[accountGroup(account)] += 1;
    return base;
  }, [allItems]);

  const attention = useMemo(() => attentionFromAccounts(allItems, accounts.data?.total), [allItems, accounts.data]);
  useEffect(() => { setAttention({ count: attention.count, loadedNote: attention.loadedNote }); }, [attention, setAttention]);

  const resources = { dashboard, accounts, health, usage };
  const failed = Object.entries(resources).filter(([, resource]) => resource.status === 'error').map(([name]) => name);
  const loading = Object.values(resources).every(resource => resource.status === 'loading');
  const metricsLoading = dashboard.status === 'loading' && dashboard.data === null;
  const stale = dashboard.data?.capacity.freshness === 'stale' || health.data?.status === 'degraded' || usage.data?.freshness === 'stale';
  const listState = resolveSurfaceState(accounts, { isEmpty: page => page.items.length === 0 });
  const pageState = loading ? 'loading' : failed.length === 4 ? (dashboard.failure?.state ?? 'error') : failed.length > 0 ? 'partial' : stale ? 'stale' : listState === 'empty' ? 'empty' : 'ready';
  const simulated = dashboard.simulated || accounts.simulated || usage.simulated || health.simulated;

  const dashData = dashboard.data;
  const requestsUnknown = !dashData || dashData.requests.lastHour === null;
  const sessionsUnknown = !dashData || dashData.sessions.active === null;
  const totals = usage.data?.series.reduce((acc, series) => {
    for (const [category, cell] of Object.entries(series.values)) {
      const bucket = acc[category] ?? { value: 0, unknown: 0 };
      if (cell.value !== null) bucket.value += cell.value;
      bucket.unknown += cell.unknownCount;
      acc[category] = bucket;
    }
    return acc;
  }, {} as Record<string, { value: number; unknown: number }>) ?? {};
  const tokensUnknown = usage.data ? usage.data.quality === 'unknown' : true;

  const narrow = useMediaQuery('(max-width: 960px)');
  const detailOpen = Boolean(accountId);
  const showList = !narrow || !accountId;
  const selectedId = accountId ?? filtered[0]?.id;

  // Verdict line (data-verdict) — client-derived from loaded accounts, same rollup as the nav badge.
  const serving = counts.serving;
  const off = counts.off;
  const total = counts.all;
  const disconnected = live.state === 'disconnected';
  const firstAttention = allItems.find(account => accountGroup(account) === 'attention');
  let verdictTone: 'ok' | 'attention' | 'disconnected' | 'degraded' = 'ok';
  let verdictText = '';
  let verdictFix: { href: string; label: string } | null = null;
  if (disconnected) {
    verdictTone = 'disconnected';
    verdictText = 'Live view disconnected — the proxy keeps serving traffic; your accounts are unaffected.';
  } else if (attention.count > 0 && firstAttention) {
    verdictTone = 'attention';
    verdictText = `${attention.count} account${attention.count === 1 ? '' : 's'} need${attention.count === 1 ? 's' : ''} you — ${firstAttention.label ?? firstAttention.id} ${shortReason(firstAttention)}.`;
    if (accountGroupReason(firstAttention) === 'reauth') verdictFix = { href: `/accounts/${encodeURIComponent(firstAttention.id)}`, label: 'reauthorize →' };
  } else if (total > 0) {
    verdictTone = 'ok';
    verdictText = `Pool healthy — ${serving} of ${total} serving${off > 0 ? `, ${off} off by choice` : ''}.`;
  }
  if (failed.length > 0 && failed.length < 4 && verdictTone === 'ok') { verdictTone = 'degraded'; verdictText = 'Some pool signals are unavailable — accounts below are still trustworthy.'; }

  const detailNode = (id: string, full: boolean) => (
    <AccountDetail key={id} accountId={id} navigate={navigate} live={live} snapshotTick={snapshotTick}
      fallback={allItems.find(account => account.id === id)}
      onChanged={() => accounts.reload()} startAuthorization={startAuthorization} narrow={full} notify={setNotice} />
  );

  return (
    <div data-surface="pool" data-surface-state={pageState} data-data-source={simulated ? 'fixture' : 'live'}>
      {showList ? (
        <>
          <div className="crumb">
            <h1>Pool</h1>
            <span className="sub">{counts.all} account{counts.all === 1 ? '' : 's'} · {counts.serving} serving{counts.attention > 0 ? <> · <b>{counts.attention} need attention</b></> : null}</span>
          </div>

          {total > 0 || disconnected ? (
            <p className={`verdict ${verdictTone}`} data-verdict={verdictTone}>
              {verdictText}
              {verdictFix ? <> <a className="rowlink" href={verdictFix.href} onClick={event => { event.preventDefault(); navigate(verdictFix!.href); }}>{verdictFix.label}</a></> : null}
            </p>
          ) : null}

          <Notice notice={notice} />

          {failed.length > 0 && failed.length < 4 ? <PartialBanner missing={failed} onRetry={() => { for (const resource of Object.values(resources)) if (resource.status === 'error') resource.reload(); }} /> : null}
          {pageState === 'stale' ? <StaleBanner age={dashboard.receivedAt} onRefresh={() => { dashboard.reload(); accounts.reload(); health.reload(); usage.reload(); }} detail="Capacity or health signals are stale — data stays readable, sources and times stay visible." /> : null}

          {loading || metricsLoading ? (
            <div className="strip" data-metric-strip="loading">{Array.from({ length: 4 }, (_, index) => <div className="stat" key={index}><div className="k"><span className="sk short" /></div><div className="v"><span className="sk" /></div></div>)}</div>
          ) : (
            <div className="strip" data-surface="pool-metrics" data-surface-state={!dashData ? (dashboard.failure?.state ?? 'error') : 'ready'}>
              {!dashData ? (
                <div className="stat" style={{ gridColumn: '1 / -1' }}>
                  <FailureBlock failure={dashboard.failure!} noun="pool metrics" onRetry={dashboard.reload} provenance="getDashboard" />
                </div>
              ) : (
                <>
                  <Metric metricKey="serving" label="Serving" value={total > 0 ? `${serving}/${total}` : null} quality="derived" tone={attention.count > 0 ? 'warn' : 'ok'}
                    sub={`${attention.count} need attention · ${off} off`} />
                  <Metric metricKey="requests" label="Req / hr" value={dashData.requests.lastHour} quality={requestsUnknown ? 'unknown' : dashData.requests.quality ?? 'derived'}
                    sub={`err ${dashData.requests.errorRate === null ? 'unknown' : fmtPercent(dashData.requests.errorRate)}`} />
                  <Metric metricKey="tokens" label="Tokens / 24h" value={usage.data ? totals.total?.value ?? null : null} display={fmtTokens} quality={usage.data ? tokensUnknown ? 'unknown' : usage.data.quality : 'unknown'}
                    sub={usage.data ? `in ${fmtTokens(totals.input?.value ?? null)} · out ${fmtTokens(totals.output?.value ?? null)}` : '—'} />
                  <Metric metricKey="sessions" label="Sessions" value={dashData.sessions.active} quality={sessionsUnknown ? 'unknown' : dashData.sessions.quality ?? 'derived'}
                    sub={health.data ? `operational · ${fmtClock(health.receivedAt)}` : '—'} />
                </>
              )}
            </div>
          )}

          {listState === 'empty' && !loading ? (
            <div className="panel" data-surface="accounts-list" data-surface-state="empty">
              <EmptyState noun="accounts" body="The pool is empty. Add your first Grok account and it will start serving traffic within a minute." action={{ label: '+ Add account', primary: true, onClick: () => void startAuthorization() }} provenance="listAccounts · 200 · total 0" />
              <div className="empty-connect"><ConnectCli /></div>
            </div>
          ) : (
            <>
              <div className="filters">
                <div className="search">🔍<input aria-label="Search accounts" placeholder="Search label…" value={searchInput} onChange={event => setSearchInput(event.target.value)} /></div>
                <span data-filter={filter}>
                  <Seg name="Account filter" value={filter} onChange={value => setFilter(value as FilterGroup)}
                    options={FILTER_OPTIONS.map(option => ({ ...option, label: `${option.label} ${counts[option.value]}` }))} />
                </span>
                <span className="prov">limit 50 · cursor-paginated{attention.loadedNote ? ' · counts on loaded accounts' : ''}</span>
              </div>

              <div className={detailOpen && !narrow ? 'layout' : ''}>
                <div className="panel flush" data-surface="accounts-list" data-surface-state={listState}>
                  {listState === 'loading' ? <SkeletonRows rows={5} /> :
                    !accounts.data ? <FailureBlock failure={accounts.failure!} noun="accounts" onRetry={accounts.reload} provenance="listAccounts" /> :
                    <>
                      {narrow ? (
                        <div className="acct-cards">
                          {filtered.map(account => <AccountCard key={account.id} account={account} navigate={navigate} selected={account.id === selectedId} />)}
                          {filtered.length === 0 ? <div className="state"><h2>No accounts in this group</h2><p>Try a different filter or search.</p></div> : null}
                        </div>
                      ) : (
                        <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
                          <table>
                            <caption className="sr-only">Pool accounts</caption>
                            <thead><tr><th>Account</th><th>Status</th><th>Capacity</th><th className="num">Load</th><th>What to do</th></tr></thead>
                            <tbody>
                              {filtered.map(account => (
                                <tr key={account.id} className={`clickable ${account.id === selectedId ? 'selected' : ''}`} data-account-id={account.id}
                                  aria-selected={account.id === selectedId} onClick={() => navigate(`/accounts/${encodeURIComponent(account.id)}`)}>
                                  <AccountRowCells account={account} navigate={navigate} />
                                </tr>
                              ))}
                              {filtered.length === 0 ? <tr><td colSpan={5}><div className="state"><h2>No accounts in this group</h2><p>Try a different filter or search.</p></div></td></tr> : null}
                            </tbody>
                          </table>
                        </div>
                      )}
                      <Pager shown={allItems.length} total={accounts.data.total} nextCursor={nextCursor} onLoadMore={() => void loadMore()} loading={loadingMore} />
                    </>}
                </div>
                {!narrow && accountId ? detailNode(accountId, false) : null}
              </div>

              <div className="cols">
                <EventStream events={live.events} liveState={live.state === 'disconnected' ? 'disconnected' : 'connected'} navigate={navigate} />
                <div>
                  <UsagePanel resource={usage} />
                  <HealthPanel resource={health} />
                </div>
              </div>
            </>
          )}
          <ProvenanceFooter snapshot={dashData?.snapshotId} operation="getDashboard · listAccounts · getHealth · getUsageAnalytics" />
        </>
      ) : null}
      {narrow && accountId ? detailNode(accountId, true) : null}
    </div>
  );
}
