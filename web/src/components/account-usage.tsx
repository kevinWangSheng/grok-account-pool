import { Area, AreaChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import type { OperatorAccountDetail, OperatorQuotaWindow, QuotaHistoryPage } from '../types';
import type { Resource } from '../hooks';
import { fmtCount, fmtDateTime, fmtPercent, fmtTokens } from '../format';
import { usePrefersReducedMotion } from '../lib/motion';
import { DASH_CHART_COLORS, UsageBar } from './dashboard-cards';

/* M11-T06 R2 batch 3 — account-detail usage panes (Usage card, 7-day trend,
 * Token status). Everything is display-only: remaining% = 100 − usedPercent is
 * the only arithmetic (M07 owns quota formulas). Honest-gap rules apply
 * throughout: null → '—'/'Unknown'/gap, never 0; no carry-forward fill, no
 * default-100 before the first sample, no projection line (deliberate,
 * recorded deviations from codex-lb in the R2 batch 3 addendum). */

const SUBSCRIPTION_CREDIT_METRIC = /^subscription-credit\.([a-z0-9-]+)\.(used-percent|used|limit)$/;
/** codex-lb window kinds we deliberately do not chart (parity exclusions). */
const EXCLUDED_PERIOD_KINDS = new Set(['on-demand', 'history', 'prepaid']);

export function subscriptionCreditLeaf(metric: string): { periodKind: string; leaf: 'used-percent' | 'used' | 'limit' } | null {
  const match = SUBSCRIPTION_CREDIT_METRIC.exec(metric);
  if (!match || EXCLUDED_PERIOD_KINDS.has(match[1])) return null;
  return { periodKind: match[1], leaf: match[2] as 'used-percent' | 'used' | 'limit' };
}

const capitalize = (value: string): string => (value.length === 0 ? value : value[0].toUpperCase() + value.slice(1));

/** "in 42m" / "in 3h" / "in 8d" — future-relative counterpart of fmtAge. */
function relativeUntil(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const remaining = Date.parse(iso) - now;
  if (!Number.isFinite(remaining)) return null;
  if (remaining <= 0) return null;
  const minutes = Math.round(remaining / 60_000);
  if (minutes < 60) return `in ${Math.max(1, minutes)}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `in ${hours}h`;
  return `in ${Math.round(hours / 24)}d`;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-3 py-1 text-sm">
      <span className="w-32 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}

/* ---------------- Usage card ---------------- */

interface CreditWindow { periodKind: string; usedPercent: number | null; used: number | null; limit: number | null; resetAt: string | null }

function creditWindows(quota: OperatorQuotaWindow[]): CreditWindow[] {
  const byKind = new Map<string, CreditWindow>();
  for (const window of quota) {
    const parsed = subscriptionCreditLeaf(window.metric);
    if (!parsed) continue;
    let entry = byKind.get(parsed.periodKind);
    if (!entry) { entry = { periodKind: parsed.periodKind, usedPercent: null, used: null, limit: null, resetAt: null }; byKind.set(parsed.periodKind, entry); }
    if (parsed.leaf === 'used-percent') entry.usedPercent = window.value;
    else if (parsed.leaf === 'used') entry.used = window.value;
    else entry.limit = window.value;
    if (window.resetAt && !entry.resetAt) entry.resetAt = window.resetAt;
  }
  return [...byKind.values()];
}

export function AccountUsageCard({ account }: { account: OperatorAccountDetail }) {
  const windows = creditWindows(account.quota);
  const rows = windows.filter(window => window.usedPercent !== null);
  const total = account.tokens.totals.total ?? null;
  const cached = account.tokens.totals.cached ?? null;
  // The credits pair substitutes codex-lb's total_cost_usd line (no USD source
  // on this provider — same substitution the dashboard makes).
  const credit = windows.find(window => window.used !== null && window.limit !== null) ?? null;
  const segments = [
    total !== null ? `${fmtTokens(total)} tok` : null,
    cached !== null ? `${fmtTokens(cached)} cached` : null,
    `${fmtCount(account.requests.requests)} req`,
    credit ? `credits ${fmtCount(credit.used)}/${fmtCount(credit.limit)}` : null,
  ].filter((segment): segment is string => segment !== null);
  return (
    <div data-surface="account-usage">
      {rows.length === 0 ? (
        <p className="py-1 text-sm text-muted-foreground">No subscription-credit quota observed for this account yet — collection reports roughly every 15 minutes once the account serves traffic.</p>
      ) : rows.map(window => {
        const remaining = 100 - (window.usedPercent as number);
        const reset = relativeUntil(window.resetAt);
        return (
          <div key={window.periodKind} data-quota-period={window.periodKind} className="flex flex-wrap items-center gap-3 py-1 text-sm">
            <span className="w-32 shrink-0 text-muted-foreground">{capitalize(window.periodKind)} remaining</span>
            <span className="font-mono font-semibold tabular-nums">{fmtPercent(remaining, 0)}</span>
            <UsageBar usedPercent={window.usedPercent as number} />
            <span className="text-xs text-muted-foreground">{reset ? `Reset ${reset}` : window.resetAt ? 'Reset due' : 'No reset time reported'}</span>
          </div>
        );
      })}
      <p data-field="usage-summary" className="mt-1 font-mono text-xs tabular-nums text-muted-foreground">{segments.join(' · ')}</p>
    </div>
  );
}

/* ---------------- 7-day trend ---------------- */

const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: '2-digit' });

export function AccountTrendChart({ resource }: { resource: Resource<QuotaHistoryPage> }) {
  const reducedMotion = usePrefersReducedMotion();
  const items = resource.data?.items ?? [];
  const byKind = new Map<string, Map<number, number | null>>();
  for (const row of items) {
    const parsed = subscriptionCreditLeaf(row.metric);
    if (!parsed || parsed.leaf !== 'used-percent') continue;
    const stamp = Date.parse(row.observedAt);
    if (!Number.isFinite(stamp)) continue;
    let series = byKind.get(parsed.periodKind);
    if (!series) { series = new Map(); byKind.set(parsed.periodKind, series); }
    // Raw observation points only — no bucketing, resampling or averaging.
    series.set(stamp, row.value === null ? null : 100 - row.value);
  }
  const kinds = [...byKind.keys()];
  const stamps = [...new Set(kinds.flatMap(kind => [...(byKind.get(kind) as Map<number, number | null>).keys()]))].sort((a, b) => a - b);
  const data = stamps.map(stamp => {
    const point: Record<string, number | null> = { t: stamp };
    for (const kind of kinds) {
      const series = byKind.get(kind) as Map<number, number | null>;
      if (series.has(stamp)) point[kind] = series.get(stamp) as number | null;
    }
    return point;
  });
  const observationCount = kinds.reduce((sum, kind) => sum + (byKind.get(kind) as Map<number, number | null>).size, 0);

  const state = resource.status === 'loading' && !resource.data ? 'loading'
    : resource.status === 'error' && !resource.data ? (resource.failure?.state ?? 'error')
      : observationCount === 0 ? 'empty' : 'ready';

  return (
    <div data-surface="account-trend" data-surface-state={state}>
      {state === 'loading' ? (
        <div className="flex h-40 items-center justify-center rounded-lg border border-border">
          <p className="text-sm text-muted-foreground">Loading trend observations…</p>
        </div>
      ) : state === 'empty' ? (
        <p className="py-1 text-sm text-muted-foreground">No trend observations in the last 7 days.</p>
      ) : state !== 'ready' ? (
        <p className="py-1 text-sm text-muted-foreground">Couldn't load trend observations · {resource.failure?.message ?? 'unknown failure'}</p>
      ) : (
        <>
          {/* role="img" instead of aria-hidden: Recharts keeps focusable nodes inside. */}
          <div className="h-40" role="img"
            aria-label={`7-day subscription-credit remaining percent trend, ${observationCount} observations`}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer={false}>
                <defs>
                  {kinds.map((kind, index) => (
                    <linearGradient key={kind} id={`acct-trend-grad-${index}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={DASH_CHART_COLORS[index % DASH_CHART_COLORS.length]} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={DASH_CHART_COLORS[index % DASH_CHART_COLORS.length]} stopOpacity={0} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--v3-border)" strokeOpacity={0.6} vertical={false} />
                <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                  stroke="var(--muted-foreground)" axisLine={false} tickLine={false}
                  tickFormatter={(value: number) => monthDay.format(value)} />
                <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} width={40}
                  stroke="var(--muted-foreground)" axisLine={false} tickLine={false}
                  tickFormatter={(value: number) => `${value}%`} />
                {kinds.map((kind, index) => (
                  /* connectNulls=false: unobserved intervals are gaps, never interpolated fills */
                  <Area key={kind} dataKey={kind} name={kind} type="monotone"
                    stroke={DASH_CHART_COLORS[index % DASH_CHART_COLORS.length]} strokeWidth={2} strokeLinecap="round"
                    fill={`url(#acct-trend-grad-${index})`}
                    dot={false} activeDot={{ r: 3 }}
                    isAnimationActive={!reducedMotion} animationDuration={700} animationEasing="ease-out" animationBegin={0}
                    connectNulls={false} />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
          {kinds.length > 1 ? (
            <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground">
              {kinds.map((kind, index) => (
                <span key={kind} className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="size-2 rounded-full" style={{ background: DASH_CHART_COLORS[index % DASH_CHART_COLORS.length] }} />
                  {kind}
                </span>
              ))}
            </div>
          ) : null}
          <p data-field="trend-caption" className="mt-1 font-mono text-[10px] text-muted-foreground">
            {fmtCount(observationCount)} observations · {fmtDateTime(new Date(stamps[0]).toISOString())} – {fmtDateTime(new Date(stamps[stamps.length - 1]).toISOString())} · remaining % · raw points, gaps stay gaps
          </p>
          <span className="sr-only">
            Remaining subscription credits over the last 7 days: {kinds.map(kind => {
              const series = byKind.get(kind) as Map<number, number | null>;
              const known = [...series.entries()].filter(([, value]) => value !== null).sort((a, b) => a[0] - b[0]);
              if (known.length === 0) return `${kind}: no known observations`;
              const [firstStamp, firstValue] = known[0];
              const [lastStamp, lastValue] = known[known.length - 1];
              return `${kind}: ${fmtPercent(firstValue as number, 0)} remaining at ${fmtDateTime(new Date(firstStamp).toISOString())}, ${fmtPercent(lastValue as number, 0)} remaining at ${fmtDateTime(new Date(lastStamp).toISOString())}`;
            }).join('; ')}.
          </span>
        </>
      )}
    </div>
  );
}

/* ---------------- Token status ---------------- */

const TOKEN_BREAKDOWN_ORDER = ['input', 'output', 'reasoning', 'cached', 'total'] as const;

export function AccountTokenStatus({ account }: { account: OperatorAccountDetail }) {
  const authorization = account.authorization;
  const expiry = authorization.accessTokenExpiresAt;
  const relative = relativeUntil(expiry);
  const access = !expiry
    ? (authorization.credentialPresent ? 'Unknown — expiry not reported' : 'Missing')
    : relative ? `Valid (expires ${relative})` : `Expired (${fmtDateTime(expiry)})`;
  return (
    <div data-surface="account-token-status">
      <Row label="Access">{access}</Row>
      <Row label="Refresh">{authorization.credentialPresent ? 'Stored' : 'Missing'}</Row>
      {authorization.lastErrorClass ? <Row label="Last error"><span className="font-mono text-xs">{authorization.lastErrorClass}</span></Row> : null}
      <p className="mt-2 mb-1 text-sm text-muted-foreground">
        Token usage (all-time) · {account.tokens.observationCount === 0 ? 'no usage observed yet (known zero)' : `${fmtCount(account.tokens.observationCount)} observations`}
      </p>
      {TOKEN_BREAKDOWN_ORDER.map(key => (
        <Row key={key} label={capitalize(key)}>
          <span data-token-category={key} className="font-mono text-xs tabular-nums">
            {account.tokens.totals[key] === null || account.tokens.totals[key] === undefined ? 'Unknown' : fmtTokens(account.tokens.totals[key])}
          </span>
        </Row>
      ))}
    </div>
  );
}
