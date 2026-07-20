import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtTokens } from '../format';

// Lazy-loaded (recharts chunk). Data is pre-bucketed by the Usage page — this
// file only renders. CSP-safe per the §8-1 spike (0 violations, both themes).

export interface TokenBucket { label: string; input: number | null; output: number | null; unknown: number }
export interface ModelSlice { name: string; value: number }

const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

export function TokensAreaChart({ buckets }: { buckets: TokenBucket[] }) {
  const data = buckets.map(bucket => ({ ...bucket, input: bucket.input ?? 0, output: bucket.output ?? 0 }));
  return (
    <div data-chart="tokens-by-bucket" className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--v3-border)" />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" />
          <YAxis tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" width={56} tickFormatter={(value: number) => fmtTokens(value) ?? String(value)} />
          <Tooltip formatter={value => fmtTokens(typeof value === "number" ? value : null) ?? String(value ?? "")} />
          <Area type="monotone" dataKey="input" stackId="tokens" name="input" stroke="var(--chart-1)" fill="var(--chart-1)" fillOpacity={0.25} />
          <Area type="monotone" dataKey="output" stackId="tokens" name="output" stroke="var(--chart-2)" fill="var(--chart-2)" fillOpacity={0.25} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ModelDonutChart({ slices }: { slices: ModelSlice[] }) {
  return (
    <div data-chart="model-distribution" className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={slices} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2}>
            {slices.map((slice, index) => <Cell key={slice.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />)}
          </Pie>
          <Tooltip formatter={value => fmtTokens(typeof value === "number" ? value : null) ?? String(value ?? "")} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
