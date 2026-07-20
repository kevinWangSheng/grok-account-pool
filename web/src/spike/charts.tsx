import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

// Fixed fixture data: the spike only has to prove recharts renders under strict CSP.
const daily = [
  { day: '07-13', input: 182_000, output: 41_000 },
  { day: '07-14', input: 240_500, output: 52_300 },
  { day: '07-15', input: 199_800, output: 47_100 },
  { day: '07-16', input: 310_200, output: 66_900 },
  { day: '07-17', input: 275_400, output: 58_200 },
  { day: '07-18', input: 331_700, output: 71_500 },
  { day: '07-19', input: 288_900, output: 63_400 },
];

const byModel = [
  { name: 'grok-4', value: 46 },
  { name: 'grok-4-mini', value: 31 },
  { name: 'grok-3', value: 15 },
  { name: 'other', value: 8 },
];

const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)'];

export function SpikeAreaChart() {
  return (
    <div data-surface="spike-area" className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={daily} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--v3-border)" />
          <XAxis dataKey="day" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" />
          <YAxis tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" width={52} />
          <Tooltip />
          <Area type="monotone" dataKey="input" stackId="1" stroke="var(--chart-1)" fill="var(--chart-1)" fillOpacity={0.25} />
          <Area type="monotone" dataKey="output" stackId="1" stroke="var(--chart-2)" fill="var(--chart-2)" fillOpacity={0.25} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SpikeDonutChart() {
  return (
    <div data-surface="spike-donut" className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={byModel} dataKey="value" nameKey="name" innerRadius={60} outerRadius={90} paddingAngle={2}>
            {byModel.map((entry, i) => <Cell key={entry.name} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
          </Pie>
          <Tooltip />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
