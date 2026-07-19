import { useEffect, useMemo } from 'react';
import { getDashboard, getHealth, getUsageAnalytics, listAccounts } from '../api';
import { useResource, resolveSurfaceState, type Resource } from '../hooks';
import type { AccountView, DashboardView, HealthView, LiveEvent, Page, UsageAnalytics } from '../types';
import { accountGroupReason, accountStateBadge, authorizationBadge, capacityLabel, eventSummary, exclusionSummary, healthBadge } from '../copy';
import { fmtClock, fmtCount, fmtPercent, fmtTime, fmtTokens, fmtWeight } from '../format';
import { Badge, EmptyState, FailureBlock, PartialBanner, Provenance, SkeletonRows, StaleBanner } from '../components';
import type { LiveSnapshot, Navigate } from '../App';

interface PageProps {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  startAuthorization: () => Promise<unknown>;
  setAttention: (value: { count: number; loadedNote: boolean }) => void;
}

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

function dashDataSafe(resource: Resource<DashboardView>): boolean {
  return resource.data !== null;
}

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

function AccountsTable({ resource, navigate, onAdd }: { resource: Resource<Page<AccountView>>; navigate: Navigate; onAdd: () => void }) {
  const state = resolveSurfaceState(resource, { isEmpty: page => page.items.length === 0 });
  const data = resource.data;
  return (
    <div className="panel" data-surface="overview-accounts" data-surface-state={state}>
      <div className="panel-head">
        <h2>Accounts</h2>
        <Provenance snapshot={data?.snapshotId} operation="listAccounts" extra="sort=state" />
        <span className="spacer" />
        <a href="/accounts" onClick={event => { event.preventDefault(); navigate('/accounts'); }}>All accounts →</a>
      </div>
      {state === 'loading' ? <SkeletonRows rows={4} /> :
        state === 'empty' ? <EmptyState noun="accounts" body="The pool is empty. Add your first Grok account and it will start serving traffic within a minute." action={{ label: '+ Add account', primary: true, onClick: onAdd }} provenance="listAccounts · 200 · total 0" /> :
        !data ? <FailureBlock failure={resource.failure!} noun="accounts" onRetry={resource.reload} provenance="listAccounts" /> :
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
          <table>
            <caption className="sr-only">Pool accounts</caption>
            <thead><tr>
              <th>Account</th><th>State</th><th>Auth</th><th>Health</th><th>Capacity</th>
              <th>Active</th><th className="num">Prio</th><th className="num">Wt</th><th>Exclusion reason</th>
            </tr></thead>
            <tbody>
              {data.items.map(account => <AccountRow key={account.id} account={account} navigate={navigate} />)}
            </tbody>
          </table>
        </div>}
    </div>
  );
}

export function AccountRow({ account, navigate }: { account: AccountView; navigate: Navigate }) {
  const state = accountStateBadge(account);
  const auth = authorizationBadge(account.authorization);
  const health = healthBadge(account.health);
  const scheduling = account.scheduling;
  const reason = exclusionSummary(account);
  const capacityClass = scheduling?.capacityClass ?? account.capacity?.capacityClass ?? 'unknown';
  const href = `/accounts/${encodeURIComponent(account.id)}`;
  const dormant = account.state === 'disabled' || account.state === 'removed';
  return (
    <tr className="clickable" data-account-id={account.id} onClick={() => navigate(href)}>
      <td><span className="lbl">{account.label ?? account.id}</span><br /><span className="id" style={{ whiteSpace: 'nowrap' }}>{account.id}</span></td>
      <td><Badge tone={state.tone} label={state.label} title={state.title} /></td>
      <td><Badge tone={auth.tone} label={auth.label} title={auth.title} /></td>
      <td><Badge tone={health.tone} label={health.label} title={health.title} /></td>
      <td className="mono">{capacityLabel(capacityClass)}</td>
      <td className="num">{dormant ? '—' : scheduling ? `${scheduling.active} / ${scheduling.limit ?? '—'}` : '—'}</td>
      <td className="num">{dormant ? '—' : account.priority}</td>
      <td className="num">{dormant ? '—' : fmtWeight(account.weight)}</td>
      <td className="reason">
        {reason ?? '—'}
        {account.authorization === 'reauthorization-required' || account.authorization === 'invalid' || account.authorization === 'revoked'
          ? <> — <a className="rowlink" href={href} onClick={event => { event.preventDefault(); event.stopPropagation(); navigate(href); }}>reauthorize →</a></>
          : null}
      </td>
    </tr>
  );
}

function EventStream({ events, liveState, navigate }: { events: LiveEvent[]; liveState: string; navigate: Navigate }) {
  return (
    <div className="panel" data-surface="overview-events" data-surface-state={liveState === 'disconnected' ? 'disconnected' : events.length ? 'ready' : 'empty'}>
      <div className="panel-head">
        <h2>Event stream</h2>
        <Provenance operation="subscribeEvents" extra={events[0] ? `cursor ${events[0].cursor}` : 'awaiting events'} />
        <span className="spacer" />
        <a href="/audit" onClick={event => { event.preventDefault(); navigate('/audit'); }}>Audit log →</a>
      </div>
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
    </div>
  );
}

function UsagePanel({ resource }: { resource: Resource<UsageAnalytics> }) {
  const state = resolveSurfaceState(resource, { isEmpty: analytics => analytics.series.length === 0 });
  const data = resource.data;
  return (
    <div className="panel" data-surface="overview-usage" data-surface-state={state}>
      <div className="panel-head"><h2>Usage · last 24 h</h2><Provenance operation="getUsageAnalytics" extra="groupBy=model" /></div>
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
    <div className="panel" data-surface="overview-health" data-surface-state={state}>
      <div className="panel-head"><h2>Health</h2><Provenance operation="getHealth · getReadiness" /></div>
      {state === 'loading' ? <SkeletonRows rows={3} /> :
        !data ? <FailureBlock failure={resource.failure!} noun="health" onRetry={resource.reload} provenance="getHealth" /> :
        <table>
          <tbody>
            <tr><td>Status</td><td><Badge tone={healthBadge(data.status).tone} label={data.status} title={`health: ${data.status}`} /></td><td className="num">{data.ready ? 'ready' : 'not ready'}</td></tr>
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

export function OverviewPage({ navigate, live, snapshotTick, startAuthorization, setAttention }: PageProps) {
  const windowStart = useMemo(() => new Date(Date.now() - 24 * 3_600_000).toISOString(), []);
  const dashboard = useResource<DashboardView>('overview:dashboard', signal => getDashboard(signal), [snapshotTick, live.reconcileTick]);
  const accounts = useResource<Page<AccountView>>('overview:accounts', () => listAccounts({ limit: 50, sort: 'state' }), [snapshotTick, live.reconcileTick, live.accountsTick]);
  const health = useResource<HealthView>('overview:health', signal => getHealth(signal), [snapshotTick, live.reconcileTick]);
  const usage = useResource<UsageAnalytics>(`overview:usage:${windowStart}`, () => getUsageAnalytics({ groupBy: 'model', observedFrom: windowStart }), [snapshotTick, live.reconcileTick]);

  const attention = useMemo(() => attentionFromAccounts(accounts.data?.items ?? [], accounts.data?.total), [accounts.data]);
  useEffect(() => { setAttention({ count: attention.count, loadedNote: attention.loadedNote }); }, [attention, setAttention]);

  const resources = { dashboard, accounts, health, usage };
  const failed = Object.entries(resources).filter(([, resource]) => resource.status === 'error').map(([name]) => name);
  const loading = Object.values(resources).every(resource => resource.status === 'loading');
  const metricsLoading = dashboard.status === 'loading' && !dashDataSafe(dashboard);
  const stale = dashboard.data?.capacity.freshness === 'stale' || health.data?.status === 'degraded' || usage.data?.freshness === 'stale';
  const pageState = loading ? 'loading' : failed.length === 4 ? (dashboard.failure?.state ?? 'error') : failed.length > 0 ? 'partial' : stale ? 'stale' : 'ready';
  const readyPill = health.data?.ready && failed.length === 0;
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

  return (
    <div data-surface="overview" data-surface-state={pageState} data-data-source={simulated ? 'fixture' : 'live'}>
      <div className="crumb">
        <h1>Pool overview</h1>
        <span className={`pill ${readyPill ? '' : health.data?.status === 'degraded' ? 'warn' : health.data && !health.data.ready ? 'bad' : 'mute'}`}>{health.data ? (health.data.ready ? 'ready' : health.data.status) : '…'}</span>
        <span className="meta"><Provenance snapshot={dashData?.snapshotId} operation="getDashboard" /></span>
      </div>

      {failed.length > 0 && failed.length < 4 ? <PartialBanner missing={failed} onRetry={() => { for (const resource of Object.values(resources)) if (resource.status === 'error') resource.reload(); }} /> : null}
      {pageState === 'stale' ? <StaleBanner age={dashboard.receivedAt} onRefresh={() => { dashboard.reload(); accounts.reload(); health.reload(); usage.reload(); }} detail="Capacity or health signals are stale — data stays readable, sources and times stay visible." /> : null}

      {loading || metricsLoading ? (
        <div className="strip" data-metric-strip="loading">{Array.from({ length: 6 }, (_, index) => <div className="stat" key={index}><div className="k"><span className="sk short" /></div><div className="v"><span className="sk" /></div></div>)}</div>
      ) : (
        <div className="strip" data-surface="overview-metrics" data-surface-state={!dashData ? (dashboard.failure?.state ?? 'error') : 'ready'}>
          {!dashData ? (
            <div className="stat" style={{ gridColumn: '1 / -1' }}>
              <FailureBlock failure={dashboard.failure!} noun="pool metrics" onRetry={dashboard.reload} provenance="getDashboard" />
            </div>
          ) : (
            <>
              <Metric metricKey="accounts" label="Accounts" value={dashData.accounts.total} quality="authoritative"
                sub={`${dashData.accounts.states.enabled ?? 0} enabled · ${dashData.accounts.states.draining ?? 0} drain · ${dashData.accounts.states.disabled ?? 0} off`} />
              <Metric metricKey="eligible" label="Eligible" value={dashData.pool?.eligible ?? null} quality={dashData.pool ? 'derived' : 'unknown'} tone="ok"
                sub={`${dashData.pool?.excluded ?? '—'} excluded`} />
              <Metric metricKey="attention" label="Attention" value={attention.count} quality="derived" tone={attention.count > 0 ? 'warn' : undefined}
                sub={`reauth ${attention.reauth} · cooldown ${attention.cooldown}${attention.excluded ? ` · other ${attention.excluded}` : ''}${attention.loadedNote ? ' · on loaded accounts' : ''}`} />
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

      <AccountsTable resource={accounts} navigate={navigate} onAdd={() => void startAuthorization()} />

      <div className="cols">
        <EventStream events={live.events} liveState={live.state === 'disconnected' ? 'disconnected' : 'connected'} navigate={navigate} />
        <div>
          <UsagePanel resource={usage} />
          <HealthPanel resource={health} />
        </div>
      </div>
    </div>
  );
}
