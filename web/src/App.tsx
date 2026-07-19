import { Component, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import {
  LiveCoordinator, getAuthorizationStatus, loadMetadata, runDomainMutation, stateForError,
} from './api';
import { invalidateRouteCache, routeCacheSize } from './hooks';
import { toggleTheme, currentTheme } from './theme';
import type { LiveConnectionState, LiveEvent, OAuthWorkflow } from './types';
import { fmtClock } from './format';
import { PoolPage } from './pages/Pool';
import { ActivityPage, type ActivityScope } from './pages/Activity';
import { SystemPage } from './pages/System';
import { OAuthCallbackPage } from './pages/OAuthCallback';
import { StateBlock } from './components';

/* ---------------- router (REDESIGN_V2 §2 — 3 tabs) ---------------- */

export interface RouteMatch {
  name: 'pool' | 'activity' | 'system' | 'oauth-callback' | 'not-found';
  accountId?: string;
  scope?: ActivityScope;
  requestId?: string;
  sessionId?: string;
  migrationId?: string;
  systemView?: 'settings' | 'backups' | 'diagnostics';
  sessionsSubview?: 'sessions' | 'migrations';
  /** Old-route deep links resolve to their new home + a client redirect (301 semantics). */
  redirectTo?: string;
}

export function matchRoute(pathname: string): RouteMatch {
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return { name: 'pool' };
  if (parts[0] === 'oauth' && parts[1] === 'callback') return { name: 'oauth-callback' };

  // Pool + account detail (detail is a first-class route; opens as a drawer beside
  // the table on desktop, full-screen on narrow).
  if (parts[0] === 'accounts') {
    return parts[1] ? { name: 'pool', accountId: parts[1] } : { name: 'pool', redirectTo: '/' };
  }

  // Activity (new home for Requests / Sessions / Usage / Log).
  if (parts[0] === 'activity') {
    const sub = parts[1];
    if (!sub) return { name: 'activity', scope: 'requests', redirectTo: '/activity/requests' };
    if (sub === 'requests') return { name: 'activity', scope: 'requests', requestId: parts[2] };
    if (sub === 'sessions') {
      if (parts[2] === 'migrations') return { name: 'activity', scope: 'sessions', sessionsSubview: 'migrations', migrationId: parts[3] };
      return { name: 'activity', scope: 'sessions', sessionsSubview: 'sessions', sessionId: parts[2] };
    }
    if (sub === 'usage') return { name: 'activity', scope: 'usage' };
    if (sub === 'log') return { name: 'activity', scope: 'log' };
    return { name: 'not-found' };
  }

  if (parts[0] === 'system') {
    const view = parts[1] === 'backups' || parts[1] === 'diagnostics' ? parts[1] : 'settings';
    return { name: 'system', systemView: view };
  }

  // --- old routes → new IA (client redirect; deep links preserved, content correct
  // immediately since the target match is returned alongside redirectTo) ---
  if (parts[0] === 'requests') return { name: 'activity', scope: 'requests', requestId: parts[1], redirectTo: parts[1] ? `/activity/requests/${encodeURIComponent(parts[1])}` : '/activity/requests' };
  if (parts[0] === 'sessions') {
    if (parts[1] === 'migrations') return { name: 'activity', scope: 'sessions', sessionsSubview: 'migrations', migrationId: parts[2], redirectTo: parts[2] ? `/activity/sessions/migrations/${encodeURIComponent(parts[2])}` : '/activity/sessions/migrations' };
    return { name: 'activity', scope: 'sessions', sessionsSubview: 'sessions', sessionId: parts[1], redirectTo: parts[1] ? `/activity/sessions/${encodeURIComponent(parts[1])}` : '/activity/sessions' };
  }
  if (parts[0] === 'usage') return { name: 'activity', scope: 'usage', redirectTo: '/activity/usage' };
  if (parts[0] === 'audit') return { name: 'activity', scope: 'log', redirectTo: '/activity/log' };

  return { name: 'not-found' };
}

const NAV: Array<{ route: string; label: string; match: (route: RouteMatch) => boolean }> = [
  { route: '/', label: 'Pool', match: route => route.name === 'pool' },
  { route: '/activity/requests', label: 'Activity', match: route => route.name === 'activity' },
  { route: '/system/settings', label: 'System', match: route => route.name === 'system' },
];

export interface Navigate {
  (path: string, options?: { replace?: boolean }): void;
}

export const useNavigation = (setPathname: (value: string) => void): Navigate => useCallback((path, options = {}) => {
  if (options.replace) history.replaceState({}, '', path);
  else if (path !== location.pathname + location.search) history.pushState({}, '', path);
  setPathname(location.pathname + location.search);
}, [setPathname]);

/* ------------- OAuth workflow persistence (F4) ------------- */

const OAUTH_STORAGE_KEY = 'grok-pool.oauth-workflow';

export function readStoredWorkflow(): OAuthWorkflow | null {
  try {
    const raw = sessionStorage.getItem(OAUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OAuthWorkflow;
    return typeof parsed?.workflowId === 'string' ? parsed : null;
  } catch { return null; }
}

export function storeWorkflow(workflow: OAuthWorkflow | null): void {
  try {
    if (workflow) sessionStorage.setItem(OAUTH_STORAGE_KEY, JSON.stringify(workflow));
    else sessionStorage.removeItem(OAUTH_STORAGE_KEY);
  } catch { /* storage unavailable */ }
}

/* ------------- error boundary ------------- */

class ApplicationErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('M11 application boundary', error.name, info.componentStack ? 'component-stack-redacted' : 'no-stack'); }
  render() {
    return this.state.error
      ? <div className="fatal-boundary" role="alert"><h1>Control room rendering stopped</h1><p>No management data was written. Reload the same route to recover.</p><button type="button" className="btn" onClick={() => location.reload()}>Reload application</button></div>
      : this.props.children;
  }
}

/* ------------- live context ------------- */

export interface LiveSnapshot {
  state: LiveConnectionState;
  detail: string;
  cursor: string | null;
  events: LiveEvent[];
  eventCount: number;
  auditNew: number;
  /** Bumped when account-affecting events arrive (debounced) — pages reload. */
  accountsTick: number;
  /** Bumped when a gap/overflow forces full reconciliation. */
  reconcileTick: number;
}

const ACCOUNT_EVENT_PATTERN = /^(account\.|scheduler\.|recovery\.|conversation\.)/;

/* ------------- shell ------------- */

function Shell({ route, attention, live, onToggleTheme, onRefresh, onAddAccount, navigate }: {
  route: RouteMatch;
  attention: { count: number; loadedNote: boolean };
  live: LiveSnapshot;
  onToggleTheme: () => void;
  onRefresh: () => void;
  onAddAccount: () => void;
  navigate: Navigate;
}) {
  const liveState = live.state === 'live' ? 'connected' : live.state === 'disconnected' ? 'disconnected' : 'reconnecting';
  const lastEventAt = live.events[0]?.occurredAt;
  return (
    <div className="bar">
      <a className="brand" href="/" onClick={event => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); navigate('/'); } }}>
        <span className="brand-mark" aria-hidden="true">G</span>grok-pool
      </a>
      <nav className="tabs" aria-label="Primary">
        {NAV.map(item => (
          <a key={item.route} href={item.route} data-nav={item.route} className={item.match(route) ? 'active' : ''} aria-current={item.match(route) ? 'page' : undefined}
            onClick={event => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); navigate(item.route); } }}>
            {item.label}
            {item.route === '/' && attention.count > 0 ? <span className="n" title={attention.loadedNote ? 'on loaded accounts' : undefined}>{attention.count}</span> : null}
          </a>
        ))}
      </nav>
      <div className="bar-right">
        <span className="statusline" data-live-state={liveState} data-live-cursor={live.cursor ?? ''} title={`live · evt ${live.eventCount} · ${lastEventAt ? fmtClock(lastEventAt) : '—'}`}>
          <span className={`dot ${liveState}`} aria-hidden="true" />
          {liveState === 'connected' ? 'live' : liveState} · evt {live.eventCount} · {lastEventAt ? fmtClock(lastEventAt) : '—'}
        </span>
        <button type="button" className="btn" data-action="refresh" title="Refresh snapshot (R)" onClick={onRefresh}>Refresh</button>
        <button type="button" className="btn" aria-label="Toggle color theme" onClick={onToggleTheme}>◐</button>
        <button type="button" className="btn btn-primary" data-action="startAuthorization" onClick={onAddAccount}>+ Add account</button>
      </div>
    </div>
  );
}

/* ------------- app ------------- */

function ControlRoom() {
  const [pathname, setPathname] = useState(() => location.pathname + location.search);
  const route = useMemo(() => matchRoute(location.pathname), [pathname]);
  const navigate = useNavigation(setPathname);
  const main = useRef<HTMLElement>(null);
  const [, setTheme] = useState(currentTheme);
  const [gate, setGate] = useState<{ state: 'ok' } | { state: 'terminal' | 'permission-denied'; message: string }>({ state: 'ok' });
  const [live, setLive] = useState<LiveSnapshot>({ state: 'connecting', detail: '', cursor: null, events: [], eventCount: 0, auditNew: 0, accountsTick: 0, reconcileTick: 0 });
  const [oauth, setOauth] = useState<OAuthWorkflow | null>(() => readStoredWorkflow());
  const [attention, setAttention] = useState<{ count: number; loadedNote: boolean }>({ count: 0, loadedNote: false });
  const [snapshotTick, setSnapshotTick] = useState(0);
  const accountEventTimer = useRef<number | null>(null);
  const firstNavigation = useRef(true);

  // boot gate: contract/protection incompatibility is a terminal surface
  useEffect(() => {
    let cancelled = false;
    loadMetadata().then(() => { if (!cancelled) setGate({ state: 'ok' }); }).catch(cause => {
      if (cancelled) return;
      const mapped = stateForError(cause);
      if (mapped.state === 'permission-denied') setGate({ state: 'permission-denied', message: mapped.message });
      else setGate({ state: 'terminal', message: mapped.message });
    });
    return () => { cancelled = true; };
  }, []);

  // Old-route deep links (301 semantics): resolve to the new home, keep the query string.
  useEffect(() => {
    if (route.redirectTo && route.redirectTo !== location.pathname) navigate(route.redirectTo + location.search, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.redirectTo, pathname]);

  // popstate → rerender + focus main
  useEffect(() => {
    const pop = () => { setPathname(location.pathname + location.search); window.setTimeout(() => main.current?.focus(), 0); };
    addEventListener('popstate', pop);
    return () => removeEventListener('popstate', pop);
  }, []);

  useEffect(() => {
    const activityTitle = route.scope === 'requests' ? 'Requests' : route.scope === 'sessions' ? (route.sessionsSubview === 'migrations' ? 'Migrations' : 'Sessions') : route.scope === 'usage' ? 'Usage' : 'Log';
    const titles: Record<RouteMatch['name'], string> = { pool: 'Pool', activity: `Activity · ${activityTitle}`, system: 'System', 'oauth-callback': 'OAuth callback', 'not-found': 'Route not found' };
    document.title = `${titles[route.name]} · grok-pool`;
    // Move focus only after client-side navigations, never on initial load —
    // otherwise the skip link is unreachable by Tab from the top of the page.
    if (firstNavigation.current) { firstNavigation.current = false; return; }
    window.setTimeout(() => main.current?.focus(), 0);
  }, [route, pathname]);

  // R key = refresh snapshot for current page (disabled while typing or while a modal is open)
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key.toLowerCase() === 'r' && !event.metaKey && !event.ctrlKey && !event.altKey
        && !['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '')
        && !document.querySelector('[role="alertdialog"], [role="dialog"]')) {
        event.preventDefault();
        setSnapshotTick(tick => tick + 1);
      }
    };
    addEventListener('keydown', shortcut);
    return () => removeEventListener('keydown', shortcut);
  }, []);

  // live subscription
  useEffect(() => {
    const coordinator = new LiveCoordinator({
      state: (next, detail = '') => setLive(current => ({ ...current, state: next, detail })),
      event: event => {
        setLive(current => {
          const events = [event, ...current.events].slice(0, 50);
          return { ...current, state: 'live', cursor: event.cursor, events, eventCount: Math.max(current.eventCount, event.sequence), auditNew: event.type === 'audit.mutation' ? current.auditNew + 1 : current.auditNew };
        });
        if (ACCOUNT_EVENT_PATTERN.test(event.type)) {
          if (accountEventTimer.current !== null) window.clearTimeout(accountEventTimer.current);
          accountEventTimer.current = window.setTimeout(() => setLive(current => ({ ...current, accountsTick: current.accountsTick + 1 })), 400);
        }
      },
      reconcile: () => {
        invalidateRouteCache();
        setLive(current => ({ ...current, reconcileTick: current.reconcileTick + 1 }));
      },
    });
    return coordinator.start();
  }, []);

  const startAuthorization = useCallback(async (accountId?: string) => {
    const operation = accountId ? 'reauthorizeAccount' : 'startAuthorization';
    const outcome = await runDomainMutation(operation, {
      path: accountId ? { accountId } : {},
      body: accountId ? {} : { returnPath: '/' },
    });
    const body = outcome.data as { workflowId?: string; status?: string; launchUrl?: string; expiresAt?: string };
    if (body?.workflowId) {
      const workflow = { workflowId: body.workflowId, status: body.status ?? 'pending', launchUrl: body.launchUrl ?? null, expiresAt: body.expiresAt ?? null, accountId: accountId ?? null };
      storeWorkflow(workflow);
      setOauth(workflow);
    }
    return outcome;
  }, []);

  const cancelAuthorization = useCallback(async () => {
    if (!oauth) return;
    const outcome = await runDomainMutation('cancelAuthorization', { path: { authorizationId: oauth.workflowId } });
    const body = outcome.data as { domainStatus?: string; status?: string };
    const next = { ...oauth, status: body?.domainStatus ?? body?.status ?? 'cancelled' };
    storeWorkflow(next);
    setOauth(next);
  }, [oauth]);

  // Manual copy-code completion: x.ai shows a code the operator pastes back. The
  // code lives only in the in-flight request (and briefly in the card's own input
  // state) — it is never written to storage, the URL, or logs.
  const completeWithCode = useCallback(async (code: string) => {
    if (!oauth) return;
    await runDomainMutation('completeAuthorization', { body: { workflowId: oauth.workflowId, code }, ifMatch: 'revision-0' });
    const next = { ...oauth, status: 'consumed' };
    storeWorkflow(null);
    setOauth(next);
    setLive(current => ({ ...current, accountsTick: current.accountsTick + 1 }));
  }, [oauth]);

  const dismissWorkflow = useCallback(() => { storeWorkflow(null); setOauth(null); }, []);

  // Poll an in-flight authorization so cross-tab completion updates the card.
  useEffect(() => {
    if (!oauth || !['pending', 'exchanging'].includes(oauth.status)) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const outcome = await getAuthorizationStatus(oauth.workflowId);
        if (cancelled) return;
        const status = String((outcome.data as { status?: string }).status ?? oauth.status);
        if (status !== oauth.status) {
          if (['consumed', 'completed'].includes(status)) {
            storeWorkflow(null);
            setOauth(null);
            setLive(current => ({ ...current, accountsTick: current.accountsTick + 1 }));
            return;
          }
          const next = { ...oauth, status };
          storeWorkflow(next);
          setOauth(next);
        }
      } catch { /* status read is best-effort */ }
    };
    const timer = window.setInterval(() => void poll(), 2_000);
    void poll();
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [oauth]);

  // polite live region: announce connectivity transitions and mutation results
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    if (live.state === 'disconnected') setAnnouncement('Live connection lost — the proxy keeps serving traffic; reconnecting.');
    else if (live.state === 'live') setAnnouncement(current => current ? 'Live connection restored.' : current);
  }, [live.state]);

  const bareRoute = route.name === 'oauth-callback';

  if (gate.state !== 'ok') {
    return (
      <div className="app">
        <main>
          <div className="panel" data-surface="foundation" data-surface-state={gate.state} style={{ maxWidth: 560, margin: '48px auto' }}>
            <StateBlock kind={gate.state} tone="bad" glyph="⛔"
              title={gate.state === 'terminal' ? "This UI can't talk to this service version" : "This action isn't allowed right now"}
              body={`${gate.message}${gate.state === 'terminal' ? ' This is final — upgrade the UI or the service so their versions match.' : ' Refresh to get a new request-protection token.'}`}
              actions={gate.state === 'permission-denied' ? [{ label: 'Refresh', primary: true, onClick: () => location.reload() }] : undefined}
              provenance="getCompatibility · getProtection · getOpenApi" />
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="app" data-cache-size={routeCacheSize()}>
      <a className="skip-link" href="#main">Skip to main content</a>
      {!bareRoute ? (
        <Shell route={route} attention={attention} live={live} navigate={navigate}
          onToggleTheme={() => setTheme(toggleTheme())}
          onRefresh={() => setSnapshotTick(tick => tick + 1)}
          onAddAccount={() => void startAuthorization().catch(() => { /* surfaced on pages */ })} />
      ) : null}
      <main id="main" tabIndex={-1} ref={main}>
        <div className="sr-only" role="status" aria-live="polite">{announcement}</div>
        {route.name !== 'oauth-callback' && oauth ? (
          <OAuthCard workflow={oauth} onCancel={() => void cancelAuthorization()} onDismiss={dismissWorkflow} onComplete={completeWithCode}
            onStartOver={() => { dismissWorkflow(); void startAuthorization(oauth.accountId ?? undefined).catch(() => {}); }} />
        ) : null}
        {(live.state === 'gap' || live.state === 'overflow') && (
          <div className="live-banner" role="status">
            <b>{live.state === 'gap' ? 'Live updates gap' : 'Live updates overflow'}</b>
            <p>{live.detail || 'The event stream is resynchronizing; the snapshot was reloaded.'}</p>
          </div>
        )}
        {route.name === 'oauth-callback' ? <OAuthCallbackPage navigate={navigate} /> :
          route.name === 'not-found' ? (
            <div className="panel" data-surface="route" data-surface-state="terminal">
              <StateBlock kind="terminal" tone="bad" glyph="⛔" title="No management route exists"
                body={`${location.pathname} is not a management page. Nothing was changed.`}
                actions={[{ label: 'Back to Pool', primary: true, onClick: () => navigate('/', { replace: true }) }]} />
            </div>
          ) :
          route.name === 'pool' ? <PoolPage navigate={navigate} live={live} snapshotTick={snapshotTick} startAuthorization={startAuthorization} setAttention={setAttention} accountId={route.accountId} /> :
          route.name === 'activity' ? <ActivityPage navigate={navigate} live={live} snapshotTick={snapshotTick} scope={route.scope ?? 'requests'} requestId={route.requestId} sessionId={route.sessionId} migrationId={route.migrationId} sessionsSubview={route.sessionsSubview} /> :
          <SystemPage navigate={navigate} live={live} snapshotTick={snapshotTick} view={route.systemView ?? 'settings'} />}
      </main>
    </div>
  );
}

function OAuthCard({ workflow, onCancel, onDismiss, onStartOver, onComplete }: { workflow: OAuthWorkflow; onCancel: () => void; onDismiss: () => void; onStartOver: () => void; onComplete: (code: string) => Promise<void> }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const expires = workflow.expiresAt ? Math.max(0, Math.round((Date.parse(workflow.expiresAt) - now) / 1000)) : null;
  const countdown = expires === null ? null : `${String(Math.floor(expires / 60)).padStart(2, '0')}:${String(expires % 60).padStart(2, '0')}`;
  const launch = workflow.launchUrl ?? `/api/management/v1/oauth/authorizations/${workflow.workflowId}/launch`;
  // The countdown reaching zero flips the card to expired immediately; the
  // server-side status poll and sweep confirm it shortly after (G13 — never a
  // frozen 00:00).
  const status = (workflow.status === 'pending' || workflow.status === 'exchanging') && expires === 0 ? 'expired' : workflow.status;
  const active = status === 'pending' || status === 'exchanging';
  const succeeded = ['consumed', 'completed'].includes(status);
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "Copy sign-in link": the same-origin launch URL carries only the pseudonymous
  // workflowId (never the OAuth state), stays re-consumable while the workflow is
  // pending, and 303-redirects to x.ai — so it can be opened in a different browser
  // profile to authorize a different pooled account.
  const [copied, setCopied] = useState(false);
  const [revealLink, setRevealLink] = useState<string | null>(null);
  const copyLink = async () => {
    const shareUrl = new URL(launch, location.origin).href;
    try { await navigator.clipboard.writeText(shareUrl); setCopied(true); setRevealLink(null); window.setTimeout(() => setCopied(false), 2000); }
    catch { setRevealLink(shareUrl); }
  };
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = code.trim();
    if (!value || submitting) return;
    setSubmitting(true); setError(null);
    // Clear the entered code immediately; it must not linger in component state.
    try { await onComplete(value); setCode(''); }
    catch (cause) { setError(stateForError(cause).message); }
    finally { setSubmitting(false); }
  };
  const statusCopy: Record<string, string> = {
    cancelled: 'Authorization cancelled — the account was not added.',
    denied: 'The provider denied this sign-in.',
    expired: 'This authorization expired before sign-in completed.',
    failed: 'The provider handoff failed.',
  };
  return (
    <section className={`oauth-card ${active ? '' : succeeded ? 'done' : 'failed'}`} data-surface="oauth-workflow" data-surface-state={active || succeeded ? 'ready' : 'recovery'} data-oauth-workflow={workflow.workflowId} aria-label={`Authorization ${status}`}>
      <span aria-hidden="true">{active ? '⏳' : succeeded ? '⚡' : '⛔'}</span>
      <div className="txt">
        {/* Action-first headline (G13); the plain status + timer are secondary, never a frozen 00:00. */}
        <strong>{active ? 'Continue sign-in to add this account' : succeeded ? 'Authorization completed' : `Authorization ${status}`}</strong>
        {active ? <p className="oauth-status">Authorization in progress{countdown ? <span className="oauth-timer"> · expires in {countdown}</span> : null}</p> : null}
        <p>{active ? 'Approve the sign-in in the provider tab. It normally completes automatically once you authorize. If x.ai shows a code instead, paste it below to finish — the account joins the pool only after sign-in is verified.' : succeeded ? 'The account is signed in and joins the pool rotation.' : statusCopy[status] ?? 'This authorization is no longer active.'}</p>
        <p className="mono id">{workflow.workflowId}</p>
      </div>
      <div className="acts">
        {active ? (
          <>
            <a className="btn btn-primary" href={launch} target="_blank" rel="noopener noreferrer" data-action="launchAuthorization">Continue sign-in</a>
            <button type="button" className="btn" data-action="copySignInLink" onClick={() => void copyLink()}>{copied ? 'Copied ✓' : 'Copy sign-in link'}</button>
            <button type="button" className="btn" data-action="cancelAuthorization" onClick={onCancel}>Cancel</button>
          </>
        ) : succeeded ? (
          <button type="button" className="btn btn-primary" onClick={onDismiss}>Dismiss</button>
        ) : (
          <>
            <button type="button" className="btn btn-primary" data-action="startAuthorization" onClick={onStartOver}>Start over</button>
            <button type="button" className="btn" onClick={onDismiss}>Dismiss</button>
          </>
        )}
      </div>
      {active ? (
        <form className="oauth-manual" onSubmit={submit} data-surface="oauth-manual-completion">
          <label htmlFor="oauth-code">Paste the code shown by x.ai</label>
          <div className="oauth-manual-row">
            <input id="oauth-code" name="oauth-code" type="text" inputMode="text" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="e.g. PyB_…" value={code} onChange={event => setCode(event.target.value)} disabled={submitting}
              aria-describedby={error ? 'oauth-code-error' : undefined} />
            <button type="submit" className="btn btn-primary" data-action="completeAuthorization" disabled={submitting || !code.trim()}>{submitting ? 'Verifying…' : 'Complete sign-in'}</button>
          </div>
          {error ? <p id="oauth-code-error" className="oauth-manual-error" role="alert">{error}</p> : null}
          <p className="oauth-hint">Pooling multiple accounts? Use <b>Copy sign-in link</b> and open it in another browser or profile to authorize a different account.</p>
          {revealLink ? (
            <label className="oauth-manual-row">Sign-in link
              <input type="text" readOnly value={revealLink} onFocus={event => event.currentTarget.select()} aria-label="Sign-in link to copy" />
            </label>
          ) : null}
        </form>
      ) : null}
    </section>
  );
}

export default function App() { return <ApplicationErrorBoundary><ControlRoom /></ApplicationErrorBoundary>; }
