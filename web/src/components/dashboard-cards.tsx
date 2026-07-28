import { useEffect, useId, useState } from 'react';
import { Area, AreaChart, Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import type { ComparisonPairView, TrendPointView } from '../types';
import { fmtCount, fmtPercent, fmtTime } from '../format';
import { usePrefersReducedMotion } from '../lib/motion';
import { cn } from '../lib/utils';

/* M11-T05 R2 parity — KPI cards with sparklines, Δ badges and credit donuts.
 * Everything here is presentation-only: values arrive pre-computed from the
 * dashboard snapshot; the only arithmetic is percent-change display and chart
 * coordinates. Null trend points render as gaps, never fabricated zeros. */

export const DASH_CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

/** Remaining-capacity slice of the credits donut: always the muted track tone. */
const DONUT_TRACK = 'var(--v3-border, var(--muted))';

/* ---------------- sparkline ---------------- */

export function Sparkline({ points, color = 'var(--chart-1)' }: { points: TrendPointView[]; color?: string }) {
  const reducedMotion = usePrefersReducedMotion();
  // useId contains ':' which is legal in SVG ids but brittle in url(#…) refs.
  const gradientId = `spark-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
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
      {/* Flush to the card edges: the card provides the padding, the chart bleeds. */}
      <div aria-hidden="true" className="mt-auto h-16 pt-2">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.25} />
                <stop offset="100%" stopColor={color} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            {/* connectNulls=false: unknown buckets are gaps, not zeros */}
            <Area type="monotone" dataKey="value" stroke={color} strokeWidth={1.5} fill={`url(#${gradientId})`}
              isAnimationActive={!reducedMotion} animationDuration={700} animationEasing="ease-out" animationBegin={0}
              connectNulls={false} dot={false} />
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
    <div aria-hidden="true" className="mt-auto flex h-16 items-center px-5 pb-1">
      <div className="w-full border-t border-dashed border-border" />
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
  const reducedMotion = usePrefersReducedMotion();
  // Mount fade-in (opacity only — no layout shift). Skipped under reduced motion.
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setEntered(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  if (!canCompare) return null;
  const change = deltaPercent(pair);
  if (change === null) return null;
  const up = change > 0;
  const flat = change === 0;
  // Deliberate deviation from codex-lb (recorded in M11-T05 R2 addendum): for
  // "bad-up" metrics (error rate) an increase is red, a decrease is green.
  const tone = flat ? 'bg-muted text-muted-foreground'
    : badUp ? (up ? 'bg-red-500/10 text-red-700 dark:text-red-400' : 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-400')
      : (up ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-400' : 'bg-muted text-muted-foreground');
  const arrow = flat ? '±' : up ? '▲' : '▼';
  return (
    <span data-delta={change.toFixed(1)}
      className={cn('inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums transition-opacity duration-500 motion-reduce:transition-none', tone,
        entered || reducedMotion ? 'opacity-100' : 'opacity-0')}
      aria-label={`${Math.abs(change).toFixed(1)} percent ${flat ? 'unchanged' : up ? 'higher' : 'lower'} than the previous window`}>
      <span aria-hidden="true">{arrow}</span>{Math.abs(change).toFixed(1)}%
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
  // Long string values ("No exhaustion before reset") read as statements, not
  // numbers — tier the size down instead of letting a display-size value wrap to mush.
  const valueSize = value.length > 20 ? 'text-base leading-snug' : value.length > 12 ? 'text-xl leading-snug' : 'text-4xl leading-none';
  return (
    <div data-metric={metricKey} data-quality={quality}
      className="flex min-w-0 flex-col bg-card pt-4">
      <div className="flex items-baseline justify-between gap-2 px-5">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</span>
        <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{quality}</span>
      </div>
      <div className="mt-2 flex min-h-11 items-center gap-2 px-5">
        <span title={detailTitle}
          className={cn('font-mono font-semibold tabular-nums tracking-tight', valueSize)}>{value}</span>
        {comparison ? <DeltaBadge pair={comparison} canCompare={canCompare === true} badUp={badUp} /> : null}
      </div>
      <div className="mt-1 truncate px-5 text-xs text-muted-foreground" title={sub}>{sub}</div>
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
  /** The unfilled remainder of the window renders in the muted track tone. */
  track?: boolean;
}

export function CreditsDonut({ slices, centerTop, centerBottom, label }: { slices: DonutSlice[]; centerTop: string; centerBottom: string; label: string }) {
  const reducedMotion = usePrefersReducedMotion();
  // role="img" instead of aria-hidden: Recharts keeps focusable nodes inside, and an
  // aria-hidden subtree must never contain focusable content (axe aria-hidden-focus).
  return (
    <div className="relative h-52" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart accessibilityLayer={false}>
          <Pie data={slices} dataKey="value" nameKey="name" innerRadius={66} outerRadius={88}
            startAngle={90} endAngle={-270} paddingAngle={1} cornerRadius={5}
            isAnimationActive={!reducedMotion} animationDuration={800} animationEasing="ease-out" animationBegin={0}>
            {slices.map(slice => (
              <Cell key={`${slice.accountIndex}-${slice.name}`} fill={slice.track ? DONUT_TRACK : DASH_CHART_COLORS[slice.accountIndex % DASH_CHART_COLORS.length]} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-xl font-semibold tabular-nums tracking-tight">{centerTop}</span>
        <span className="mt-0.5 text-[11px] text-muted-foreground">{centerBottom}</span>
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
      <span aria-hidden="true" className="flex h-1.5 w-20 overflow-hidden rounded-full bg-muted">
        <span className={cn('h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none', tone)} style={{ width: `${width}%` }} />
      </span>
      <span className="font-mono tabular-nums text-muted-foreground">
        {fmtPercent(usedPercent, 0)} used{suffix ? ` · ${suffix}` : ''}
      </span>
    </span>
  );
}
