import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAccount, listAccounts, runDomainMutation, stateForError } from '../api';
import { useMediaQuery, useResource, resolveSurfaceState } from '../hooks';
import type { AccountView, Page } from '../types';
import { exclusionSummary, reasonCopy } from '../copy';
import { fmtDateTime, fmtId, fmtWeight } from '../format';
import { accountStatus, CapacityMeter, StatusBadge, type AccountStatusKey } from '../components/status';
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

type SortKey = 'status' | 'label' | 'updated';
type StatusFilter = 'all' | AccountStatusKey;

const STATUS_FILTERS: StatusFilter[] = ['all', 'active', 'paused', 'limited', 'exceeded', 'reauth', 'deactivated'];
const STATUS_RANK: Record<AccountStatusKey, number> = { reauth: 0, exceeded: 1, limited: 2, paused: 3, active: 4, deactivated: 5 };

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(value), ms); return () => window.clearTimeout(timer); }, [value, ms]);
  return debounced;
}

/* ---------------- left column: account list ---------------- */

function AccountListRow({ account, selected, onSelect }: { account: AccountView; selected: boolean; onSelect: () => void }) {
  const status = accountStatus(account);
  const summary = exclusionSummary(account);
  return (
    <button type="button" role="option" data-account-id={account.id} aria-selected={selected} onClick={onSelect}
      className={cn('flex w-full flex-col gap-1 rounded-lg border px-3 py-2 text-left transition-colors outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px]',
        selected ? 'border-primary/40 bg-accent' : 'border-transparent hover:bg-accent/60')}>
      <span className="flex items-center justify-between gap-2">
        <span data-field="label" className="privacy-blur truncate text-sm font-medium">{account.label ?? account.id}</span>
        <StatusBadge status={status.key} title={status.title} />
      </span>
      <span data-field="id" className="privacy-blur truncate font-mono text-xs text-muted-foreground">{account.id}</span>
      {summary ? <span data-field="summary" className="truncate text-xs text-muted-foreground">{summary}</span> : null}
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

export function AccountDetailV3({ accountId, navigate, live, snapshotTick, fallback, onChanged, startAuthorization, narrow, notify }: {
  accountId: string;
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  fallback?: AccountView;
  onChanged: () => void;
  startAuthorization: (accountId?: string) => Promise<unknown>;
  narrow: boolean;
  notify: (notice: { tone: 'ok' | 'bad' | 'info'; text: string } | null) => void;
}) {
  const detail = useResource<AccountView>(`accounts:detail:${accountId}`, async () => {
    try { return await getAccount(accountId); }
    catch (cause) {
      if (fallback) return { data: fallback, simulated: false };
      throw cause;
    }
  }, [accountId, snapshotTick, live.reconcileTick, live.accountsTick]);

  const account = detail.data ?? fallback ?? null;
  const removed = account?.state === 'removed';
  const [pending, setPending] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ field: 'label' | 'weight'; value: string } | null>(null);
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
  const profile = account.profile;
  const status = accountStatus(account);
  const eligible = scheduling?.eligible ?? false;
  const needsReauth = ['reauthorization-required', 'invalid', 'revoked'].includes(account.authorization)
    || (account.authorization === 'unknown' && account.state === 'enabled' && scheduling !== null && !eligible);
  const whyCopies = scheduling && !eligible
    ? scheduling.reasons.map(reason => reasonCopy(reason, { cooldownUntil: scheduling.schedulerHealth?.cooldownUntil, resetAt: account.capacity?.resetAt })).filter(Boolean) as string[]
    : [];
  const boundSessions = scheduling?.active ?? 0;
  const capacityClass = scheduling?.capacityClass ?? account.capacity?.capacityClass ?? null;
  const planKnown = profile?.planClass && profile.planClass !== 'unknown';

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

      {(!eligible || whyCopies.length > 0) && account.state !== 'removed' ? (() => {
        const lead = whyCopies.length ? whyCopies.join(' · ') : exclusionSummary(account) ?? 'Excluded from scheduling';
        const sentences = [/[.!?]$/.test(lead) ? lead : `${lead}.`];
        if (needsReauth) sentences.push('Reauthorizing signs the account in again — nothing else is affected.');
        if (account.health === 'cooldown' && scheduling?.schedulerHealth?.cooldownUntil) sentences.push(`Back automatically at ${fmtDateTime(scheduling.schedulerHealth.cooldownUntil)}.`);
        return (
          <div data-surface="why-not-serving" className="mx-4 mb-3 rounded-lg border border-border bg-muted/50 p-3 text-sm">
            <b>Why it isn't serving:</b> {sentences.join(' ')}
          </div>
        );
      })() : null}

      <Section title="Authorization">
        <KVRow label="State"><span className="font-mono text-xs" title={`authorization: ${account.authorization}`}>{account.authorization}</span></KVRow>
        <KVRow label="Authorized">{profile?.authorizedAt ? fmtDateTime(profile.authorizedAt) : '—'}</KVRow>
        <KVRow label="Last refresh">{profile?.refreshedAt ? fmtDateTime(profile.refreshedAt) : '—'}{profile?.lastErrorClass ? <span className="text-muted-foreground"> — failed: {profile.lastErrorClass}</span> : null}</KVRow>
        <KVRow label="Credential">{account.credentialPresent ? 'stored, encrypted' : 'not stored'}</KVRow>
      </Section>

      <Section title="Plan & capabilities">
        <KVRow label="Plan">
          {planKnown ? profile!.planClass : 'unknown'}
          {profile ? <span className="text-muted-foreground"> · {profile.quality}{profile.freshness === 'stale' ? ', stale' : ''}</span> : null}
          {!planKnown ? <span className="text-muted-foreground"> — {profile?.planSource === 'derived' ? 'inferred from usage — the token carries no explicit plan' : 'x.ai token carries no plan claim'}</span> : null}
        </KVRow>
        <KVRow label="Capabilities">{profile?.capabilities.length ? profile.capabilities.join(', ') : 'unknown'}</KVRow>
        <KVRow label="Capacity">
          <span className="flex flex-wrap items-center gap-2">
            <CapacityMeter capacityClass={capacityClass} resetAt={account.capacity?.resetAt} />
            <a className="text-primary hover:underline" href={`/usage?account=${encodeURIComponent(account.id)}`}
              onClick={event => { event.preventDefault(); navigate(`/usage?account=${encodeURIComponent(account.id)}`); }}>quota history →</a>
          </span>
        </KVRow>
        <KVRow label="Quota signal">{account.quota.quality === 'unknown' ? <span className="text-muted-foreground">unknown — {!account.quota.source || account.quota.source === 'unobserved' ? 'no capacity signal observed yet' : 'capacity not reported by the provider'}</span> : `${account.quota.quality} · ${account.quota.freshness}`}</KVRow>
      </Section>

      <Section title="Scheduling">
        <KVRow label="Eligible">{eligible ? 'yes' : 'no'}</KVRow>
        {scheduling && !eligible && scheduling.reasons.length ? <KVRow label="Reason"><span className="font-mono text-xs">{scheduling.reasons.join(', ')}</span></KVRow> : null}
        <KVRow label="Priority / weight">{account.priority} · {scheduling ? `${fmtWeight(scheduling.configuredWeight)} → ${fmtWeight(scheduling.effectiveWeight)}` : fmtWeight(account.weight)}</KVRow>
        <KVRow label="Bound sessions">{scheduling ? `${scheduling.active} / ${scheduling.limit ?? '—'}` : '—'}</KVRow>
        {scheduling?.schedulerHealth?.cooldownUntil ? <KVRow label="Cooldown until">{fmtDateTime(scheduling.schedulerHealth.cooldownUntil)}</KVRow> : null}
      </Section>

      {editing ? (
        <div className="flex items-end gap-2 border-t border-border px-4 py-3">
          <label className="flex min-w-0 grow flex-col gap-1 text-sm">
            <span className="text-xs font-medium text-muted-foreground">{editing.field === 'label' ? 'Label' : 'Weight (0.01 – 1000)'}</span>
            <Input id="account-edit" value={editing.value} onChange={event => setEditing({ ...editing, value: event.target.value })} />
          </label>
          <Button size="sm" disabled={pending !== null} data-action={editing.field === 'label' ? 'setLabel' : 'setWeight'}
            onClick={() => {
              if (editing.field === 'label') void mutate('updateAccount', { label: editing.value.trim() || null });
              else {
                const weight = Number(editing.value);
                if (!Number.isFinite(weight) || weight < 0.01 || weight > 1000) { notify({ tone: 'bad', text: 'Weight must be a number from 0.01 through 1000. The committed value remains unchanged.' }); return; }
                void mutate('updateAccount', { weight });
              }
            }}>Save</Button>
          <Button size="sm" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 border-t border-border px-4 py-3">
        {removed ? <span className="text-sm text-muted-foreground">Removed from the pool — its history stays under the anonymous id.</span> : null}
        {!removed && needsReauth ? <Button size="sm" data-action="reauthorizeAccount" disabled={pending !== null} onClick={() => void reauthorize()}>{pending === 'reauthorizeAccount' ? <><Loader2 className="animate-spin" />Starting…</> : <><KeyRound />Reauthorize</>}</Button> : null}
        {!removed && account.authorization === 'authorized' ? <Button size="sm" variant="outline" data-action="refreshAccountAuthorization" disabled={pending !== null} onClick={() => void mutate('refreshAccountAuthorization', {})}>{pending === 'refreshAccountAuthorization' ? 'Refreshing…' : <><RotateCw />Refresh authorization</>}</Button> : null}
        {!removed ? <Button size="sm" variant="outline" data-action="renameAccount" onClick={() => setEditing({ field: 'label', value: account.label ?? '' })}>Rename</Button> : null}
        {!removed ? <Button size="sm" variant="outline" data-action="adjustWeight" onClick={() => setEditing({ field: 'weight', value: String(account.weight) })}>Adjust weight</Button> : null}
        {!removed && account.state === 'enabled' ? <Button size="sm" variant="outline" data-action="drainAccount" disabled={pending !== null} onClick={() => void mutate('updateAccount', { operation: 'drain' })}>Drain</Button> : null}
        {!removed && account.state === 'enabled' ? <Button size="sm" variant="outline" data-action="disableAccount" disabled={pending !== null} onClick={() => void mutate('updateAccount', { operation: 'disable' })}>Disable</Button> : null}
        {!removed && ['disabled', 'draining'].includes(account.state) ? <Button size="sm" variant="outline" data-action="enableAccount" disabled={pending !== null} onClick={() => void mutate('updateAccount', { operation: 'enable' })}>Enable</Button> : null}
        {!removed ? <Button size="sm" variant="destructive" data-action="removeAccount" onClick={event => { removeTrigger.current = event.currentTarget; setRemoving(true); }}>Remove…</Button> : null}
      </div>

      {removing ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onClick={event => { if (event.target === event.currentTarget) setRemoving(false); }}>
          <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby="remove-title" data-surface="confirm-remove"
            className="w-full max-w-md rounded-xl border bg-card p-4 font-sans shadow-md">
            <h2 id="remove-title" className="text-base font-semibold">Remove “<span className="privacy-blur">{account.label ?? account.id}</span>” from the pool?</h2>
            <p className="privacy-blur mt-1 font-mono text-xs text-muted-foreground">{account.id} · {account.state} · {boundSessions} bound session{boundSessions === 1 ? '' : 's'}</p>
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
  // runs on listAccounts reads, so the page must keep polling like the old Pool did —
  // otherwise a recovered account never surfaces (and the DB state never sweeps).
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => { const timer = window.setInterval(() => setRefreshTick(value => value + 1), 5_000); return () => window.clearInterval(timer); }, []);
  const accounts = useResource<Page<AccountView>>('accounts:list', () => listAccounts({ limit: 50, sort: 'state' }), [snapshotTick, live.reconcileTick, live.accountsTick, refreshTick]);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [sort, setSort] = useState<SortKey>('status');
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput, 300).trim().toLowerCase();
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const [extraPages, setExtraPages] = useState<AccountView[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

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
  const filtered = useMemo(() => {
    let items = allItems;
    if (search) items = items.filter(a => (a.label ?? '').toLowerCase().includes(search) || a.id.includes(search));
    if (filter !== 'all') items = items.filter(a => accountStatus(a).key === filter);
    const sorted = [...items];
    if (sort === 'label') sorted.sort((a, b) => (a.label ?? a.id).localeCompare(b.label ?? b.id));
    else if (sort === 'updated') sorted.sort((a, b) => (b.updatedAt ? Date.parse(b.updatedAt) : 0) - (a.updatedAt ? Date.parse(a.updatedAt) : 0));
    else sorted.sort((a, b) => STATUS_RANK[accountStatus(a).key] - STATUS_RANK[accountStatus(b).key] || (a.label ?? a.id).localeCompare(b.label ?? b.id));
    return sorted;
  }, [allItems, search, filter, sort]);

  const statusCounts = useMemo(() => {
    const counts = { all: allItems.length, active: 0, paused: 0, limited: 0, exceeded: 0, reauth: 0, deactivated: 0 };
    for (const account of allItems) counts[accountStatus(account).key] += 1;
    return counts;
  }, [allItems]);

  // Same attention rollup the nav badge uses (accountGroup semantics via status keys).
  useEffect(() => {
    const attention = statusCounts.reauth + statusCounts.limited + statusCounts.exceeded;
    setAttention({ count: attention, loadedNote: typeof accounts.data?.total === 'number' && accounts.data.total > allItems.length });
  }, [statusCounts, accounts.data, allItems.length, setAttention]);

  const narrow = useMediaQuery('(max-width: 960px)');
  const selectedId = accountId ?? (narrow ? undefined : filtered[0]?.id);
  const select = useCallback((id: string) => navigate(`/accounts?selected=${encodeURIComponent(id)}`), [navigate]);
  const listState = resolveSurfaceState(accounts, { isEmpty: page => page.items.length === 0 });
  const showList = !narrow || !accountId;

  const detailNode = selectedId ? (
    <AccountDetailV3 key={selectedId} accountId={selectedId} navigate={navigate} live={live} snapshotTick={snapshotTick}
      fallback={allItems.find(account => account.id === selectedId)}
      onChanged={() => accounts.reload()} startAuthorization={startAuthorization} narrow={narrow} notify={setNotice} />
  ) : null;

  return (
    <div data-surface="accounts" data-surface-state={listState} data-data-source={accounts.simulated ? 'fixture' : 'live'} className="font-sans">
      <div className="mb-4 flex items-baseline gap-3">
        <h1 className="text-lg font-semibold tracking-tight">Accounts</h1>
        <span className="text-sm text-muted-foreground">{statusCounts.all} account{statusCounts.all === 1 ? '' : 's'} · {statusCounts.active} active</span>
      </div>

      {notice ? <div role="status" className={cn('mb-3 rounded-lg border p-2.5 text-sm', notice.tone === 'ok' ? 'border-emerald-500/30 bg-emerald-500/10' : notice.tone === 'bad' ? 'border-red-500/30 bg-red-500/10' : 'border-border bg-muted/50')}>{notice.text}</div> : null}

      {listState === 'empty' ? (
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
                <select aria-label="Sort accounts" data-action="sortAccounts" value={sort} onChange={event => setSort(event.target.value as SortKey)}
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px]">
                  <option value="status">By status</option>
                  <option value="label">By label</option>
                  <option value="updated">By updated</option>
                </select>
              </div>
              <div className="mb-2 flex flex-wrap gap-1" role="group" aria-label="Filter accounts by status" data-filter={filter}>
                {STATUS_FILTERS.map(key => (
                  <button key={key} type="button" data-status-filter={key} aria-pressed={filter === key} onClick={() => setFilter(key)}
                    className={cn('rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
                      filter === key ? 'border-primary/40 bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground')}>
                    {key} {key === 'all' ? statusCounts.all : statusCounts[key]}
                  </button>
                ))}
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
                  {filtered.map(account => <AccountListRow key={account.id} account={account} selected={account.id === selectedId} onSelect={() => select(account.id)} />)}
                  {filtered.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No accounts match this filter or search.</p> : null}
                </div>
              )}
              {nextCursor ? <Button variant="outline" size="sm" className="mt-2 w-full" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? 'Loading…' : `Load more (${allItems.length} of ${accounts.data?.total ?? '?'})`}</Button> : null}
              <p className="mt-2 font-mono text-[10px] text-muted-foreground">listAccounts · limit 50 · cursor-paginated</p>
            </div>
          ) : null}
          <div className="min-w-0">{detailNode}</div>
        </div>
      )}
    </div>
  );
}
