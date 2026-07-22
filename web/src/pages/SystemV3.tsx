import { useCallback, useEffect, useRef, useState } from 'react';
import { downloadAttachment, getDiagnostics, getRestoreStatus, getSettings, listBackups, runDomainMutation, stateForError } from '../api';
import { useResource, resolveSurfaceState } from '../hooks';
import type { BackupItem, DiagnosticsView, SettingsView } from '../types';
import { fmtBytes, fmtCount, fmtDateTime, fmtId } from '../format';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { ConnectCli } from '../components';
import type { LiveSnapshot, Navigate } from '../App';
import { cn } from '../lib/utils';
import { OperationsConsole } from '../components/OperationsConsole';

interface SystemV3Props {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
  view: 'settings' | 'backups' | 'diagnostics';
}

type Notice = { tone: 'ok' | 'bad' | 'info'; text: string } | null;

/* ---------------- shared V3 primitives (mirrors AccountsV3/DashboardV3) ---------------- */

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
      <span className="w-36 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}

function Notice({ notice }: { notice: Notice }) {
  if (!notice) return null;
  return (
    <div role="status" className={cn('mb-3 rounded-lg border p-2.5 text-sm',
      notice.tone === 'ok' ? 'border-emerald-500/30 bg-emerald-500/10' : notice.tone === 'bad' ? 'border-red-500/30 bg-red-500/10' : 'border-border bg-muted/50')}>
      {notice.text}
    </div>
  );
}

type ChipTone = 'ok' | 'mute' | 'warn' | 'bad';
const CHIP_STYLES: Record<ChipTone, string> = {
  ok: 'bg-emerald-500/15 border-emerald-500/20 text-emerald-700 dark:text-emerald-400',
  mute: 'bg-zinc-500/15 border-zinc-500/20 text-zinc-700 dark:text-zinc-400',
  warn: 'bg-amber-500/15 border-amber-500/20 text-amber-800 dark:text-amber-400',
  bad: 'bg-red-500/15 border-red-500/20 text-red-700 dark:text-red-400',
};

function Chip({ tone, label, title }: { tone: ChipTone; label: string; title?: string }) {
  return <span title={title} className={cn('inline-flex w-fit shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-medium', CHIP_STYLES[tone])}>{label}</span>;
}

/* ---------------- page shell + sub-nav ---------------- */

const SYSTEM_VIEWS: Array<{ value: 'settings' | 'backups' | 'diagnostics'; label: string }> = [
  { value: 'settings', label: 'Settings' },
  { value: 'backups', label: 'Backups & restore' },
  { value: 'diagnostics', label: 'Diagnostics' },
];

export function SystemV3Page({ navigate, live, snapshotTick, view }: SystemV3Props) {
  const provenance = view === 'settings' ? 'getSettings' : view === 'backups' ? 'listBackups' : 'getDiagnostics';
  return (
    <div data-surface="system" data-surface-state="ready" className="font-sans">
      <div className="mb-4 flex items-baseline gap-3">
        <h1 className="text-lg font-semibold tracking-tight">System</h1>
        <span className="font-mono text-[10px] text-muted-foreground">{provenance}</span>
      </div>
      <div data-subview={view} className="mb-4 flex w-fit items-center gap-1 rounded-md border p-0.5" role="group" aria-label="System view">
        {SYSTEM_VIEWS.map(option => (
          <button key={option.value} type="button" data-nav-subview={option.value} aria-pressed={view === option.value}
            onClick={() => navigate(`/system/${option.value}`)}
            className={cn('rounded px-2.5 py-1 text-sm font-medium transition-colors', view === option.value ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}>
            {option.label}
          </button>
        ))}
      </div>
      {view === 'settings' ? (
        <div className="mb-4 rounded-xl border bg-card p-4 shadow-xs">
          <ConnectCli compact />
        </div>
      ) : null}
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
  const [notice, setNotice] = useState<Notice>(null);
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

  if (state === 'loading') {
    return (
      <div data-surface="system-settings" data-surface-state="loading" className="rounded-xl border bg-card p-4">
        <div className="space-y-2">{Array.from({ length: 4 }, (_, i) => <div key={i} className="h-10 animate-pulse rounded-md bg-muted" />)}</div>
      </div>
    );
  }
  if (!data) {
    return (
      <div data-surface="system-settings" data-surface-state={settings.failure?.state ?? 'error'} className="rounded-xl border bg-card p-4 text-sm">
        <p role="alert" className="text-destructive">Couldn't load settings · {settings.failure?.message ?? 'unknown failure'}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => settings.reload()}>Retry</Button>
      </div>
    );
  }

  return (
    <div data-surface="system-settings" data-surface-state={conflict ? 'conflict' : 'ready'} data-data-source={settings.simulated ? 'fixture' : 'live'}
      className="rounded-xl border bg-card shadow-xs">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold">Settings</h2>
        <span className="font-mono text-[10px] text-muted-foreground">getSettings · revision-{data.revision}</span>
      </div>
      <div className="px-4 pt-3">
        <Notice notice={notice} />
      </div>
      {conflict ? (
        <div role="alert" className="mx-4 mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
          <b>Settings changed while you were editing.</b> {conflict} Your entered values are kept.
          <div className="mt-2">
            <Button size="sm" onClick={() => { setConflict(null); settings.reload(); }}>Review latest</Button>
          </div>
        </div>
      ) : null}
      {restartRequired.length ? (
        <div role="status" data-restart-required={restartRequired.join(',')} className="mx-4 mb-3 rounded-lg border border-border bg-muted/50 p-3 text-sm">
          <b>Takes effect after restart:</b> {restartRequired.join(', ')}. The values are saved; restart the service to apply them.
        </div>
      ) : null}
      <div className="divide-y divide-border">
        {data.items.map(item => (
          <div key={item.name} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-[220px] grow basis-64">
              <div className="text-sm font-medium">{item.name}</div>
              <div className="font-mono text-[11px] text-muted-foreground">{item.type}{item.restartRequired ? ' · restart required' : ''}</div>
            </div>
            <div className="w-56 shrink-0">
              {item.writeOnly ? (
                replaceSecret
                  ? <Input aria-label={`Replace ${item.name}`} type="password" autoComplete="off" value={draft[item.name] ?? ''} onChange={event => setDraft(current => ({ ...current, [item.name]: event.target.value }))} placeholder="New secret…" />
                  : <Chip tone={item.configured ? 'ok' : 'mute'} label={item.configured ? 'configured' : 'not configured'} title="write-only: the current value is never returned" />
              ) : (
                <Input aria-label={item.name} inputMode="numeric" value={draft[item.name] ?? ''} onChange={event => setDraft(current => ({ ...current, [item.name]: event.target.value }))} />
              )}
            </div>
            <Chip tone={item.source === 'stored' ? 'ok' : 'mute'} label={item.source} title={`source: ${item.source}`} />
            <div className="min-w-[200px] grow basis-64 text-xs text-muted-foreground">
              {item.writeOnly
                ? 'Write-only — never read back. Replace writes a new value without showing it.'
                : `${item.restartRequired ? 'Restart to apply.' : 'Applies immediately.'} Range ${SETTING_RULES[item.name]?.min}–${SETTING_RULES[item.name]?.max}.`}
              {item.writeOnly && !replaceSecret ? (
                <Button variant="outline" size="sm" className="ml-2 h-6 px-2 text-xs" data-action="replaceSecret" onClick={() => setReplaceSecret(true)}>Replace…</Button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
        <span className="font-mono text-[10px] text-muted-foreground">compare-and-swap · revision-{data.revision}</span>
        <Button data-action="updateSettings" disabled={pending} onClick={() => void save()}>{pending ? 'Saving…' : 'Save changes'}</Button>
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
  const [notice, setNotice] = useState<Notice>(null);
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
    <div data-surface="system-backups" data-surface-state={state} data-data-source={backups.simulated ? 'fixture' : 'live'} className="space-y-4">
      <Notice notice={notice} />
      <div className="rounded-xl border bg-card shadow-xs">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Backups</h2>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] text-muted-foreground">listBackups</span>
            <Button size="sm" data-action="createBackup" disabled={creating} onClick={() => void createBackup()}>{creating ? 'Creating…' : 'Create backup'}</Button>
          </div>
        </div>
        {state === 'loading' ? (
          <div className="space-y-2 p-4">{Array.from({ length: 3 }, (_, i) => <div key={i} className="h-10 animate-pulse rounded-md bg-muted" />)}</div>
        ) : state === 'empty' ? (
          <div data-surface="system-backups-empty" className="p-8 text-center">
            <h3 className="text-sm font-semibold">No backups yet</h3>
            <p className="mt-1 text-sm text-muted-foreground">Create one before changing settings or removing accounts.</p>
            <Button className="mt-4" onClick={() => void createBackup()}>Create backup</Button>
          </div>
        ) : !backups.data ? (
          <div className="p-4 text-sm" role="alert">
            Couldn't load backups · {backups.failure?.message ?? 'unknown failure'}
            <Button variant="outline" size="sm" className="mt-2 block" onClick={() => backups.reload()}>Retry</Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Backups</caption>
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-2 font-medium">Created</th>
                  <th className="px-3 py-2 font-medium">Id</th>
                  <th className="px-3 py-2 text-right font-medium">Size</th>
                  <th className="px-3 py-2 text-right font-medium">Records</th>
                  <th className="px-3 py-2 font-medium">Schema</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Download</th>
                  <th className="px-3 py-2 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {backups.data.map(backup => (
                  <tr key={backup.backupId} data-backup-id={backup.backupId} className="border-b last:border-b-0">
                    <td className="px-3 py-2 font-mono text-xs">{fmtDateTime(backup.createdAt)}</td>
                    <td className="px-3 py-2 font-mono text-xs" title={backup.backupId}>{fmtId(backup.backupId, 13)}</td>
                    <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">{fmtBytes(backup.bytes)}</td>
                    <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">{fmtCount(backup.protectedRecordCount)}</td>
                    <td className="px-3 py-2 font-mono text-xs">{backup.schemaVersion}</td>
                    <td className="px-3 py-2"><Chip tone={backup.status === 'succeeded' ? 'ok' : 'warn'} label={backup.status} title={`status: ${backup.status}`} /></td>
                    <td className="px-3 py-2 font-mono text-xs text-muted-foreground" title={backup.download.available ? backup.download.filename : 'unavailable'}>{backup.download.available ? backup.download.filename : '—'}</td>
                    <td className="px-3 py-2"><Button variant="destructive" size="sm" data-action="preflightRestore" disabled={busy} onClick={() => void preflight(backup)}>Restore…</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div data-surface="restore" data-restore-step={stepKey} data-surface-state={restore.step === 'progress' && restore.status === 'blocked' ? 'recovery' : restore.step === 'confirm' ? 'destructive-confirmation' : 'ready'}
        className="rounded-xl border bg-card shadow-xs">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Restore</h2>
          <span className="font-mono text-[10px] text-muted-foreground">preflightRestore · confirmRestore</span>
        </div>
        <div data-restore-step={stepKey} className="flex items-center gap-4 px-4 py-3 text-xs">
          {[['preflight', '1', 'Preflight'], ['confirm', '2', 'Confirm'], ['progress', '3', 'Progress']].map(([key, ix, label]) => (
            <span key={key} className={cn('flex items-center gap-1.5', stepKey === key ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
              <span className={cn('flex size-4 items-center justify-center rounded-full border text-[10px]', stepKey === key ? 'border-primary bg-primary/10' : 'border-border')}>{ix}</span>
              {label}
            </span>
          ))}
        </div>

        {restore.step === 'idle' ? (
          <div className="px-4 pb-4 text-sm">
            <h3 className="text-sm font-semibold">Pick a backup to start preflight</h3>
            <p className="mt-1 text-muted-foreground">Preflight validates the bundle and issues a short-lived confirmation token. Nothing is written until you confirm.</p>
          </div>
        ) : null}

        {restore.step === 'confirm' ? (
          <RestoreConfirm backup={restore.backup} preflight={restore.preflight} phrase={phrase} typed={typedPhrase}
            onType={setTypedPhrase} busy={busy} onCancel={resetRestore} onConfirm={() => void confirmRestore()} />
        ) : null}

        {restore.step === 'progress' ? (
          <div className="px-4 pb-4">
            {restore.status === 'blocked' ? (
              <div role="status" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm">
                <b>Needs a manual step.</b> The restore is prepared but this process can't restart itself ({restore.reasonCode ?? 'runtime-restart-orchestrator-required'}). Run the pool as a service to allow automatic restart, or restart manually — the restore continues afterwards.
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="outline" data-action="getRestoreStatus" onClick={() => void pollRestore(restore.restoreId)}>Check status</Button>
                  <Button size="sm" variant="outline" onClick={resetRestore}>Dismiss</Button>
                </div>
              </div>
            ) : (
              <>
                <KVRow label="Restore"><span className="font-mono text-xs">{restore.restoreId}</span></KVRow>
                <KVRow label="Status"><Chip tone={restore.status === 'succeeded' ? 'ok' : restore.status === 'failed' ? 'bad' : 'warn'} label={restore.status} title={`status: ${restore.status}`} /></KVRow>
                <KVRow label="Phase">{restore.phase ?? '—'}</KVRow>
              </>
            )}
            <div className="mt-3 flex gap-2">
              {restore.status !== 'blocked' && !['succeeded', 'failed'].includes(restore.status) ? <Button size="sm" variant="outline" data-action="getRestoreStatus" onClick={() => void pollRestore(restore.restoreId)}>Refresh status</Button> : null}
              {['succeeded', 'failed'].includes(restore.status) ? <Button size="sm" variant="outline" onClick={resetRestore}>Done</Button> : null}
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
    <div className="px-4 pb-4" role="group" aria-label="Confirm restore">
      <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm">
        <b>Replace the current pool state?</b> The writer pauses, data is replaced atomically, and the service restarts in a coordinated handoff.
      </div>
      <div className="mt-3 space-y-1 text-sm">
        <div className="flex gap-2"><span className="w-16 shrink-0 text-xs uppercase tracking-wider text-muted-foreground">backup</span><span><b>{fmtDateTime(backup.createdAt)}</b> · {fmtBytes(backup.bytes)} · {fmtCount(backup.protectedRecordCount)} protected records</span></div>
        <div className="flex gap-2"><span className="w-16 shrink-0 text-xs uppercase tracking-wider text-muted-foreground">effect</span><span className="font-mono text-xs">{preflight.effect ?? 'replace-active-state'} · schema {preflight.schemaVersion ?? 'unknown'}</span></div>
        <div className="flex gap-2"><span className="w-16 shrink-0 text-xs uppercase tracking-wider text-muted-foreground">token</span><span>{secondsLeft === null ? 'short-lived' : secondsLeft > 0 ? `expires in 00:${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}` : 'expired — run preflight again'}</span></div>
      </div>
      <label htmlFor="restore-phrase" className="mt-3 mb-1 block text-xs font-semibold">Type <code className="rounded bg-muted px-1.5 py-0.5 font-mono">{phrase}</code> to confirm</label>
      <Input ref={inputRef} id="restore-phrase" type="text" autoComplete="off" spellCheck={false} placeholder={phrase} value={typed} onChange={event => onType(event.target.value)} className="font-mono" />
      <div className="mt-3 flex items-center gap-2">
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        <Button variant="destructive" data-action="confirmRestore" disabled={typed.trim() !== phrase || busy || secondsLeft === 0} onClick={onConfirm}>{busy ? 'Confirming…' : 'Confirm restore'}</Button>
        <span className="font-mono text-[10px] text-muted-foreground">audit: operator · confirmRestore</span>
      </div>
    </div>
  );
}

/* ---------------- diagnostics ---------------- */

function DiagnosticsViewPanel({ live, snapshotTick }: { live: LiveSnapshot; snapshotTick: number }) {
  const diagnostics = useResource<DiagnosticsView>('system:diagnostics', () => getDiagnostics(), [snapshotTick, live.reconcileTick]);
  const [notice, setNotice] = useState<Notice>(null);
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

  if (state === 'loading') {
    return (
      <div data-surface="system-diagnostics" data-surface-state="loading" className="rounded-xl border bg-card p-4">
        <div className="space-y-2">{Array.from({ length: 5 }, (_, i) => <div key={i} className="h-8 animate-pulse rounded-md bg-muted" />)}</div>
      </div>
    );
  }
  if (!data) {
    return (
      <div data-surface="system-diagnostics" data-surface-state={diagnostics.failure?.state ?? 'error'} className="rounded-xl border bg-card p-4 text-sm">
        <p role="alert" className="text-destructive">Couldn't load diagnostics · {diagnostics.failure?.message ?? 'unknown failure'}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => diagnostics.reload()}>Retry</Button>
      </div>
    );
  }

  const observability = data.observability as Record<string, unknown>;
  return (
    <div data-surface="system-diagnostics" data-surface-state="ready" data-data-source={diagnostics.simulated ? 'fixture' : 'live'}>
      <OperationsConsole reconcileTick={live.reconcileTick + snapshotTick} />
      <div className="px-0 pb-3">
        <Notice notice={notice} />
      </div>
      <div className="rounded-xl border bg-card shadow-xs">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Diagnostics</h2>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] text-muted-foreground">getDiagnostics · generated {fmtDateTime(data.generatedAt)}</span>
            <Button size="sm" variant="outline" data-action="downloadDiagnostics" onClick={() => void download()}>Download JSON</Button>
          </div>
        </div>
        <Section title="Compatibility">
          <KVRow label="API"><span className="font-mono text-xs">{data.compatibility.apiVersion} · schema {data.compatibility.schemaVersion}</span></KVRow>
          <KVRow label="Product"><span className="font-mono text-xs">{data.compatibility.productVersion}</span></KVRow>
          <KVRow label="Status"><Chip tone={data.compatibility.status === 'supported' ? 'ok' : 'warn'} label={data.compatibility.status} title={`compatibility: ${data.compatibility.status}`} /></KVRow>
          <KVRow label="Protocol"><span className="font-mono text-xs">{data.compatibility.protocolVersion ?? 'unknown'}</span></KVRow>
        </Section>
        <Section title="Health">
          <KVRow label="Status"><Chip tone={data.health.status === 'healthy' ? 'ok' : data.health.status === 'degraded' ? 'warn' : 'bad'} label={data.health.status} title={`health: ${data.health.status}`} /></KVRow>
          <KVRow label="Live / ready">{`${data.health.live === undefined ? '—' : data.health.live ? 'yes' : 'no'} / ${data.health.ready ? 'yes' : 'no'}`}</KVRow>
          <KVRow label="Active requests">{String(data.health.activeRequests ?? '—')}</KVRow>
          <KVRow label="Dependencies">{data.health.dependencies.length ? <span>{data.health.dependencies.map(dependency => <span key={dependency.code} className="mr-2 font-mono text-xs" title={`status: ${dependency.status}`}>{dependency.code}</span>)}</span> : 'none degraded'}</KVRow>
        </Section>
        <Section title="Readiness">
          <KVRow label="Ready">{data.readiness.ready ? 'yes' : 'no'}</KVRow>
          <KVRow label="Status"><span className="font-mono text-xs">{data.readiness.status}</span></KVRow>
          <KVRow label="Blockers">{data.readiness.blockers.length ? <span>{data.readiness.blockers.map(blocker => <span key={blocker.code} className="mr-2 font-mono text-xs">{blocker.code}</span>)}</span> : 'none'}</KVRow>
        </Section>
        <Section title="Observability">
          {Object.entries(observability).filter(([, value]) => typeof value !== 'object' || value === null).map(([key, value]) => (
            <KVRow key={key} label={key}><span className="font-mono text-xs">{String(value)}</span></KVRow>
          ))}
          {Object.entries(observability).filter(([, value]) => typeof value === 'object' && value !== null).map(([key, value]) => (
            <div key={key} className="mt-2">
              <div className="font-mono text-[10px] text-muted-foreground">{key}</div>
              {Object.entries(value as Record<string, unknown>).map(([sub, entry]) => (
                <KVRow key={sub} label={sub}><span className="font-mono text-xs">{typeof entry === 'object' ? JSON.stringify(entry) : String(entry)}</span></KVRow>
              ))}
            </div>
          ))}
        </Section>
      </div>
    </div>
  );
}
