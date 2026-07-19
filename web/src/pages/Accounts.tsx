import { useCallback, useRef, useState } from 'react';
import { getAccount, runDomainMutation, stateForError } from '../api';
import { useResource } from '../hooks';
import type { AccountView } from '../types';
import { accountGroup, accountStateBadge, capacityLabel, exclusionSummary, reasonCopy } from '../copy';
import { fmtDateTime, fmtId, fmtWeight } from '../format';
import { Badge, ConfirmModal, FailureBlock, KV, SkeletonRows } from '../components';
import type { LiveSnapshot, Navigate } from '../App';

export function Notice({ notice }: { notice: { tone: 'ok' | 'bad' | 'info'; text: string } | null }) {
  if (!notice) return null;
  return <div className={`notice ${notice.tone === 'info' ? '' : notice.tone}`} role="status">{notice.text}</div>;
}

/**
 * Absence reason for an unknown plan (G4). Real x.ai tokens may not carry a plan
 * claim; the fixture masks this (plan = pro · authoritative). Never invent data —
 * explain why it is absent, derived from planSource/quality.
 */
function planAbsenceReason(account: AccountView): string | null {
  const profile = account.profile;
  const planKnown = profile?.planClass && profile.planClass !== 'unknown';
  if (planKnown) return null;
  const source = profile?.planSource ?? null;
  if (source === null || source === 'unknown' || source === 'unobserved') return 'x.ai token carries no plan claim';
  if (source === 'derived') return 'inferred from usage — the token carries no explicit plan';
  return 'no plan claim observed yet';
}

function quotaAbsenceReason(account: AccountView): string | null {
  if (account.quota.quality !== 'unknown') return null;
  const source = account.quota.source;
  if (!source || source === 'unobserved') return 'no capacity signal observed yet';
  return 'capacity not reported by the provider';
}

/* ---------------- detail panel (drawer on desktop, route on narrow) ---------------- */

export function AccountDetail({ accountId, navigate, live, snapshotTick, fallback, onChanged, startAuthorization, narrow, notify }: {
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

  const mutate = useCallback(async (operationId: string, body: Record<string, unknown> | undefined, _successCopy: string) => {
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
      navigate('/');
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
  const boundSessions = scheduling?.active ?? 0;
  const planReason = planAbsenceReason(account);
  const quotaReason = quotaAbsenceReason(account);

  return (
    <div className="panel detail" data-surface="account-detail" data-surface-state={conflict ? 'conflict' : removing ? 'destructive-confirmation' : 'ready'}>
      <div className="d-head">
        {narrow ? <p style={{ marginBottom: 6 }}><a className="rowlink" href="/" onClick={event => { event.preventDefault(); navigate('/'); }}>← Back to pool</a></p> : null}
        <h2>{account.label ?? account.id} <Badge tone={headBadge.tone} label={headBadge.label} title={headBadge.title} /></h2>
        <div className="id" title={account.id}>{account.id} · {account.revision} · updated {fmtDateTime(account.updatedAt)}</div>
      </div>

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
          ['Plan', <span key="p">{profile?.planClass && profile.planClass !== 'unknown' ? profile.planClass : 'unknown'} {profile ? <span className="q">· {profile.quality}{profile.freshness === 'stale' ? ', stale' : ''}</span> : null}{planReason ? <span className="q"> — {planReason}</span> : null}</span>],
          ['Capabilities', profile?.capabilities.length ? profile.capabilities.join(', ') : 'unknown'],
          ['Quota', <span key="q">{account.quota.quality === 'unknown' ? 'unknown' : `${account.quota.quality} · ${account.quota.freshness}`}{(() => {
            const capClass = account.capacity?.capacityClass ?? account.scheduling?.capacityClass;
            const resetAt = account.capacity?.resetAt;
            return `${capClass && capClass !== 'unknown' ? ` · ${capacityLabel(capClass)}` : ''}${resetAt ? ` · resets ${fmtDateTime(resetAt)}` : ''}`;
          })()}{quotaReason ? <span className="q"> — {quotaReason}</span> : null} <a className="rowlink" href={`/activity/usage?account=${encodeURIComponent(account.id)}`} onClick={event => { event.preventDefault(); navigate(`/activity/usage?account=${encodeURIComponent(account.id)}`); }}>quota history →</a></span>],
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
            <div className="impact-row"><span className="k">scheduling</span><p><b>{boundSessions === 0 ? 'No sessions to move.' : 'Sessions are released first.'}</b> {boundSessions === 0 ? `${account.state === 'enabled' ? 'The account is disabled, then removed' : `Account is ${account.state}`} — no conversation is interrupted.` : `${boundSessions} bound session${boundSessions === 1 ? '' : 's'} unbind and rebind to another account on the next request before removal completes.`}</p></div>
            <div className="impact-row"><span className="k">history</span><p><b>Kept.</b> Past requests, usage and audit records remain under its anonymous id.</p></div>
          </div>
          <div className="recover"><b>Recovery:</b> removal cannot be undone. To use this account again later, add it as a new account and authorize it (about a minute).</div>
        </ConfirmModal>
      ) : null}
    </div>
  );
}
