import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, History, Play, RotateCcw, ShieldAlert, Triangle, X } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { cn } from '../lib/utils';
import {
  confirmOperationalAction, getOperationalRun, listOperationalRuns, preflightRollback, preflightUpgrade,
  resumeOperationalAction, type OperationalRun, type UpgradePreflight,
} from '../operations';

const terminal = new Set(['succeeded', 'failed', 'cancelled']);
const tone = (status: string) => status === 'succeeded' ? 'text-emerald-700 dark:text-emerald-400' :
  ['failed', 'recoverable'].includes(status) ? 'text-red-700 dark:text-red-400' : 'text-amber-800 dark:text-amber-400';
const compact = (value?: string, width = 16) => !value ? '—' : value.length <= width ? value : `${value.slice(0, width)}…`;

function compatibilityMismatch(run: OperationalRun): string | null {
  const v = run.versions;
  if (!v) return null;
  if (v.api && v.ui && v.api !== v.ui) return `UI ${v.ui} cannot safely operate API ${v.api}`;
  return null;
}

type ActionGate = { action: 'upgrade' | 'rollback'; preflight: UpgradePreflight } | null;

export function OperationsConsole({ reconcileTick }: { reconcileTick: number }) {
  const [runs, setRuns] = useState<OperationalRun[] | null>(null);
  const [selected, setSelected] = useState<string | null>(() => sessionStorage.getItem('grok-pool.active-operation'));
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<'preflight' | 'confirm' | 'resume' | 'rollback' | null>(null);
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [artifactPath, setArtifactPath] = useState('');
  const [trustedIdentityPath, setTrustedIdentityPath] = useState('');
  const [gate, setGate] = useState<ActionGate>(null);
  const [typedConfirmation, setTypedConfirmation] = useState('');

  const mergeRun = useCallback((operation: OperationalRun) => {
    setRuns(current => [operation, ...(current ?? []).filter(item => item.operationId !== operation.operationId)]);
    setSelected(operation.operationId);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const next = await listOperationalRuns();
      setRuns(next); setFailure(null);
      setSelected(current => current ?? next.find(item => !terminal.has(item.status))?.operationId ?? next[0]?.operationId ?? null);
    } catch (cause) { setFailure(cause instanceof Error ? cause.message : 'Could not load operations'); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh, reconcileTick]);
  useEffect(() => {
    if (!selected) return;
    sessionStorage.setItem('grok-pool.active-operation', selected);
    const poll = async () => {
      try {
        const next = await getOperationalRun(selected);
        setRuns(current => {
          const prior = current?.find(item => item.operationId === selected);
          const reconciled = prior ? {
            ...prior, ...next, auditId: next.auditId ?? prior.auditId,
            versions: next.versions ? { ...prior.versions, ...next.versions } : prior.versions,
            candidate: next.candidate ? { ...prior.candidate, ...next.candidate } : prior.candidate,
            recovery: next.recovery ?? prior.recovery,
          } : next;
          return [reconciled, ...(current ?? []).filter(item => item.operationId !== selected)];
        });
      } catch { /* retain last authoritative snapshot until list reconciliation */ }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 1_000);
    return () => window.clearInterval(timer);
  }, [selected]);

  const active = useMemo(() => runs?.find(item => item.operationId === selected) ?? null, [runs, selected]);
  const mismatch = active ? compatibilityMismatch(active) : null;
  const expectedConfirmation = gate?.action === 'upgrade'
    ? gate.preflight.candidate?.label ?? 'UPGRADE'
    : gate ? `ROLLBACK ${compact(gate.preflight.operationId, 12)}` : '';

  const runUpgradePreflight = async () => {
    const artifact = artifactPath.trim();
    const identity = trustedIdentityPath.trim();
    if (!artifact || !identity) { setFailure('Both server-local paths are required. No upload or discovery is performed.'); return; }
    setArtifactPath(''); setTrustedIdentityPath('');
    setBusy('preflight'); setFailure(null);
    try {
      const result = await preflightUpgrade({ artifactPath: artifact, trustedIdentityPath: identity });
      mergeRun(result); setGate({ action: 'upgrade', preflight: result }); setTypedConfirmation(''); setShowUpgrade(false);
    } catch (cause) { setFailure(cause instanceof Error ? cause.message : 'Upgrade preflight failed'); }
    finally { setBusy(null); }
  };

  const confirm = async () => {
    if (!gate || typedConfirmation !== expectedConfirmation) return;
    const { action, preflight } = gate;
    setBusy('confirm'); setFailure(null);
    try {
      const operation = await confirmOperationalAction(preflight.operationId, preflight.confirmation, action);
      mergeRun(operation); setGate(null); setTypedConfirmation('');
    } catch (cause) { setFailure(cause instanceof Error ? cause.message : `Could not confirm ${action}`); }
    finally { setBusy(null); }
  };

  const resume = async () => {
    if (!active) return;
    setBusy('resume'); setFailure(null);
    try { mergeRun(await resumeOperationalAction(active.operationId)); }
    catch (cause) { setFailure(cause instanceof Error ? cause.message : 'Could not resume operation'); }
    finally { setBusy(null); }
  };

  const rollback = async () => {
    if (!active) return;
    setBusy('rollback'); setFailure(null);
    try {
      const result = await preflightRollback(active.operationId);
      setGate({ action: 'rollback', preflight: result }); setTypedConfirmation('');
    } catch (cause) { setFailure(cause instanceof Error ? cause.message : 'Rollback preflight failed'); }
    finally { setBusy(null); }
  };

  return (
    <section data-surface="operations" data-surface-state={failure ? 'error' : runs ? runs.length ? 'ready' : 'empty' : 'loading'} className="mb-4 overflow-hidden rounded-xl border bg-card shadow-xs">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div><h2 className="flex items-center gap-2 text-sm font-semibold"><History className="size-4" />Operations</h2><p className="mt-0.5 text-xs text-muted-foreground">Durable progress survives refresh, reconnect, and service restart.</p></div>
        <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => void refresh()}>Reconcile</Button><Button size="sm" disabled={busy !== null || Boolean(mismatch)} data-action="startUpgrade" onClick={() => setShowUpgrade(true)}>Upgrade…</Button></div>
      </header>

      {showUpgrade ? <div data-operation-preflight className="border-b bg-muted/20 p-4">
        <div className="mb-3 flex items-start justify-between gap-3"><div><h3 className="text-sm font-semibold">Preflight a server-local candidate</h3><p className="mt-1 text-xs text-muted-foreground">Enter existing paths on this server. The browser never uploads, searches for, or reads either file.</p></div><Button aria-label="Close upgrade preflight" size="icon" variant="ghost" onClick={() => { setShowUpgrade(false); setArtifactPath(''); setTrustedIdentityPath(''); }}><X className="size-4" /></Button></div>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="text-xs font-medium">Artifact path<Input data-field="artifactPath" className="mt-1 font-mono" autoComplete="off" spellCheck={false} value={artifactPath} onChange={event => setArtifactPath(event.target.value)} placeholder="/srv/releases/package.tar.gz" /></label>
          <label className="text-xs font-medium">Trusted identity path<Input data-field="trustedIdentityPath" className="mt-1 font-mono" autoComplete="off" spellCheck={false} value={trustedIdentityPath} onChange={event => setTrustedIdentityPath(event.target.value)} placeholder="/srv/releases/package.identity.json" /></label>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3"><p className="text-xs text-muted-foreground">Paths are cleared as soon as preflight begins.</p><Button data-action="preflightUpgrade" disabled={busy !== null} onClick={() => void runUpgradePreflight()}>{busy === 'preflight' ? 'Checking…' : 'Run preflight'}</Button></div>
      </div> : null}

      {gate ? <div data-confirmation-gate data-confirmation-action={gate.action} className="border-b border-amber-500/30 bg-amber-500/10 p-4">
        <div className="flex gap-3"><ShieldAlert className="mt-0.5 size-5 shrink-0 text-amber-600" /><div className="min-w-0 grow"><h3 className="text-sm font-semibold">Confirm {gate.action} after preflight</h3>
          <p className="mt-1 text-xs text-muted-foreground">This action will quiesce the local service. Review the trusted, redacted identity below; raw paths are no longer retained.</p>
          <dl className="mt-3 grid gap-x-5 gap-y-2 font-mono text-[11px] sm:grid-cols-2">
            <div><dt className="text-muted-foreground">Candidate</dt><dd data-candidate-label>{gate.preflight.candidate?.label ?? 'redacted candidate'}</dd></div>
            <div><dt className="text-muted-foreground">Version</dt><dd>{gate.preflight.candidate?.version ?? '—'}</dd></div>
            <div><dt className="text-muted-foreground">Digest</dt><dd data-candidate-digest title={gate.preflight.candidate?.digest}>{compact(gate.preflight.candidate?.digest, 24)}</dd></div>
            <div><dt className="text-muted-foreground">Identity fingerprint</dt><dd data-identity-fingerprint title={gate.preflight.candidate?.identityFingerprint}>{compact(gate.preflight.candidate?.identityFingerprint, 24)}</dd></div>
          </dl>
          <label className="mt-3 block text-xs font-medium">Type <span className="font-mono">{expectedConfirmation}</span> to confirm<Input data-field="scopedConfirmation" className="mt-1 max-w-md font-mono" autoComplete="off" value={typedConfirmation} onChange={event => setTypedConfirmation(event.target.value)} /></label>
          <div className="mt-3 flex gap-2"><Button data-action="confirmOperation" disabled={busy !== null || typedConfirmation !== expectedConfirmation} onClick={() => void confirm()}>{busy === 'confirm' ? 'Queuing…' : `Confirm ${gate.action}`}</Button><Button variant="outline" onClick={() => { setGate(null); setTypedConfirmation(''); }}>Cancel</Button></div>
        </div></div>
      </div> : null}

      {failure ? <div role="alert" className="m-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm"><b>Operations unavailable.</b> {failure} <Button size="sm" variant="outline" className="ml-2" onClick={() => void refresh()}>Retry</Button></div> : null}
      {!failure && runs === null ? <div className="p-4 text-sm text-muted-foreground">Reconciling operation journal…</div> : null}
      {!failure && runs?.length === 0 ? <div className="p-6 text-center text-sm"><b>No recorded operations</b><p className="mt-1 text-muted-foreground">Upgrade, rollback, restore, and backup progress will appear here.</p></div> : null}
      {runs && runs.length > 0 ? <div className="grid md:grid-cols-[minmax(220px,0.75fr)_minmax(0,1.25fr)]">
        <ol aria-label="Operation history" className="max-h-72 overflow-auto border-b md:border-r md:border-b-0">{runs.map(run => <li key={run.operationId}><button type="button" className={cn('w-full border-b px-4 py-3 text-left last:border-b-0 hover:bg-muted/50', selected === run.operationId && 'bg-muted')} onClick={() => setSelected(run.operationId)}><span className="flex items-center justify-between gap-2 text-sm font-medium"><span>{run.kind}</span><span className={cn('font-mono text-xs', tone(run.status))}>{run.status}</span></span><span className="mt-1 block truncate font-mono text-[10px] text-muted-foreground">{run.operationId}</span></button></li>)}</ol>
        {active ? <div data-operation-id={active.operationId} className="p-4">
          {mismatch ? <div role="alert" data-version-mismatch className="mb-3 flex gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm"><ShieldAlert className="mt-0.5 size-4 shrink-0" /><span><b>Version mismatch — mutations are locked.</b><br />{mismatch}. Upgrade the older surface, then reconcile.</span></div> : null}
          <div className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-semibold">{active.kind} · {active.phase ?? active.status}</h3><p className="mt-1 font-mono text-[10px] text-muted-foreground">{active.operationId}{active.auditId ? ` · audit ${active.auditId}` : ''}</p></div>{active.status === 'succeeded' ? <CheckCircle2 className="size-5 text-emerald-500" /> : active.status === 'recoverable' ? <AlertTriangle className="size-5 text-red-500" /> : <Triangle className="size-5 fill-amber-400 text-amber-500" />}</div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Operation progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={active.progress ?? 0}><div className="h-full bg-primary transition-[width]" style={{ width: `${Math.max(0, Math.min(100, active.progress ?? 0))}%` }} /></div>
          <p className="mt-2 text-sm text-muted-foreground">{active.message ?? `${active.progress ?? 0}% complete`}</p>
          {active.versions ? <p className="mt-3 font-mono text-[10px] text-muted-foreground">current {active.versions.current ?? '—'} · candidate {active.versions.candidate ?? '—'} · schema {active.versions.schema ?? '—'} · config {active.versions.config ?? '—'}</p> : null}
          {active.candidate ? <p className="mt-2 font-mono text-[10px] text-muted-foreground">candidate {active.candidate.label ?? 'redacted'} · digest {compact(active.candidate.digest)} · identity {compact(active.candidate.identityFingerprint)}</p> : null}
          {active.recovery?.available ? <div data-recovery className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm"><b>Recovery available.</b> {active.recovery.reason ?? 'The operation stopped before completion.'}<div className="mt-2 flex gap-2"><Button size="sm" disabled={busy !== null || Boolean(mismatch)} data-action="resumeOperation" onClick={() => void resume()}><Play className="size-3.5" />{busy === 'resume' ? 'Resuming…' : 'Resume'}</Button><Button size="sm" variant="outline" disabled={busy !== null || Boolean(mismatch)} data-action="startRollback" onClick={() => void rollback()}><RotateCcw className="size-3.5" />{busy === 'rollback' ? 'Checking…' : 'Roll back…'}</Button></div></div> : null}
        </div> : null}
      </div> : null}
    </section>
  );
}
