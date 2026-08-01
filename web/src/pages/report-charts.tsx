import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtCount, fmtTokens } from '../format';
import { usePrefersReducedMotion } from '../lib/motion';

/* M11-T07 — Usage Report charts (lazy recharts chunk). Every series is pre-shaped by the page
 * from the server's own buckets: this file renders and never derives a figure. Animation is
 * gated on usePrefersReducedMotion and is purely presentational — it never interpolates data. */

export interface ReportSeriesPoint {
  label: string;
  full: string;
  partial: boolean;
  requests: number;
  success: number;
  failed: number;
  input: number;
  output: number;
  cached: number;
  tokensUnknown: boolean;
}

export interface ReportSlice { name: string; value: number; share: number | null }

const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

function axisLabel(value: number) { return fmtCount(value); }

export function RequestsPerBucketChart({ points }: { points: ReportSeriesPoint[] }) {
  const reduced = usePrefersReducedMotion();
  return (
    <div data-chart="report-requests-per-bucket" className="h-[248px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--v3-border)" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" minTickGap={16} />
          <YAxis tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" width={48} tickFormatter={axisLabel} allowDecimals={false} />
          <Tooltip
            labelFormatter={(_label, payload) => payload?.[0]?.payload?.full ?? ''}
            formatter={(value, name) => [fmtCount(typeof value === 'number' ? value : null), name]}
          />
          <Bar dataKey="success" stackId="requests" name="success" fill="var(--chart-1)" radius={[0, 0, 0, 0]} isAnimationActive={!reduced} animationDuration={reduced ? 0 : 700} />
          <Bar dataKey="failed" stackId="requests" name="failed" fill="var(--chart-4)" radius={[3, 3, 0, 0]} isAnimationActive={!reduced} animationDuration={reduced ? 0 : 700} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TokensPerBucketChart({ points }: { points: ReportSeriesPoint[] }) {
  const reduced = usePrefersReducedMotion();
  return (
    <div data-chart="report-tokens-per-bucket" className="h-[248px]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <defs>
            <linearGradient id="report-input-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.45} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.04} />
            </linearGradient>
            <linearGradient id="report-output-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.45} />
              <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--v3-border)" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" minTickGap={16} />
          <YAxis tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" width={56} tickFormatter={(value: number) => fmtTokens(value)} />
          <Tooltip
            labelFormatter={(_label, payload) => payload?.[0]?.payload?.full ?? ''}
            formatter={(value, name) => [fmtTokens(typeof value === 'number' ? value : null), name]}
          />
          <Area type="monotone" dataKey="input" stackId="tokens" name="input" stroke="var(--chart-1)" fill="url(#report-input-fill)" isAnimationActive={!reduced} animationDuration={reduced ? 0 : 800} />
          <Area type="monotone" dataKey="output" stackId="tokens" name="output" stroke="var(--chart-2)" fill="url(#report-output-fill)" isAnimationActive={!reduced} animationDuration={reduced ? 0 : 800} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DistributionDonut({ slices, label }: { slices: ReportSlice[]; label: string }) {
  const reduced = usePrefersReducedMotion();
  return (
    <div data-chart={`report-distribution-${label}`} className="h-[188px]">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={slices} dataKey="value" nameKey="name" innerRadius={46} outerRadius={72} paddingAngle={2} isAnimationActive={!reduced} animationDuration={reduced ? 0 : 700}>
            {slices.map((slice, index) => <Cell key={slice.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />)}
          </Pie>
          <Tooltip formatter={(value, name) => [fmtCount(typeof value === 'number' ? value : null), name]} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
