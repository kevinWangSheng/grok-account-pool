import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { getQuotaHistory, getUsageAnalytics } from '../api';
import { useResource, resolveSurfaceState } from '../hooks';
import type { QuotaHistoryPage, UsageAnalytics } from '../types';
import { fmtCount, fmtDateTime, fmtId, fmtTime, fmtTokens } from '../format';
import { Button } from '../components/ui/button';
import type { LiveSnapshot, Navigate } from '../App';
import { cn } from '../lib/utils';
import type { ModelSlice, TokenBucket } from './usage-charts';

const TokensAreaChart = lazy(() => import('./usage-charts').then(m => ({ default: m.TokensAreaChart })));
const ModelDonutChart = lazy(() => import('./usage-charts').then(m => ({ default: m.ModelDonutChart })));

interface UsageProps {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
}

type GroupBy = 'model' | 'account' | 'session';

// The accounting query only groups by account/model/session (query-service.mjs) —
// no server-side time bucketing. Buckets are therefore separate windowed
// analytics queries: honest server aggregation, never invented client math.
const WINDOWS = [
  { value: '24h', label: '24 h', ms: 24 * 3_600_000, buckets: 8 },   // 8 × 3 h
  { value: '7d', label: '7 d', ms: 7 * 24 * 3_600_000, buckets: 7 }, // 7 × 1 d
  { value: 'all', label: 'All retained', ms: null, buckets: 0 },     // no chart: unbounded window has no honest buckets
] as const;
type WindowKey = typeof WINDOWS[number]['value'];

const CATEGORY_ORDER = ['input', 'output', 'reasoning', 'cached', 'total'];

interface BucketQueryResult { label: string; input: number | null; output: number | null; unknown: number }

async function loadBuckets(window: typeof WINDOWS[number], now: number): Promise<BucketQueryResult[]> {
  if (!window.ms) return [];
  const span = window.ms / window.buckets;
  const results = await Promise.all(Array.from({ length: window.buckets }, async (_, index) => {
    const from = new Date(now - window.ms + index * span);
    const to = new Date(now - window.ms + (index + 1) * span);
    const label = window.value === '24h'
      ? `${String(from.getHours()).padStart(2, '0')}:00`
      : `${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}`;
    try {
      const outcome = await getUsageAnalytics({ groupBy: 'model', observedFrom: from.toISOString(), observedTo: to.toISOString() });
      let input: number | null = null; let output: number | null = null; let unknown = 0;
      for (const series of outcome.data.series) {
        for (const [category, cell] of Object.entries(series.values)) {
          unknown += cell.unknownCount;
          if (cell.value === null) continue;
          if (category === 'input') input = (input ?? 0) + cell.value;
          if (category === 'output') output = (output ?? 0) + cell.value;
        }
      }
      return { label, input, output, unknown };
    } catch {
      return { label, input: null, output: null, unknown: 0 };
    }
  }));
  return results;
}

export function UsageV3Page({ navigate, live, snapshotTick }: UsageProps) {
  const params = useMemo(() => new URLSearchParams(location.search), []);
  const accountFilter = params.get('account');
  const sessionFilter = params.get('session');
  const [groupBy, setGroupBy] = useState<GroupBy>(() => (sessionFilter ? 'session' : accountFilter ? 'account' : 'model'));
  const [windowKey, setWindowKey] = useState<WindowKey>('24h');
  const window_ = WINDOWS.find(candidate => candidate.value === windowKey) ?? WINDOWS[0];
  const observedFrom = useMemo(() => (window_.ms ? new Date(Date.now() - window_.ms).toISOString() : null), [window_.ms, snapshotTick]);

  const filters = useMemo(() => ({
    groupBy,
    ...(observedFrom ? { observedFrom } : {}),
    ...(accountFilter ? { account: accountFilter } : {}),
    ...(sessionFilter ? { session: sessionFilter } : {}),
  }), [groupBy, observedFrom, accountFilter, sessionFilter]);

  const analytics = useResource<UsageAnalytics>(`usage3:analytics:${JSON.stringify(filters)}`, () => getUsageAnalytics(filters), [snapshotTick, live.reconcileTick, filters]);
  const models = useResource<UsageAnalytics>(`usage3:models:${observedFrom ?? 'all'}`, () => getUsageAnalytics({ groupBy: 'model', ...(observedFrom ? { observedFrom } : {}) }), [snapshotTick, live.reconcileTick, observedFrom]);
  const quota = useResource<QuotaHistoryPage>(`usage3:quota:${accountFilter ?? ''}`, () => getQuotaHistory({ ...(accountFilter ? { account: accountFilter } : {}) }), [snapshotTick, live.reconcileTick]);

  const [buckets, setBuckets] = useState<BucketQueryResult[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    setBuckets(null);
    if (window_.buckets === 0) { setBuckets([]); return; }
    void loadBuckets(window_, Date.now()).then(result => { if (!cancelled) setBuckets(result); });
    return () => { cancelled = true; };
  }, [windowKey, snapshotTick, live.reconcileTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const analyticsState = resolveSurfaceState(analytics, { isEmpty: data => data.series.length === 0, stale: data => data.freshness === 'stale' });
  const quotaState = resolveSurfaceState(quota, { isEmpty: data => data.items.length === 0, stale: data => data.freshness === 'stale' });

  const categories = useMemo(() => {
    const seen = new Set<string>();
    for (const series of analytics.data?.series ?? []) for (const category of Object.keys(series.values)) seen.add(category);
    return [...seen].sort((a, b) => (CATEGORY_ORDER.indexOf(a) === -1 ? 99 : CATEGORY_ORDER.indexOf(a)) - (CATEGORY_ORDER.indexOf(b) === -1 ? 99 : CATEGORY_ORDER.indexOf(b)));
  }, [analytics.data]);
  const displayCategories = categories.filter(category => category !== 'total');

  const modelSlices: ModelSlice[] = useMemo(() => (models.data?.series ?? [])
    .map(series => ({ name: series.dimensions.model ?? 'unattributed', value: series.values.total?.value ?? 0 }))
    .filter(slice => slice.value > 0), [models.data]);
  const modelUnknown = useMemo(() => (models.data?.series ?? []).reduce((sum, series) => sum + (series.values.total?.unknownCount ?? 0), 0), [models.data]);
  const bucketUnknown = (buckets ?? []).reduce((sum, bucket) => sum + bucket.unknown, 0);
  const chartBuckets: TokenBucket[] = buckets ?? [];

  return (
    <div data-surface="usage" data-surface-state={analyticsState} data-data-source={analytics.simulated || quota.simulated ? 'fixture' : 'live'} className="font-sans">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg font-semibold tracking-tight">Usage</h1>
          <span className="text-sm text-muted-foreground">tokens only — never priced{accountFilter ? <> · filtered to <span className="privacy-blur font-mono">{accountFilter}</span></> : ''}{sessionFilter ? ` · session ${fmtId(sessionFilter, 8)}` : ''}</span>
        </div>
        <div className="flex items-center gap-1 rounded-full bg-muted p-1" role="group" aria-label="Time window" data-window={windowKey}>
          {WINDOWS.map(candidate => (
            <button key={candidate.value} type="button" data-action={`window-${candidate.value}`} aria-pressed={windowKey === candidate.value}
              onClick={() => setWindowKey(candidate.value)}
              className={cn('rounded-full px-3 py-1 text-sm font-medium transition-colors', windowKey === candidate.value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
              {candidate.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-[3fr_2fr]">
        <section data-surface="usage-chart" data-surface-state={window_.buckets === 0 ? 'empty' : buckets === null ? 'loading' : 'ready'} className="rounded-xl border bg-card p-4 shadow-xs">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Tokens by {window_.value === '24h' ? '3-hour bucket' : 'day'}</h2>
            {bucketUnknown > 0 ? <span data-metric="bucket-unknown" className="font-mono text-[10px] text-muted-foreground">+{bucketUnknown} unknown observations not charted</span> : null}
          </div>
          {window_.buckets === 0 ? (
            <p className="flex h-64 items-center justify-center text-sm text-muted-foreground">The unbounded window has no honest time buckets — pick 24 h or 7 d for the chart.</p>
          ) : buckets === null ? (
            <div className="h-64 animate-pulse rounded-md bg-muted" />
          ) : (
            <Suspense fallback={<div className="h-64 animate-pulse rounded-md bg-muted" />}><TokensAreaChart buckets={chartBuckets} /></Suspense>
          )}
        </section>
        <section data-surface="usage-distribution" data-surface-state={models.status === 'loading' ? 'loading' : modelSlices.length ? 'ready' : 'empty'} className="rounded-xl border bg-card p-4 shadow-xs">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Tokens by model</h2>
            {modelUnknown > 0 ? <span data-metric="model-unknown" className="font-mono text-[10px] text-muted-foreground">+{modelUnknown} unknown</span> : null}
          </div>
          {models.status === 'loading' ? <div className="h-64 animate-pulse rounded-md bg-muted" /> :
            modelSlices.length === 0 ? <p className="flex h-64 items-center justify-center text-sm text-muted-foreground">No attributable token totals in this window.</p> :
            <>
              <Suspense fallback={<div className="h-64 animate-pulse rounded-md bg-muted" />}><ModelDonutChart slices={modelSlices} /></Suspense>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {modelSlices.map((slice, index) => (
                  <li key={slice.name} className="flex items-center gap-1.5 font-mono">
                    <span aria-hidden="true" className="size-2 rounded-full" style={{ background: `var(--chart-${(index % 5) + 1})` }} />
                    {slice.name} <span className="text-muted-foreground">{fmtTokens(slice.value)}</span>
                  </li>
                ))}
              </ul>
            </>}
        </section>
      </div>

      <section data-surface="usage-analytics" data-surface-state={analyticsState} className="mb-4 rounded-xl border bg-card shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <h2 className="text-sm font-semibold">Detail</h2>
          <div className="flex items-center gap-1 rounded-md border p-0.5" role="group" aria-label="Group by" data-groupby={groupBy}>
            {(['model', 'account', 'session'] as const).map(key => (
              <button key={key} type="button" data-action={`groupby-${key}`} aria-pressed={groupBy === key} onClick={() => setGroupBy(key)}
                className={cn('rounded px-2 py-0.5 text-xs font-medium', groupBy === key ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                By {key}
              </button>
            ))}
          </div>
        </div>
        {analyticsState === 'loading' ? <div className="m-4 h-32 animate-pulse rounded-md bg-muted" /> :
          !analytics.data ? (
            <div className="px-4 pb-4 text-sm" role="alert">Couldn't load usage analytics · {analytics.failure?.message ?? 'unknown failure'}
              <Button variant="outline" size="sm" className="mt-2 block" onClick={() => analytics.reload()}>Retry</Button>
            </div>
          ) :
          analytics.data.series.length === 0 ? <p className="px-4 pb-4 text-sm text-muted-foreground">No token observations in this window.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Usage analytics by {groupBy}</caption>
                <thead>
                  <tr className="border-y text-left text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="px-4 py-2 font-medium">{groupBy}</th>
                    <th className="px-4 py-2 text-right font-medium">Observations</th>
                    {displayCategories.map(category => <th key={category} className="px-4 py-2 text-right font-medium">Tokens {category}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {analytics.data.series.map((series, index) => {
                    const dimension = series.dimensions[groupBy];
                    const observations = Object.values(series.values).reduce((sum, cell) => sum + cell.knownCount + cell.unknownCount, 0);
                    const href = groupBy === 'account' && dimension ? `/accounts?selected=${encodeURIComponent(dimension)}` : groupBy === 'session' && dimension ? `/activity/sessions/${encodeURIComponent(dimension)}` : null;
                    return (
                      <tr key={index} className="border-b last:border-b-0">
                        <td className="px-4 py-1.5 font-mono text-xs">
                          {href ? <a className="privacy-blur text-primary hover:underline" href={href} onClick={event => { event.preventDefault(); navigate(href); }}>{groupBy === 'session' ? fmtId(dimension, 13) : dimension}</a>
                            : <span className={groupBy === 'account' ? 'privacy-blur' : undefined}>{dimension ? (groupBy === 'session' ? fmtId(dimension, 13) : dimension) : 'unattributed'}</span>}
                        </td>
                        <td className="px-4 py-1.5 text-right font-mono text-xs tabular-nums">{fmtCount(observations)}</td>
                        {displayCategories.map(category => {
                          const cell = series.values[category];
                          return (
                            <td key={category} className="px-4 py-1.5 text-right font-mono text-xs tabular-nums">
                              {!cell ? '—' : cell.value === null ? <span className="text-muted-foreground">unknown{cell.unknownCount > 0 ? ` (+${cell.unknownCount})` : ''}</span> : <>{fmtTokens(cell.value)}{cell.unknownCount > 0 ? <span className="text-muted-foreground"> +{cell.unknownCount} unk</span> : null}</>}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        <p className="px-4 py-2 font-mono text-[10px] text-muted-foreground">getUsageAnalytics · groupBy={groupBy}{analytics.data?.quality ? ` · ${analytics.data.quality}` : ''}{analytics.data?.freshness === 'stale' ? ' · stale' : ''}</p>
      </section>

      <section data-surface="quota-history" data-surface-state={quotaState} className="rounded-xl border bg-card shadow-xs">
        <div className="px-4 py-2.5"><h2 className="text-sm font-semibold">Quota history</h2></div>
        {quotaState === 'loading' ? <div className="m-4 h-24 animate-pulse rounded-md bg-muted" /> :
          !quota.data ? (
            <div className="px-4 pb-4 text-sm" role="alert">Couldn't load quota history · {quota.failure?.message ?? 'unknown failure'}
              <Button variant="outline" size="sm" className="mt-2 block" onClick={() => quota.reload()}>Retry</Button>
            </div>
          ) :
          quota.data.items.length === 0 ? <p className="px-4 pb-4 text-sm text-muted-foreground">No quota observations recorded yet.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Quota history</caption>
                <thead>
                  <tr className="border-y text-left text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="px-4 py-2 font-medium">Account</th><th className="px-4 py-2 font-medium">Scope</th><th className="px-4 py-2 font-medium">Metric</th>
                    <th className="px-4 py-2 text-right font-medium">Value</th><th className="px-4 py-2 font-medium">Capacity</th><th className="px-4 py-2 font-medium">Observed</th><th className="px-4 py-2 font-medium">Resets</th>
                  </tr>
                </thead>
                <tbody>
                  {quota.data.items.map(item => (
                    <tr key={item.id} className="border-b last:border-b-0">
                      <td className="px-4 py-1.5 font-mono text-xs"><a className="privacy-blur text-primary hover:underline" href={`/accounts?selected=${encodeURIComponent(item.account)}`} onClick={event => { event.preventDefault(); navigate(`/accounts?selected=${encodeURIComponent(item.account)}`); }}>{item.account}</a></td>
                      <td className="px-4 py-1.5 font-mono text-xs">{item.scope}</td>
                      <td className="px-4 py-1.5 font-mono text-xs">{item.metric}</td>
                      <td className="px-4 py-1.5 text-right font-mono text-xs tabular-nums">{item.value === null ? <span className="text-muted-foreground">unknown</span> : `${fmtCount(item.value)}${item.unit && item.unit !== 'tokens' ? ` ${item.unit}` : ''}`}</td>
                      <td className="px-4 py-1.5 font-mono text-xs">{item.capacityClass}</td>
                      <td className="px-4 py-1.5 font-mono text-xs" title={fmtDateTime(item.observedAt)}>{fmtTime(item.observedAt)}</td>
                      <td className="px-4 py-1.5 font-mono text-xs">{item.resetAt ? fmtTime(item.resetAt) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>
    </div>
  );
}
