import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { downloadAttachment, getBackupStatus, getDiagnostics, getRestoreStatus, getSettings, listBackups, runDomainMutation, stateForError } from '../api';
import { useResource, resolveSurfaceState, type Resource } from '../hooks';
import type { BackupItem, DiagnosticsView, SettingsView } from '../types';
import { fmtBytes, fmtCount, fmtDateTime, fmtId } from '../format';
import { Badge, ConfirmModal, ConnectCli, EmptyState, FailureBlock, KV, Provenance, Seg, SkeletonRows } from '../components';
import type { LiveSnapshot, Navigate } from '../App';
import { Notice } from './Accounts';

interface SystemProps {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  view: 'settings' | 'backups' | 'diagnostics';
}

export function SystemPage({ navigate, live, snapshotTick, view }: SystemProps) {
  return (
    <div data-surface="system" data-surface-state="ready">
      <div className="crumb">
        <h1>System</h1>
        <span data-subview={view}>
          <Seg name="System view" value={view}
            options={[{ value: 'settings', label: 'Settings' }, { value: 'backups', label: 'Backups & restore' }, { value: 'diagnostics', label: 'Diagnostics' }]}
            onChange={value => navigate(`/system/${value}`)} />
        </span>
        <span className="meta"><Provenance operation={view === 'settings' ? 'getSettings' : view === 'backups' ? 'listBackups' : 'getDiagnostics'} /></span>
      </div>
      {view === 'settings' ? <div className="panel connect-panel"><ConnectCli /></div> : null}
      {view === 'settings' ? <SettingsViewPanel live={live} snapshotTick={snapshotTick} /> :
        view === 'backups' ? <BackupsViewPanel live={live} snapshotTick={snapshotTick} /> :
        <DiagnosticsViewPanel live={live} snapshotTick={snapshotTick} />}
    </div>
  );
}

/* ---------------- settings ---------------- */

const SETTING_RULES: Record<string, { min: number; max: number }> = {
  'management.pageSize': { min: 1, max: 200 },
  'management.rateLimit': { min: 1, max: 10000 },
  'runtime.requestTimeoutMs': { min: 1000, max: 600000 },
};

function SettingsViewPanel({ live, snapshotTick }: { live: LiveSnapshot; snapshotTick: number }) {
  const settings = useResource<SettingsView>('system:settings', () => getSettings(), [snapshotTick, live.reconcileTick]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const [restartRequired, setRestartRequired] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const [replaceSecret, setReplaceSecret] = useState(false);

  useEffect(() => {
    if (!settings.data) return;
    setDraft(Object.fromEntries(settings.data.items.filter(item => !item.writeOnly).map(item => [item.name, String(item.value ?? '')])));
  }, [settings.data]);

  const state = resolveSurfaceState(settings);
  const data = settings.data;

  const save = useCallback(async () => {
    if (!data) return;
    const changes: Record<string, unknown> = {};
    for (const item of data.items) {
      if (item.writeOnly) {
        if (replaceSecret && draft[item.name]?.trim()) {
          if (draft[item.name].trim().length < 16) { setNotice({ tone: 'bad', text: 'Client secret must be at least 16 characters. The committed value remains unchanged.' }); return; }
          changes[item.name] = draft[item.name].trim();
        }
        continue;
      }
      const rule = SETTING_RULES[item.name];
      const current = draft[item.name];
      if (current === undefined || current === String(item.value ?? '')) continue;
      const parsed = Number(current);
      if (!Number.isSafeInteger(parsed) || parsed < rule.min || parsed > rule.max) {
        setNotice({ tone: 'bad', text: `${item.name} must be a whole number from ${rule.min} through ${rule.max}. The committed value remains unchanged.` });
        return;
      }
      changes[item.name] = parsed;
    }
    if (!Object.keys(changes).length) { setNotice({ tone: 'info', text: 'Nothing changed.' }); return; }
    setPending(true); setNotice(null); setConflict(null);
    try {
      const outcome = await runDomainMutation('updateSettings', { body: { changes }, ifMatch: `revision-${data.revision}` });
      const result = outcome.data as { restartRequired?: string[]; replayed?: boolean };
      setRestartRequired(result?.restartRequired ?? []);
      setNotice({ tone: 'ok', text: `Saved · updateSettings${result?.replayed ? ' · already applied' : ''}` });
      setReplaceSecret(false);
      settings.reload();
    } catch (cause) {
      const mapped = stateForError(cause);
      if (mapped.state === 'conflict') setConflict(mapped.message);
      else setNotice({ tone: 'bad', text: `Couldn't save · ${mapped.message}` });
    } finally { setPending(false); }
  }, [data, draft, replaceSecret, settings]);

  if (state === 'loading') return <div className="panel" data-surface="settings" data-surface-state="loading"><SkeletonRows rows={4} /></div>;
  if (!data) return <div className="panel" data-surface="settings" data-surface-state={settings.failure?.state ?? 'error'}><FailureBlock failure={settings.failure!} noun="settings" onRetry={settings.reload} provenance="getSettings" /></div>;

  return (
    <div className="panel" data-surface="settings" data-surface-state={conflict ? 'conflict' : 'ready'} data-data-source={settings.simulated ? 'fixture' : 'live'}>
      <div className="panel-head"><h2>Settings</h2><Provenance operation="getSettings" extra={`revision-${data.revision}`} /></div>
      <Notice notice={notice} />
      {conflict ? (
        <div className="banner bad" role="alert">
          <b>Settings changed while you were editing.</b><p>{conflict} Your entered values are kept.</p>
          <button type="button" className="btn" onClick={() => { setConflict(null); settings.reload(); }}>Review latest</button>
        </div>
      ) : null}
      {restartRequired.length ? (
        <div className="banner" role="status" data-restart-required={restartRequired.join(',')}>
          <b>Takes effect after restart:</b><p>{restartRequired.join(', ')}. The values are saved; restart the service to apply them.</p>
        </div>
      ) : null}
      {data.items.map(item => (
        <div className="setting-row" key={item.name}>
          <div className="nm">{item.name}<span className="mono">{item.type}{item.restartRequired ? ' · restart required' : ''}</span></div>
          {item.writeOnly ? (
            replaceSecret
              ? <input aria-label={`Replace ${item.name}`} type="password" autoComplete="off" value={draft[item.name] ?? ''} onChange={event => setDraft(current => ({ ...current, [item.name]: event.target.value }))} placeholder="New secret…" />
              : <span><Badge tone={item.configured ? 'ok' : 'mute'} label={item.configured ? 'configured' : 'not configured'} title="write-only: the current value is never returned" /></span>
          ) : (
            <input aria-label={item.name} inputMode="numeric" value={draft[item.name] ?? ''} onChange={event => setDraft(current => ({ ...current, [item.name]: event.target.value }))} />
          )}
          <span className={`st ${item.source === 'stored' ? 'accent' : 'mute'}`} title={`source: ${item.source}`}>{item.source}</span>
          <span className="hint">
            {item.writeOnly
              ? 'Write-only — never read back. Replace writes a new value without showing it.'
              : `${item.restartRequired ? 'Restart to apply.' : 'Applies immediately.'} Range ${SETTING_RULES[item.name]?.min}–${SETTING_RULES[item.name]?.max}.`}
            {item.writeOnly && !replaceSecret ? <> <button type="button" className="btn btn-sm" data-action="replaceSecret" onClick={() => setReplaceSecret(true)}>Replace…</button></> : null}
          </span>
        </div>
      ))}
      <div className="pager">
        <span className="prov">compare-and-swap · revision-{data.revision}</span>
        <button type="button" className="btn btn-primary" data-action="updateSettings" disabled={pending} onClick={() => void save()}>{pending ? 'Saving…' : 'Save changes'}</button>
      </div>
    </div>
  );
}

/* ---------------- backups & restore ---------------- */

const RESTORE_ID_KEY = 'grok-pool.restore-id';

type RestorePhase =
  | { step: 'idle' }
  | { step: 'confirm'; backup: BackupItem; preflight: { restoreId: string; effect?: string; schemaVersion?: string; expiresAt?: string; confirmation?: string } }
  | { step: 'progress'; restoreId: string; status: string; phase?: string; reasonCode?: string };

function BackupsViewPanel({ live, snapshotTick }: { live: LiveSnapshot; snapshotTick: number }) {
  const backups = useResource<BackupItem[]>('system:backups', () => listBackups(), [snapshotTick, live.reconcileTick]);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [restore, setRestore] = useState<RestorePhase>(() => {
    const stored = sessionStorage.getItem(RESTORE_ID_KEY);
    return stored ? { step: 'progress', restoreId: stored, status: 'running' } : { step: 'idle' };
  });
  const [typedPhrase, setTypedPhrase] = useState('');
  const [busy, setBusy] = useState(false);

  const state = resolveSurfaceState(backups, { isEmpty: items => items.length === 0 });

  const createBackup = useCallback(async () => {
    setCreating(true); setNotice(null);
    try {
      await runDomainMutation('createBackup', { body: {} });
      setNotice({ tone: 'ok', text: 'Saved · createBackup · backup recorded below' });
      backups.reload();
    } catch (cause) { setNotice({ tone: 'bad', text: `Couldn't create backup · ${stateForError(cause).message}` }); }
    finally { setCreating(false); }
  }, [backups]);

  const preflight = useCallback(async (backup: BackupItem) => {
    setBusy(true); setNotice(null);
    try {
      const outcome = await runDomainMutation('preflightRestore', { body: { backupId: backup.backupId, effect: 'replace-active-state' }, ifMatch: 'revision-1' });
      const result = outcome.data as { restoreId: string; effect?: string; schemaVersion?: string; expiresAt?: string; confirmation?: string };
      sessionStorage.setItem(RESTORE_ID_KEY, result.restoreId);
      setTypedPhrase('');
      setRestore({ step: 'confirm', backup, preflight: result });
    } catch (cause) { setNotice({ tone: 'bad', text: `Preflight failed · ${stateForError(cause).message}` }); }
    finally { setBusy(false); }
  }, []);

  const pollRestore = useCallback(async (restoreId: string) => {
    try {
      const outcome = await getRestoreStatus(restoreId);
      const body = outcome.data as { status?: string; phase?: string; reasonCode?: string };
      setRestore(current => current.step === 'progress' && current.restoreId === restoreId
        ? { ...current, status: body.status ?? current.status, phase: body.phase, reasonCode: body.reasonCode }
        : current);
      return body.status ?? '';
    } catch { return ''; }
  }, []);

  useEffect(() => {
    if (restore.step !== 'progress') return;
    if (['succeeded', 'failed', 'blocked'].includes(restore.status)) return;
    const interval = window.setInterval(() => void pollRestore(restore.restoreId), 1_000);
    void pollRestore(restore.restoreId);
    return () => window.clearInterval(interval);
  }, [restore, pollRestore]);

  const confirmRestore = useCallback(async () => {
    if (restore.step !== 'confirm' || !restore.preflight.confirmation) return;
    setBusy(true); setNotice(null);
    try {
      const outcome = await runDomainMutation('confirmRestore', { body: { confirmation: restore.preflight.confirmation } });
      const result = outcome.data as { status?: string; phase?: string; reasonCode?: string; restoreId?: string };
      const restoreId = result?.restoreId ?? restore.preflight.restoreId;
      setRestore({ step: 'progress', restoreId, status: result?.status ?? 'running', phase: result?.phase, reasonCode: result?.reasonCode });
    } catch (cause) {
      const mapped = stateForError(cause);
      if (mapped.problem?.code === 'restore-confirmation-expired' || mapped.problem?.code === 'restore-preflight-stale') {
        setNotice({ tone: 'bad', text: 'The preflight expired. Run preflight again to get a fresh confirmation.' });
        setRestore({ step: 'idle' });
        sessionStorage.removeItem(RESTORE_ID_KEY);
      } else setNotice({ tone: 'bad', text: `Couldn't confirm restore · ${mapped.message}` });
    } finally { setBusy(false); }
  }, [restore]);

  const resetRestore = useCallback(() => { sessionStorage.removeItem(RESTORE_ID_KEY); setRestore({ step: 'idle' }); }, []);

  const stepKey = restore.step === 'idle' ? 'preflight' : restore.step === 'confirm' ? 'confirm' : 'progress';
  const phrase = restore.step === 'confirm' ? `restore ${restore.backup.backupId}` : '';

  return (
    <div data-surface="backups" data-surface-state={state} data-data-source={backups.simulated ? 'fixture' : 'live'}>
      <Notice notice={notice} />
      <div className="panel">
        <div className="panel-head">
          <h2>Backups</h2><Provenance operation="listBackups" />
          <span className="spacer" />
          <button type="button" className="btn btn-primary btn-sm" data-action="createBackup" disabled={creating} onClick={() => void createBackup()}>{creating ? 'Creating…' : 'Create backup'}</button>
        </div>
        {state === 'loading' ? <SkeletonRows rows={3} /> :
          state === 'empty' ? <EmptyState noun="backups" body="No backups yet. Create one before changing settings or removing accounts." action={{ label: 'Create backup', primary: true, onClick: () => void createBackup() }} provenance="listBackups · 200" /> :
          !backups.data ? <FailureBlock failure={backups.failure!} noun="backups" onRetry={backups.reload} provenance="listBackups" /> :
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
            <table>
              <caption className="sr-only">Backups</caption>
              <thead><tr><th>Created</th><th>Id</th><th className="num">Size</th><th className="num">Records</th><th>Schema</th><th>Status</th><th>Download</th><th></th></tr></thead>
              <tbody>
                {backups.data.map(backup => (
                  <tr key={backup.backupId} data-backup-id={backup.backupId}>
                    <td className="mono">{fmtDateTime(backup.createdAt)}</td>
                    <td className="mono" title={backup.backupId}>{fmtId(backup.backupId, 13)}</td>
                    <td className="num">{fmtBytes(backup.bytes)}</td>
                    <td className="num">{fmtCount(backup.protectedRecordCount)}</td>
                    <td className="mono">{backup.schemaVersion}</td>
                    <td><Badge tone={backup.status === 'succeeded' ? 'ok' : 'warn'} label={backup.status} title={`status: ${backup.status}`} /></td>
                    <td className="mono" title={backup.download.available ? backup.download.filename : 'unavailable'}>{backup.download.available ? backup.download.filename : '—'}</td>
                    <td><button type="button" className="btn btn-sm btn-danger" data-action="preflightRestore" disabled={busy} onClick={() => void preflight(backup)}>Restore…</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
      </div>

      <div className="panel" data-surface="restore" data-surface-state={restore.step === 'progress' && restore.status === 'blocked' ? 'recovery' : restore.step === 'confirm' ? 'destructive-confirmation' : 'ready'}>
        <div className="panel-head"><h2>Restore</h2><Provenance operation="preflightRestore · confirmRestore" /></div>
        <div className="stepper" data-restore-step={stepKey}>
          <span className={`step ${stepKey === 'preflight' ? 'on' : 'done'}`}><span className="ix">1</span>Preflight</span>
          <span className={`step ${stepKey === 'confirm' ? 'on' : stepKey === 'progress' ? 'done' : ''}`}><span className="ix">2</span>Confirm</span>
          <span className={`step ${stepKey === 'progress' ? 'on' : ''}`}><span className="ix">3</span>Progress</span>
        </div>

        {restore.step === 'idle' ? (
          <div className="state"><div className="glyph" aria-hidden="true">⚡</div><h2>Pick a backup to start preflight</h2><p>Preflight validates the bundle and issues a short-lived confirmation token. Nothing is written until you confirm.</p></div>
        ) : null}

        {restore.step === 'confirm' ? (
          <RestoreConfirm backup={restore.backup} preflight={restore.preflight} phrase={phrase} typed={typedPhrase}
            onType={setTypedPhrase} busy={busy} onCancel={resetRestore} onConfirm={() => void confirmRestore()} />
        ) : null}

        {restore.step === 'progress' ? (
          <div style={{ padding: '4px 16px 16px' }}>
            {restore.status === 'blocked' ? (
              <div className="why bad" role="status">
                <b>Needs a manual step.</b> The restore is prepared but this process can't restart itself ({restore.reasonCode ?? 'runtime-restart-orchestrator-required'}). Run the pool as a service to allow automatic restart, or restart manually — the restore continues afterwards.
                <div style={{ marginTop: 8, display: 'flex', gap: 6 }}>
                  <button type="button" className="btn btn-sm" data-action="getRestoreStatus" onClick={() => void pollRestore(restore.restoreId)}>Check status</button>
                  <button type="button" className="btn btn-sm" onClick={resetRestore}>Dismiss</button>
                </div>
              </div>
            ) : (
              <KV rows={[
                ['Restore', <span key="r" className="mono">{restore.restoreId}</span>],
                ['Status', <Badge key="s" tone={restore.status === 'succeeded' ? 'ok' : restore.status === 'failed' ? 'bad' : 'warn'} label={restore.status} title={`status: ${restore.status}`} />],
                ['Phase', restore.phase ?? '—'],
              ]} />
            )}
            <div className="d-actions" style={{ padding: '12px 0 0', border: 'none' }}>
              {restore.status !== 'blocked' && !['succeeded', 'failed'].includes(restore.status) ? <button type="button" className="btn btn-sm" data-action="getRestoreStatus" onClick={() => void pollRestore(restore.restoreId)}>Refresh status</button> : null}
              {['succeeded', 'failed'].includes(restore.status) ? <button type="button" className="btn btn-sm" onClick={resetRestore}>Done</button> : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function RestoreConfirm({ backup, preflight, phrase, typed, onType, busy, onCancel, onConfirm }: {
  backup: BackupItem;
  preflight: { restoreId: string; effect?: string; schemaVersion?: string; expiresAt?: string };
  phrase: string; typed: string; onType: (value: string) => void; busy: boolean;
  onCancel: () => void; onConfirm: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const secondsLeft = preflight.expiresAt ? Math.max(0, Math.round((Date.parse(preflight.expiresAt) - now) / 1000)) : null;
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);
  return (
    <div style={{ padding: '0 16px 16px' }} role="group" aria-label="Confirm restore">
      <div className="why bad">
        <b>Replace the current pool state?</b> The writer pauses, data is replaced atomically, and the service restarts in a coordinated handoff.
      </div>
      <div className="impact" style={{ marginTop: 12 }}>
        <div className="impact-row"><span className="k">backup</span><p><b>{fmtDateTime(backup.createdAt)}</b> · {fmtBytes(backup.bytes)} · {fmtCount(backup.protectedRecordCount)} protected records</p></div>
        <div className="impact-row"><span className="k">effect</span><p className="mono">{preflight.effect ?? 'replace-active-state'} · schema {preflight.schemaVersion ?? 'unknown'}</p></div>
        <div className="impact-row"><span className="k">token</span><p>{secondsLeft === null ? 'short-lived' : secondsLeft > 0 ? `expires in 00:${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}` : 'expired — run preflight again'}</p></div>
      </div>
      <label htmlFor="restore-phrase" style={{ display: 'block', fontSize: 12.5, fontWeight: 650, margin: '14px 0 6px' }}>Type <code style={{ background: 'var(--surface-2)', padding: '1px 6px', borderRadius: 4 }}>{phrase}</code> to confirm</label>
      <input ref={inputRef} id="restore-phrase" type="text" autoComplete="off" spellCheck={false} placeholder={phrase} value={typed} onChange={event => onType(event.target.value)}
        style={{ width: '100%', font: '13px var(--font-mono)', padding: '8px 12px', borderRadius: 6, border: '1.5px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text)', outline: 'none' }} />
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-danger-solid" data-action="confirmRestore" disabled={typed.trim() !== phrase || busy || secondsLeft === 0} onClick={onConfirm}>{busy ? 'Confirming…' : 'Confirm restore'}</button>
        <span className="audit" style={{ alignSelf: 'center' }}>audit: operator · confirmRestore</span>
      </div>
    </div>
  );
}

/* ---------------- diagnostics ---------------- */

function DiagnosticsViewPanel({ live, snapshotTick }: { live: LiveSnapshot; snapshotTick: number }) {
  const diagnostics = useResource<DiagnosticsView>('system:diagnostics', () => getDiagnostics(), [snapshotTick, live.reconcileTick]);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const state = resolveSurfaceState(diagnostics);
  const data = diagnostics.data;

  const download = useCallback(async () => {
    try {
      const { filename, blob } = await downloadAttachment('diagnostics');
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = href; anchor.download = filename;
      document.body.append(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1_000);
      setNotice({ tone: 'ok', text: `Downloaded redacted diagnostics · ${filename}` });
    } catch (cause) { setNotice({ tone: 'bad', text: `Couldn't download · ${stateForError(cause).message}` }); }
  }, []);

  if (state === 'loading') return <div className="panel" data-surface="diagnostics" data-surface-state="loading"><SkeletonRows rows={5} /></div>;
  if (!data) return <div className="panel" data-surface="diagnostics" data-surface-state={diagnostics.failure?.state ?? 'error'}><FailureBlock failure={diagnostics.failure!} noun="diagnostics" onRetry={diagnostics.reload} provenance="getDiagnostics" /></div>;

  const observability = data.observability as Record<string, unknown>;
  return (
    <div data-surface="diagnostics" data-surface-state="ready" data-data-source={diagnostics.simulated ? 'fixture' : 'live'}>
      <Notice notice={notice} />
      <div className="panel">
        <div className="panel-head">
          <h2>Diagnostics</h2><Provenance operation="getDiagnostics" extra={`generated ${fmtDateTime(data.generatedAt)}`} />
          <span className="spacer" />
          <button type="button" className="btn btn-sm" data-action="downloadDiagnostics" onClick={() => void download()}>Download JSON</button>
        </div>
        <div className="d-section">
          <h3>Compatibility</h3>
          <KV rows={[
            ['API', <span key="a" className="mono">{data.compatibility.apiVersion} · schema {data.compatibility.schemaVersion}</span>],
            ['Product', <span key="p" className="mono">{data.compatibility.productVersion}</span>],
            ['Status', <Badge key="s" tone={data.compatibility.status === 'supported' ? 'ok' : 'warn'} label={data.compatibility.status} title={`compatibility: ${data.compatibility.status}`} />],
            ['Protocol', <span key="pr" className="mono">{data.compatibility.protocolVersion ?? 'unknown'}</span>],
          ]} />
        </div>
        <div className="d-section">
          <h3>Health</h3>
          <KV rows={[
            ['Status', <Badge key="h" tone={data.health.status === 'healthy' ? 'ok' : data.health.status === 'degraded' ? 'warn' : 'bad'} label={data.health.status} title={`health: ${data.health.status}`} />],
            ['Live / ready', `${data.health.live === undefined ? '—' : data.health.live ? 'yes' : 'no'} / ${data.health.ready ? 'yes' : 'no'}`],
            ['Active requests', String(data.health.activeRequests ?? '—')],
            ['Dependencies', data.health.dependencies.length ? <span key="d">{data.health.dependencies.map(dependency => <span key={dependency.code} className="mono" style={{ marginRight: 8 }} title={`status: ${dependency.status}`}>{dependency.code}</span>)}</span> : 'none degraded'],
          ]} />
        </div>
        <div className="d-section">
          <h3>Readiness</h3>
          <KV rows={[
            ['Ready', data.readiness.ready ? 'yes' : 'no'],
            ['Status', <span key="rs" className="mono">{data.readiness.status}</span>],
            ['Blockers', data.readiness.blockers.length ? <span key="b">{data.readiness.blockers.map(blocker => <span key={blocker.code} className="mono" style={{ marginRight: 8 }}>{blocker.code}</span>)}</span> : 'none'],
          ]} />
        </div>
        <div className="d-section" style={{ paddingBottom: 14 }}>
          <h3>Observability</h3>
          <KV rows={Object.entries(observability).filter(([, value]) => typeof value !== 'object' || value === null).map(([key, value]) => [key, <span key={key} className="mono">{String(value)}</span>] as [string, React.ReactNode])} />
          {Object.entries(observability).filter(([, value]) => typeof value === 'object' && value !== null).map(([key, value]) => (
            <div key={key} style={{ marginTop: 6 }}>
              <div className="prov" style={{ marginBottom: 4 }}>{key}</div>
              <KV rows={Object.entries(value as Record<string, unknown>).map(([sub, entry]) => [`${sub}`, <span key={sub} className="mono">{typeof entry === 'object' ? JSON.stringify(entry) : String(entry)}</span>] as [string, React.ReactNode])} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
