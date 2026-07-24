import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getOperatorAccount, getQuotaHistory, listOperatorAccounts, runDomainMutation, stateForError } from '../api';
import { useMediaQuery, useResource, resolveSurfaceState } from '../hooks';
import type { OperatorAccountDetail, OperatorAccountRow, OperatorQuotaWindow, Page, QuotaHistoryPage } from '../types';
import { operatorNextAction, operatorRowSummary, reasonCopy } from '../copy';
import { fmtCount, fmtDateTime, fmtId, fmtWeight } from '../format';
import { operatorAccountStatus, CapacityMeter, StatusBadge } from '../components/status';
import { AccountTokenStatus, AccountTrendChart, AccountUsageCard } from '../components/account-usage';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import type { LiveSnapshot, Navigate } from '../App';
import { ArrowLeft, KeyRound, Loader2, RotateCw, Search } from 'lucide-react';
import { cn } from '../lib/utils';

interface AccountsV3Props {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  startAuthorization: (accountId?: string) => Promise<unknown>;
  setAttention: (value: { count: number; loadedNote: boolean }) => void;
  accountId?: string;
}

/* M11-T06 — the Accounts surface consumes the M10-T06 operator contract
   (listOperatorAccounts / getOperatorAccount / getOperatorAuthorization).
   Filters and sort map to the server `state`/`search`/`sort` parameters —
   the typed administrative/authorization/health states, not client-side
   re-filtering of a partial page. */

const STATE_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All accounts' },
  { value: 'enabled', label: 'Enabled' },
  { value: 'disabled', label: 'Disabled' },
  { value: 'draining', label: 'Draining' },
  { value: 'removed', label: 'Removed' },
  { value: 'authorized', label: 'Authorized' },
  { value: 'refreshing', label: 'Refreshing authorization' },
  { value: 'reauthorization-required', label: 'Needs reauthorization' },
  { value: 'invalid', label: 'Authorization invalid' },
  { value: 'revoked', label: 'Authorization revoked' },
  { value: 'healthy', label: 'Healthy' },
  { value: 'degraded', label: 'Degraded' },
  { value: 'cooldown', label: 'Cooldown' },
  { value: 'unavailable', label: 'Unavailable' },
];

const SORT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'state', label: 'By status' },
  { value: 'label', label: 'By label' },
  { value: 'priority', label: 'By priority' },
  { value: 'updatedAt', label: 'By updated' },
];

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(value), ms); return () => window.clearTimeout(timer); }, [value, ms]);
  return debounced;
}

/* ---------------- left column: account list ---------------- */

function AccountListRow({ account, selected, onSelect }: { account: OperatorAccountRow; selected: boolean; onSelect: () => void }) {
  const status = operatorAccountStatus(account);
  const summary = operatorRowSummary(account);
  const next = operatorNextAction(account);
  const planKnown = account.plan.class && account.plan.class !== 'unknown';
  return (
    <button type="button" role="option" data-account-id={account.id} aria-selected={selected} onClick={onSelect}
      className={cn('flex w-full flex-col gap-1 rounded-lg border px-3 py-2 text-left transition-colors outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px]',
        selected ? 'border-primary/40 bg-accent' : 'border-transparent hover:bg-accent/60')}>
      <span className="flex items-center justify-between gap-2">
        <span data-field="label" className="privacy-blur truncate text-sm font-medium">{account.label ?? account.id}</span>
        <StatusBadge status={status.key} title={status.title} />
      </span>
      <span data-field="id" className="privacy-blur truncate font-mono text-xs text-muted-foreground">{account.id}</span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
        <CapacityMeter capacityClass={account.capacityClass} />
        <span data-field="load" className="font-mono tabular-nums" title={`load: ${account.load.active} of ${account.load.limit ?? 'unbounded'} bound sessions`}>load {account.load.active} / {account.load.limit ?? '∞'}</span>
        <span data-field="plan" title={`plan quality: ${account.plan.quality} · ${account.plan.freshness}`}>{planKnown ? account.plan.class : 'unknown plan'} · {account.plan.quality}</span>
      </span>
      {summary ? <span data-field="summary" className="text-xs text-muted-foreground">{summary}</span> : null}
      {next.action !== 'none' ? <span data-field="next-action" className="text-xs font-medium text-primary" title={next.title}>Next: {next.label}</span> : null}
    </button>
  );
}

/* ---------------- right column: detail ---------------- */

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-border px-4 py-3 first:border-t-0">
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function KVRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-3 py-1 text-sm">
      <span className="w-32 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}

function planAbsenceReason(detail: OperatorAccountDetail): string | null {
  const planKnown = detail.plan.class && detail.plan.class !== 'unknown';
  if (planKnown) return null;
  const source = detail.plan.source;
  if (!source || source === 'unknown' || source === 'unobserved') return 'x.ai token carries no plan claim';
  if (source === 'derived') return 'inferred from usage — the token carries no explicit plan';
  return 'no plan claim observed yet';
}

function QuotaWindows({ windows }: { windows: OperatorQuotaWindow[] }) {
  if (windows.length === 0) {
    return <p className="py-1 text-sm text-muted-foreground">No quota windows observed yet — the provider has not reported capacity for this account (known zero, not an error).</p>;
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-border" role="region" aria-label="Quota windows" tabIndex={0}>
      <table className="w-full text-sm">
        <caption className="sr-only">Quota windows reported for this account</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th className="px-2 py-1.5 font-medium">Metric</th><th className="px-2 py-1.5 font-medium">Scope</th><th className="px-2 py-1.5 font-medium">Value</th>
            <th className="px-2 py-1.5 font-medium">Quality</th><th className="px-2 py-1.5 font-medium">Observed</th><th className="px-2 py-1.5 font-medium">Resets</th>
          </tr>
        </thead>
        <tbody>
          {windows.map((window, index) => (
            <tr key={`${window.metric}-${window.scope}-${window.model ?? 'account'}-${index}`} className="border-b border-border last:border-b-0">
              <td className="px-2 py-1.5 font-mono text-xs">{window.metric}{window.model ? <span className="text-muted-foreground"> · {window.model}</span> : null}</td>
              <td className="px-2 py-1.5 text-xs">{window.scope}</td>
              <td className="px-2 py-1.5 font-mono text-xs tabular-nums">{window.value === null ? <span title={`quality: ${window.quality}`}>unknown</span> : `${fmtCount(window.value)} ${window.unit}`}</td>
              <td className="px-2 py-1.5 text-xs">{window.quality}{window.freshness !== 'fresh' ? ` · ${window.freshness}` : ''}</td>
              <td className="px-2 py-1.5 font-mono text-xs">{fmtDateTime(window.observedAt)}</td>
              <td className="px-2 py-1.5 font-mono text-xs">{window.resetAt ? fmtDateTime(window.resetAt) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AccountDetailV3({ accountId, navigate, live, snapshotTick, onChanged, startAuthorization, narrow, notify }: {
  accountId: string;
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  onChanged: () => void;
  startAuthorization: (accountId?: string) => Promise<unknown>;
  narrow: boolean;
  notify: (notice: { tone: 'ok' | 'bad' | 'info'; text: string } | null) => void;
}) {
  const detail = useResource<OperatorAccountDetail>(`accounts:operator-detail:${accountId}`, () => getOperatorAccount(accountId), [accountId, snapshotTick, live.reconcileTick, live.accountsTick]);
  // R2 batch 3: raw per-account quota observations for the 7-day trend pane.
  // The contract caps limit at 200 per page; follow nextCursor (bounded) to cover the
  // full 7-day window (~672 observations per metric at the 15-minute collection cadence).
  const trend = useResource<QuotaHistoryPage>(`accounts:quota-trend:${accountId}`,
    async () => {
      const observedFrom = new Date(Date.now() - 7 * 86_400_000).toISOString();
      const first = await getQuotaHistory({ account: accountId, observedFrom, limit: 200 });
      const page = first.data;
      let cursor = page.nextCursor;
      const items = [...page.items];
      for (let hop = 0; cursor && hop < 9; hop += 1) {
        const next = await getQuotaHistory({ account: accountId, observedFrom, limit: 200, cursor });
        items.push(...next.data.items);
        cursor = next.data.nextCursor;
      }
      return { ...first, data: { ...page, items, nextCursor: cursor } };
    },
    [accountId, snapshotTick, live.reconcileTick, live.accountsTick]);

  const account = detail.data ?? null;
  const removed = account?.administrativeState === 'removed';
  const [pending, setPending] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ field: 'label' | 'weight' | 'priority'; value: string } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);
  const removeTrigger = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const mutate = useCallback(async (operationId: string, body: Record<string, unknown> | undefined) => {
    if (!account) return;
    setPending(operationId); setConflict(null); notify(null);
    try {
      const outcome = await runDomainMutation(operationId, { path: { accountId: account.id }, body, ifMatch: account.revision });
      const result = outcome.data as { auditId?: string };
      notify({ tone: 'ok', text: `Saved · ${operationId}${result?.auditId ? ` · audit ${fmtId(result.auditId, 8)}` : ''}` });
      setEditing(null);
      detail.reload(); onChanged();
    } catch (cause) {
      const mapped = stateForError(cause);
      if (mapped.state === 'conflict') setConflict(mapped.message);
      else notify({ tone: 'bad', text: `Couldn't save · ${mapped.message}` });
    } finally { setPending(null); }
  }, [account, detail, onChanged, notify]);

  const reauthorize = useCallback(async () => {
    if (!account) return;
    setPending('reauthorizeAccount');
    try { await startAuthorization(account.id); notify({ tone: 'info', text: 'Authorization started — finish sign-in from the card above.' }); }
    catch (cause) { notify({ tone: 'bad', text: `Couldn't start authorization · ${stateForError(cause).message}` }); }
    finally { setPending(null); }
  }, [account, startAuthorization, notify]);

  const remove = useCallback(async () => {
    if (!account) return;
    setRemoveBusy(true);
    try {
      const outcome = await runDomainMutation('removeAccount', { path: { accountId: account.id }, ifMatch: account.revision });
      const result = outcome.data as { vaultCleanupEffect?: string };
      setRemoving(false);
      notify({ tone: 'ok', text: `Removed ${account.label ?? account.id} · credential ${result?.vaultCleanupEffect === 'deleted' ? 'deleted' : `cleanup: ${result?.vaultCleanupEffect ?? 'n/a'}`} · history kept` });
      onChanged();
      navigate('/accounts');
    } catch (cause) {
      setRemoving(false);
      notify({ tone: 'bad', text: `Couldn't remove · ${stateForError(cause).message}` });
    } finally { setRemoveBusy(false); }
  }, [account, navigate, onChanged, notify]);

  // Focus containment for the destructive confirmation dialog.
  useEffect(() => {
    if (!removing) return;
    const node = dialogRef.current;
    node?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setRemoving(false); (removeTrigger.current)?.focus(); return; }
      if (event.key !== 'Tab' || !node) return;
      const focusable = [...node.querySelectorAll<HTMLElement>('button, [href], input')].filter(el => !el.hasAttribute('disabled'));
      if (focusable.length === 0) return;
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [removing]);

  if (!account && detail.status === 'loading') {
    return <div data-surface="account-detail" data-surface-state="loading" className="rounded-xl border bg-card p-4"><div className="h-40 animate-pulse rounded-md bg-muted" /></div>;
  }
  if (!account) {
    return (
      <div data-surface="account-detail" data-surface-state={detail.failure?.state ?? 'error'} className="rounded-xl border bg-card p-4 text-sm">
        <p role="alert" className="text-destructive">Couldn't load this account · {detail.failure?.message ?? 'unknown failure'}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => detail.reload()}>Retry</Button>
      </div>
    );
  }

  const scheduling = account.scheduling;
  const authorization = account.authorization;
  const status = operatorAccountStatus(account);
  const eligible = scheduling.eligible;
  const needsReauth = ['reauthorization-required', 'invalid', 'revoked'].includes(account.authorizationState);
  const whyCopies = !eligible
    ? scheduling.reasons.map(reason => reasonCopy(reason, { cooldownUntil: scheduling.schedulerHealth?.cooldownUntil, resetAt: account.capacity.resetAt })).filter(Boolean) as string[]
    : [];
  const boundSessions = scheduling.active;
  const planReason = planAbsenceReason(account);
  const capabilitiesKnown = account.capabilities.values.length > 0;
  const relatedLink = (kind: 'requests' | 'sessions' | 'usage' | 'audit') => {
    const related = account.related[kind];
    const query = new URLSearchParams(related.link.query).toString();
    const route = { requests: '/activity/requests', sessions: '/activity/sessions', usage: '/usage', audit: '/audit' }[kind];
    return { href: `${route}${query ? `?${query}` : ''}`, count: related.count };
  };

  return (
    <div data-surface="account-detail" data-surface-state={conflict ? 'conflict' : removing ? 'destructive-confirmation' : 'ready'}
      className="rounded-xl border bg-card font-sans shadow-xs">
      <div className="px-4 py-3">
        {narrow ? (
          <button type="button" className="mb-2 flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground [&_svg]:size-4" onClick={() => navigate('/accounts')}>
            <ArrowLeft />Back to accounts
          </button>
        ) : null}
        <div className="flex items-center gap-2">
          <h2 className="privacy-blur truncate text-base font-semibold">{account.label ?? account.id}</h2>
          <StatusBadge status={status.key} title={status.title} />
        </div>
        <p className="privacy-blur mt-0.5 truncate font-mono text-xs text-muted-foreground" title={account.id}>
          {account.id} · {account.revision} · updated {fmtDateTime(account.updatedAt)}
        </p>
      </div>

      {conflict ? (
        <div role="alert" className="mx-4 mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
          <b>This account changed while you were editing.</b> {conflict} Your entered values are kept.
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={() => { setConflict(null); detail.reload(); }}>Review latest</Button>
            <Button size="sm" variant="outline" onClick={() => { setConflict(null); setEditing(null); }}>Discard my edits</Button>
          </div>
        </div>
      ) : null}

      {(!eligible || whyCopies.length > 0) && !removed ? (() => {
        const lead = whyCopies.length ? whyCopies.join(' · ') : (scheduling.whyNotServing ? reasonCopy(scheduling.whyNotServing) ?? scheduling.whyNotServing : 'Excluded from scheduling');
        const sentences = [/[.!?]$/.test(lead) ? lead : `${lead}.`];
        if (needsReauth) sentences.push('Reauthorizing signs the account in again — nothing else is affected.');
        if ((account.healthState === 'cooldown' || scheduling.schedulerHealth?.state === 'cooldown') && scheduling.schedulerHealth?.cooldownUntil) sentences.push(`Back automatically at ${fmtDateTime(scheduling.schedulerHealth.cooldownUntil)}.`);
        return (
          <div data-surface="why-not-serving" className="mx-4 mb-3 rounded-lg border border-border bg-muted/50 p-3 text-sm">
            <b>Why it isn't serving:</b> {sentences.join(' ')}
          </div>
        );
      })() : null}

      {/* R2 batch 3 usage panes in codex-lb order: Usage → 7-day trend → Token status. */}
      <Section title="Usage"><AccountUsageCard account={account} /></Section>
      <Section title="7-day trend"><AccountTrendChart resource={trend} /></Section>
      <Section title="Token status"><AccountTokenStatus account={account} /></Section>

      <Section title="Identity">
        <KVRow label="Pseudonym"><span className="privacy-blur font-mono text-xs">{account.id}</span></KVRow>
        <KVRow label="Label"><span className="privacy-blur">{account.label ?? <span className="text-muted-foreground">none — shown by pseudonym</span>}</span></KVRow>
        <KVRow label="State"><span className="font-mono text-xs" title={`administrative state: ${account.administrativeState}`}>{account.administrativeState}</span></KVRow>
        <KVRow label="Revision"><span className="font-mono text-xs">{account.revision}</span></KVRow>
        <KVRow label="Observed"><span className="font-mono text-xs" title={`${account.consistency.version} · ${account.consistency.mode}`}>{fmtDateTime(account.observedAt)}</span></KVRow>
      </Section>

      <Section title="Authorization">
        <KVRow label="State"><span className="font-mono text-xs" title={`authorization: ${authorization.state}`}>{authorization.state}</span></KVRow>
        <KVRow label="Authorized">{authorization.authorizedAt ? fmtDateTime(authorization.authorizedAt) : '—'}</KVRow>
        <KVRow label="Last refresh">{authorization.refreshedAt ? fmtDateTime(authorization.refreshedAt) : '—'}{authorization.lastErrorClass ? <span className="text-muted-foreground"> — failed: {authorization.lastErrorClass}</span> : null}</KVRow>
        <KVRow label="Credential">{authorization.credentialPresent ? 'stored, encrypted' : 'not stored'}</KVRow>
        <KVRow label="Access expiry">
          {authorization.accessTokenExpiresAt ? fmtDateTime(authorization.accessTokenExpiresAt) : <span className="text-muted-foreground">unknown — {authorization.expiryQuality === 'unavailable' ? 'the provider did not report an expiry' : authorization.credentialPresent ? 'expiry not recorded for this credential' : 'no credential stored'}</span>}
          {authorization.tokenType ? <span className="text-muted-foreground"> · {authorization.tokenType}</span> : null}
        </KVRow>
      </Section>

      <Section title="Plan & capabilities">
        <KVRow label="Plan">
          {account.plan.class && account.plan.class !== 'unknown' ? account.plan.class : 'unknown'}
          <span className="text-muted-foreground"> · {account.plan.quality}{account.plan.freshness === 'stale' ? ', stale' : ''}</span>
          {planReason ? <span className="text-muted-foreground"> — {planReason}</span> : null}
        </KVRow>
        <KVRow label="Capabilities">
          {capabilitiesKnown ? account.capabilities.values.join(', ') : <span className="text-muted-foreground">unknown — {account.capabilities.source === 'unobserved' ? 'no capability claim observed yet' : `source: ${account.capabilities.source}`}</span>}
          {capabilitiesKnown ? <span className="text-muted-foreground"> · {account.capabilities.quality}{account.capabilities.freshness === 'stale' ? ', stale' : ''}</span> : null}
        </KVRow>
        <KVRow label="Capacity">
          <span className="flex flex-wrap items-center gap-2">
            <CapacityMeter capacityClass={account.capacity.capacityClass} resetAt={account.capacity.resetAt} />
            <a className="text-primary hover:underline" href={relatedLink('usage').href}
              onClick={event => { event.preventDefault(); navigate(relatedLink('usage').href); }}>quota history →</a>
          </span>
        </KVRow>
        <KVRow label="Requests">
          <span className="font-mono text-xs tabular-nums">{fmtCount(account.requests.requests)} requests · {fmtCount(account.requests.attempts)} attempts · {fmtCount(account.requests.failedAttempts)} failed</span>
        </KVRow>
        <div className="py-1">
          <p className="mb-1 text-sm text-muted-foreground">Quota windows</p>
          <QuotaWindows windows={account.quota} />
        </div>
      </Section>

      <Section title="Scheduling & bindings">
        <KVRow label="Eligible">{eligible ? 'yes' : 'no'}</KVRow>
        {!eligible && scheduling.reasons.length ? <KVRow label="Reason"><span className="font-mono text-xs">{scheduling.reasons.join(', ')}</span></KVRow> : null}
        <KVRow label="Priority / weight">{account.priority} · {fmtWeight(scheduling.configuredWeight)} → {fmtWeight(scheduling.effectiveWeight)}</KVRow>
        <KVRow label="Bound sessions">{`${scheduling.active} / ${scheduling.limit ?? '—'}`}</KVRow>
        {scheduling.schedulerHealth?.cooldownUntil ? <KVRow label="Cooldown until">{fmtDateTime(scheduling.schedulerHealth.cooldownUntil)}</KVRow> : null}
        {scheduling.schedulerHealth && scheduling.schedulerHealth.consecutiveFailures > 0 ? <KVRow label="Consecutive failures"><span className="font-mono text-xs tabular-nums">{scheduling.schedulerHealth.consecutiveFailures}</span></KVRow> : null}
        <KVRow label="Policy"><span className="font-mono text-xs" title={`active policy ${scheduling.activePolicyVersion} · activation #${scheduling.activationSequence}`}>{scheduling.activePolicyVersion}</span></KVRow>
        <div className="py-1">
          <p className="mb-1 text-sm text-muted-foreground">
            Bindings · {fmtCount(account.bindings.counts.active)} active{account.bindings.counts.draining ? ` · ${fmtCount(account.bindings.counts.draining)} draining` : ''}{account.bindings.counts.migrationPending ? ` · ${fmtCount(account.bindings.counts.migrationPending)} migration-pending` : ''}{account.bindings.counts.released ? ` · ${fmtCount(account.bindings.counts.released)} released` : ''}
          </p>
          {account.bindings.preview.length === 0 ? (
            <p className="py-1 text-sm text-muted-foreground">No sessions are bound to this account right now (known zero).</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border" role="region" aria-label="Bound sessions" tabIndex={0}>
              <table className="w-full text-sm">
                <caption className="sr-only">Sessions bound to this account</caption>
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="px-2 py-1.5 font-medium">Session</th><th className="px-2 py-1.5 font-medium">State</th><th className="px-2 py-1.5 font-medium">Bound</th><th className="px-2 py-1.5 font-medium">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {account.bindings.preview.map(binding => (
                    <tr key={binding.sessionId} className="border-b border-border last:border-b-0">
                      <td className="px-2 py-1.5 font-mono text-xs">
                        <a className="text-primary hover:underline" href={`/activity/sessions/${encodeURIComponent(binding.sessionId)}`}
                          onClick={event => { event.preventDefault(); navigate(`/activity/sessions/${encodeURIComponent(binding.sessionId)}`); }}
                          title={binding.sessionId}>{fmtId(binding.sessionId, 13)}</a>
                      </td>
                      <td className="px-2 py-1.5 text-xs">{binding.state}</td>
                      <td className="px-2 py-1.5 font-mono text-xs">{fmtDateTime(binding.boundAt)}</td>
                      <td className="px-2 py-1.5 font-mono text-xs">{fmtDateTime(binding.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {account.bindings.truncated ? (
            <p className="mt-1 text-xs text-muted-foreground">
              Showing the first {account.bindings.preview.length} of {fmtCount(account.bindings.total)} bindings —{' '}
              <a className="text-primary hover:underline" href={relatedLink('sessions').href}
                onClick={event => { event.preventDefault(); navigate(relatedLink('sessions').href); }}>browse all sessions for this account →</a>
            </p>
          ) : null}
        </div>
      </Section>

      <Section title="Recent failures">
        {account.recentFailures.items.length === 0 ? (
          <p className="py-1 text-sm text-muted-foreground">
            {account.recentFailures.consecutive > 0
              ? `${account.recentFailures.consecutive} consecutive failures on the scheduler, but no failed attempts are retained in this window — see requests for the full history.`
              : 'No recent failures recorded for this account (known zero).'}
          </p>
        ) : (
          <>
            {account.recentFailures.consecutive > 0 ? <p className="py-1 text-sm">{account.recentFailures.consecutive} consecutive failure{account.recentFailures.consecutive === 1 ? '' : 's'} right now.</p> : null}
            <div className="overflow-x-auto rounded-lg border border-border" role="region" aria-label="Recent failures" tabIndex={0}>
              <table className="w-full text-sm">
                <caption className="sr-only">Recent failed attempts on this account</caption>
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="px-2 py-1.5 font-medium">Request</th><th className="px-2 py-1.5 font-medium">State</th><th className="px-2 py-1.5 font-medium">Failure class</th><th className="px-2 py-1.5 font-medium">Occurred</th>
                  </tr>
                </thead>
                <tbody>
                  {account.recentFailures.items.map(failure => (
                    <tr key={failure.attemptId} className="border-b border-border last:border-b-0">
                      <td className="px-2 py-1.5 font-mono text-xs">
                        <a className="text-primary hover:underline" href={`/activity/requests/${encodeURIComponent(failure.requestId)}`}
                          onClick={event => { event.preventDefault(); navigate(`/activity/requests/${encodeURIComponent(failure.requestId)}`); }}
                          title={`${failure.requestId} · attempt ${failure.attemptId}`}>{fmtId(failure.requestId, 13)}</a>
                      </td>
                      <td className="px-2 py-1.5 text-xs">{failure.state}</td>
                      <td className="px-2 py-1.5 font-mono text-xs">{failure.failureClass ?? '—'}</td>
                      <td className="px-2 py-1.5 font-mono text-xs">{failure.occurredAt ? fmtDateTime(failure.occurredAt) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Section>

      <Section title="Related resources">
        <div className="flex flex-wrap gap-2 text-sm">
          {(['requests', 'sessions', 'usage', 'audit'] as const).map(kind => {
            const related = relatedLink(kind);
            const label = { requests: 'Requests', sessions: 'Sessions', usage: 'Usage', audit: 'Audit' }[kind];
            return (
              <a key={kind} data-related={kind} className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-primary hover:bg-accent hover:underline"
                href={related.href} onClick={event => { event.preventDefault(); navigate(related.href); }}>
                {label} <span className="font-mono text-xs tabular-nums text-muted-foreground">{fmtCount(related.count)}</span>
              </a>
            );
          })}
        </div>
      </Section>

      {editing ? (
        <div className="flex items-end gap-2 border-t border-border px-4 py-3">
          <label className="flex min-w-0 grow flex-col gap-1 text-sm">
            <span className="text-xs font-medium text-muted-foreground">
              {editing.field === 'label' ? 'Label' : editing.field === 'weight' ? 'Weight (0.01 – 1000)' : 'Priority (whole number, 0 or more)'}
            </span>
            <Input id="account-edit" value={editing.value} onChange={event => setEditing({ ...editing, value: event.target.value })} />
          </label>
          <Button size="sm" disabled={pending !== null} data-action={editing.field === 'label' ? 'setLabel' : editing.field === 'weight' ? 'setWeight' : 'setPriority'}
            onClick={() => {
              if (editing.field === 'label') void mutate('updateAccount', { label: editing.value.trim() || null });
              else if (editing.field === 'weight') {
                const weight = Number(editing.value);
                if (!Number.isFinite(weight) || weight < 0.01 || weight > 1000) { notify({ tone: 'bad', text: 'Weight must be a number from 0.01 through 1000. The committed value remains unchanged.' }); return; }
                void mutate('updateAccount', { weight });
              } else {
                const priority = Number(editing.value);
                if (!Number.isSafeInteger(priority) || priority < 0) { notify({ tone: 'bad', text: 'Priority must be a whole number of 0 or more. The committed value remains unchanged.' }); return; }
                void mutate('updateAccount', { operation: 'set-priority', priority });
              }
            }}>Save</Button>
          <Button size="sm" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 border-t border-border px-4 py-3">
        {removed ? <span className="text-sm text-muted-foreground">Removed from the pool — its history stays under the anonymous id.</span> : null}
        {!removed && needsReauth ? <Button size="sm" data-action="reauthorizeAccount" disabled={pending !== null} onClick={() => void reauthorize()}>{pending === 'reauthorizeAccount' ? <><Loader2 className="animate-spin" />Starting…</> : <><KeyRound />Reauthorize</>}</Button> : null}
        {!removed && account.authorizationState === 'authorized' ? <Button size="sm" variant="outline" data-action="refreshAccountAuthorization" disabled={pending !== null} onClick={() => void mutate('refreshAccountAuthorization', {})}>{pending === 'refreshAccountAuthorization' ? 'Refreshing…' : <><RotateCw />Refresh authorization</>}</Button> : null}
        {!removed ? <Button size="sm" variant="outline" data-action="renameAccount" onClick={() => setEditing({ field: 'label', value: account.label ?? '' })}>Rename</Button> : null}
        {!removed ? <Button size="sm" variant="outline" data-action="adjustWeight" onClick={() => setEditing({ field: 'weight', value: String(account.weight) })}>Adjust weight</Button> : null}
        {!removed ? <Button size="sm" variant="outline" data-action="adjustPriority" onClick={() => setEditing({ field: 'priority', value: String(account.priority) })}>Set priority</Button> : null}
        {!removed && account.administrativeState === 'enabled' ? <Button size="sm" variant="outline" data-action="drainAccount" disabled={pending !== null} onClick={() => void mutate('updateAccount', { operation: 'drain' })}>Drain</Button> : null}
        {!removed && account.administrativeState === 'enabled' ? <Button size="sm" variant="outline" data-action="disableAccount" disabled={pending !== null} onClick={() => void mutate('updateAccount', { operation: 'disable' })}>Disable</Button> : null}
        {!removed && ['disabled', 'draining'].includes(account.administrativeState) ? <Button size="sm" variant="outline" data-action="enableAccount" disabled={pending !== null} onClick={() => void mutate('updateAccount', { operation: 'enable' })}>Enable</Button> : null}
        {!removed ? <Button size="sm" variant="destructive" data-action="removeAccount" onClick={event => { removeTrigger.current = event.currentTarget; setRemoving(true); }}>Remove…</Button> : null}
      </div>

      <div className="border-t border-border px-4 py-2">
        <p className="font-mono text-[10px] text-muted-foreground">getOperatorAccount · {account.consistency.version} · observed {fmtDateTime(account.observedAt)}</p>
      </div>

      {removing ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onClick={event => { if (event.target === event.currentTarget) setRemoving(false); }}>
          <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby="remove-title" data-surface="confirm-remove"
            className="w-full max-w-md rounded-xl border bg-card p-4 font-sans shadow-md">
            <h2 id="remove-title" className="text-base font-semibold">Remove “<span className="privacy-blur">{account.label ?? account.id}</span>” from the pool?</h2>
            <p className="privacy-blur mt-1 font-mono text-xs text-muted-foreground">{account.id} · {account.administrativeState} · {boundSessions} bound session{boundSessions === 1 ? '' : 's'}</p>
            <div className="mt-3 space-y-2 text-sm">
              <p><b>Credential:</b> deleted from the vault. You would need to sign in again to re-add this account.</p>
              <p><b>Scheduling:</b> {boundSessions === 0 ? 'no sessions to move — no conversation is interrupted.' : `${boundSessions} bound session${boundSessions === 1 ? '' : 's'} rebind to another account before removal completes.`}</p>
              <p><b>History:</b> kept. Past requests, usage and audit records remain under its anonymous id.</p>
              <p className="text-muted-foreground"><b>Recovery:</b> removal cannot be undone. To use this account again later, add and authorize it as a new account.</p>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" data-autofocus onClick={() => { setRemoving(false); removeTrigger.current?.focus(); }}>Cancel</Button>
              <Button variant="destructive" data-action="confirmRemoveAccount" disabled={removeBusy} onClick={() => void remove()}>{removeBusy ? <><Loader2 className="animate-spin" />Removing…</> : 'Remove account'}</Button>
            </div>
            <p className="mt-2 text-right font-mono text-[10px] text-muted-foreground">audit: operator · removeAccount</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ---------------- page ---------------- */

export function AccountsV3Page({ navigate, live, snapshotTick, startAuthorization, setAttention, accountId }: AccountsV3Props) {
  // Light periodic refresh: server-side self-healing (elapsed cooldowns → healthy)
  // runs on account list reads, so the page keeps polling — otherwise a recovered
  // account never surfaces (and the DB state never sweeps).
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => { const timer = window.setInterval(() => setRefreshTick(value => value + 1), 5_000); return () => window.clearInterval(timer); }, []);
  const [stateFilter, setStateFilter] = useState('');
  const [sort, setSort] = useState('state');
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput, 300).trim();
  const query = useMemo(() => ({
    limit: 50, sort,
    ...(stateFilter ? { state: stateFilter } : {}),
    ...(search ? { search } : {}),
  }), [stateFilter, sort, search]);
  const accounts = useResource<Page<OperatorAccountRow>>(`accounts:operator-list:${JSON.stringify(query)}`, () => listOperatorAccounts(query), [snapshotTick, live.reconcileTick, live.accountsTick, refreshTick, query]);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const [extraPages, setExtraPages] = useState<OperatorAccountRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const extraCountRef = useRef(0);
  extraCountRef.current = extraPages.length;

  useEffect(() => { setExtraPages([]); setNextCursor(null); }, [query, snapshotTick, live.reconcileTick]);
  // Server cursors are snapshot-bound, so a background refresh invalidates the
  // cursor chain: rebuild every already-loaded page from the fresh snapshot and
  // keep nextCursor pointing past the last loaded row (never back to page 1).
  useEffect(() => {
    if (!accounts.version || !accounts.data) return;
    let cancelled = false;
    const rebuild = async () => {
      let cursor = accounts.data?.nextCursor ?? null;
      const seen = new Set((accounts.data?.items ?? []).map(item => item.id));
      const rebuilt: OperatorAccountRow[] = [];
      let remaining = extraCountRef.current;
      while (cursor && remaining > 0) {
        try {
          const outcome = await listOperatorAccounts({ ...query, cursor });
          if (cancelled) return;
          for (const item of outcome.data.items) if (!seen.has(item.id)) { seen.add(item.id); rebuilt.push(item); }
          remaining -= outcome.data.items.length;
          cursor = outcome.data.nextCursor;
        } catch { if (!cancelled) { setExtraPages([]); setNextCursor(accounts.data?.nextCursor ?? null); } return; }
      }
      if (cancelled) return;
      setExtraPages(rebuilt);
      setNextCursor(cursor);
    };
    void rebuild();
  }, [accounts.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadMore = useCallback(async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const outcome = await listOperatorAccounts({ ...query, cursor: nextCursor });
      setExtraPages(current => {
        const seen = new Set([...(accounts.data?.items ?? []), ...current].map(item => item.id));
        return [...current, ...outcome.data.items.filter(item => !seen.has(item.id))];
      });
      setNextCursor(outcome.data.nextCursor);
    } catch {
      // A stale snapshot cursor (refresh raced the click) falls back to the first page.
      accounts.reload();
    } finally { setLoadingMore(false); }
  }, [nextCursor, query, accounts]);

  const allItems = useMemo(() => [...(accounts.data?.items ?? []), ...extraPages], [accounts.data, extraPages]);
  const statusCounts = useMemo(() => {
    const counts = { all: allItems.length, active: 0, paused: 0, limited: 0, exceeded: 0, reauth: 0, deactivated: 0 };
    for (const account of allItems) counts[operatorAccountStatus(account).key] += 1;
    return counts;
  }, [allItems]);

  // Same attention rollup the nav badge uses (loaded rows only; the note flags partiality).
  useEffect(() => {
    const attention = statusCounts.reauth + statusCounts.limited + statusCounts.exceeded;
    setAttention({ count: attention, loadedNote: typeof accounts.data?.total === 'number' && accounts.data.total > allItems.length });
  }, [statusCounts, accounts.data, allItems.length, setAttention]);

  const narrow = useMediaQuery('(max-width: 960px)');
  const selectedId = accountId ?? (narrow ? undefined : allItems[0]?.id);
  const select = useCallback((id: string) => navigate(`/accounts?selected=${encodeURIComponent(id)}`), [navigate]);
  const listState = resolveSurfaceState(accounts, { isEmpty: page => page.items.length === 0 });
  const showList = !narrow || !accountId;
  const poolEmpty = listState === 'empty' && !stateFilter && !search;

  const detailNode = selectedId ? (
    <AccountDetailV3 key={selectedId} accountId={selectedId} navigate={navigate} live={live} snapshotTick={snapshotTick}
      onChanged={() => accounts.reload()} startAuthorization={startAuthorization} narrow={narrow} notify={setNotice} />
  ) : null;

  return (
    <div data-surface="accounts" data-surface-state={listState} data-data-source={accounts.simulated ? 'fixture' : 'live'} className="font-sans">
      <div className="mb-4 flex items-baseline gap-3">
        <h1 className="text-lg font-semibold tracking-tight">Accounts</h1>
        <span className="text-sm text-muted-foreground">
          {accounts.data?.total ?? statusCounts.all} account{(accounts.data?.total ?? statusCounts.all) === 1 ? '' : 's'}{stateFilter || search ? ' matching' : ''} · {statusCounts.active} active
        </span>
      </div>

      {notice ? <div role="status" className={cn('mb-3 rounded-lg border p-2.5 text-sm', notice.tone === 'ok' ? 'border-emerald-500/30 bg-emerald-500/10' : notice.tone === 'bad' ? 'border-red-500/30 bg-red-500/10' : 'border-border bg-muted/50')}>{notice.text}</div> : null}

      {poolEmpty ? (
        <div data-surface="accounts-list" data-surface-state="empty" className="rounded-xl border bg-card p-8 text-center">
          <h2 className="text-base font-semibold">The pool is empty</h2>
          <p className="mt-1 text-sm text-muted-foreground">Add your first Grok account and it starts serving traffic within a minute.</p>
          <Button className="mt-4" onClick={() => void startAuthorization()}>Add account</Button>
        </div>
      ) : (
        <div className={cn('grid gap-4', !narrow && 'grid-cols-[minmax(280px,360px)_1fr]')}>
          {showList ? (
            <div data-surface="accounts-list" data-surface-state={listState} className="min-w-0">
              <div className="mb-2 flex items-center gap-2">
                <div className="relative grow">
                  <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input aria-label="Search accounts" placeholder="Search label or id…" className="pl-8" value={searchInput} onChange={event => setSearchInput(event.target.value)} />
                </div>
                <select aria-label="Filter accounts" data-action="filterAccounts" data-filter={stateFilter} value={stateFilter} onChange={event => setStateFilter(event.target.value)}
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px]">
                  {STATE_FILTER_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
                <select aria-label="Sort accounts" data-action="sortAccounts" value={sort} onChange={event => setSort(event.target.value)}
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px]">
                  {SORT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </div>
              {listState === 'loading' ? (
                <div className="space-y-2">{Array.from({ length: 5 }, (_, i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />)}</div>
              ) : !accounts.data ? (
                <div className="rounded-xl border bg-card p-4 text-sm" role="alert">
                  Couldn't load accounts · {accounts.failure?.message ?? 'unknown failure'}
                  <Button variant="outline" size="sm" className="mt-2 block" onClick={() => accounts.reload()}>Retry</Button>
                </div>
              ) : (
                <div className="flex flex-col gap-1" role="listbox" aria-label="Accounts">
                  {allItems.map(account => <AccountListRow key={account.id} account={account} selected={account.id === selectedId} onSelect={() => select(account.id)} />)}
                  {allItems.length === 0 ? (
                    <div className="rounded-xl border bg-card p-4 text-sm" data-surface-state="empty">
                      <p className="text-muted-foreground">No accounts match this filter or search.</p>
                      <Button variant="outline" size="sm" className="mt-2" onClick={() => { setStateFilter(''); setSearchInput(''); }}>Clear filter and search</Button>
                    </div>
                  ) : null}
                </div>
              )}
              {nextCursor ? <Button variant="outline" size="sm" className="mt-2 w-full" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? 'Loading…' : `Load more (${allItems.length} of ${accounts.data?.total ?? '?'})`}</Button> : null}
              <p className="mt-2 font-mono text-[10px] text-muted-foreground">listOperatorAccounts · limit 50 · server filter/sort · cursor-paginated</p>
            </div>
          ) : null}
          <div className="min-w-0">{detailNode}</div>
        </div>
      )}
    </div>
  );
}
