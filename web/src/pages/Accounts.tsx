import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAccount, listAccounts, runDomainMutation, stateForError } from '../api';
import { useMediaQuery, useResource, resolveSurfaceState, type Resource } from '../hooks';
import type { AccountView, Page } from '../types';
import { accountGroup, accountStateBadge, authorizationBadge, capacityLabel, exclusionSummary, healthBadge, reasonCopy } from '../copy';
import { fmtDateTime, fmtId, fmtWeight } from '../format';
import { Badge, ConfirmModal, EmptyState, FailureBlock, KV, Pager, Provenance, Seg, SkeletonRows } from '../components';
import type { LiveSnapshot, Navigate } from '../App';
import { attentionFromAccounts } from './Overview';

interface AccountsProps {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  accountId?: string;
  startAuthorization: (accountId?: string) => Promise<unknown>;
  setAttention: (value: { count: number; loadedNote: boolean }) => void;
}

type FilterGroup = 'all' | 'serving' | 'attention' | 'off';

const FILTER_OPTIONS: Array<{ value: FilterGroup; label: string }> = [
  { value: 'all', label: 'All' }, { value: 'serving', label: 'Serving' }, { value: 'attention', label: 'Attention' }, { value: 'off', label: 'Off' },
];

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(value), ms); return () => window.clearTimeout(timer); }, [value, ms]);
  return debounced;
}

export function Notice({ notice }: { notice: { tone: 'ok' | 'bad' | 'info'; text: string } | null }) {
  if (!notice) return null;
  return <div className={`notice ${notice.tone === 'info' ? '' : notice.tone}`} role="status">{notice.text}</div>;
}

export function AccountsPage({ navigate, live, snapshotTick, accountId, startAuthorization, setAttention }: AccountsProps) {
  const [filter, setFilter] = useState<FilterGroup>('all');
  const [searchInput, setSearchInput] = useState(() => new URLSearchParams(location.search).get('search') ?? '');
  const search = useDebounced(searchInput, 300);
  const [extraPages, setExtraPages] = useState<AccountView[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const list = useResource<Page<AccountView>>(
    `accounts:list:${search}`,
    () => listAccounts({ limit: 50, sort: 'label', ...(search ? { search } : {}) }),
    [snapshotTick, live.reconcileTick, live.accountsTick, search],
  );

  // pagination: Load more appends to the base page; filter/search/snapshot
  // resets clear appended pages, background revalidations keep them.
  useEffect(() => { setExtraPages([]); setNextCursor(null); }, [search, snapshotTick, live.reconcileTick]);
  useEffect(() => { if (list.version) setNextCursor(list.data?.nextCursor ?? null); }, [list.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMore = useCallback(async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const outcome = await listAccounts({ limit: 50, sort: 'label', ...(search ? { search } : {}), cursor: nextCursor });
      setExtraPages(current => {
        const seen = new Set(current.map(item => item.id).concat(list.data?.items.map(item => item.id) ?? []));
        return [...current, ...outcome.data.items.filter(item => !seen.has(item.id))];
      });
      setNextCursor(outcome.data.nextCursor);
    } finally { setLoadingMore(false); }
  }, [nextCursor, search, list.data]);

  const allItems = useMemo(() => [...(list.data?.items ?? []), ...extraPages], [list.data, extraPages]);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const filtered = useMemo(() => filter === 'all' ? allItems : allItems.filter(account => accountGroup(account) === filter), [allItems, filter]);
  const counts = useMemo(() => {
    const base = { all: allItems.length, serving: 0, attention: 0, off: 0 };
    for (const account of allItems) base[accountGroup(account)] += 1;
    return base;
  }, [allItems]);
  const attention = useMemo(() => attentionFromAccounts(allItems, list.data?.total), [allItems, list.data]);
  useEffect(() => { setAttention({ count: attention.count, loadedNote: attention.loadedNote }); }, [attention, setAttention]);

  // selection: URL id, else auto-select first visible account
  const selectedId = accountId ?? filtered[0]?.id;
  const narrow = useMediaQuery('(max-width: 960px)');
  const showList = !narrow || !accountId;
  const showDetail = !narrow || Boolean(accountId);

  const listState = resolveSurfaceState(list, { isEmpty: page => page.items.length === 0 });

  return (
    <div data-surface="accounts" data-surface-state={listState} data-data-source={list.simulated ? 'fixture' : 'live'}>
      <div className="crumb">
        <h1>Accounts</h1>
        <span className="sub">{counts.all} loaded{list.data?.total != null ? ` of ${list.data.total}` : ''} · {counts.serving} serving · <b>{counts.attention} need attention</b></span>
        <span className="meta"><Provenance snapshot={list.data?.snapshotId} operation="listAccounts" /></span>
      </div>

      <Notice notice={notice} />

      {showList ? (
        <>
          <div className="filters">
            <div className="search">🔍<input aria-label="Search accounts" placeholder="Search label…" value={searchInput} onChange={event => setSearchInput(event.target.value)} /></div>
            <span data-filter={filter}>
              <Seg name="Account filter" value={filter} onChange={value => setFilter(value as FilterGroup)}
                options={FILTER_OPTIONS.map(option => ({ ...option, label: `${option.label} ${counts[option.value]}` }))} />
            </span>
            <span className="prov">limit 50 · cursor-paginated{attention.loadedNote ? ' · counts on loaded accounts' : ''}</span>
          </div>
          <div className="layout">
            <div className="panel flush" data-surface="accounts-list" data-surface-state={listState}>
              {listState === 'loading' ? <SkeletonRows rows={5} /> :
                listState === 'empty' ? <EmptyState noun="accounts" body="The pool is empty. Add your first Grok account and it will start serving traffic within a minute." action={{ label: '+ Add account', primary: true, onClick: () => void startAuthorization() }} provenance="listAccounts · 200 · total 0" /> :
                !list.data ? <FailureBlock failure={list.failure!} noun="accounts" onRetry={list.reload} provenance="listAccounts" /> :
                <>
                  <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
                    <table>
                      <caption className="sr-only">Accounts</caption>
                      <thead><tr><th>Account</th><th>State</th><th>Auth</th><th>Health</th><th>Capacity</th><th className="num">Wt</th></tr></thead>
                      <tbody>
                        {filtered.map(account => {
                          const state = accountStateBadge(account); const auth = authorizationBadge(account.authorization); const health = healthBadge(account.health);
                          const dormant = account.state === 'disabled' || account.state === 'removed';
                          const href = `/accounts/${encodeURIComponent(account.id)}`;
                          return (
                            <tr key={account.id} className={`clickable ${account.id === selectedId ? 'selected' : ''}`} data-account-id={account.id}
                              aria-selected={account.id === selectedId}
                              onClick={() => navigate(href)}>
                              <td><span className="lbl">{account.label ?? account.id}</span><br /><span className="id" style={{ whiteSpace: 'nowrap' }}>{account.id}</span></td>
                              <td><Badge tone={state.tone} label={state.label} title={state.title} /></td>
                              <td><Badge tone={auth.tone} label={auth.label} title={auth.title} /></td>
                              <td><Badge tone={health.tone} label={health.label} title={health.title} /></td>
                              <td className="mono">{capacityLabel(account.scheduling?.capacityClass ?? account.capacity?.capacityClass ?? 'unknown')}</td>
                              <td className="num">{dormant ? '—' : fmtWeight(account.weight)}</td>
                            </tr>
                          );
                        })}
                        {filtered.length === 0 ? <tr><td colSpan={6}><div className="state"><h2>No accounts in this group</h2><p>Try a different filter or search.</p></div></td></tr> : null}
                      </tbody>
                    </table>
                  </div>
                  <Pager shown={allItems.length} total={list.data.total} nextCursor={nextCursor} onLoadMore={() => void loadMore()} loading={loadingMore} />
                </>}
            </div>
            {showDetail && selectedId ? (
              <AccountDetail key={selectedId} accountId={selectedId} navigate={navigate} live={live} snapshotTick={snapshotTick}
                fallback={allItems.find(account => account.id === selectedId)}
                onChanged={() => list.reload()} startAuthorization={startAuthorization} narrow={narrow} notify={setNotice} />
            ) : null}
          </div>
        </>
      ) : null}
      {!showList && accountId ? (
        <AccountDetail key={accountId} accountId={accountId} navigate={navigate} live={live} snapshotTick={snapshotTick}
          fallback={allItems.find(account => account.id === accountId)}
          onChanged={() => list.reload()} startAuthorization={startAuthorization} narrow={narrow} notify={setNotice} />
      ) : null}
    </div>
  );
}

/* ---------------- detail panel ---------------- */

function AccountDetail({ accountId, navigate, live, snapshotTick, fallback, onChanged, startAuthorization, narrow, notify }: {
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
  const setNotice = notify;

  const mutate = useCallback(async (operationId: string, body: Record<string, unknown> | undefined, successCopy: string) => {
    if (!account) return;
    setPending(operationId); setConflict(null); setNotice(null);
    try {
      const outcome = await runDomainMutation(operationId, { path: { accountId: account.id }, body, ifMatch: account.revision });
      const result = outcome.data as { auditId?: string };
      setNotice({ tone: 'ok', text: `Saved · ${operationId}${result?.auditId ? ` · audit ${fmtId(result.auditId, 8)}` : ''}` });
      setEditing(null);
      detail.reload(); onChanged();
      return outcome.data;
    } catch (cause) {
      const mapped = stateForError(cause);
      if (mapped.state === 'conflict') setConflict(mapped.message);
      else setNotice({ tone: 'bad', text: `Couldn't save · ${mapped.message}` });
      return null;
    } finally { setPending(null); }
  }, [account, detail, onChanged]);

  const reauthorize = useCallback(async () => {
    if (!account) return;
    setPending('reauthorizeAccount');
    try { await startAuthorization(account.id); setNotice({ tone: 'info', text: 'Authorization started — finish sign-in from the card above.' }); }
    catch (cause) { setNotice({ tone: 'bad', text: `Couldn't start authorization · ${stateForError(cause).message}` }); }
    finally { setPending(null); }
  }, [account, startAuthorization]);

  const remove = useCallback(async () => {
    if (!account) return;
    setRemoveBusy(true);
    try {
      const outcome = await runDomainMutation('removeAccount', { path: { accountId: account.id }, ifMatch: account.revision });
      const result = outcome.data as { vaultCleanupEffect?: string; bindingEffect?: string; auditId?: string };
      setRemoving(false);
      setNotice({ tone: 'ok', text: `Removed ${account.label ?? account.id} · credential ${result?.vaultCleanupEffect === 'deleted' ? 'deleted' : 'cleanup: ' + (result?.vaultCleanupEffect ?? 'n/a')} · history kept` });
      onChanged();
      navigate('/accounts');
    } catch (cause) {
      setRemoving(false);
      setNotice({ tone: 'bad', text: `Couldn't remove · ${stateForError(cause).message}` });
    } finally { setRemoveBusy(false); }
  }, [account, navigate, onChanged]);

  if (!account && detail.status === 'loading') return <div className="panel detail" data-surface="account-detail" data-surface-state="loading"><SkeletonRows rows={5} /></div>;
  if (!account) return <div className="panel detail" data-surface="account-detail" data-surface-state={detail.failure?.state ?? 'error'}><FailureBlock failure={detail.failure!} noun="account" onRetry={detail.reload} provenance="getAccount" /></div>;

  const scheduling = account.scheduling;
  const profile = account.profile;
  const state = accountStateBadge(account);
  const group = accountGroup(account);
  const headBadge = group === 'attention'
    ? { tone: 'bad' as const, label: 'action needed', title: state.title }
    : group === 'off'
      ? { tone: 'mute' as const, label: state.label, title: state.title }
      : { tone: 'ok' as const, label: 'serving', title: state.title };
  const eligible = scheduling?.eligible ?? false;
  const needsReauth = ['reauthorization-required', 'invalid', 'revoked'].includes(account.authorization)
    || (account.authorization === 'unknown' && account.state === 'enabled' && scheduling !== null && !eligible);
  const whyCopies = scheduling && !eligible
    ? scheduling.reasons.map(reason => reasonCopy(reason, { cooldownUntil: scheduling.schedulerHealth?.cooldownUntil })).filter(Boolean) as string[]
    : [];
  const phrase = `remove ${account.label ?? account.id}`;
  const boundSessions = scheduling?.active ?? 0;

  return (
    <div className="panel detail" data-surface="account-detail" data-surface-state={conflict ? 'conflict' : removing ? 'destructive-confirmation' : 'ready'}>
      <div className="d-head">
        {narrow ? <p style={{ marginBottom: 6 }}><a className="rowlink" href="/accounts" onClick={event => { event.preventDefault(); navigate('/accounts'); }}>← All accounts</a></p> : null}
        <h2>{account.label ?? account.id} <Badge tone={headBadge.tone} label={headBadge.label} title={headBadge.title} /></h2>
        <div className="id">{account.id} · {account.revision} · updated {fmtDateTime(account.updatedAt)}</div>
      </div>

      <Notice notice={null} />
      {conflict ? (
        <div className="why bad" role="alert">
          <b>This account changed while you were editing.</b> {conflict} Your entered values are kept.
          <div style={{ marginTop: 8, display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => { setConflict(null); detail.reload(); }}>Review latest</button>
            <button type="button" className="btn btn-sm" onClick={() => { setConflict(null); setEditing(null); }}>Discard my edits</button>
          </div>
        </div>
      ) : null}

      {(!eligible || whyCopies.length > 0) && account.state !== 'removed' ? (() => {
        const lead = whyCopies.length ? whyCopies.join(' · ') : exclusionSummary(account) ?? 'Excluded from scheduling';
        const sentences = [/[.!?]$/.test(lead) ? lead : `${lead}.`];
        if (needsReauth) sentences.push('Reauthorizing signs the account in again — nothing else is affected.');
        if (account.health === 'cooldown' && scheduling?.schedulerHealth?.cooldownUntil) sentences.push(`Back automatically at ${fmtDateTime(scheduling.schedulerHealth.cooldownUntil)}.`);
        return (
          <div className="why">
            <b>Why it isn't serving:</b> {sentences.join(' ')}
          </div>
        );
      })() : null}

      <div className="d-section">
        <h3>Authorization</h3>
        <KV rows={[
          ['State', <span key="s" className="mono" title={`authorization: ${account.authorization}`}>{account.authorization}</span>],
          ['Authorized', profile?.authorizedAt ? fmtDateTime(profile.authorizedAt) : '—'],
          ['Last refresh', <span key="r">{profile?.refreshedAt ? fmtDateTime(profile.refreshedAt) : '—'}{profile?.lastErrorClass ? <span className="q"> — failed: {profile.lastErrorClass}</span> : null}</span>],
          ['Credential', account.credentialPresent ? 'stored, encrypted' : 'not stored'],
        ]} />
      </div>

      <div className="d-section">
        <h3>Plan &amp; capabilities</h3>
        <KV rows={[
          ['Plan', <span key="p">{profile?.planClass ?? 'unknown'} {profile ? <span className="q">· {profile.quality}{profile.freshness === 'stale' ? ', stale' : ''}</span> : null}</span>],
          ['Capabilities', profile?.capabilities.length ? profile.capabilities.join(', ') : 'unknown'],
          ['Quota', <span key="q">{account.quota.quality === 'unknown' ? 'unknown' : `${account.quota.quality} · ${account.quota.freshness}`}{(() => {
            const capClass = account.capacity?.capacityClass ?? account.scheduling?.capacityClass;
            const resetAt = account.capacity?.resetAt;
            return `${capClass && capClass !== 'unknown' ? ` · ${capacityLabel(capClass)}` : ''}${resetAt ? ` · resets ${fmtDateTime(resetAt)}` : ''}`;
          })()} <a className="rowlink" href={`/usage?account=${encodeURIComponent(account.id)}`} onClick={event => { event.preventDefault(); navigate(`/usage?account=${encodeURIComponent(account.id)}`); }}>quota history →</a></span>],
        ]} />
      </div>

      <div className="d-section">
        <h3>Scheduling</h3>
        <KV rows={[
          ['Eligible', eligible ? 'yes' : 'no'],
          ...(scheduling && !eligible && scheduling.reasons.length ? [['Reason', <span key="rsn" className="mono">{scheduling.reasons.join(', ')}</span>] as [string, React.ReactNode]] : []),
          ['Priority / weight', `${account.priority} · ${scheduling ? `${fmtWeight(scheduling.configuredWeight)} → ${fmtWeight(scheduling.effectiveWeight)}` : fmtWeight(account.weight)}`],
          ['Bound sessions', <span key="b">{scheduling ? `${scheduling.active} / ${scheduling.limit ?? '—'}` : '—'}</span>],
          ...(scheduling?.schedulerHealth?.cooldownUntil ? [['Cooldown until', fmtDateTime(scheduling.schedulerHealth.cooldownUntil)] as [string, React.ReactNode]] : []),
        ]} />
      </div>

      {editing ? (
        <div className="d-edit">
          <label htmlFor="account-edit">{editing.field === 'label' ? 'Label' : 'Weight'}</label>
          <input id="account-edit" value={editing.value} onChange={event => setEditing({ ...editing, value: event.target.value })} />
          <button type="button" className="btn btn-sm btn-primary" disabled={pending !== null}
            data-action={editing.field === 'label' ? 'setLabel' : 'setWeight'}
            onClick={() => {
              if (editing.field === 'label') void mutate('updateAccount', { label: editing.value.trim() || null }, 'Label saved');
              else {
                const weight = Number(editing.value);
                if (!Number.isFinite(weight) || weight < 0.01 || weight > 1000) { setNotice({ tone: 'bad', text: 'Weight must be a number from 0.01 through 1000. The committed value remains unchanged.' }); return; }
                void mutate('updateAccount', { weight }, 'Weight saved');
              }
            }}>Save</button>
          <button type="button" className="btn btn-sm" onClick={() => setEditing(null)}>Cancel</button>
        </div>
      ) : null}

      <div className="d-actions">
        {removed ? <span className="reason">Removed from the pool — its history stays under the anonymous id.</span> : null}
        {!removed && needsReauth ? <button type="button" className="btn btn-primary" data-action="reauthorizeAccount" disabled={pending !== null} onClick={() => void reauthorize()}>{pending === 'reauthorizeAccount' ? 'Starting…' : 'Reauthorize'}</button> : null}
        {!removed && account.authorization === 'authorized' ? <button type="button" className="btn" data-action="refreshAccountAuthorization" disabled={pending !== null} onClick={() => void mutate('refreshAccountAuthorization', {}, 'Authorization refreshed')}>{pending === 'refreshAccountAuthorization' ? 'Refreshing…' : 'Refresh authorization'}</button> : null}
        {!removed ? <button type="button" className="btn" data-action="setLabel" onClick={() => setEditing({ field: 'label', value: account.label ?? '' })}>Rename</button> : null}
        {!removed ? <button type="button" className="btn" data-action="adjustWeight" onClick={() => setEditing({ field: 'weight', value: String(account.weight) })}>Adjust weight</button> : null}
        {!removed && account.state === 'enabled' ? <button type="button" className="btn" data-action="drainAccount" disabled={pending !== null} onClick={() => void mutate('updateAccount', { operation: 'drain' }, 'Draining started')}>Drain</button> : null}
        {!removed && account.state === 'enabled' ? <button type="button" className="btn" data-action="disableAccount" disabled={pending !== null} onClick={() => void mutate('updateAccount', { operation: 'disable' }, 'Account disabled')}>Disable</button> : null}
        {!removed && ['disabled', 'draining'].includes(account.state) ? <button type="button" className="btn" data-action="enableAccount" disabled={pending !== null} onClick={() => void mutate('updateAccount', { operation: 'enable' }, 'Account enabled')}>Enable</button> : null}
        {!removed ? <button type="button" className="btn btn-danger" data-action="removeAccount" onClick={event => { removeTrigger.current = event.currentTarget; setRemoving(true); }}>Remove…</button> : null}
      </div>

      {removing ? (
        <ConfirmModal
          title={`Remove “${account.label ?? account.id}” from the pool?`}
          tag="permanent"
          who={`${account.id} · ${account.state}${boundSessions === 0 ? ' · 0 bound sessions' : ` · ${boundSessions} bound session${boundSessions === 1 ? '' : 's'}`}`}
          phrase={phrase}
          confirmLabel="Remove account"
          audit="audit: operator · removeAccount"
          busy={removeBusy}
          returnFocus={removeTrigger.current}
          onCancel={() => setRemoving(false)}
          onConfirm={() => void remove()}
        >
          <p>This permanently deletes the stored credential and takes the account out of the pool. Exactly what happens:</p>
          <div className="impact">
            <div className="impact-row"><span className="k">credential</span><p><b>Deleted from the vault.</b> You would need to sign in again to re-add this account.</p></div>
            <div className="impact-row"><span className="k">scheduling</span><p><b>{boundSessions === 0 && account.state !== 'enabled' ? 'No impact.' : 'Sessions are migrated first.'}</b> {boundSessions === 0 && account.state !== 'enabled' ? `Account is ${account.state} with 0 bound sessions — no conversation is interrupted.` : `${boundSessions} bound session${boundSessions === 1 ? '' : 's'} will move to other accounts before removal completes.`}</p></div>
            <div className="impact-row"><span className="k">history</span><p><b>Kept.</b> Past requests, usage and audit records remain under its anonymous id.</p></div>
          </div>
          <div className="recover"><b>Recovery:</b> removal cannot be undone. To use this account again later, add it as a new account and authorize it (about a minute).</div>
        </ConfirmModal>
      ) : null}
    </div>
  );
}
