import { Area, AreaChart, Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import type { ComparisonPairView, TrendPointView } from '../types';
import { fmtCount, fmtPercent, fmtTime } from '../format';
import { cn } from '../lib/utils';

/* M11-T05 R2 parity — KPI cards with sparklines, Δ badges and credit donuts.
 * Everything here is presentation-only: values arrive pre-computed from the
 * dashboard snapshot; the only arithmetic is percent-change display and chart
 * coordinates. Null trend points render as gaps, never fabricated zeros. */

export const DASH_CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

/* ---------------- sparkline ---------------- */

export function Sparkline({ points, color = 'var(--chart-1)' }: { points: TrendPointView[]; color?: string }) {
  // Display-only windowing: trim leading/trailing null-only buckets so the
  // observed segment spans the full card width (real pools start with sparse
  // collection and would otherwise cluster mid-card). Interior nulls still
  // render as gaps — never interpolated, never fabricated zeros.
  const firstKnown = points.findIndex(point => point.value !== null);
  let lastKnown = -1;
  for (let index = points.length - 1; index >= 0; index -= 1) {
    if (points[index].value !== null) { lastKnown = index; break; }
  }
  const knownCount = points.filter(point => point.value !== null).length;
  if (firstKnown === -1 || knownCount < 2) return <SparklinePlaceholder />;
  const observed = points.slice(firstKnown, lastKnown + 1);
  const data = observed.map((point, index) => ({ index, value: point.value }));
  const summary = `Trend observed ${fmtTime(observed[0].from)}–${fmtTime(observed[observed.length - 1].to)}, ${observed.length} of ${points.length} buckets: first ${fmtCount(observed[0].value)}, last ${fmtCount(observed[observed.length - 1].value)}.`;
  return (
    <>
      <div aria-hidden="true" className="mt-3 h-14">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
            {/* connectNulls=false: unknown buckets are gaps, not zeros */}
            <Area type="monotone" dataKey="value" stroke={color} fill={color} fillOpacity={0.2}
              isAnimationActive={false} connectNulls={false} dot={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <span className="sr-only">{summary}</span>
    </>
  );
}

/** Metrics without trend data (credits, burn) keep the card height without faking a series. */
export function SparklinePlaceholder() {
  return (
    <div aria-hidden="true" className="mt-3 flex h-14 items-center">
      <div className="h-px w-full bg-border" />
    </div>
  );
}

/* ---------------- Δ badge vs previous window ---------------- */

/** Display-only percent change; requires both values and previous > 0, else no badge. */
export function deltaPercent(pair: ComparisonPairView): number | null {
  if (pair.current === null || pair.previous === null || pair.previous <= 0) return null;
  return ((pair.current - pair.previous) / pair.previous) * 100;
}

export function DeltaBadge({ pair, canCompare, badUp }: { pair: ComparisonPairView; canCompare: boolean; badUp?: boolean }) {
  if (!canCompare) return null;
  const change = deltaPercent(pair);
  if (change === null) return null;
  const up = change > 0;
  const flat = change === 0;
  // Deliberate deviation from codex-lb (recorded in M11-T05 R2 addendum): for
  // "bad-up" metrics (error rate) an increase is red, a decrease is green.
  const tone = flat ? 'text-muted-foreground'
    : badUp ? (up ? 'text-red-700 dark:text-red-400' : 'text-emerald-800 dark:text-emerald-400')
      : (up ? 'text-emerald-800 dark:text-emerald-400' : 'text-muted-foreground');
  const arrow = flat ? '±' : up ? '▲' : '▼';
  return (
    <span data-delta={change.toFixed(1)} className={cn('font-mono text-xs tabular-nums', tone)}
      aria-label={`${Math.abs(change).toFixed(1)} percent ${flat ? 'unchanged' : up ? 'higher' : 'lower'} than the previous window`}>
      {arrow} {Math.abs(change).toFixed(1)}%
    </span>
  );
}

/* ---------------- KPI card ---------------- */

export function KpiCard({ metricKey, label, value, sub, quality, points, sparkColor, comparison, canCompare, badUp, detailTitle }: {
  metricKey: string;
  label: string;
  value: string;
  sub: string;
  quality: string;
  points?: TrendPointView[];
  sparkColor?: string;
  comparison?: ComparisonPairView;
  canCompare?: boolean;
  badUp?: boolean;
  detailTitle?: string;
}) {
  return (
    <div data-metric={metricKey} data-quality={quality} className="rounded-xl border bg-card p-5 shadow-xs">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium uppercase tracking-wider text-muted-foreground">{label}</span>
        <span className="font-mono text-xs text-muted-foreground">{quality}</span>
      </div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span title={detailTitle}
          className={cn('font-mono font-semibold tabular-nums', value.length > 12 ? 'text-lg leading-snug' : 'text-3xl')}>{value}</span>
        {comparison ? <DeltaBadge pair={comparison} canCompare={canCompare === true} badUp={badUp} /> : null}
      </div>
      <div className="mt-1 truncate text-sm text-muted-foreground" title={sub}>{sub}</div>
      {points ? <Sparkline points={points} color={sparkColor} /> : <SparklinePlaceholder />}
    </div>
  );
}

/* ---------------- credits donut ---------------- */

export interface DonutSlice {
  /** Stable account index in the snapshot's quota.accounts order — keeps colors stable. */
  accountIndex: number;
  name: string;
  value: number;
}

export function CreditsDonut({ slices, centerTop, centerBottom, label }: { slices: DonutSlice[]; centerTop: string; centerBottom: string; label: string }) {
  // role="img" instead of aria-hidden: Recharts keeps focusable nodes inside, and an
  // aria-hidden subtree must never contain focusable content (axe aria-hidden-focus).
  return (
    <div className="relative h-48" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart accessibilityLayer={false}>
          <Pie data={slices} dataKey="value" nameKey="name" innerRadius={60} outerRadius={80} paddingAngle={2} isAnimationActive={false}>
            {slices.map(slice => (
              <Cell key={`${slice.accountIndex}-${slice.name}`} fill={DASH_CHART_COLORS[slice.accountIndex % DASH_CHART_COLORS.length]} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-base font-semibold tabular-nums">{centerTop}</span>
        <span className="text-xs text-muted-foreground">{centerBottom}</span>
      </div>
    </div>
  );
}

/* ---------------- per-account usage bar (remaining-tone semantics) ---------------- */

export function UsageBar({ usedPercent, suffix }: { usedPercent: number; suffix?: string | null }) {
  // Tone follows REMAINING percent: ≥70 remaining emerald, ≥30 amber, else red.
  const remaining = 100 - usedPercent;
  const tone = remaining >= 70 ? 'bg-emerald-500' : remaining >= 30 ? 'bg-amber-500' : 'bg-red-500';
  const width = Math.min(100, Math.max(0, usedPercent));
  return (
    <span data-usage-percent={usedPercent} className="inline-flex items-center gap-2 text-xs">
      <span aria-hidden="true" className="flex h-2 w-16 overflow-hidden rounded-full bg-muted">
        <span className={cn('h-full rounded-full', tone)} style={{ width: `${width}%` }} />
      </span>
      <span className="font-mono tabular-nums text-muted-foreground">
        {fmtPercent(usedPercent, 0)} used{suffix ? ` · ${suffix}` : ''}
      </span>
    </span>
  );
}
