import { useCallback, useEffect, useMemo, useState } from 'react';
import { getMigration, getSession, listMigrations, listSessions, runDomainMutation, stateForError } from '../api';
import { useMediaQuery, useResource, resolveSurfaceState, type Resource } from '../hooks';
import type { MigrationDetail, MigrationItem, Page, SessionDetail, SessionItem } from '../types';
import { lifecycleBadge, migrationBadge } from '../copy';
import { fmtDateTime, fmtId, fmtTime } from '../format';
import { Badge, EmptyState, FailureBlock, KV, Pager, ProvenanceFooter, Seg, SkeletonRows } from '../components';
import type { LiveSnapshot, Navigate } from '../App';
import { Notice } from './Accounts';

interface SessionsProps {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  sessionId?: string;
  migrationId?: string;
  subview?: 'sessions' | 'migrations';
}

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

export function SessionsPage({ navigate, live, snapshotTick, sessionId, migrationId, subview }: SessionsProps) {
  return subview === 'migrations'
    ? <MigrationsView navigate={navigate} live={live} snapshotTick={snapshotTick} migrationId={migrationId} />
    : <SessionsView navigate={navigate} live={live} snapshotTick={snapshotTick} sessionId={sessionId} />;
}

function SubviewTabs({ subview, navigate }: { subview: 'sessions' | 'migrations'; navigate: Navigate }) {
  return (
    <span data-subview={subview}>
      <Seg name="Sessions subview" value={subview}
        options={[{ value: 'sessions', label: 'Sessions' }, { value: 'migrations', label: 'Migrations' }]}
        onChange={value => navigate(value === 'migrations' ? '/activity/sessions/migrations' : '/activity/sessions')} />
    </span>
  );
}

/* ---------------- sessions ---------------- */

function SessionsView({ navigate, live, snapshotTick, sessionId }: SessionsProps) {
  const { resource: list, items, cursor, busy, loadMore } = usePagedList<SessionItem>('sessions:list', q => listSessions(q), [snapshotTick, live.reconcileTick]);
  const narrow = useMediaQuery('(max-width: 960px)');
  const selectedId = sessionId ?? items[0]?.id;
  const showList = !narrow || !sessionId;
  const listState = resolveSurfaceState(list, { isEmpty: page => page.items.length === 0 });

  return (
    <div data-surface="sessions" data-surface-state={listState} data-data-source={list.simulated ? 'fixture' : 'live'}>
      <div className="crumb">
        <h1>Sessions</h1>
        <SubviewTabs subview="sessions" navigate={navigate} />
      </div>
      {showList ? (
        <div className="layout">
          <div className="panel flush" data-surface="sessions-list" data-surface-state={listState}>
            {listState === 'loading' ? <SkeletonRows rows={5} /> :
              listState === 'empty' ? <EmptyState noun="sessions" body="No conversations are bound to the pool yet. Sessions appear when clients start talking through it." provenance="listSessions · 200" /> :
              !list.data ? <FailureBlock failure={list.failure!} noun="sessions" onRetry={list.reload} provenance="listSessions" /> :
              <>
                <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
                  <table>
                    <caption className="sr-only">Sessions</caption>
                    <thead><tr><th>Id</th><th>State</th><th>Context</th><th>Ownership</th><th>Updated</th></tr></thead>
                    <tbody>
                      {items.map(item => {
                        const badge = lifecycleBadge(item.state);
                        const href = `/activity/sessions/${encodeURIComponent(item.id)}`;
                        return (
                          <tr key={item.id} className={`clickable ${item.id === selectedId ? 'selected' : ''}`} aria-selected={item.id === selectedId} onClick={() => navigate(href)}>
                            <td className="mono" title={item.id}>{fmtId(item.id, 13)}</td>
                            <td><Badge tone={badge.tone} label={badge.label} title={badge.title} /></td>
                            <td className="mono" title={`contextQuality: ${item.contextQuality}`}>{item.contextQuality}</td>
                            <td className="mono" title={`ownershipQuality: ${item.ownershipQuality}`}>{item.ownershipQuality}</td>
                            <td className="mono" title={fmtDateTime(item.updatedAt)}>{fmtTime(item.updatedAt)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pager shown={items.length} total={list.data.total} nextCursor={cursor} onLoadMore={() => void loadMore()} loading={busy} />
              </>}
          </div>
          {(!narrow || sessionId) && selectedId ? <SessionDetailPanel key={selectedId} sessionId={selectedId} navigate={navigate} live={live} snapshotTick={snapshotTick} narrow={narrow} /> : null}
        </div>
      ) : null}
      {!showList && sessionId ? <SessionDetailPanel key={sessionId} sessionId={sessionId} navigate={navigate} live={live} snapshotTick={snapshotTick} narrow={narrow} /> : null}
      <ProvenanceFooter snapshot={list.data?.snapshotId} operation="listSessions · getSession" />
    </div>
  );
}

function SessionDetailPanel({ sessionId, navigate, live, snapshotTick, narrow }: { sessionId: string; navigate: Navigate; live: LiveSnapshot; snapshotTick: number; narrow: boolean }) {
  const detail = useResource<SessionDetail>(`sessions:detail:${sessionId}`, () => getSession(sessionId), [sessionId, snapshotTick, live.reconcileTick]);
  const data = detail.data;
  const state = resolveSurfaceState(detail);
  if (state === 'loading') return <div className="panel detail" data-surface="session-detail" data-surface-state="loading"><SkeletonRows rows={5} /></div>;
  if (!data) return <div className="panel detail" data-surface="session-detail" data-surface-state={detail.failure?.state ?? 'error'}><FailureBlock failure={detail.failure!} noun="session" onRetry={detail.reload} provenance="getSession" /></div>;
  const badge = lifecycleBadge(data.state);
  return (
    <div className="panel detail" data-surface="session-detail" data-surface-state="ready">
      <div className="d-head">
        {narrow ? <p style={{ marginBottom: 6 }}><a className="rowlink" href="/activity/sessions" onClick={event => { event.preventDefault(); navigate('/activity/sessions'); }}>← All sessions</a></p> : null}
        <h2>Session <Badge tone={badge.tone} label={badge.label} title={badge.title} /></h2>
        <div className="id">{data.id}{data.parentId ? ` · forked from ${fmtId(data.parentId, 8)}` : ''} · version {data.version} · updated {fmtDateTime(data.updatedAt)}</div>
      </div>
      <div className="d-section">
        <h3>State</h3>
        <KV rows={[
          ['Lifecycle', <span key="l" className="mono">{data.state}</span>],
          ['Context', <span key="c" className="mono" title="contextQuality">{data.contextQuality}</span>],
          ['Ownership', <span key="o" className="mono" title="ownershipQuality">{data.ownershipQuality}</span>],
          ['Version', String(data.version)],
        ]} />
      </div>
      <div className="d-section">
        <h3>Binding</h3>
        {data.binding ? (
          <KV rows={[
            ['Account', <a key="a" className="rowlink mono" href={`/accounts/${encodeURIComponent(data.binding!.account)}`} onClick={event => { event.preventDefault(); navigate(`/accounts/${encodeURIComponent(data.binding!.account)}`); }}>{data.binding!.account}</a>],
            ['State', <span key="s" className="mono">{data.binding.state}</span>],
            ['Version', String(data.binding.version)],
          ]} />
        ) : <p className="reason">Not bound to an account right now.</p>}
      </div>
      <div className="d-section">
        <h3>Turns</h3>
        {data.turns.length === 0 ? <p className="reason">No turns recorded.</p> : (
          <table>
            <thead><tr><th>Id</th><th>Operation</th><th>State</th><th>Updated</th></tr></thead>
            <tbody>{data.turns.map(turn => (
              <tr key={turn.id}><td className="mono" title={turn.id}>{fmtId(turn.id, 8)}</td><td className="mono">{turn.operation}</td><td className="mono">{turn.state}</td><td className="mono">{fmtTime(turn.updatedAt)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {data.recoveries.length ? (
        <div className="d-section">
          <h3>Recoveries</h3>
          <table>
            <thead><tr><th>Turn</th><th>From</th><th>To</th><th>Reason</th><th>Recovered</th></tr></thead>
            <tbody>{data.recoveries.map((recovery, index) => (
              <tr key={index}><td className="mono">{fmtId(recovery.turnId, 8)}</td><td className="mono">{recovery.previousState}</td><td className="mono">{recovery.recoveredState}</td><td className="mono">{recovery.reason}</td><td className="mono">{fmtTime(recovery.recoveredAt)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : null}
      <div className="d-section" style={{ paddingBottom: 14 }}>
        <h3>Linked records</h3>
        <p className="reason">
          <a className="rowlink" href={`/activity/usage?session=${encodeURIComponent(data.id)}`} onClick={event => { event.preventDefault(); navigate(`/activity/usage?session=${encodeURIComponent(data.id)}`); }}>Usage for this session →</a>
          {' · '}
          <a className="rowlink" href="/activity/sessions/migrations" onClick={event => { event.preventDefault(); navigate('/activity/sessions/migrations'); }}>Migrations ({data.migrations.length}) →</a>
        </p>
      </div>
    </div>
  );
}

/* ---------------- migrations ---------------- */

function MigrationsView({ navigate, live, snapshotTick, migrationId }: SessionsProps) {
  const { resource: list, items, cursor, busy, loadMore } = usePagedList<MigrationItem>('migrations:list', q => listMigrations(q), [snapshotTick, live.reconcileTick, live.accountsTick]);
  const narrow = useMediaQuery('(max-width: 960px)');
  const selectedId = migrationId ?? items[0]?.id;
  const showList = !narrow || !migrationId;
  const listState = resolveSurfaceState(list, { isEmpty: page => page.items.length === 0 });

  return (
    <div data-surface="migrations" data-surface-state={listState} data-data-source={list.simulated ? 'fixture' : 'live'}>
      <div className="crumb">
        <h1>Sessions</h1>
        <SubviewTabs subview="migrations" navigate={navigate} />
      </div>
      {showList ? (
        <div className="layout">
          <div className="panel flush" data-surface="migrations-list" data-surface-state={listState}>
            {listState === 'loading' ? <SkeletonRows rows={5} /> :
              listState === 'empty' ? <EmptyState noun="migrations" body="No recovery migrations yet. Migrations appear when a conversation needs to move between accounts." provenance="listMigrations · 200" /> :
              !list.data ? <FailureBlock failure={list.failure!} noun="migrations" onRetry={list.reload} provenance="listMigrations" /> :
              <>
                <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
                  <table>
                    <caption className="sr-only">Migrations</caption>
                    <thead><tr><th>Id</th><th>State</th><th>Route</th><th>Reason</th><th className="num">Tries</th><th>Updated</th></tr></thead>
                    <tbody>
                      {items.map(item => {
                        const badge = migrationBadge(item.state);
                        const href = `/activity/sessions/migrations/${encodeURIComponent(item.id)}`;
                        return (
                          <tr key={item.id} className={`clickable ${item.id === selectedId ? 'selected' : ''}`} aria-selected={item.id === selectedId} onClick={() => navigate(href)}>
                            <td className="mono" title={item.id}>{fmtId(item.id, 13)}</td>
                            <td><Badge tone={badge.tone} label={badge.label} title={badge.title} /></td>
                            <td className="mono">{fmtId(item.sourceAccount, 12)} → {item.targetAccount ? fmtId(item.targetAccount, 12) : '—'}</td>
                            <td className="mono">{item.reason}</td>
                            <td className="num">{item.attemptCount}</td>
                            <td className="mono" title={fmtDateTime(item.updatedAt)}>{fmtTime(item.updatedAt)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pager shown={items.length} total={list.data.total} nextCursor={cursor} onLoadMore={() => void loadMore()} loading={busy} />
              </>}
          </div>
          {(!narrow || migrationId) && selectedId ? <MigrationDetailPanel key={selectedId} migrationId={selectedId} navigate={navigate} live={live} snapshotTick={snapshotTick} narrow={narrow} /> : null}
        </div>
      ) : null}
      {!showList && migrationId ? <MigrationDetailPanel key={migrationId} migrationId={migrationId} navigate={navigate} live={live} snapshotTick={snapshotTick} narrow={narrow} /> : null}
      <ProvenanceFooter snapshot={list.data?.snapshotId} operation="listMigrations · getMigration" />
    </div>
  );
}

function MigrationDetailPanel({ migrationId, navigate, live, snapshotTick, narrow }: { migrationId: string; navigate: Navigate; live: LiveSnapshot; snapshotTick: number; narrow: boolean }) {
  const detail = useResource<MigrationDetail>(`migrations:detail:${migrationId}`, () => getMigration(migrationId), [migrationId, snapshotTick, live.reconcileTick, live.accountsTick]);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const data = detail.data;

  const recover = useCallback(async () => {
    if (!data) return;
    setPending(true); setNotice(null);
    try {
      const outcome = await runDomainMutation('recoverMigration', { path: { migrationId: data.id }, body: {}, ifMatch: `revision-${data.version}` });
      const result = outcome.data as { status?: string; domainStatus?: string };
      const status = result?.domainStatus ?? result?.status ?? 'succeeded';
      setNotice(status === 'recoverable'
        ? { tone: 'info', text: 'recoverMigration · still needs a manual step — review the history below.' }
        : { tone: 'ok', text: `Saved · recoverMigration · ${status}` });
      detail.reload();
    } catch (cause) {
      setNotice({ tone: 'bad', text: `Couldn't recover · ${stateForError(cause).message}` });
    } finally { setPending(false); }
  }, [data, detail]);

  const state = resolveSurfaceState(detail);
  if (state === 'loading') return <div className="panel detail" data-surface="migration-detail" data-surface-state="loading"><SkeletonRows rows={5} /></div>;
  if (!data) return <div className="panel detail" data-surface="migration-detail" data-surface-state={detail.failure?.state ?? 'error'}><FailureBlock failure={detail.failure!} noun="migration" onRetry={detail.reload} provenance="getMigration" /></div>;
  const badge = migrationBadge(data.state);
  const manual = data.state === 'manual-action';
  return (
    <div className="panel detail" data-surface="migration-detail" data-surface-state={manual ? 'recovery' : 'ready'}>
      <div className="d-head">
        {narrow ? <p style={{ marginBottom: 6 }}><a className="rowlink" href="/activity/sessions/migrations" onClick={event => { event.preventDefault(); navigate('/activity/sessions/migrations'); }}>← All migrations</a></p> : null}
        <h2>Migration <Badge tone={badge.tone} label={badge.label} title={badge.title} /></h2>
        <div className="id">{data.id} · version {data.version} · updated {fmtDateTime(data.updatedAt)}</div>
      </div>
      <Notice notice={notice} />
      {manual ? (
        <div className="why bad" role="status">
          <b>Needs a manual step.</b> The pool preserved the source binding and stopped automatic replay — your call whether to retry the migration with the current state.
          <div style={{ marginTop: 8 }}><button type="button" className="btn btn-sm btn-primary" data-action="recoverMigration" disabled={pending} onClick={() => void recover()}>{pending ? 'Recovering…' : 'Recover now'}</button></div>
        </div>
      ) : null}
      <div className="d-section">
        <h3>Route</h3>
        <KV rows={[
          ['Source', <a key="s" className="rowlink mono" href={`/accounts/${encodeURIComponent(data.sourceAccount)}`} onClick={event => { event.preventDefault(); navigate(`/accounts/${encodeURIComponent(data.sourceAccount)}`); }}>{data.sourceAccount}</a>],
          ['Target', data.targetAccount ? <a key="t" className="rowlink mono" href={`/accounts/${encodeURIComponent(data.targetAccount)}`} onClick={event => { event.preventDefault(); navigate(`/accounts/${encodeURIComponent(data.targetAccount!)}`); }}>{data.targetAccount}</a> : '—'],
          ['Reason', <span key="r" className="mono">{data.reason}</span>],
          ['Attempts', String(data.attemptCount)],
          ['Session', data.conversationId ? <a key="c" className="rowlink mono" href={`/activity/sessions/${encodeURIComponent(data.conversationId)}`} onClick={event => { event.preventDefault(); navigate(`/activity/sessions/${encodeURIComponent(data.conversationId!)}`); }}>{fmtId(data.conversationId, 13)}</a> : '—'],
        ]} />
      </div>
      <div className="d-section" style={{ paddingBottom: 14 }}>
        <h3>History</h3>
        {data.history.length === 0 ? <p className="reason">No state transitions recorded.</p> : (
          <ol className="trail">
            {data.history.map((step, index) => (
              <li key={index} className={index === data.history.length - 1 ? 'current' : ''}>
                <span className="seq">#{step.sequence}</span>
                <span className="tt">
                  <span className="mono">{step.from || '∅'} → {step.to}</span> · {step.reason} · {fmtTime(step.occurredAt)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
