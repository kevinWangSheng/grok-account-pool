import { useCallback, useEffect, useMemo, useState } from 'react';
import { downloadAttachment, listAuditEvents, stateForError } from '../api';
import { useResource, resolveSurfaceState } from '../hooks';
import type { AuditItem, Page } from '../types';
import { fmtDateTime, fmtId, fmtTime } from '../format';
import { EmptyState, FailureBlock, Pager, ProvenanceFooter, SkeletonRows } from '../components';
import type { LiveSnapshot, Navigate } from '../App';
import { Notice } from './Accounts';

interface AuditProps {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
}

export function AuditPage({ navigate, live, snapshotTick }: AuditProps) {
  // Account deep link from the account detail's Related resources (M10-T06
  // account-filtered audit collection: ?targetType=account&account=acct-…).
  const initialParams = useMemo(() => new URLSearchParams(location.search), []);
  const initialAccount = initialParams.get('account');
  const [action, setAction] = useState('');
  const [targetType, setTargetType] = useState(() => initialParams.get('targetType') ?? '');
  const [account, setAccount] = useState(initialAccount ?? '');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [extra, setExtra] = useState<AuditItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [acknowledgedAuditCount, setAcknowledgedAuditCount] = useState(live.auditNew);

  const query = useMemo(() => ({ limit: 50, ...(action ? { action } : {}), ...(targetType ? { targetType } : {}), ...(account ? { account } : {}) }), [action, targetType, account]);
  const list = useResource<Page<AuditItem>>(`audit:list:${JSON.stringify(query)}`, () => listAuditEvents(query), [snapshotTick, live.reconcileTick, query]);
  useEffect(() => { setExtra([]); setCursor(null); }, [query, snapshotTick, live.reconcileTick]);
  useEffect(() => { if (list.version) setCursor(list.data?.nextCursor ?? null); }, [list.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMore = useCallback(async () => {
    if (!cursor) return;
    setBusy(true);
    try {
      const outcome = await listAuditEvents({ ...query, cursor });
      setExtra(current => {
        const seen = new Set([...(list.data?.items ?? []), ...current].map(item => item.auditId));
        return [...current, ...outcome.data.items.filter(item => !seen.has(item.auditId))];
      });
      setCursor(outcome.data.nextCursor);
    } finally { setBusy(false); }
  }, [cursor, query, list.data]);

  const exportAudit = useCallback(async () => {
    setExporting(true); setNotice(null);
    try {
      const exportQuery: Record<string, string> = {};
      if (action) exportQuery.action = action;
      if (targetType) exportQuery.targetType = targetType;
      if (account) exportQuery.account = account;
      const { filename, blob } = await downloadAttachment('audit', exportQuery);
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = href; anchor.download = filename;
      document.body.append(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1_000);
      setNotice({ tone: 'ok', text: `Exported audit JSONL · ${filename}` });
    } catch (cause) {
      const mapped = stateForError(cause);
      setNotice({ tone: 'bad', text: mapped.problem?.code === 'export-limit-exceeded' ? 'Export exceeds the 10k-line / 25 MiB limit — narrow the filters and try again.' : `Couldn't export · ${mapped.message}` });
    } finally { setExporting(false); }
  }, [query]);

  const items = useMemo(() => [...(list.data?.items ?? []), ...extra], [list.data, extra]);
  const listState = resolveSurfaceState(list, { isEmpty: page => page.items.length === 0 });
  const newEvents = Math.max(0, live.auditNew - acknowledgedAuditCount);

  return (
    <div data-surface="audit" data-surface-state={listState} data-data-source={list.simulated ? 'fixture' : 'live'}>
      <div className="crumb">
        <h1>Log</h1>
        <span className="sub">Every protected change, as a cursor snapshot — unlike the event stream, this list does not live-append.</span>
      </div>

      <Notice notice={notice} />
      {newEvents > 0 ? (
        <div className="banner" role="status">
          <b>{newEvents} new event{newEvents === 1 ? '' : 's'} since this snapshot.</b>
          <p>The list below is a stable snapshot; reload to include the latest changes.</p>
          <button type="button" className="btn" onClick={() => { setAcknowledgedAuditCount(live.auditNew); list.reload(); }}>Reload snapshot</button>
        </div>
      ) : null}

      <div className="filters">
        {account ? (
          <span data-filter="account" className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium">
            account <span className="privacy-blur mono">{account}</span>
            <button type="button" aria-label="Clear account filter" data-action="clearAccountFilter" onClick={() => setAccount('')}>×</button>
          </span>
        ) : null}
        <div className="search">🔍<input aria-label="Filter by action" placeholder="action e.g. settings.update" value={action} onChange={event => setAction(event.target.value)} /></div>
        <div className="search">🔍<input aria-label="Filter by target type" placeholder="target type e.g. account" value={targetType} onChange={event => setTargetType(event.target.value)} /></div>
        <button type="button" className="btn" data-action="exportAuditEvents" disabled={exporting} onClick={() => void exportAudit()}>{exporting ? 'Exporting…' : 'Export JSONL'}</button>
        <span className="prov">limit 50 · cursor snapshot</span>
      </div>

      <div className="panel flush" data-surface="audit-list" data-surface-state={listState}>
        {listState === 'loading' ? <SkeletonRows rows={6} /> :
          listState === 'empty' ? <EmptyState noun="audit events" body="No audited changes in this window. Protected actions appear here after you make them." provenance="listAuditEvents · 200" /> :
          !list.data ? <FailureBlock failure={list.failure!} noun="audit events" onRetry={list.reload} provenance="listAuditEvents" /> :
          <>
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
              <table>
                <caption className="sr-only">Audit events</caption>
                <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead>
                <tbody>
                  {items.map(item => (
                    <tr key={item.auditId}>
                      <td className="mono" title={fmtDateTime(item.observedAt)}>{fmtTime(item.observedAt)}</td>
                      <td className="mono">{item.actorType}</td>
                      <td className="mono">{item.action}</td>
                      <td className="mono">{item.targetType}{item.targetPseudonym ? ` · ${fmtId(item.targetPseudonym, 12)}` : ''}</td>
                      <td className="mono reason" title={JSON.stringify(item.detail)}>{summarizeDetail(item.detail)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager shown={items.length} total={list.data.total} nextCursor={cursor} onLoadMore={() => void loadMore()} loading={busy} />
          </>}
      </div>
      <ProvenanceFooter snapshot={list.data?.snapshotId} operation="listAuditEvents" />
    </div>
  );
}

function summarizeDetail(detail: Record<string, unknown>): string {
  const entries = Object.entries(detail);
  if (!entries.length) return '—';
  return entries.slice(0, 3).map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`).join(' · ');
}
