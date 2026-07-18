import { Component, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import {
  LiveCoordinator, cacheSize, cachedSnapshot, loadDomainView, loadSnapshot, reconcileMutation, runDomainMutation, runDomainRead, stateForError,
} from './api';
import type {
  AccountView, DomainItem, DomainView, FoundationSnapshot, LiveConnectionState, Problem, RouteDefinition, SharedStateKind, SourceQuality,
} from './types';

const routes: RouteDefinition[] = [
  { path: '/', label: 'Overview', owner: 'M11-T01', description: 'Know whether the pool is safe to leave running and what needs attention.' },
  { path: '/accounts', label: 'Accounts', owner: 'M11-T02', description: 'Keep enough healthy, authorized capacity available for incoming work.' },
  { path: '/requests', label: 'Requests', owner: 'M11-T03', description: 'Trace privacy-safe request outcomes, retries, failures, and migrations.' },
  { path: '/sessions', label: 'Sessions', owner: 'M11-T03', description: 'Understand conversation bindings, continuity, forks, and recovery state.' },
  { path: '/usage', label: 'Usage', owner: 'M11-T03', description: 'Explain consumption, quota headroom, and the quality of every estimate.' },
  { path: '/recovery', label: 'Recovery', owner: 'M11-T03', description: 'Resolve interrupted migrations and work that requires human judgment.' },
  { path: '/settings', label: 'Settings', owner: 'M11-T04', description: 'Change runtime behavior with validation, revision checks, and clear impact.' },
  { path: '/backups', label: 'Backups', owner: 'M11-T04', description: 'Protect local state and run an exact, preflighted restore when needed.' },
  { path: '/diagnostics', label: 'Diagnostics', owner: 'M11-T04', description: 'Check readiness, compatibility, dependencies, audit, and safe support data.' },
];

const navigationGroups = [
  { label: 'Operate', paths: ['/', '/accounts'] },
  { label: 'Investigate', paths: ['/requests', '/sessions', '/usage', '/recovery'] },
  { label: 'Maintain', paths: ['/settings', '/backups', '/diagnostics'] },
] as const;

function RouteIcon({ path }: { path: string }) {
  const icon: Record<string, ReactNode> = {
    '/': <><path d="M4 13h5V4H4zM13 20h7V9h-7z" /><path d="M4 17h5M13 5h7" /></>,
    '/accounts': <><circle cx="9" cy="8" r="3" /><path d="M3.5 20a5.5 5.5 0 0 1 11 0M17 8h4M19 6v4M16 15h5" /></>,
    '/requests': <><path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5" /></>,
    '/sessions': <><path d="M6 5h12v10H9l-3 3zM9 9h6M9 12h4" /></>,
    '/usage': <><path d="M4 19V9M10 19V4M16 19v-7M22 19H2" /></>,
    '/recovery': <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M18.5 12a7 7 0 0 0-12-4M5.5 12a7 7 0 0 0 12 4" /></>,
    '/settings': <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1" /></>,
    '/backups': <><path d="M4 7h16v13H4zM7 4h10l3 3M8 11h8M8 15h5" /></>,
    '/diagnostics': <><path d="M3 12h4l2-6 4 12 2-6h6" /><circle cx="12" cy="12" r="10" /></>,
  };
  return <svg className="nav-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{icon[path]}</svg>;
}

const stateCopy: Record<Exclude<SharedStateKind, 'ready' | 'empty' | 'partial' | 'stale' | 'unknown'>, { code: string; title: string; detail: string }> = {
  loading: { code: 'SYNC / LOADING', title: 'Reading pool state', detail: 'Waiting for a validated, versioned management snapshot…' },
  error: { code: 'API / ERROR', title: 'Management plane unavailable', detail: 'The management request failed without a safe committed replacement.' },
  conflict: { code: 'STATE / CONFLICT', title: 'Committed state changed', detail: 'The rejected change was rolled back. Refresh before trying again.' },
  disconnected: { code: 'LINK / DISCONNECTED', title: 'Management transport disconnected', detail: 'Committed state is preserved while the same-origin connection is unavailable.' },
  retrying: { code: 'LINK / RETRYING', title: 'Retrying a bounded request', detail: 'The current committed snapshot remains authoritative during retry.' },
  forbidden: { code: 'POLICY / FORBIDDEN', title: 'Request protection rejected access', detail: 'No protected value was exposed. Refresh protection metadata before retrying.' },
  terminal: { code: 'SCHEMA / TERMINAL', title: 'This management state cannot continue', detail: 'The API version, schema, or resource state requires an explicit recovery path.' },
};

class ApplicationErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('M11 application boundary', error.name, info.componentStack ? 'component-stack-redacted' : 'no-stack'); }
  render() { return this.state.error ? <div className="fatal-boundary" role="alert"><span className="state-code">UI / BOUNDARY</span><h1>Control room rendering stopped</h1><p>No management data was written. Reload the same route to recover.</p><button type="button" onClick={() => location.reload()}>Reload application</button></div> : this.props.children; }
}

function QualityBadge({ value }: { value: SourceQuality | { quality?: string; freshness?: string; source?: string } }) {
  const quality = value.quality ?? 'unknown'; const freshness = value.freshness ?? 'missing';
  return <span className={`quality quality--${quality}`} title={`Source: ${value.source ?? 'declared in record'}`}>{quality === 'unknown' ? 'unknown source' : `${quality} · ${freshness}`}</span>;
}

function Metric({ eyebrow, value, detail, tone = 'normal' }: { eyebrow: string; value: string; detail: string; tone?: 'normal' | 'warn' }) {
  return <article className={`metric metric--${tone}`}><span>{eyebrow}</span><strong>{value}</strong><small>{detail}</small><i aria-hidden="true" /></article>;
}

function AccountRow({ account }: { account: AccountView }) {
  const quota = account.quota.value == null ? '—' : `${account.quota.value}%`;
  return <tr><td><span className={`status-dot status-dot--${account.health}`} aria-hidden="true" /><strong>{account.label}</strong><small>{account.id}</small></td><td><span className="state-chip">{account.state}</span></td><td>{account.health}</td><td><strong>{quota}</strong><QualityBadge value={account.quota} /></td><td><a className="row-action" href={`/accounts/${encodeURIComponent(account.id)}`}>Open <span aria-hidden="true">↗</span></a></td></tr>;
}

function StatePanel({ state, message, retry }: { state: keyof typeof stateCopy; message?: string; retry: () => void }) {
  const copy = stateCopy[state];
  return <section className={`state-panel state-panel--${state}`} role={state === 'loading' || state === 'retrying' ? 'status' : 'alert'} aria-live="polite"><span className={state === 'loading' || state === 'retrying' ? 'radar' : 'state-glyph'} aria-hidden="true" /><span className="state-code">{copy.code}</span><h2>{copy.title}</h2><p>{message || copy.detail}</p>{state !== 'loading' && <button type="button" onClick={retry}>{state === 'forbidden' ? 'Refresh protection' : 'Retry snapshot'}</button>}</section>;
}

function Overview({ snapshot }: { snapshot: FoundationSnapshot }) {
  const observed = snapshot.dashboard.capacity.observedAt ? new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date(snapshot.dashboard.capacity.observedAt)) : 'not observed';
  const [pool, setPool] = useState<unknown>(null);
  const attention = snapshot.dashboard.accounts.attention;
  const healthy = snapshot.health.ready && attention === 0 && (snapshot.dashboard.requests.errorRate ?? 0) <= 2;
  return <>
    {snapshot.state !== 'ready' && snapshot.state !== 'empty' && <section className={`condition-banner condition-banner--${snapshot.state}`} role="status"><strong>{snapshot.state.toUpperCase()}</strong><span>{snapshot.state === 'partial' ? `Unavailable surfaces: ${snapshot.unavailable.join(', ')}` : snapshot.state === 'unknown' ? 'One or more sources are explicitly unknown.' : 'Signals are stale; source and observation time remain visible.'}</span></section>}
    <section className="transport-strip" aria-label="Management transport metadata"><span><b>Schema</b> {snapshot.metadata.openapi.version}</span><span><b>Endpoints</b> {snapshot.metadata.registry.endpoints.length}</span><span><b>Transport</b> {snapshot.metadata.transport.status}</span><span><b>Protection</b> active</span></section>
    <section className="hero-grid" aria-label="Pool summary">
      <div className="hero-copy"><p>Pool assessment · snapshot {snapshot.dashboard.snapshotId}</p><span className={`assessment-mark assessment-mark--${healthy ? 'calm' : 'attention'}`}>{healthy ? 'No immediate action' : `${attention} item${attention === 1 ? '' : 's'} need attention`}</span><h2>{healthy ? 'The pool is safe to leave running.' : 'The pool is running, with work to review.'}</h2><p className="hero-detail"><strong>{snapshot.dashboard.accounts.active} / {snapshot.dashboard.accounts.total}</strong> accounts carrying traffic · capacity observed {observed}</p><div className="capacity-line"><QualityBadge value={snapshot.dashboard.capacity} /><a href={attention ? '/accounts' : '/diagnostics'}>{attention ? 'Review account attention' : 'View readiness evidence'} <span aria-hidden="true">→</span></a></div></div>
      <div className="dial" aria-label={`${snapshot.dashboard.capacity.value ?? 0} percent capacity available`} style={{ '--dial': `${snapshot.dashboard.capacity.value ?? 0}%` } as React.CSSProperties}><span>{snapshot.dashboard.capacity.value ?? '—'}</span><small>% headroom</small></div>
    </section>
    <section className="metric-grid" aria-label="Key metrics"><Metric eyebrow="ACTIVE SESSIONS" value={snapshot.dashboard.sessions.active == null ? 'unknown' : String(snapshot.dashboard.sessions.active)} detail="bound conversations" /><Metric eyebrow="REQUESTS / HOUR" value={snapshot.dashboard.requests.lastHour == null ? 'unknown' : String(snapshot.dashboard.requests.lastHour)} detail="all model routes" /><Metric eyebrow="ERROR RATE" value={snapshot.dashboard.requests.errorRate == null ? 'unknown' : `${snapshot.dashboard.requests.errorRate}%`} detail="rolling 60 minutes" tone={(snapshot.dashboard.requests.errorRate ?? 0) > 2 ? 'warn' : 'normal'} /><Metric eyebrow="NEEDS ATTENTION" value={String(snapshot.dashboard.accounts.attention)} detail="accounts with action" tone={snapshot.dashboard.accounts.attention ? 'warn' : 'normal'} /></section>
    <section className="accounts-panel"><div className="section-heading"><div><p className="kicker">Capacity roster · current bounded page</p><h2>Accounts carrying the pool</h2><p>Authorization, health, and usable quota determine whether each account can accept work.</p></div><div className="workspace-actions"><button type="button" onClick={() => void runDomainRead('getPool').then(setPool)}>Inspect scheduler pool</button><a className="primary-action" href="/accounts">Manage accounts <span aria-hidden="true">→</span></a></div></div>{pool !== null && <div className="inspection-panel" aria-live="polite"><p className="kicker">Live M10 detail · getPool</p><pre>{JSON.stringify(pool, null, 2)}</pre></div>}{snapshot.accounts.items.length === 0 ? <div className="empty-state"><span>0 accounts</span><h3>No accounts in this snapshot</h3><p>{snapshot.state === 'partial' ? 'The account surface is unavailable; the dashboard snapshot remains visible.' : 'The pool currently has no configured accounts.'}</p><a href="/accounts">Add the first account</a></div> : <div className="table-scroll"><table><caption className="sr-only">Configured pool accounts</caption><thead><tr><th>Account</th><th>State</th><th>Health</th><th>Quota</th><th><span className="sr-only">Action</span></th></tr></thead><tbody>{snapshot.accounts.items.map(account => <AccountRow key={account.id} account={account} />)}</tbody></table></div>}</section>
  </>;
}

function Confirmation({ title, phrase, detail, returnFocus, onCancel, onConfirm }: { title: string; phrase: string; detail: string; returnFocus?: HTMLElement | null; onCancel: () => void; onConfirm: () => void }) {
  const [typed, setTyped] = useState(''); const cancel = useRef<HTMLButtonElement>(null); const dialog = useRef<HTMLElement>(null); const previous = useRef<HTMLElement | null>(null);
  useEffect(() => { previous.current = returnFocus ?? document.activeElement as HTMLElement | null; cancel.current?.focus(); return () => previous.current?.focus(); }, [returnFocus]);
  const cancelAndRestore = () => { const target = previous.current; onCancel(); requestAnimationFrame(() => target?.focus({ preventScroll: true })); };
  const keys = (event: React.KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); cancelAndRestore(); return; } if (event.key !== 'Tab' || !dialog.current) return; const controls = [...dialog.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), a[href]')]; if (!controls.length) return; const first = controls[0]; const last = controls.at(-1)!; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } };
  return <div className="modal-shade" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) cancelAndRestore(); }}><section ref={dialog} className="confirmation" role="alertdialog" aria-modal="true" aria-labelledby="confirmation-title" aria-describedby="confirmation-detail" onKeyDown={keys}><span className="state-code">DESTRUCTIVE / EXACT SCOPE</span><h2 id="confirmation-title">{title}</h2><p id="confirmation-detail">{detail}</p><label>Type <strong>{phrase}</strong> to confirm<input value={typed} onChange={event => setTyped(event.target.value)} autoComplete="off" /></label><div><button ref={cancel} type="button" onClick={cancelAndRestore}>Cancel</button><button className="danger-action" type="button" disabled={typed !== phrase} onClick={onConfirm}>Confirm exact operation</button></div></section></div>;
}

function OAuthCallback() {
  const [result, setResult] = useState('Completing authorization…');
  useEffect(() => { const query = new URLSearchParams(location.search); const body = { state: query.get('state'), code: query.get('code'), error: query.get('error') }; void runDomainMutation('completeAuthorization', { body, ifMatch: 'revision-0' }).then(() => { history.replaceState({}, '', '/accounts'); setResult('Authorization completed. Continue to the account workspace.'); }).catch(cause => { history.replaceState({}, '', '/accounts'); setResult(stateForError(cause).message); }); }, []);
  return <section className="state-panel" role="status" aria-live="polite"><span className="state-code">OAUTH / CALLBACK</span><h2>Authorization handoff</h2><p>{result}</p><a className="primary-action" href="/accounts">Continue to accounts</a></section>;
}

function DomainRow({ item, route, onAction, onInspect }: { item: DomainItem; route: RouteDefinition; onAction: (operation: string, item: DomainItem, source: HTMLButtonElement) => void; onInspect: (operation: string, item: DomainItem) => void }) {
  const accountActions = item.state === 'removed' ? [] : [
    ...(['disabled', 'draining'].includes(item.state) ? [['updateAccount', 'Enable']] : []),
    ...(['enabled', 'draining'].includes(item.state) ? [['disableAccount', 'Disable']] : []),
    ...(item.state === 'enabled' ? [['drainAccount', 'Drain']] : []),
    ['labelAccount', 'Set managed label'], ['priorityAccount', 'Priority 10'], ['weightAccount', 'Weight 2'],
    ['refreshAccountAuthorization', 'Refresh authorization'], ['reauthorizeAccount', 'Reauthorize'],
    ...(item.state === 'disabled' ? [['removeAccount', 'Remove']] : []),
  ];
  const actions = route.path === '/accounts' ? accountActions : route.path === '/recovery' && item.state !== 'succeeded' ? [['recoverMigration', 'Recover safely']] : [];
  const reads: Record<string, Array<[string, string]>> = { '/accounts': [['getAccount', 'Inspect account'], ['getQuotaHistory', 'Quota history']], '/requests': [['getRequest', 'Inspect request'], ['getRequestTimeline', 'Open timeline']], '/sessions': [['getSession', 'Inspect session']], '/recovery': [['getMigration', 'Inspect migration']], '/backups': [['getBackupStatus', 'Check backup status']] };
  return <article className={`record-card record-card--${item.state}`} id={item.id}>
    <header><div><span className="record-id">{item.id}</span><h3>{item.label}</h3></div><span className={`state-chip state-chip--${item.state}`}>{item.state}</span></header>
    <p>{item.detail}</p>
    <dl>{item.meta.map(meta => <div key={meta.label}><dt>{meta.label}</dt><dd>{meta.value}{meta.quality && <QualityBadge value={meta} />}</dd></div>)}</dl>
    {((reads[route.path]?.length ?? 0) + actions.length > 0) && <footer><div className="record-reads">{reads[route.path]?.map(([operation, label]) => <button key={operation} type="button" onClick={() => onInspect(operation, item)}>{label}</button>)}</div><div className="record-actions">{actions.map(([operation, label]) => <button className={operation === 'removeAccount' ? 'text-danger' : ''} key={operation} type="button" onClick={event => onAction(operation, item, event.currentTarget)}>{label}</button>)}</div></footer>}
  </article>;
}

function UsageAlternative({ view }: { view: DomainView }) {
  if (!view.items.length) return null;
  const max = Math.max(...view.items.map((_, index) => view.items.length - index));
  return <section className="analytics-block" aria-labelledby="usage-chart-title"><div className="analytics-visual"><p className="kicker">Observed usage groups</p><h3 id="usage-chart-title">Where the pool is spending capacity</h3><p>Visual proportions support comparison. Exact values and source quality remain available in the table.</p><div className="bar-chart" role="img" aria-label={`${view.items.length} usage groups; exact values and quality are available in the adjacent table`}>{view.items.map((item, index) => <div key={item.id}><span>{item.label}</span><i style={{ '--bar': `${Math.max(28, ((max - index) / max) * 100)}%` } as React.CSSProperties} /><b>{item.state}</b></div>)}</div></div><div className="table-scroll" tabIndex={0} aria-label="Scrollable usage table"><table><caption>Tabular alternative for usage groups</caption><thead><tr><th>Group</th><th>State or quality</th><th>Detail</th></tr></thead><tbody>{view.items.map(item => <tr key={item.id}><td>{item.label}</td><td>{item.state}</td><td>{item.detail}</td></tr>)}</tbody></table></div></section>;
}

function DomainWorkspace({ route, pathname }: { route: RouteDefinition; pathname: string }) {
  const [view, setView] = useState<DomainView | null>(null); const [state, setState] = useState<SharedStateKind>('loading'); const [message, setMessage] = useState('');
  const [search, setSearch] = useState(new URLSearchParams(location.search).get('search') ?? ''); const [notice, setNotice] = useState(''); const [confirm, setConfirm] = useState<{ title: string; phrase: string; detail: string; operation: string; item?: DomainItem; confirmation?: string } | null>(null);
  const [setting, setSetting] = useState('32'); const [validation, setValidation] = useState('');
  const [inspection, setInspection] = useState<{ operationId: string; title: string; value: unknown } | null>(null);
  const [oauth, setOauth] = useState<{ workflowId: string; status: string; launchUrl?: string; expiresAt?: string } | null>(null);
  const [restoreId, setRestoreId] = useState<string | null>(() => sessionStorage.getItem('grok-pool.restore-id'));
  const actionTrigger = useRef<HTMLElement | null>(null);
  const load = useCallback(async () => { setState(view ? 'retrying' : 'loading'); try { const next = await loadDomainView(pathname, search ? { search } : {}); setView(next); setState(next.state); setMessage(''); } catch (cause) { const failure = stateForError(cause); setState(failure.state); setMessage(failure.message); } }, [pathname, search, view]);
  useEffect(() => { void load(); }, [pathname]);

  const loadMore = async () => {
    if (!view?.nextCursor) return;
    setNotice('Loading the next bounded cursor page…');
    try {
      const next = await loadDomainView(pathname, { ...(search ? { search } : {}), cursor: view.nextCursor });
      const seen = new Set(view.items.map(item => item.id));
      setView({ ...next, items: [...view.items, ...next.items.filter(item => !seen.has(item.id))] });
      setState(next.state); setMessage(''); setNotice(`Loaded ${next.items.length} records from the next bounded page; duplicate cursors suppressed.`);
    } catch (cause) {
      const failure = stateForError(cause); setState(failure.state); setMessage(failure.message); setNotice('The next cursor page was rejected.');
    }
  };

  const mutate = async (operation: string, item?: DomainItem) => {
    const destructive = operation === 'removeAccount' || operation === 'confirmRestore';
    if (operation === 'confirmRestore' && !confirm) {
      const backup = item ?? view?.items[0]; if (!backup) { setNotice('No validated backup is available for restore preflight.'); return; }
      setNotice('Running signed restore preflight…');
      try { const preflight = await runDomainMutation('preflightRestore', { body: { backupId: backup.id, effect: 'replace-active-state' }, ifMatch: backup.revision ?? 'revision-1' }) as { confirmation?: string; restoreId?: string }; if (!preflight.confirmation) throw new Error('Restore preflight did not return a confirmation'); if (preflight.restoreId) { sessionStorage.setItem('grok-pool.restore-id', preflight.restoreId); setRestoreId(preflight.restoreId); } const phrase = `RESTORE ${backup.id}`; setConfirm({ title: 'Replace current pool state?', phrase, detail: 'The signed preflight is tied to this exact backup. Impact: writer pause, atomic data replacement, and coordinated restart.', operation, item: backup, confirmation: preflight.confirmation }); setNotice('Preflight passed; exact typed confirmation is required.'); } catch (cause) { const failure = stateForError(cause); setState(failure.state); setMessage(failure.message); setNotice('Restore preflight rejected.'); } return;
    }
    if (destructive && !confirm) { const phrase = `REMOVE ${item?.label}`; setConfirm({ title: `Remove ${item?.label}?`, phrase, detail: 'This removes routing eligibility and the account record after owning-service checks.', operation, item }); return; }
    setNotice('Submitting protected operation…');
    try {
      const operationId = ['drainAccount', 'disableAccount', 'labelAccount', 'priorityAccount', 'weightAccount'].includes(operation) ? 'updateAccount' : operation;
      const body = operation === 'drainAccount' ? { operation: 'drain' } : operation === 'disableAccount' ? { operation: 'disable' } : operation === 'labelAccount' ? { label: 'Managed account' } : operation === 'priorityAccount' ? { priority: 10 } : operation === 'weightAccount' ? { weight: 2 } : operation === 'updateAccount' ? { operation: 'enable' }
        : operation === 'startAuthorization' ? { returnPath: '/accounts' } : operation === 'createBackup' ? {}
          : operation === 'updateSettings' ? { changes: { 'management.pageSize': Number(setting) } }
            : operation === 'confirmRestore' ? { confirmation: confirm?.confirmation } : ['reauthorizeAccount', 'refreshAccountAuthorization', 'recoverMigration'].includes(operation) ? {} : undefined;
      const result = await runDomainMutation(operationId, { path: item ? { accountId: item.id, migrationId: item.id } : {}, body, ifMatch: item?.revision ?? (operation === 'updateSettings' ? view?.items[0]?.revision ?? 'revision-0' : 'revision-1') }) as Record<string, unknown> | string;
      if (typeof result === 'string') { const blob = new Blob([result], { type: operationId.includes('Diagnostics') ? 'application/json' : 'application/jsonl' }); const href = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = href; anchor.download = operationId === 'downloadDiagnostics' ? 'grok-pool-diagnostics.json' : 'grok-pool-export.jsonl'; document.body.append(anchor); anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(href), 1_000); }
      const auditId = typeof result === 'object' && result && typeof result.auditId === 'string' ? result.auditId : 'not applicable';
      if ((operationId === 'startAuthorization' || operationId === 'reauthorizeAccount') && typeof result === 'object' && result && typeof result.workflowId === 'string') setOauth({ workflowId: result.workflowId, status: String(result.status ?? 'pending'), launchUrl: typeof result.launchUrl === 'string' ? result.launchUrl : undefined, expiresAt: typeof result.expiresAt === 'string' ? result.expiresAt : undefined });
      if (operationId === 'confirmRestore' && typeof result === 'object' && result && typeof result.restoreId === 'string') { sessionStorage.setItem('grok-pool.restore-id', result.restoreId); setRestoreId(result.restoreId); setInspection({ operationId: 'confirmRestore', title: 'Restore handoff accepted', value: result }); }
      setNotice(`Committed · ${operationId} · audit ${auditId}`); setConfirm(null); await load();
    } catch (cause) { const failure = stateForError(cause); setState(failure.state); setMessage(failure.message); setNotice('Rejected change rolled back to committed state.'); setConfirm(null); }
  };

  const inspect = async (operationId: string, item?: DomainItem) => {
    setNotice(`Reading ${operationId}…`);
    const path: Record<string, string> = item ? { accountId: item.id, requestId: item.id, sessionId: item.id, migrationId: item.id, backupId: item.id, restoreId: item.id, authorizationId: item.id } : {};
    try { const value = await runDomainRead(operationId, { path, query: operationId === 'getQuotaHistory' ? { account: item?.id ?? '' } : operationId === 'listAuditEvents' ? { limit: 50 } : {} }); setInspection({ operationId, title: item?.label ?? route.label, value }); setNotice(`Loaded · ${operationId}`); }
    catch (cause) { const failure = stateForError(cause); setMessage(failure.message); setNotice(`Rejected · ${operationId}`); }
  };

  const inspectAuthorization = async () => { if (!oauth) return; const value = await runDomainRead('getAuthorizationStatus', { path: { authorizationId: oauth.workflowId } }) as Record<string, unknown>; setOauth(current => current ? { ...current, status: String(value.status ?? current.status) } : current); setInspection({ operationId: 'getAuthorizationStatus', title: 'OAuth authorization status', value }); };
  const cancelAuthorization = async () => { if (!oauth) return; const result = await runDomainMutation('cancelAuthorization', { path: { authorizationId: oauth.workflowId }, ifMatch: 'revision-1' }) as Record<string, unknown>; setOauth(current => current ? { ...current, status: String(result.domainStatus ?? 'cancelled') } : current); setNotice('Committed · cancelAuthorization'); };

  const submitSearch = (event: React.FormEvent) => { event.preventDefault(); const url = new URL(location.href); if (search) url.searchParams.set('search', search); else url.searchParams.delete('search'); history.replaceState({}, '', url); void load(); };
  const saveSetting = async () => { const numeric = Number(setting); if (!Number.isInteger(numeric) || numeric < 1 || numeric > 200) { setValidation('Enter a whole number from 1 through 200. The committed value remains unchanged.'); return; } setValidation(''); await mutate('updateSettings'); };
  const heading = `${route.label} workspace`;
  if (state === 'loading') return <StatePanel state="loading" retry={() => void load()} />;
  if (!view || ['error', 'conflict', 'disconnected', 'retrying', 'forbidden', 'terminal'].includes(state)) return <StatePanel state={state as keyof typeof stateCopy} message={message} retry={() => void load()} />;
  return <section className="domain-workspace" aria-labelledby="route-stage-title" data-domain-operation={view.operationId}>
    <header className="domain-hero"><div><p className="kicker">{route.owner} · {view.operationId}</p><h2 id="route-stage-title">{heading}</h2><p>{route.description}</p><small className="domain-summary">{view.summary}</small></div><div className="domain-source"><span className={`signal signal--${view.simulated ? 'simulated' : 'live'}`} aria-hidden="true" /><strong>{view.simulated ? 'SIMULATED DOMAIN DATA' : 'LIVE M10 DATA'}</strong><small>{view.source}</small><span>{view.snapshotId}</span></div></header>
    {(state === 'partial' || state === 'stale' || state === 'unknown') && <section className={`condition-banner condition-banner--${state}`} role="status"><strong>{state.toUpperCase()}</strong><span>{state === 'unknown' ? 'Unknown values remain unknown and are not treated as zero.' : state === 'stale' ? `Snapshot observed ${view.observedAt ?? 'at an unknown time'}; mutations require a current revision.` : 'Some sources are outside retention or temporarily unavailable.'}</span></section>}
    {notice && <div className="operation-notice" role="status">{notice}</div>}
    <section className="metric-grid domain-metrics" aria-label={`${route.label} summary metrics`}>{view.metrics.map(metric => <article className="metric" key={metric.label}><span>{metric.label}</span><strong>{metric.value}</strong><small>{metric.detail}</small>{metric.quality && <QualityBadge value={metric} />}</article>)}</section>
    <section className="workspace-tools" aria-label={`${route.label} tools`}>
      {['/accounts', '/requests', '/sessions', '/recovery'].includes(route.path) && <form role="search" onSubmit={submitSearch}><label htmlFor="workspace-search">Search {route.label.toLowerCase()}</label><input id="workspace-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Safe identifiers and states" /><button type="submit">Apply server filter</button></form>}
      <div className="workspace-actions">
        {route.path === '/accounts' && <button className="primary-action" type="button" onClick={() => void mutate('startAuthorization')}>Add account with OAuth</button>}
        {route.path === '/requests' && <button type="button" onClick={() => void mutate('exportRequests')}>Export content-free JSONL</button>}
        {route.path === '/backups' && <><button type="button" onClick={() => void mutate('createBackup')}>Create validated backup</button><button className="danger-action" type="button" onClick={event => { actionTrigger.current = event.currentTarget; void mutate('confirmRestore'); }}>Restore from selected backup</button>{restoreId && <button type="button" onClick={() => void inspect('getRestoreStatus', { id: restoreId, label: 'Restore status', state: 'running', detail: 'Durable restore handoff', meta: [] })}>Check restore status</button>}</>}
        {route.path === '/diagnostics' && <button type="button" onClick={() => void mutate('downloadDiagnostics')}>Download redacted diagnostics</button>}
        {route.path === '/diagnostics' && <><button type="button" onClick={() => void inspect('getReadiness')}>Check readiness</button><button type="button" onClick={() => void inspect('listAuditEvents')}>Load audit events</button><button type="button" onClick={() => void mutate('exportAuditEvents')}>Export audit JSONL</button></>}
        {route.path === '/usage' && <button type="button" onClick={() => void inspect('getUsage')}>Inspect usage totals</button>}
      </div>
    </section>
    {oauth && <section className="preflight-panel oauth-task" aria-labelledby="oauth-workflow-title"><div><p className="kicker">Account authorization · resumable task</p><h3 id="oauth-workflow-title">Authorization {oauth.status}</h3><p>The pool will not use this account until the provider handoff completes and the identity passes validation.</p><small>{oauth.workflowId} · expires {oauth.expiresAt ?? 'unknown'}</small></div><div className="workspace-actions"><a className="primary-action" href={oauth.launchUrl ?? `/api/management/v1/oauth/authorizations/${oauth.workflowId}/launch`} target="_blank" rel="noopener noreferrer">Open authorization provider</a><button type="button" onClick={() => void inspectAuthorization()}>Refresh workflow status</button><button type="button" onClick={() => void cancelAuthorization()}>Cancel authorization</button></div></section>}
    {route.path === '/settings' && <section className="settings-editor" aria-labelledby="settings-editor-title"><div><p className="kicker">Validated change · {view.items[0]?.revision ?? 'current revision'}</p><h3 id="settings-editor-title">Edit management page size</h3><p>Changes are checked against the latest committed revision. A rejected edit stays visible so it can be corrected without losing context.</p></div><div><label htmlFor="management-page-size">Rows per page<span>Whole number from 1 through 200</span><input id="management-page-size" inputMode="numeric" value={setting} aria-describedby={validation ? 'setting-error' : undefined} aria-invalid={Boolean(validation)} onChange={event => setSetting(event.target.value)} /></label><button className="primary-action" type="button" onClick={() => void saveSetting()}>Save with revision check</button>{validation && <p id="setting-error" className="field-error" role="alert">{validation}</p>}</div></section>}
    {route.path === '/backups' && <section className="preflight-panel restore-brief"><div><p className="kicker">Restore safety brief · selected scope</p><h3>{view.items[0]?.label ?? 'No backup selected'}</h3><p>Restore is a coordinated system operation, not a file replacement. A fresh preflight and exact confirmation are required.</p></div><dl><div><dt>Validation</dt><dd>M09 checks integrity before confirmation</dd></div><div><dt>Compatibility</dt><dd>Selected record declares schema support</dd></div><div><dt>Impact</dt><dd>Writer pause, atomic replacement, restart</dd></div><div><dt>Recovery</dt><dd>Durable handoff journal tracks progress</dd></div></dl></section>}
    {route.path === '/usage' && <UsageAlternative view={view} />}
    {inspection && <section className="inspection-panel" aria-live="polite" aria-labelledby="inspection-title"><div><div><p className="kicker">Live M10 detail · {inspection.operationId}</p><h3 id="inspection-title">{inspection.title}</h3></div><button type="button" onClick={() => setInspection(null)} aria-label="Close detail">Close</button></div><pre>{JSON.stringify(inspection.value, null, 2)}</pre></section>}
    <div className="records-heading"><div><p className="kicker">Current result</p><h3>{view.items.length} {route.label.toLowerCase()} record{view.items.length === 1 ? '' : 's'}</h3></div>{view.observedAt && <small>Observed {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(view.observedAt))}</small>}</div>
    {view.items.length === 0 ? <div className="empty-state"><span>0 results</span><h3>No {route.label.toLowerCase()} in this bounded result</h3><p>Filters and source state remain visible. No fixed slots or placeholder records were synthesized.</p></div> : <section className="record-grid" aria-label={`${route.label} records`}>{view.items.map(item => <DomainRow key={item.id} item={item} route={route} onAction={(operation, selected, source) => { actionTrigger.current = source; void mutate(operation, selected); }} onInspect={(operation, selected) => void inspect(operation, selected)} />)}</section>}
    {view.nextCursor && <button className="load-more" type="button" onClick={() => void loadMore()}>Load next bounded page</button>}
    {confirm && <Confirmation {...confirm} returnFocus={actionTrigger.current} onCancel={() => setConfirm(null)} onConfirm={() => void mutate(confirm.operation, confirm.item)} />}
  </section>;
}

function ControlRoom() {
  const [pathname, setPathname] = useState(location.pathname); const [snapshot, setSnapshot] = useState<FoundationSnapshot | null>(() => cachedSnapshot()); const [state, setState] = useState<SharedStateKind>(() => cachedSnapshot()?.state ?? 'loading'); const [problem, setProblem] = useState<Problem | null>(null); const [message, setMessage] = useState(''); const [liveState, setLiveState] = useState<LiveConnectionState>('connecting'); const [liveSequence, setLiveSequence] = useState(-1); const [liveDetail, setLiveDetail] = useState(''); const retryCount = useRef(0); const main = useRef<HTMLElement>(null);
  const oauthCallback = pathname === '/oauth/callback'; const routeRoot = pathname === '/' ? '/' : `/${pathname.split('/').filter(Boolean)[0] ?? ''}`; const route = routes.find(item => item.path === routeRoot) ?? null;
  const load = useCallback(async (mode: 'initial' | 'manual' | 'reconcile' = 'manual') => { if (!snapshot && mode === 'initial') setState('loading'); else if (mode !== 'reconcile') setState('retrying'); const controller = new AbortController(); try { const request = () => loadSnapshot(controller.signal); const next = snapshot ? await reconcileMutation({ committed: snapshot, optimistic: snapshot, publish: setSnapshot, commit: request }) : await request(); retryCount.current = 0; setProblem(null); setMessage(''); setSnapshot(next); setState(next.state); } catch (cause) { const failure = stateForError(cause); setProblem(failure.problem); setMessage(failure.message); setState(failure.state); if (failure.state === 'retrying' && retryCount.current < 1) { retryCount.current += 1; window.setTimeout(() => { void load('reconcile'); }, 300); } } return () => controller.abort(); }, [snapshot]);
  useEffect(() => { void load('initial'); }, []);
  useEffect(() => { const coordinator = new LiveCoordinator({ state: (next, detail = '') => { setLiveState(next); setLiveDetail(detail); }, event: event => setLiveSequence(event.sequence), reconcile: () => { void load('reconcile'); } }); return coordinator.start(); }, []);
  useEffect(() => { const pop = () => { setPathname(location.pathname); window.setTimeout(() => main.current?.focus(), 0); }; addEventListener('popstate', pop); return () => removeEventListener('popstate', pop); }, []);
  useEffect(() => { document.title = `${oauthCallback ? 'OAuth callback' : route?.label ?? 'Not found'} · Grok Pool Control Room`; }, [route, oauthCallback]);
  useEffect(() => { const shortcut = (event: KeyboardEvent) => { const target = event.target as HTMLElement | null; if (event.key.toLowerCase() === 'r' && !event.metaKey && !event.ctrlKey && !event.altKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '')) { event.preventDefault(); void load('manual'); } }; addEventListener('keydown', shortcut); return () => removeEventListener('keydown', shortcut); }, [load]);
  const navigate = (event: React.MouseEvent<HTMLAnchorElement>, path: string) => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); if (path !== location.pathname) history.pushState({}, '', path); setPathname(path); window.setTimeout(() => main.current?.focus(), 0); };
  const navigation = useMemo(() => navigationGroups.map(group => <section className="nav-group" key={group.label} aria-labelledby={`nav-${group.label.toLowerCase()}`}><p id={`nav-${group.label.toLowerCase()}`}>{group.label}</p>{group.paths.map(path => {
    const item = routes.find(candidate => candidate.path === path)!;
    return <a key={item.path} href={item.path} aria-current={routeRoot === item.path ? 'page' : undefined} className={routeRoot === item.path ? 'active' : ''} onClick={event => navigate(event, item.path)}><RouteIcon path={item.path} /><span>{item.label}</span></a>;
  })}</section>), [routeRoot]);
  return <div className="control-room" data-cache-size={cacheSize()} data-state={state} data-snapshot-id={snapshot?.dashboard.snapshotId ?? ''}>
    <a className="skip-link" href="#main">Skip to {oauthCallback ? 'OAuth callback' : route?.label ?? 'page'} content</a>
    <aside className="rail" aria-label="Primary navigation"><div className="brand"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span><div><strong>Poolhouse</strong><small>Local Grok operations</small></div></div><nav>{navigation}</nav><div className="rail-foot"><span className={`signal signal--${liveState}`} aria-hidden="true" /><div><strong>{liveState}</strong><small>{liveSequence < 0 ? 'awaiting cursor' : `event #${liveSequence}`}</small></div></div></aside>
    <main id="main" tabIndex={-1} ref={main}><header className="topbar"><div><p className="kicker">Local management · {snapshot?.metadata.compatibility.apiVersion ?? 'connecting'}</p><h1>{oauthCallback ? 'OAuth callback' : route?.label ?? 'Route not found'}</h1></div><div className="top-actions"><span className={`readiness readiness--${snapshot?.health.status ?? 'loading'}`}><i aria-hidden="true" />{snapshot?.health.ready ? 'Ready' : snapshot?.health.status ?? 'Connecting'}</span><button type="button" className="command" onClick={() => void load('manual')} aria-label="Refresh"><kbd>R</kbd><span>Refresh</span></button></div></header>
      {(liveState === 'gap' || liveState === 'overflow' || liveState === 'disconnected' || liveState === 'retrying') && <section className={`live-banner live-banner--${liveState}`} role="status"><strong>LIVE / {liveState.toUpperCase()}</strong><span>{liveDetail || 'The event stream is reconnecting with its last accepted cursor.'}</span><button type="button" onClick={() => void load('reconcile')}>Reconcile snapshot</button></section>}
      {oauthCallback ? <OAuthCallback /> : !route ? <StatePanel state="terminal" message={`No management route exists for ${pathname}.`} retry={() => { history.replaceState({}, '', '/'); setPathname('/'); }} /> : state === 'loading' ? <StatePanel state="loading" retry={() => void load()} /> : !snapshot || ['error', 'conflict', 'disconnected', 'retrying', 'forbidden', 'terminal'].includes(state) ? <StatePanel state={state as keyof typeof stateCopy} message={message || problem?.title} retry={() => void load()} /> : route.path === '/' ? <Overview snapshot={snapshot} /> : <DomainWorkspace route={route} pathname={pathname} />}
    </main>
  </div>;
}

export default function App() { return <ApplicationErrorBoundary><ControlRoom /></ApplicationErrorBoundary>; }
