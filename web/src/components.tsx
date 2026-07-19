import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { BadgeTone } from './copy';
import type { ResourceFailure } from './hooks';
import { fmtAge } from './format';
import { fetchCliConnect, type CliConnect } from './connect';

/* ---------- badges ---------- */

export function Badge({ tone, label, title }: { tone: BadgeTone; label: string; title?: string }) {
  return <span className={`st ${tone}`} title={title}>{label}</span>;
}

/* ---------- provenance ---------- */

export function Provenance({ snapshot, operation, extra }: { snapshot?: string | null; operation?: string; extra?: string }) {
  return <span className="prov">{[snapshot ? `snapshot ${snapshot}` : null, operation, extra].filter(Boolean).join(' · ')}</span>;
}

/**
 * Provenance moved off every panel header (G11): a single muted footer line per
 * surface, carrying the API op names + snapshot id for engineering/audit value.
 */
export function ProvenanceFooter({ snapshot, operation, extra }: { snapshot?: string | null; operation?: string; extra?: string }) {
  return <footer className="prov-foot"><Provenance snapshot={snapshot} operation={operation} extra={extra} /></footer>;
}

/* ---------- CLI-connect (Job 5 / G3) ---------- */

export function ConnectCli({ compact }: { compact?: boolean }) {
  const [info, setInfo] = useState<CliConnect | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetchCliConnect(controller.signal).then(setInfo).catch(() => setInfo({ baseUrl: location.origin, envLine: null, source: 'origin-fallback' }));
    return () => controller.abort();
  }, []);
  const baseUrl = info?.baseUrl ?? location.origin;
  return (
    <div className={`connect-cli ${compact ? 'compact' : ''}`} data-surface="cli-connect" data-connect-source={info?.source ?? 'loading'}>
      <h3>Connect the grok CLI</h3>
      <p>Point the grok CLI at this pool once. It then routes every request through your pooled accounts.</p>
      <div className="connect-line">
        <code className="mono">{info?.envLine ?? `export GROK_POOL_BASE_URL=${baseUrl}`}</code>
      </div>
      {info?.source === 'origin-fallback' ? (
        <p className="connect-note">Showing this UI's origin as a best-effort base URL. The service reports the exact model-gateway URL and env line once available.</p>
      ) : null}
    </div>
  );
}

/* ---------- skeleton ---------- */

export function SkeletonRows({ rows = 3 }: { rows?: number }) {
  return (
    <table aria-hidden="true">
      <tbody>
        {Array.from({ length: rows }, (_, index) => (
          <tr className="skel" key={index}>
            <td style={{ width: 200 }}><span className="sk" /></td>
            <td><span className="sk short" /></td>
            <td style={{ width: 90 }}><span className="sk" /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ---------- state blocks (13 shared states) ---------- */

export interface StateAction { label: string; onClick: () => void; primary?: boolean }

export function StateBlock({ kind, title, body, glyph, tone, actions, provenance }: {
  kind: 'empty' | 'error' | 'disconnected' | 'permission-denied' | 'conflict' | 'retrying' | 'terminal' | 'recovery';
  title: string;
  body: string;
  glyph: string;
  tone?: 'warn' | 'bad';
  actions?: StateAction[];
  provenance?: string;
}) {
  return (
    <div className={`state ${tone ?? ''}`} role={kind === 'retrying' ? 'status' : undefined}>
      <div className="glyph" aria-hidden="true">{glyph}</div>
      <h2>{title}</h2>
      <p>{body}</p>
      {actions?.length ? <div className="actions">{actions.map(action => <button key={action.label} type="button" className={`btn ${action.primary ? 'btn-primary' : ''}`} onClick={action.onClick}>{action.label}</button>)}</div> : null}
      {provenance ? <div className="prov">{provenance}</div> : null}
    </div>
  );
}

export function EmptyState({ noun, body, action, provenance }: { noun: string; body: string; action?: StateAction; provenance?: string }) {
  return (
    <StateBlock kind="empty" glyph="👋" title={`No ${noun} yet`} body={body}
      actions={action ? [action] : undefined} provenance={provenance} />
  );
}

export function FailureBlock({ failure, noun, onRetry, provenance }: { failure: ResourceFailure; noun: string; onRetry: () => void; provenance?: string }) {
  const retryable = failure.state !== 'terminal' && failure.state !== 'permission-denied';
  const prov = [provenance, failure.problem ? `${failure.problem.status} · ${failure.problem.code}` : null, failure.problem?.correlationId ? `corr ${failure.problem.correlationId.slice(0, 8)}…` : null].filter(Boolean).join(' · ');
  switch (failure.state) {
    case 'disconnected':
      return <StateBlock kind="disconnected" tone="warn" glyph="📡" title="Can't reach the pool service"
        body="Your accounts are unaffected — only this view is disconnected. The proxy keeps serving traffic. Reconnecting automatically…"
        actions={[{ label: 'Retry now', onClick: onRetry, primary: true }, { label: 'View diagnostics', onClick: () => { location.href = '/system/diagnostics'; } }]} provenance={prov} />;
    case 'permission-denied':
      return <StateBlock kind="permission-denied" tone="bad" glyph="⛔" title="This action isn't allowed right now"
        body="The request-protection token expired or was rejected. Refresh to get a new one — nothing was changed."
        actions={[{ label: 'Refresh', onClick: onRetry, primary: true }]} provenance={prov} />;
    case 'conflict':
      return <StateBlock kind="conflict" tone="warn" glyph="⚡" title={`${noun} changed while you were editing`}
        body="A background process updated this record. Review the latest state — your entered values are kept."
        actions={[{ label: 'Review latest', onClick: onRetry, primary: true }]} provenance={prov} />;
    case 'retrying':
      return <StateBlock kind="retrying" tone="warn" glyph="⏳" title="Retrying…"
        body={`${failure.message} The service says this can be retried; an automatic retry is in progress.`}
        actions={[{ label: 'Retry now', onClick: onRetry, primary: true }]} provenance={prov} />;
    case 'terminal':
      return <StateBlock kind="terminal" tone="bad" glyph="⛔" title="This UI can't talk to this service version"
        body={`${failure.message} This is final — check the service version and upgrade the UI or the service so they match.`}
        provenance={prov} />;
    default:
      return <StateBlock kind="error" tone={retryable ? 'warn' : 'bad'} glyph="⛔" title={`Couldn't load ${noun}`}
        body={retryable ? 'The management service rejected this request. This usually clears on retry; if it keeps failing, the diagnostics page shows what is wrong.' : `${failure.message} If it keeps failing, the diagnostics page shows what is wrong.`}
        actions={[{ label: 'Try again', onClick: onRetry, primary: true }, { label: 'View diagnostics', onClick: () => { location.href = '/system/diagnostics'; } }]} provenance={prov} />;
  }
}

/* ---------- banners (stale / partial / restart) ---------- */

export function StaleBanner({ age, onRefresh, detail }: { age: string | number | Date | null; onRefresh: () => void; detail?: string }) {
  return (
    <div className="banner" role="status">
      <b>Snapshot is {fmtAge(age)}.</b>
      <p>{detail ?? 'Live updates paused — showing the last consistent snapshot.'}</p>
      <button type="button" className="btn" onClick={onRefresh}>Refresh now</button>
    </div>
  );
}

export function PartialBanner({ missing, onRetry }: { missing: string[]; onRetry: () => void }) {
  return (
    <div className="banner" role="status">
      <b>Some data couldn't load.</b>
      <p>Missing: {missing.join(', ')}. Everything else below is trustworthy.</p>
      <button type="button" className="btn" onClick={onRetry}>Retry missing</button>
    </div>
  );
}

/* ---------- segmented control ---------- */

export function Seg({ name, options, value, onChange }: { name: string; options: Array<{ value: string; label: string }>; value: string; onChange: (value: string) => void }) {
  return (
    <div className="seg" role="group" aria-label={name}>
      {options.map(option => (
        <button key={option.value} type="button" className={option.value === value ? 'on' : ''} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>
      ))}
    </div>
  );
}

/* ---------- KV list ---------- */

export function KV({ rows }: { rows: Array<[string, ReactNode]> }) {
  return <dl className="kv">{rows.map(([key, value]) => <div key={key} style={{ display: 'contents' }}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>;
}

/* ---------- pager ---------- */

export function Pager({ shown, total, nextCursor, onLoadMore, loading }: { shown: number; total?: number | null; nextCursor: string | null; onLoadMore: () => void; loading?: boolean }) {
  return (
    <div className="pager" data-page-cursor={nextCursor ?? ''}>
      <span>Showing {shown}{typeof total === 'number' ? ` of ${total}` : ''} · snapshot consistent</span>
      <button type="button" className="btn" disabled={!nextCursor || loading} onClick={onLoadMore}>{loading ? 'Loading…' : 'Load more'}</button>
    </div>
  );
}

/* ---------- meter bar (always with a number beside) ---------- */

export function MeterBar({ fraction, label }: { fraction: number | null; label: string }) {
  const width = fraction === null || !Number.isFinite(fraction) ? 0 : Math.max(0, Math.min(100, fraction * 100));
  return (
    <span className="bar-cell">
      <span className="meter" aria-hidden="true"><i style={{ width: `${width}%` }} /></span>
      <span className="num">{label}</span>
    </span>
  );
}

/* ---------- destructive confirmation modal ---------- */

export function ConfirmModal({ title, tag, who, children, phrase, confirmLabel, audit, busy, onCancel, onConfirm, plain, returnFocus }: {
  title: string;
  tag?: string;
  who?: string;
  children: ReactNode;
  /** When set, the confirm button unlocks only after the phrase is typed. Omit for one-click confirm. */
  phrase?: string;
  confirmLabel: string;
  audit?: string;
  busy?: boolean;
  plain?: boolean;
  returnFocus?: HTMLElement | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [typed, setTyped] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    // WebKit does not focus buttons on click, so the trigger is handed in
    // explicitly; document.activeElement is only a fallback.
    const trigger = returnFocus ?? document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    return () => {
      // WebKit resets focus to a focusable ancestor asynchronously after the
      // dialog unmounts, so restore across frames. React may also replace the
      // trigger node — fall back to its stable data-action identity.
      const action = trigger?.dataset?.action;
      const restore = () => {
        const target = (trigger?.isConnected ? trigger : action ? document.querySelector<HTMLElement>(`[data-action="${action}"]`) : null);
        target?.focus?.({ preventScroll: true });
      };
      requestAnimationFrame(() => { restore(); window.setTimeout(restore, 30); });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); onCancel(); return; }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const controls = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), a[href]')];
    if (!controls.length) return;
    const first = controls[0];
    const last = controls.at(-1)!;
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };

  return (
    <div className="dim" onMouseDown={event => { if (event.target === event.currentTarget) onCancel(); }}>
      <section ref={dialogRef} className="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" onKeyDown={onKeyDown}>
        <div className={`m-head ${plain ? 'plain' : ''}`}>
          <h1 id="confirm-title">{title}</h1>
          {tag ? <span className="tag">{tag}</span> : null}
        </div>
        {who ? <div className="who">{who}</div> : null}
        <div className="m-body">
          {children}
          {phrase ? (
            <>
              <label htmlFor="confirm-phrase">Type <code>{phrase}</code> to confirm</label>
              <input id="confirm-phrase" type="text" autoComplete="off" spellCheck={false} placeholder={phrase} value={typed} onChange={event => setTyped(event.target.value)} />
            </>
          ) : null}
        </div>
        <div className="m-foot">
          {audit ? <span className="audit">{audit}</span> : null}
          <span className="end">
            <button ref={cancelRef} type="button" className="btn" onClick={onCancel}>Cancel</button>
            <button type="button" className={`btn ${plain ? 'btn-primary' : 'btn-danger-solid'}`} disabled={(phrase !== undefined && typed.trim() !== phrase) || busy} onClick={onConfirm}>{busy ? 'Working…' : confirmLabel}</button>
          </span>
        </div>
      </section>
    </div>
  );
}
