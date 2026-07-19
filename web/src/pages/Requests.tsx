import { useCallback, useEffect, useMemo, useState } from 'react';
import { downloadAttachment, getRequest, listRequests, stateForError } from '../api';

function useDebouncedValue(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(value), ms); return () => window.clearTimeout(timer); }, [value, ms]);
  return debounced;
}
import { useMediaQuery, useResource, resolveSurfaceState, type Resource } from '../hooks';
import type { Page, RequestDetail, RequestItem } from '../types';
import { requestStateBadge } from '../copy';
import { fmtDateTime, fmtId, fmtTime } from '../format';
import { Badge, EmptyState, FailureBlock, Pager, ProvenanceFooter, SkeletonRows } from '../components';
import type { LiveSnapshot, Navigate } from '../App';
import { Notice } from './Accounts';

interface RequestsProps {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  requestId?: string;
}

const STATE_OPTIONS = ['', 'admitted', 'running', 'completed', 'cancelled', 'failed'];
const ROUTE_OPTIONS = ['', 'model', 'model-auxiliary', 'management'];

export function RequestsPage({ navigate, live, snapshotTick, requestId }: RequestsProps) {
  const [state, setState] = useState('');
  const [routeClass, setRouteClass] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput, 300);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [extraPages, setExtraPages] = useState<RequestItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const query = useMemo(() => ({
    limit: 50, sort: '-receivedAt',
    ...(state ? { state } : {}), ...(routeClass ? { routeClass } : {}),
    ...(search ? { search } : {}),
    ...(from ? { observedFrom: new Date(from).toISOString() } : {}),
    ...(to ? { observedTo: new Date(to).toISOString() } : {}),
  }), [state, routeClass, search, from, to]);

  const list = useResource<Page<RequestItem>>(`requests:list:${JSON.stringify(query)}`, () => listRequests(query), [snapshotTick, live.reconcileTick, query]);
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
      // export accepts only filter params (contract: no limit/sort/cursor)
      const exportQuery: Record<string, string> = {};
      if (state) exportQuery.state = state;
      if (routeClass) exportQuery.routeClass = routeClass;
      if (search) exportQuery.search = search;
      if (from) exportQuery.observedFrom = new Date(from).toISOString();
      if (to) exportQuery.observedTo = new Date(to).toISOString();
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
  }, [state, routeClass, search, from, to]);

  const items = useMemo(() => [...(list.data?.items ?? []), ...extraPages], [list.data, extraPages]);
  const narrow = useMediaQuery('(max-width: 960px)');
  const selectedId = requestId ?? items[0]?.id;
  const showList = !narrow || !requestId;
  const listState = resolveSurfaceState(list, { isEmpty: page => page.items.length === 0 });

  return (
    <div data-surface="requests" data-surface-state={listState} data-data-source={list.simulated ? 'fixture' : 'live'}>
      <div className="crumb">
        <h1>Requests</h1>
        <span className="sub">Content-free envelopes — ids, states, and output boundaries only; request content never appears here.</span>
      </div>

      <Notice notice={notice} />

      {showList ? (
        <>
          <div className="filters">
            <div className="search">🔍<input aria-label="Search requests" placeholder="Search id…" value={searchInput} onChange={event => setSearchInput(event.target.value)} /></div>
            <select aria-label="Filter by state" value={state} onChange={event => setState(event.target.value)}>
              {STATE_OPTIONS.map(option => <option key={option} value={option}>{option || 'All states'}</option>)}
            </select>
            <select aria-label="Filter by route class" value={routeClass} onChange={event => setRouteClass(event.target.value)}>
              {ROUTE_OPTIONS.map(option => <option key={option} value={option}>{option || 'All route classes'}</option>)}
            </select>
            <input aria-label="Observed from" type="datetime-local" value={from} onChange={event => setFrom(event.target.value)} />
            <input aria-label="Observed to" type="datetime-local" value={to} onChange={event => setTo(event.target.value)} />
            <button type="button" className="btn" data-action="exportRequests" disabled={exporting} onClick={() => void exportRequests()}>{exporting ? 'Exporting…' : 'Export JSONL'}</button>
            <span className="prov">limit 50 · cursor-paginated</span>
          </div>

          <div className="panel flush" data-surface="requests-list" data-surface-state={listState}>
            {listState === 'loading' ? <SkeletonRows rows={6} /> :
              listState === 'empty' ? <EmptyState noun="requests" body="No requests match this window. Requests appear here as soon as the pool serves traffic." provenance="listRequests · 200" /> :
              !list.data ? <FailureBlock failure={list.failure!} noun="requests" onRetry={list.reload} provenance="listRequests" /> :
              <>
                <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
                  <table>
                    <caption className="sr-only">Requests</caption>
                    <thead><tr><th>Id</th><th>Route class</th><th>State</th><th>Received</th></tr></thead>
                    <tbody>
                      {items.map(item => {
                        const badge = requestStateBadge(item.state);
                        const href = `/activity/requests/${encodeURIComponent(item.id)}`;
                        return (
                          <tr key={item.id} className={`clickable ${item.id === selectedId ? 'selected' : ''}`} aria-selected={item.id === selectedId} onClick={() => navigate(href)}>
                            <td className="mono" title={item.id}>{fmtId(item.id, 13)}</td>
                            <td className="mono">{item.routeClass}</td>
                            <td><Badge tone={badge.tone} label={badge.label} title={badge.title} /></td>
                            <td className="mono" title={fmtDateTime(item.receivedAt)}>{fmtTime(item.receivedAt)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pager shown={items.length} total={list.data.total} nextCursor={nextCursor} onLoadMore={() => void loadMore()} loading={loadingMore} />
              </>}
          </div>
          {/* Attempts render full-width below the request header (G2) — never inside a narrow panel. */}
          {(!narrow || requestId) && selectedId ? <RequestDetailPanel key={selectedId} requestId={selectedId} navigate={navigate} live={live} snapshotTick={snapshotTick} narrow={narrow} /> : null}
        </>
      ) : null}
      {!showList && requestId ? <RequestDetailPanel key={requestId} requestId={requestId} navigate={navigate} live={live} snapshotTick={snapshotTick} narrow={narrow} /> : null}
      <ProvenanceFooter snapshot={list.data?.snapshotId} operation="listRequests · getRequest" />
    </div>
  );
}

function RequestDetailPanel({ requestId, navigate, live, snapshotTick, narrow }: { requestId: string; navigate: Navigate; live: LiveSnapshot; snapshotTick: number; narrow: boolean }) {
  const detail = useResource<RequestDetail>(`requests:detail:${requestId}`, () => getRequest(requestId), [requestId, snapshotTick, live.reconcileTick]);
  const data = detail.data;
  const state = resolveSurfaceState(detail);

  if (state === 'loading') return <div className="panel detail" data-surface="request-detail" data-surface-state="loading"><SkeletonRows rows={5} /></div>;
  if (!data) return <div className="panel detail" data-surface="request-detail" data-surface-state={detail.failure?.state ?? 'error'}><FailureBlock failure={detail.failure!} noun="request" onRetry={detail.reload} provenance="getRequest" /></div>;

  const badge = requestStateBadge(data.state);
  return (
    <div className="panel detail full" data-surface="request-detail" data-surface-state="ready">
      <div className="d-head">
        {narrow ? <p style={{ marginBottom: 6 }}><a className="rowlink" href="/activity/requests" onClick={event => { event.preventDefault(); navigate('/activity/requests'); }}>← All requests</a></p> : null}
        <h2>Request <span className="mono" style={{ fontSize: 12 }}>{fmtId(data.id, 13)}</span> <Badge tone={badge.tone} label={badge.label} title={badge.title} /></h2>
        <div className="id">{data.id} · {data.routeClass} · received {fmtDateTime(data.receivedAt)}</div>
      </div>

      <div className="d-section">
        <h3>Attempts</h3>
        {data.attempts.length === 0 ? <p className="reason" style={{ paddingBottom: 8 }}>No attempts recorded for this request.</p> : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
            <table>
              <thead><tr><th>#</th><th>State</th><th>Account</th><th>Failure</th><th>Output boundary</th><th>Side effects</th><th>Started</th></tr></thead>
              <tbody>
                {data.attempts.map(attempt => (
                  <tr key={attempt.id}>
                    <td className="num">{attempt.ordinal}</td>
                    <td><Badge tone={requestStateBadge(attempt.state).tone} label={attempt.state} title={`state: ${attempt.state}`} /></td>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>{attempt.account ? <a className="rowlink" href={`/accounts/${encodeURIComponent(attempt.account)}`} onClick={event => { event.preventDefault(); navigate(`/accounts/${encodeURIComponent(attempt.account!)}`); }}>{attempt.account}</a> : '—'}</td>
                    <td className="mono">{attempt.failureClass ?? '—'}</td>
                    <td className="mono" title={`outputBoundary: ${attempt.outputBoundary}`}>{attempt.outputBoundary}</td>
                    <td className="mono" title={`sideEffectState: ${attempt.sideEffectState}`}>{attempt.sideEffectState}</td>
                    <td className="mono">{fmtTime(attempt.startedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data.attempts.some(attempt => attempt.sideEffectState !== 'none' && attempt.sideEffectState !== 'unknown') ? (
          <p className="reason" style={{ padding: '8px 0' }}>A side effect may have occurred — check the session and migration trail before retrying.</p>
        ) : null}
      </div>

      <div className="d-section">
        <h3>Timeline</h3>
        {data.timelineCompleteness === 'retention-gap' ? (
          <div className="banner" role="status" data-completeness="retention-gap">
            <b>Part of this history has aged out of retention.</b>
            <p>What remains below is the complete retained trail.</p>
          </div>
        ) : null}
        {data.timeline.length === 0 ? <p className="reason" style={{ paddingBottom: 8 }}>No retained events for this request.</p> : (
          <ol className="trail">
            {data.timeline.map(event => (
              <li key={event.id} className={event.causalEventId ? '' : 'current'}>
                <span className="seq">#{event.sequence}</span>
                <span className="tt">
                  <span className="mono">{event.type}</span> · {fmtTime(event.occurredAt)}
                  {event.causalEventId ? <span className="causal"> ↳ caused by {fmtId(event.causalEventId, 8)}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        )}
        {data.turnId ? <p style={{ padding: '0 16px 12px' }}><a className="rowlink" href={`/activity/sessions`} onClick={event => { event.preventDefault(); navigate('/activity/sessions'); }}>Related sessions →</a></p> : null}
      </div>
    </div>
  );
}
