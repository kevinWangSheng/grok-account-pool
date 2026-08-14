import { Component, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import {
  LiveCoordinator, getOperatorAuthorization, loadMetadata, runDomainMutation, stateForError,
} from './api';
import { invalidateRouteCache, routeCacheSize } from './hooks';
import { currentPreference, cyclePreference, watchSystemTheme, type ThemePreference } from './theme';
import { privacyEnabled, togglePrivacy } from './privacy';
import { Eye, EyeOff, Sun, Moon, MonitorCog, RefreshCw, Plus, ScrollText } from 'lucide-react';
import { cn } from './lib/utils';
import type { LiveConnectionState, LiveEvent, OAuthWorkflow } from './types';
import { fmtClock } from './format';
import { AccountsV3Page } from './pages/AccountsV3';
import { DashboardV3Page } from './pages/DashboardV3';
import { UsageV3Page } from './pages/UsageV3';
import { UsageReportPage } from './pages/UsageReport';
import { ActivityPage, type ActivityScope } from './pages/Activity';
import { ActivityV3Page } from './pages/ActivityV3';
import { SystemV3Page } from './pages/SystemV3';
import { OAuthCallbackPage } from './pages/OAuthCallback';
import { StateBlock } from './components';

/* ---------------- router (REDESIGN_V3 §2 — 5 pill nav) ---------------- */

export interface RouteMatch {
  name: 'dashboard' | 'accounts' | 'activity' | 'usage' | 'audit' | 'system' | 'oauth-callback' | 'not-found';
  accountId?: string;
  scope?: ActivityScope;
  requestId?: string;
  sessionId?: string;
  migrationId?: string;
  systemView?: 'settings' | 'backups' | 'diagnostics';
  usageView?: 'analytics' | 'report';
  sessionsSubview?: 'sessions' | 'migrations';
  /** Old-route deep links resolve to their new home + a client redirect (301 semantics). */
  redirectTo?: string;
}

export function matchRoute(pathname: string): RouteMatch {
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return { name: 'dashboard' };
  if (parts[0] === 'oauth' && parts[1] === 'callback') return { name: 'oauth-callback' };

  // Accounts: left list + right detail; `?selected=` deep link is read by the page,
  // the legacy path param still resolves.
  if (parts[0] === 'accounts') return { name: 'accounts', accountId: parts[1] };

  // Activity = Requests + Sessions. Usage and Audit moved out to first-class homes.
  if (parts[0] === 'activity') {
    const sub = parts[1];
    if (!sub) return { name: 'activity', scope: 'requests', redirectTo: '/activity/requests' };
    if (sub === 'requests') return { name: 'activity', scope: 'requests', requestId: parts[2] };
    if (sub === 'sessions') {
      if (parts[2] === 'migrations') return { name: 'activity', scope: 'sessions', sessionsSubview: 'migrations', migrationId: parts[3] };
      return { name: 'activity', scope: 'sessions', sessionsSubview: 'sessions', sessionId: parts[2] };
    }
    if (sub === 'usage') return { name: 'usage', redirectTo: '/usage' };
    if (sub === 'log') return { name: 'audit', redirectTo: '/audit' };
    return { name: 'not-found' };
  }

  if (parts[0] === 'usage') return { name: 'usage', usageView: parts[1] === 'report' ? 'report' : 'analytics' };
  if (parts[0] === 'audit') return { name: 'audit' };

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

  return { name: 'not-found' };
}

const NAV: Array<{ route: string; nav: string; label: string; match: (route: RouteMatch) => boolean }> = [
  { route: '/', nav: 'dashboard', label: 'Dashboard', match: route => route.name === 'dashboard' },
  { route: '/accounts', nav: 'accounts', label: 'Accounts', match: route => route.name === 'accounts' },
  { route: '/activity/requests', nav: 'activity', label: 'Activity', match: route => route.name === 'activity' },
  { route: '/usage', nav: 'usage', label: 'Usage', match: route => route.name === 'usage' },
  { route: '/system/settings', nav: 'system', label: 'System', match: route => route.name === 'system' },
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

const plainLeftClick = (event: React.MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

const iconButtonClass = 'inline-flex size-8 shrink-0 items-center justify-center rounded-md border bg-background text-muted-foreground shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] [&_svg]:size-4';

/* Usage holds two surfaces under one nav pill: the live analytics view and the historical
 * report (M11-T07). Same sub-nav idiom as System, so a deep link names the surface it opens. */
const USAGE_VIEWS: Array<{ value: 'analytics' | 'report'; label: string; route: string }> = [
  { value: 'analytics', label: 'Analytics', route: '/usage' },
  { value: 'report', label: 'Report', route: '/usage/report' },
];

function UsageSubNav({ view, navigate }: { view: 'analytics' | 'report'; navigate: Navigate }) {
  return (
    <div data-subview={view} className="mb-4 flex w-fit items-center gap-1 rounded-md border p-0.5" role="group" aria-label="Usage view">
      {USAGE_VIEWS.map(option => (
        <a key={option.value} href={option.route} data-nav-subview={option.value} aria-current={view === option.value ? 'page' : undefined}
          onClick={event => { if (plainLeftClick(event)) { event.preventDefault(); navigate(option.route); } }}
          className={cn('rounded px-2.5 py-1 text-sm font-medium transition-colors motion-reduce:transition-none', view === option.value ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}>
          {option.label}
        </a>
      ))}
    </div>
  );
}

function Shell({ route, attention, themePreference, privacy, onToggleTheme, onTogglePrivacy, onRefresh, onAddAccount, navigate }: {
  route: RouteMatch;
  attention: { count: number; loadedNote: boolean };
  themePreference: ThemePreference;
  privacy: boolean;
  onToggleTheme: () => void;
  onTogglePrivacy: () => void;
  onRefresh: () => void;
  onAddAccount: () => void;
  navigate: Navigate;
}) {
  const ThemeIcon = themePreference === 'dark' ? Moon : themePreference === 'light' ? Sun : MonitorCog;
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/75 font-sans backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1500px] items-center gap-4 px-4">
        <a className="flex shrink-0 items-center gap-2 text-sm font-semibold tracking-tight text-foreground no-underline" href="/"
          onClick={event => { if (plainLeftClick(event)) { event.preventDefault(); navigate('/'); } }}>
          <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-md bg-primary font-mono text-xs font-bold text-primary-foreground">G</span>
          grok-pool
        </a>
        <nav aria-label="Primary" className="flex min-w-0 items-center gap-1 overflow-x-auto rounded-full bg-muted p-1">
          {NAV.map(item => {
            const active = item.match(route);
            return (
              <a key={item.route} href={item.route} data-nav={item.nav} aria-current={active ? 'page' : undefined}
                className={cn('flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-sm font-medium no-underline transition-colors outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px]',
                  active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
                onClick={event => { if (plainLeftClick(event)) { event.preventDefault(); navigate(item.route); } }}>
                {item.label}
                {item.nav === 'accounts' && attention.count > 0 ? (
                  <span className="rounded-full bg-amber-500/15 px-1.5 font-mono text-[10px] font-semibold tabular-nums text-amber-800 dark:text-amber-400"
                    title={attention.loadedNote ? 'on loaded accounts' : undefined}>{attention.count}</span>
                ) : null}
              </a>
            );
          })}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <button type="button" className={iconButtonClass} data-action="toggle-privacy" aria-pressed={privacy}
            aria-label={privacy ? 'Disable privacy mode' : 'Enable privacy mode'} title="Privacy mode blurs account labels" onClick={onTogglePrivacy}>
            {privacy ? <EyeOff /> : <Eye />}
          </button>
          <button type="button" className={iconButtonClass} data-action="toggle-theme" data-theme-preference={themePreference}
            aria-label={`Theme: ${themePreference}. Activate to switch.`} title={`Theme: ${themePreference}`} onClick={onToggleTheme}>
            <ThemeIcon />
          </button>
          <button type="button" className={cn(iconButtonClass, 'w-auto gap-1.5 px-2.5 text-sm')} data-action="refresh" title="Refresh snapshot (R)" onClick={onRefresh}>
            <RefreshCw />Refresh
          </button>
          <button type="button" data-action="startAuthorization" onClick={onAddAccount}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px] [&_svg]:size-4">
            <Plus />Add account
          </button>
        </div>
      </div>
    </header>
  );
}

function StatusBar({ live, contractVersion, productVersion, poolSummary, lastObserved, navigate }: {
  live: LiveSnapshot;
  contractVersion: string | null;
  productVersion: string | null;
  poolSummary: string | null;
  lastObserved: string | null;
  navigate: Navigate;
}) {
  const liveState = live.state === 'live' ? 'connected' : live.state === 'disconnected' ? 'disconnected' : 'reconnecting';
  const lastEventAt = live.events[0]?.occurredAt;
  return (
    <footer data-surface="statusbar" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/75 font-sans backdrop-blur">
      <div className="mx-auto flex h-8 max-w-[1500px] items-center gap-4 px-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5" data-live-state={liveState} data-live-cursor={live.cursor ?? ''} data-last-sync={lastEventAt ?? ''}>
          <span aria-hidden="true" className={cn('size-1.5 rounded-full', liveState === 'connected' ? 'bg-emerald-500' : liveState === 'disconnected' ? 'bg-red-500' : 'bg-amber-500')} />
          {liveState === 'connected' ? 'Live' : liveState === 'disconnected' ? 'Disconnected' : 'Reconnecting'}
          <span className="font-mono tabular-nums">· sync {lastEventAt ? fmtClock(lastEventAt) : '—'} · evt {live.eventCount}</span>
        </span>
        {poolSummary ? <span data-metric="pool-summary" className="hidden truncate sm:inline">{poolSummary}</span> : null}
        {lastObserved ? <span data-metric="last-observed" className="hidden font-mono tabular-nums md:inline">obs {fmtClock(lastObserved)}</span> : null}
        <span className="ml-auto flex items-center gap-4">
          {productVersion ? <span data-metric="product-version" className="hidden font-mono sm:inline">v{productVersion}</span> : null}
          {contractVersion ? <span data-metric="contract-version" className="font-mono">contract v{contractVersion}</span> : null}
          <a href="/audit" data-nav="audit" className="flex items-center gap-1 text-muted-foreground no-underline transition-colors hover:text-foreground [&_svg]:size-3.5"
            onClick={event => { if (plainLeftClick(event)) { event.preventDefault(); navigate('/audit'); } }}>
            <ScrollText />Audit log
            {live.auditNew > 0 ? <span className="rounded-full bg-amber-500/15 px-1.5 font-mono text-[10px] font-semibold tabular-nums text-amber-800 dark:text-amber-400">{live.auditNew}</span> : null}
          </a>
        </span>
      </div>
    </footer>
  );
}

/* ------------- app ------------- */

function ControlRoom() {
  const [pathname, setPathname] = useState(() => location.pathname + location.search);
  const route = useMemo(() => matchRoute(location.pathname), [pathname]);
  const navigate = useNavigation(setPathname);
  const main = useRef<HTMLElement>(null);
  const [themePreference, setThemePreference] = useState<ThemePreference>(currentPreference);
  const [privacy, setPrivacy] = useState(privacyEnabled);
  const [contractVersion, setContractVersion] = useState<string | null>(null);
  const [productVersion, setProductVersion] = useState<string | null>(null);
  const [poolSummary, setPoolSummary] = useState<string | null>(null);
  const [lastObserved, setLastObserved] = useState<string | null>(null);
  const [gate, setGate] = useState<{ state: 'ok' } | { state: 'terminal' | 'permission-denied' | 'retrying'; message: string }>({ state: 'ok' });
  const [gateAttempt, setGateAttempt] = useState(0);
  const [live, setLive] = useState<LiveSnapshot>({ state: 'connecting', detail: '', cursor: null, events: [], eventCount: 0, auditNew: 0, accountsTick: 0, reconcileTick: 0 });
  const [oauth, setOauth] = useState<OAuthWorkflow | null>(() => readStoredWorkflow());
  const [attention, setAttention] = useState<{ count: number; loadedNote: boolean }>({ count: 0, loadedNote: false });
  const [snapshotTick, setSnapshotTick] = useState(0);
  const accountEventTimer = useRef<number | null>(null);
  const firstNavigation = useRef(true);

  // While the preference is auto, the resolved theme follows the OS live.
  useEffect(() => watchSystemTheme(), []);

  // boot gate: only a real contract/version incompatibility is terminal. Every other failure
  // used to land here too, so a service that was merely out of concurrency slots — answering
  // 429 management-overloaded, retryable, self-clearing — told the owner their software
  // versions did not match and to go upgrade something. A retryable failure gets a transient
  // surface that retries itself instead.
  useEffect(() => {
    let cancelled = false;
    let retry: number | null = null;
    loadMetadata().then(meta => { if (!cancelled) { setGate({ state: 'ok' }); setContractVersion(meta.registry.contractVersion); setProductVersion(meta.compatibility.productVersion); } }).catch(cause => {
      if (cancelled) return;
      const mapped = stateForError(cause);
      if (mapped.state === 'permission-denied') setGate({ state: 'permission-denied', message: mapped.message });
      else if (mapped.state === 'terminal') setGate({ state: 'terminal', message: mapped.message });
      else {
        setGate({ state: 'retrying', message: mapped.message });
        retry = window.setTimeout(() => setGateAttempt(attempt => attempt + 1), 3_000);
      }
    });
    return () => { cancelled = true; if (retry !== null) window.clearTimeout(retry); };
  }, [gateAttempt]);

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
    const activityTitle = route.scope === 'sessions' ? (route.sessionsSubview === 'migrations' ? 'Migrations' : 'Sessions') : 'Requests';
    const titles: Record<RouteMatch['name'], string> = { dashboard: 'Dashboard', accounts: 'Accounts', activity: `Activity · ${activityTitle}`, usage: 'Usage', audit: 'Audit log', system: 'System', 'oauth-callback': 'OAuth callback', 'not-found': 'Route not found' };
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
  // state) — it is never written to storage, the URL, or logs. A deduplicated
  // result means the identity was already pooled: the existing account was
  // refreshed instead of adding a duplicate.
  const completeWithCode = useCallback(async (code: string) => {
    if (!oauth) return;
    const outcome = await runDomainMutation('completeAuthorization', { body: { workflowId: oauth.workflowId, code }, ifMatch: 'revision-0' });
    const result = outcome.data as { account?: { id?: string }; deduplicated?: boolean };
    const next = { ...oauth, status: 'consumed', finalAccount: result?.account?.id ?? oauth.accountId ?? null, deduplicated: result?.deduplicated === true };
    storeWorkflow(null);
    setOauth(next);
    setLive(current => ({ ...current, accountsTick: current.accountsTick + 1 }));
  }, [oauth]);

  const dismissWorkflow = useCallback(() => { storeWorkflow(null); setOauth(null); }, []);

  // Poll the typed operator projection of an in-flight authorization so cross-tab
  // completion, denial, expiry and failure update the card (M10-T06 contract).
  useEffect(() => {
    if (!oauth || !['pending', 'exchanging'].includes(oauth.status)) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const outcome = await getOperatorAuthorization(oauth.workflowId);
        if (cancelled) return;
        const projection = outcome.data;
        const status = String(projection.status ?? oauth.status);
        if (status !== oauth.status) {
          if (['consumed', 'completed'].includes(status)) {
            storeWorkflow(null);
            setOauth({ ...oauth, status: 'consumed', finalAccount: projection.finalAccount ?? oauth.accountId ?? null, deduplicated: false });
            setLive(current => ({ ...current, accountsTick: current.accountsTick + 1 }));
            return;
          }
          const next = { ...oauth, status, errorClass: projection.errorClass ?? null, expiresAt: projection.expiresAt ?? oauth.expiresAt };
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
            <StateBlock kind={gate.state} tone={gate.state === 'retrying' ? 'warn' : 'bad'} glyph={gate.state === 'retrying' ? '⏳' : '⛔'}
              title={gate.state === 'terminal' ? "This UI can't talk to this service version"
                : gate.state === 'retrying' ? 'The service is busy right now'
                  : "This action isn't allowed right now"}
              body={`${gate.message}${gate.state === 'terminal' ? ' This is final — upgrade the UI or the service so their versions match.'
                : gate.state === 'retrying' ? ' Nothing is wrong with this page — retrying on its own.'
                  : ' Refresh to get a new request-protection token.'}`}
              actions={gate.state === 'permission-denied' ? [{ label: 'Refresh', primary: true, onClick: () => location.reload() }]
                : gate.state === 'retrying' ? [{ label: 'Retry now', primary: true, onClick: () => setGateAttempt(attempt => attempt + 1) }] : undefined}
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
        <Shell route={route} attention={attention} navigate={navigate}
          themePreference={themePreference} privacy={privacy}
          onToggleTheme={() => setThemePreference(cyclePreference())}
          onTogglePrivacy={() => setPrivacy(togglePrivacy())}
          onRefresh={() => setSnapshotTick(tick => tick + 1)}
          onAddAccount={() => void startAuthorization().catch(() => { /* surfaced on pages */ })} />
      ) : null}
      <main id="main" tabIndex={-1} ref={main}>
        <div className="sr-only" role="status" aria-live="polite">{announcement}</div>
        {route.name !== 'oauth-callback' && oauth ? (
          <OAuthCard workflow={oauth} navigate={navigate} onCancel={() => void cancelAuthorization()} onDismiss={dismissWorkflow} onComplete={completeWithCode}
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
                actions={[{ label: 'Back to Dashboard', primary: true, onClick: () => navigate('/', { replace: true }) }]} />
            </div>
          ) :
          route.name === 'dashboard' ? <DashboardV3Page navigate={navigate} live={live} snapshotTick={snapshotTick} startAuthorization={startAuthorization} setAttention={setAttention} setPoolSummary={setPoolSummary} setLastObserved={setLastObserved} /> :
          route.name === 'accounts' ? <AccountsV3Page navigate={navigate} live={live} snapshotTick={snapshotTick} startAuthorization={startAuthorization} setAttention={setAttention} accountId={route.accountId ?? new URLSearchParams(location.search).get('selected') ?? undefined} /> :
          route.name === 'activity' ? <ActivityV3Page navigate={navigate} live={live} snapshotTick={snapshotTick} scope={route.scope === 'sessions' ? 'sessions' : 'requests'} requestId={route.requestId} sessionId={route.sessionId} migrationId={route.migrationId} sessionsSubview={route.sessionsSubview} /> :
          route.name === 'usage' ? (
            <>
              <UsageSubNav view={route.usageView ?? 'analytics'} navigate={navigate} />
              {route.usageView === 'report'
                ? <UsageReportPage navigate={navigate} live={live} snapshotTick={snapshotTick} />
                : <UsageV3Page navigate={navigate} live={live} snapshotTick={snapshotTick} />}
            </>
          ) :
          route.name === 'audit' ? <ActivityPage navigate={navigate} live={live} snapshotTick={snapshotTick} scope="log" /> :
          <SystemV3Page navigate={navigate} live={live} snapshotTick={snapshotTick} view={route.systemView ?? 'settings'} />}
      </main>
      {!bareRoute ? <StatusBar live={live} contractVersion={contractVersion} productVersion={productVersion} poolSummary={poolSummary} lastObserved={lastObserved} navigate={navigate} /> : null}
    </div>
  );
}

function OAuthCard({ workflow, navigate, onCancel, onDismiss, onStartOver, onComplete }: { workflow: OAuthWorkflow; navigate: Navigate; onCancel: () => void; onDismiss: () => void; onStartOver: () => void; onComplete: (code: string) => Promise<void> }) {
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
  // Failure copy names the typed lifecycle outcome and the recovery action; the
  // operator projection's errorClass is shown as small mono provenance.
  const statusCopy: Record<string, string> = {
    cancelled: 'Authorization cancelled — the account was not added.',
    denied: 'The provider denied this sign-in. Start over to retry, or authorize a different account.',
    expired: 'This authorization expired before sign-in completed. Start over to get a fresh one.',
    failed: 'The provider handoff failed. Start over to retry — nothing was stored.',
  };
  const failureReason = workflow.errorClass ? ` (${workflow.errorClass})` : '';
  const finalAccount = workflow.finalAccount ?? workflow.accountId ?? null;
  return (
    <section className={`oauth-card ${active ? '' : succeeded ? 'done' : 'failed'}`} data-surface="oauth-workflow" data-surface-state={active || succeeded ? 'ready' : 'recovery'} data-oauth-workflow={workflow.workflowId} data-oauth-status={status} aria-label={`Authorization ${status}`}>
      <span aria-hidden="true">{active ? '⏳' : succeeded ? '⚡' : '⛔'}</span>
      <div className="txt">
        {/* Action-first headline (G13); the plain status + timer are secondary, never a frozen 00:00. */}
        <strong>{active ? 'Continue sign-in to add this account' : succeeded ? 'Authorization completed' : `Authorization ${status}`}</strong>
        {active ? <p className="oauth-status">Authorization in progress{countdown ? <span className="oauth-timer"> · expires in {countdown}</span> : null}</p> : null}
        <p>{active
          ? 'Approve the sign-in in the provider tab. It normally completes automatically once you authorize. If x.ai shows a code instead, paste it below to finish — the account joins the pool only after sign-in is verified.'
          : succeeded
            ? workflow.deduplicated
              ? 'This identity was already in the pool — the existing account was refreshed instead of adding a duplicate.'
              : 'The account is signed in and joins the pool rotation.'
            : `${statusCopy[status] ?? 'This authorization is no longer active.'}${failureReason}`}</p>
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
          <>
            {finalAccount ? (
              <a className="btn btn-primary" data-action="viewFinalAccount" href={`/accounts?selected=${encodeURIComponent(finalAccount)}`}
                onClick={event => { event.preventDefault(); onDismiss(); navigate(`/accounts?selected=${encodeURIComponent(finalAccount)}`); }}>View account</a>
            ) : null}
            <button type="button" className={finalAccount ? 'btn' : 'btn btn-primary'} onClick={onDismiss}>Dismiss</button>
          </>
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
