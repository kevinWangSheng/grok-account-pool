import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import { getHistoricalReport } from '../api';
import { useResource, resolveSurfaceState } from '../hooks';
import type { HistoricalReport, ReportDistribution, ReportTokens } from '../types';
import { fmtCount, fmtDateTime, fmtDuration, fmtId, fmtPercent, fmtTokens } from '../format';
import { Button } from '../components/ui/button';
import type { LiveSnapshot, Navigate } from '../App';
import { cn } from '../lib/utils';
import type { ReportSeriesPoint, ReportSlice } from './report-charts';

const RequestsPerBucketChart = lazy(() => import('./report-charts').then(m => ({ default: m.RequestsPerBucketChart })));
const TokensPerBucketChart = lazy(() => import('./report-charts').then(m => ({ default: m.TokensPerBucketChart })));
const DistributionDonut = lazy(() => import('./report-charts').then(m => ({ default: m.DistributionDonut })));

interface ReportProps {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
}

const PRESETS = [
  { value: '1d', label: '1 d' },
  { value: '7d', label: '7 d' },
  { value: '30d', label: '30 d' },
] as const;
type Preset = typeof PRESETS[number]['value'];

type SortKey = 'from' | 'requests' | 'failed' | 'errorRate' | 'input' | 'output' | 'total' | 'latency';
type SortDirection = 'asc' | 'desc';

/* The report range is UTC and half-open. A custom range is picked as two inclusive UTC calendar
 * days, so the end day is sent as the following midnight — that is the boundary the server
 * buckets on, and labelling it anything else would misreport which day a row covers. */
const utcDay = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const startInstant = (day: string) => `${day}T00:00:00.000Z`;
const endInstant = (day: string) => new Date(Date.parse(`${day}T00:00:00.000Z`) + 86_400_000).toISOString();

function tokenTotal(tokens: ReportTokens): number | null { return tokens.total; }

function deltaPercent(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

/** A signed delta badge. `goodWhenDown` inverts the tone for metrics where less is better. */
function Delta({ value, goodWhenDown = false }: { value: number | null; goodWhenDown?: boolean }) {
  if (value === null || Math.round(Math.abs(value)) === 0) return null;
  const up = value > 0;
  const good = goodWhenDown ? !up : up;
  return (
    <span data-metric="delta" className={cn('font-mono text-xs font-medium', good ? 'text-[var(--v3-ok)]' : 'text-[var(--v3-bad)]')}>
      {up ? '▲' : '▼'} {Math.round(Math.abs(value))}%
    </span>
  );
}

function KpiCard({ label, value, sub, delta, goodWhenDown }: { label: string; value: string; sub: string; delta?: number | null; goodWhenDown?: boolean }) {
  return (
    <div data-kpi={label.toLowerCase().replaceAll(' ', '-')} className="rounded-xl border bg-card p-4 shadow-xs">
      <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <div className="text-[1.625rem] font-semibold tracking-[-0.02em] tabular-nums">{value}</div>
        <Delta value={delta ?? null} goodWhenDown={goodWhenDown} />
      </div>
      <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>
    </div>
  );
}

function distributionSlices(distribution: ReportDistribution): ReportSlice[] {
  const rows = distribution.rows.map(row => ({ name: row.key, value: row.requests, share: row.share }));
  if (distribution.other) rows.push({ name: `other (${distribution.groups - distribution.rows.length})`, value: distribution.other.requests, share: distribution.other.share });
  if (distribution.unattributed && distribution.unattributed.requests > 0) rows.push({ name: 'unattributed', value: distribution.unattributed.requests, share: distribution.unattributed.share });
  return rows.filter(row => row.value > 0);
}

function DistributionPanel({ title, distribution, slices, privacyBlur = false }: { title: string; distribution: ReportDistribution; slices: ReportSlice[]; privacyBlur?: boolean }) {
  // A ring drawn entirely from the `unattributed` bucket carries no distribution at all — it is
  // one full-circle slice. Real pools hit this whenever traffic is dominated by requests with no
  // usage leaf (session polls), so state the reason instead of drawing a meaningless solid ring.
  const attributed = distribution.rows.some(row => row.requests > 0) || (distribution.other?.requests ?? 0) > 0;
  const unattributedOnly = !attributed && (distribution.unattributed?.requests ?? 0) > 0;
  return (
    <section data-surface={`report-distribution-${title.toLowerCase().replaceAll(' ', '-')}`} data-surface-state={attributed ? 'ready' : unattributedOnly ? 'partial' : 'empty'} className="rounded-xl border bg-card p-4 shadow-xs">
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{title}</h2>
      {unattributedOnly ? (
        <div data-metric="unattributed-only" className="flex h-[188px] flex-col items-center justify-center gap-1 text-center">
          <p className="font-mono text-lg tabular-nums">{fmtCount(distribution.unattributed?.requests ?? 0)}</p>
          <p className="text-sm text-muted-foreground">requests, none attributable</p>
          <p className="max-w-[28ch] text-xs text-muted-foreground/80">{distribution.unattributed?.reason ?? 'no attribution observed in this range'}</p>
        </div>
      ) : slices.length === 0 ? (
        <p className="flex h-[188px] items-center justify-center text-center text-sm text-muted-foreground">No attributed requests in this range.</p>
      ) : (
        <>
          <Suspense fallback={<div className="h-[188px] animate-pulse rounded-md bg-muted motion-reduce:animate-none" />}>
            <DistributionDonut slices={slices} label={title.toLowerCase().replaceAll(' ', '-')} />
          </Suspense>
          <ul className="mt-2 space-y-1 text-xs">
            {slices.slice(0, 6).map((slice, index) => (
              <li key={slice.name} className="flex items-center justify-between gap-2 font-mono">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: `var(--chart-${(index % 5) + 1})` }} />
                  <span className={cn('truncate', privacyBlur && slice.name !== 'unattributed' ? 'privacy-blur' : undefined)}>{slice.name}</span>
                </span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{fmtCount(slice.value)}{slice.share === null ? '' : ` · ${fmtPercent(slice.share * 100, 0)}`}</span>
              </li>
            ))}
          </ul>
          {distribution.truncated ? <p className="mt-2 font-mono text-[10px] text-muted-foreground">{distribution.groups} groups observed · beyond the top rows folded into “other”</p> : null}
        </>
      )}
    </section>
  );
}

export function UsageReportPage({ navigate, live, snapshotTick }: ReportProps) {
  const [preset, setPreset] = useState<Preset | null>('7d');
  const [fromDay, setFromDay] = useState(() => utcDay(-6));
  const [toDay, setToDay] = useState(() => utcDay(0));
  const [bucket, setBucket] = useState<'hour' | 'day'>('day');
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({ key: 'from', direction: 'desc' });

  const query = useMemo((): Record<string, string> => {
    if (preset) return { preset };
    return { from: startInstant(fromDay), to: endInstant(toDay), bucket };
  }, [preset, fromDay, toDay, bucket]);

  const report = useResource<HistoricalReport>(
    `report:${JSON.stringify(query)}`,
    () => getHistoricalReport(query),
    [snapshotTick, live.reconcileTick, query],
  );
  const state = resolveSurfaceState(report, { isEmpty: data => data.series.length === 0 });
  const data = report.data;

  const selectPreset = useCallback((value: Preset) => { setPreset(value); }, []);
  const selectCustom = useCallback((next: { from?: string; to?: string; bucket?: 'hour' | 'day' }) => {
    setPreset(null);
    if (next.from !== undefined) setFromDay(next.from);
    if (next.to !== undefined) setToDay(next.to);
    if (next.bucket !== undefined) setBucket(next.bucket);
  }, []);

  const points: ReportSeriesPoint[] = useMemo(() => (data?.series ?? []).map(row => {
    const hourly = (data?.bucket.seconds ?? 86_400) < 86_400;
    return {
      label: hourly ? row.from.slice(11, 16) : row.from.slice(5, 10),
      full: fmtDateTime(row.from),
      partial: row.partial,
      requests: row.requests,
      success: row.success,
      failed: row.failed,
      input: row.tokens.input ?? 0,
      output: row.tokens.output ?? 0,
      cached: row.tokens.cached ?? 0,
      tokensUnknown: row.tokens.total === null,
    };
  }), [data]);

  const sorted = useMemo(() => {
    const rows = [...(data?.series ?? [])];
    const pick = (row: typeof rows[number]): number | string => {
      switch (sort.key) {
        case 'from': return row.from;
        case 'requests': return row.requests;
        case 'failed': return row.failed;
        case 'errorRate': return row.errorRate ?? -1;
        case 'input': return row.tokens.input ?? -1;
        case 'output': return row.tokens.output ?? -1;
        case 'total': return row.tokens.total ?? -1;
        case 'latency': return row.averageLatencyMs ?? -1;
      }
    };
    rows.sort((left, right) => {
      const a = pick(left); const b = pick(right);
      const order = typeof a === 'string' && typeof b === 'string' ? a.localeCompare(b) : Number(a) - Number(b);
      return sort.direction === 'asc' ? order : -order;
    });
    return rows;
  }, [data, sort]);

  const toggleSort = useCallback((key: SortKey) => {
    setSort(current => (current.key === key ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: key === 'from' ? 'desc' : 'desc' }));
  }, []);

  // The export is the same rows the table shows, always in chronological order, and carries the
  // partial flag so a reader can tell a clipped boundary bucket from a quiet one.
  const exportCsv = useCallback(() => {
    if (!data) return;
    const header = ['bucket_from_utc', 'bucket_to_utc', 'partial', 'requests', 'success', 'failed', 'cancelled', 'error_rate', 'input_tokens', 'output_tokens', 'cached_tokens', 'total_tokens', 'avg_latency_ms'];
    const cell = (value: number | boolean | string | null) => (value === null ? '' : String(value));
    const lines = [...data.series].sort((left, right) => left.from.localeCompare(right.from)).map(row => [
      row.from, row.to, row.partial, row.requests, row.success, row.failed, row.cancelled,
      row.errorRate, row.tokens.input, row.tokens.output, row.tokens.cached, row.tokens.total, row.averageLatencyMs,
    ].map(cell).join(','));
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `grok-pool-usage-report-${data.range.from.slice(0, 10)}_${data.range.to.slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [data]);

  const summary = data?.summary;
  const previous = data?.comparison.previous ?? null;
  const tokensNow = summary ? tokenTotal(summary.tokens) : null;
  const tokensBefore = previous ? tokenTotal(previous.tokens) : null;

  // While a preset drives the query the date inputs must show the range the server actually
  // returned, not the defaults they were seeded with — two contradictory ranges on one screen
  // is worse than no range at all. `to` is half-open, so the inclusive end day is the instant
  // before it.
  const shownFromDay = preset && data ? data.range.from.slice(0, 10) : fromDay;
  const shownToDay = preset && data ? new Date(Date.parse(data.range.to) - 1).toISOString().slice(0, 10) : toDay;

  const header = (
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
      <div className="flex items-baseline gap-3">
        <h1 className="text-lg font-semibold tracking-tight">Usage Report</h1>
        <span className="text-sm text-muted-foreground">request and token history by UTC range — never priced</span>
      </div>
      {data ? <span className="font-mono text-[11px] text-muted-foreground">{fmtDateTime(data.range.from)} → {fmtDateTime(data.range.to)} · {data.bucket.count} × {data.bucket.mode}</span> : null}
    </div>
  );

  const filters = (
    <div data-surface="report-filters" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
      <div className="flex items-center gap-1 rounded-full bg-muted p-1" role="group" aria-label="Preset range" data-preset={preset ?? 'custom'}>
        {PRESETS.map(candidate => (
          <button key={candidate.value} type="button" data-action={`preset-${candidate.value}`} aria-pressed={preset === candidate.value}
            onClick={() => selectPreset(candidate.value)}
            className={cn('rounded-full px-3 py-1 text-sm font-medium transition-colors motion-reduce:transition-none', preset === candidate.value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
            {candidate.label}
          </button>
        ))}
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="sr-only">Start day (UTC)</span>
          <input type="date" aria-label="Start day (UTC)" data-action="range-from" max={shownToDay} value={shownFromDay}
            onChange={event => selectCustom({ from: event.target.value, to: shownToDay })}
            className="h-8 rounded-md border bg-transparent px-2 font-mono text-xs text-foreground" />
        </label>
        <span aria-hidden="true" className="text-xs text-muted-foreground">—</span>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="sr-only">End day (UTC, inclusive)</span>
          <input type="date" aria-label="End day (UTC, inclusive)" data-action="range-to" min={shownFromDay} max={utcDay(0)} value={shownToDay}
            onChange={event => selectCustom({ from: shownFromDay, to: event.target.value })}
            className="h-8 rounded-md border bg-transparent px-2 font-mono text-xs text-foreground" />
        </label>
        <div className="flex items-center gap-1 rounded-md border p-0.5" role="group" aria-label="Bucket size" data-bucket={preset ? 'preset' : bucket}>
          {(['hour', 'day'] as const).map(candidate => (
            <button key={candidate} type="button" data-action={`bucket-${candidate}`} aria-pressed={!preset && bucket === candidate} disabled={Boolean(preset)}
              onClick={() => selectCustom({ bucket: candidate })}
              className={cn('rounded px-2 py-0.5 text-xs font-medium disabled:opacity-40', !preset && bucket === candidate ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}>
              {candidate}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  if (state === 'loading') {
    return (
      <div data-surface="report" data-surface-state="loading" className="font-sans">
        {header}{filters}
        <div className="h-96 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
      </div>
    );
  }

  if (!data) {
    return (
      <div data-surface="report" data-surface-state="terminal" className="font-sans">
        {header}{filters}
        <div className="rounded-xl border bg-card p-4 text-sm" role="alert">
          Couldn’t load the usage report · {report.failure?.message ?? 'unknown failure'}
          <Button variant="outline" size="sm" className="mt-2 block" onClick={() => report.reload()}>Retry</Button>
        </div>
      </div>
    );
  }

  const modelSlices = distributionSlices(data.distributions.byModel);
  const accountSlices = distributionSlices(data.distributions.byAccount);
  const hourly = data.bucket.seconds < 86_400;

  return (
    <div data-surface="report" data-surface-state={state} data-data-source={report.simulated ? 'fixture' : 'live'} className="font-sans">
      {header}
      {filters}

      {data.coverage.truncated ? (
        <p data-surface="report-coverage" role="status" className="mb-4 rounded-xl border border-[var(--v3-warn)]/40 bg-[var(--v3-warn)]/8 px-4 py-2 text-xs">
          Retained history begins {fmtDateTime(data.coverage.earliestRetainedAt)} — this range is only covered from then on. Earlier buckets read as zero because nothing is retained, not because nothing happened.
        </p>
      ) : null}

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Requests" value={fmtCount(summary?.requests.total ?? 0)}
          sub={`${fmtCount(summary?.requests.attempts ?? 0)} attempts · ${summary?.accountsActive.count ?? 0} accounts active`}
          delta={deltaPercent(summary?.requests.total ?? null, previous?.requests.total ?? null)} />
        <KpiCard label="Tokens" value={fmtTokens(tokensNow)}
          sub={`in ${fmtTokens(summary?.tokens.input ?? null)} · cache ${fmtTokens(summary?.tokens.cached ?? null)} · out ${fmtTokens(summary?.tokens.output ?? null)}`}
          delta={deltaPercent(tokensNow, tokensBefore)} />
        <KpiCard label="Error rate" value={summary?.requests.errorRate === null || summary === undefined ? '—' : fmtPercent(summary.requests.errorRate * 100)}
          sub={summary?.topError ? `top: ${summary.topError.class} (${fmtCount(summary.topError.count)})` : 'no terminal failures observed'}
          goodWhenDown
          delta={deltaPercent(
            summary?.requests.errorRate === null || summary === undefined ? null : summary.requests.errorRate * 100,
            previous?.requests.errorRate == null ? null : previous.requests.errorRate * 100,
          )} />
        <KpiCard label="Latency" value={summary?.latency?.averageMs == null ? '—' : fmtDuration(summary.latency.averageMs)}
          sub={summary?.latency ? `p50 ${fmtDuration(summary.latency.p50Ms)} · p95 ${fmtDuration(summary.latency.p95Ms)}` : 'no eligible terminal durations'}
          goodWhenDown
          delta={deltaPercent(summary?.latency?.averageMs ?? null, previous?.latency?.averageMs ?? null)} />
      </div>

      {!data.comparison.canCompare ? (
        <p className="mb-4 font-mono text-[10px] text-muted-foreground">
          No period-over-period comparison: retained history does not reach the equal-length range before this one.
        </p>
      ) : null}

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <section data-surface="report-requests-chart" className="rounded-xl border bg-card p-4 shadow-xs">
          <h2 className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">Requests per {data.bucket.mode}</h2>
          <Suspense fallback={<div className="h-[248px] animate-pulse rounded-md bg-muted motion-reduce:animate-none" />}>
            <RequestsPerBucketChart points={points} />
          </Suspense>
        </section>
        <section data-surface="report-tokens-chart" className="rounded-xl border bg-card p-4 shadow-xs">
          <h2 className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">Tokens per {data.bucket.mode}</h2>
          <Suspense fallback={<div className="h-[248px] animate-pulse rounded-md bg-muted motion-reduce:animate-none" />}>
            <TokensPerBucketChart points={points} />
          </Suspense>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <DistributionPanel title="By model" distribution={data.distributions.byModel} slices={modelSlices} />
          <DistributionPanel title="By account" distribution={data.distributions.byAccount} slices={accountSlices} privacyBlur />
        </div>

        <section data-surface="report-breakdown" className="rounded-xl border bg-card shadow-xs lg:col-span-2">
          <div className="flex items-center justify-between gap-2 px-4 py-2.5">
            <h2 className="text-sm font-semibold">Breakdown by {data.bucket.mode}</h2>
            <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" data-action="export-csv" onClick={exportCsv}>CSV</Button>
          </div>
          <div className="max-h-[26rem] overflow-auto">
            <table className="w-full text-xs">
              <caption className="sr-only">Usage report broken down by {data.bucket.mode} bucket, {data.range.from} to {data.range.to} UTC</caption>
              <thead className="sticky top-0 bg-card">
                <tr className="border-y text-left uppercase tracking-wider text-muted-foreground">
                  {([
                    ['from', hourly ? 'Hour (UTC)' : 'Day (UTC)', 'left'],
                    ['requests', 'Reqs', 'right'],
                    ['failed', 'Failed', 'right'],
                    ['errorRate', 'Err %', 'right'],
                    ['input', 'Input', 'right'],
                    ['output', 'Output', 'right'],
                    ['total', 'Total', 'right'],
                    ['latency', 'Avg', 'right'],
                  ] as Array<[SortKey, string, 'left' | 'right']>).map(([key, label, align]) => (
                    <th key={key} scope="col" className={cn('px-3 py-2 font-medium', align === 'right' && 'text-right')}
                      aria-sort={sort.key === key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
                      <button type="button" data-action={`sort-${key}`} onClick={() => toggleSort(key)} className="inline-flex items-center gap-1 hover:text-foreground">
                        {label}
                        <span aria-hidden="true" className={cn('text-[9px]', sort.key === key ? 'opacity-100' : 'opacity-30')}>{sort.key === key && sort.direction === 'asc' ? '▲' : '▼'}</span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sorted.length === 0 ? (
                  <tr><td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">No buckets in this range.</td></tr>
                ) : sorted.map(row => (
                  <tr key={row.from} data-bucket-from={row.from} data-partial={row.partial ? 'true' : 'false'} className="border-b last:border-b-0">
                    <td className="px-3 py-1.5 font-mono">
                      {hourly ? `${row.from.slice(5, 10)} ${row.from.slice(11, 16)}` : row.from.slice(0, 10)}
                      {row.partial ? <span title={data.bucket.partial} className="ml-1 text-muted-foreground">·partial</span> : null}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">{fmtCount(row.requests)}</td>
                    <td className={cn('px-3 py-1.5 text-right font-mono tabular-nums', row.failed > 0 && 'text-[var(--v3-bad)]')}>{fmtCount(row.failed)}</td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">{row.errorRate === null ? <span className="text-muted-foreground">—</span> : fmtPercent(row.errorRate * 100)}</td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">{row.tokens.input === null ? <span className="text-muted-foreground">unknown</span> : fmtTokens(row.tokens.input)}</td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">{row.tokens.output === null ? <span className="text-muted-foreground">unknown</span> : fmtTokens(row.tokens.output)}</td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">{row.tokens.total === null ? <span className="text-muted-foreground">unknown</span> : fmtTokens(row.tokens.total)}</td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">{row.averageLatencyMs === null ? <span className="text-muted-foreground">—</span> : fmtDuration(row.averageLatencyMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section data-surface="report-provenance" className="mt-4 rounded-xl border bg-card p-4 shadow-xs">
        <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Where these figures come from</h2>
        <dl className="mt-2 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
          {([
            ['Requests', data.sourceQuality.requests],
            ['Attempts', data.sourceQuality.attempts],
            ['Tokens', data.sourceQuality.tokens],
            ['Latency', data.sourceQuality.latency],
            ['Accounts active', data.sourceQuality.accountsActive],
            ['Cost', data.sourceQuality.cost],
          ] as Array<[string, string]>).map(([term, definition]) => (
            <div key={term} className="flex gap-2">
              <dt className="shrink-0 font-medium text-muted-foreground">{term}</dt>
              <dd className="min-w-0 text-muted-foreground/90">{definition}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 font-mono text-[10px] text-muted-foreground">
          getHistoricalReport · {data.contractVersion} · snapshot {fmtDateTime(data.snapshotAt)} · buckets are {data.bucket.mode}, UTC-aligned, half-open
          {data.distributions.bySession.groups > 0 ? <> · {data.distributions.bySession.groups} session{data.distributions.bySession.groups === 1 ? '' : 's'}, top {fmtId(data.distributions.bySession.rows[0]?.key ?? '', 8)}</> : null}
        </p>
      </section>
    </div>
  );
}
