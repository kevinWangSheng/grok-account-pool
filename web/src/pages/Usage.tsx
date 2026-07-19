import { useMemo, useState } from 'react';
import { getQuotaHistory, getUsageAnalytics } from '../api';
import { useResource, resolveSurfaceState } from '../hooks';
import type { QuotaHistoryPage, UsageAnalytics } from '../types';
import { fmtCount, fmtDateTime, fmtId, fmtTime, fmtTokens } from '../format';
import { EmptyState, FailureBlock, MeterBar, Provenance, Seg, SkeletonRows, StaleBanner } from '../components';
import type { LiveSnapshot, Navigate } from '../App';

interface UsageProps {
  navigate: Navigate;
  live: LiveSnapshot;
  snapshotTick: number;
}

type GroupBy = 'model' | 'account' | 'session';
const WINDOWS: Array<{ value: string; label: string; ms: number | null }> = [
  { value: '24h', label: '24 h', ms: 24 * 3_600_000 },
  { value: '7d', label: '7 d', ms: 7 * 24 * 3_600_000 },
  { value: 'all', label: 'All retained', ms: null },
];
const CATEGORY_ORDER = ['input', 'output', 'reasoning', 'cached', 'total'];

export function UsagePage({ navigate, live, snapshotTick }: UsageProps) {
  const params = useMemo(() => new URLSearchParams(location.search), []);
  const [groupBy, setGroupBy] = useState<GroupBy>(() => (params.get('session') ? 'session' : params.get('account') ? 'account' : 'model'));
  const [windowKey, setWindowKey] = useState('24h');
  const accountFilter = params.get('account');
  const sessionFilter = params.get('session');
  const window = WINDOWS.find(candidate => candidate.value === windowKey) ?? WINDOWS[0];
  const observedFrom = useMemo(() => (window.ms ? new Date(Date.now() - window.ms).toISOString() : null), [window.ms, snapshotTick]);

  const filters = useMemo(() => ({
    groupBy,
    ...(observedFrom ? { observedFrom } : {}),
    ...(accountFilter ? { account: accountFilter } : {}),
    ...(sessionFilter ? { session: sessionFilter } : {}),
  }), [groupBy, observedFrom, accountFilter, sessionFilter]);

  const analytics = useResource<UsageAnalytics>(`usage:analytics:${JSON.stringify(filters)}`, () => getUsageAnalytics(filters), [snapshotTick, live.reconcileTick, filters]);
  const quota = useResource<QuotaHistoryPage>(`usage:quota:${accountFilter ?? ''}`, () => getQuotaHistory({ ...(accountFilter ? { account: accountFilter } : {}) }), [snapshotTick, live.reconcileTick]);

  const analyticsState = resolveSurfaceState(analytics, { isEmpty: data => data.series.length === 0, stale: data => data.freshness === 'stale' });
  const quotaState = resolveSurfaceState(quota, { isEmpty: data => data.items.length === 0, stale: data => data.freshness === 'stale' });
  const categories = useMemo(() => {
    const seen = new Set<string>();
    for (const series of analytics.data?.series ?? []) for (const category of Object.keys(series.values)) seen.add(category);
    return [...seen].sort((a, b) => (CATEGORY_ORDER.indexOf(a) === -1 ? 99 : CATEGORY_ORDER.indexOf(a)) - (CATEGORY_ORDER.indexOf(b) === -1 ? 99 : CATEGORY_ORDER.indexOf(b)));
  }, [analytics.data]);
  const displayCategories = categories.filter(category => category !== 'total');
  const maxTotal = useMemo(() => Math.max(1, ...(analytics.data?.series.map(series => series.values.total?.value ?? 0) ?? [1])), [analytics.data]);

  return (
    <div data-surface="usage" data-surface-state={analyticsState} data-data-source={analytics.simulated || quota.simulated ? 'fixture' : 'live'}>
      <div className="crumb">
        <h1>Usage</h1>
        <span className="sub">Token usage by {groupBy}; unknown observations stay unknown{accountFilter ? ` · filtered to ${accountFilter}` : ''}{sessionFilter ? ` · filtered to session ${fmtId(sessionFilter, 8)}` : ''}.</span>
        <span className="meta"><Provenance operation="getUsageAnalytics · getQuotaHistory" extra={`observations ${analytics.data?.observationCount ?? '—'}`} /></span>
      </div>

      <div className="filters">
        <Seg name="Group by" value={groupBy} onChange={value => setGroupBy(value as GroupBy)}
          options={[{ value: 'model', label: 'By model' }, { value: 'account', label: 'By account' }, { value: 'session', label: 'By session' }]} />
        <Seg name="Time window" value={windowKey} onChange={setWindowKey} options={WINDOWS.map(candidate => ({ value: candidate.value, label: candidate.label }))} />
        <span className="prov">unit: tokens · never priced</span>
      </div>

      <div className="panel" data-surface="usage-analytics" data-surface-state={analyticsState}>
        <div className="panel-head"><h2>Usage analytics</h2><Provenance operation="getUsageAnalytics" extra={`groupBy=${groupBy} · ${analytics.data?.quality ?? ''}${analytics.data?.freshness === 'stale' ? ' · stale' : ''}`} /></div>
        {analyticsState === 'stale' ? <StaleBanner age={analytics.receivedAt} onRefresh={analytics.reload} detail="Usage observations are stale — newer traffic is not included yet." /> : null}
        {analyticsState === 'loading' ? <SkeletonRows rows={4} /> :
          !analytics.data ? <FailureBlock failure={analytics.failure!} noun="usage analytics" onRetry={analytics.reload} provenance="getUsageAnalytics" /> :
          analytics.data.series.length === 0 ? <EmptyState noun="usage observations" body="No token observations in this window. Usage appears once accounts serve traffic." provenance="getUsageAnalytics · 200" /> :
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
            <table>
              <caption className="sr-only">Usage analytics by {groupBy}</caption>
              <thead><tr>
                <th>{groupBy === 'model' ? 'Model' : groupBy === 'account' ? 'Account' : 'Session'}</th>
                <th className="num">Observations</th>
                {displayCategories.map(category => <th key={category} className="num">Tokens {category}</th>)}
                <th style={{ width: 130 }}>Share</th>
              </tr></thead>
              <tbody>
                {analytics.data.series.map((series, index) => {
                  const dimension = series.dimensions[groupBy];
                  const observations = Object.values(series.values).reduce((sum, cell) => sum + cell.knownCount + cell.unknownCount, 0);
                  const total = series.values.total?.value ?? null;
                  const href = groupBy === 'account' && dimension ? `/accounts/${encodeURIComponent(dimension)}` : groupBy === 'session' && dimension ? `/sessions/${encodeURIComponent(dimension)}` : null;
                  return (
                    <tr key={index}>
                      <td className="mono">{href ? <a className="rowlink" href={href} onClick={event => { event.preventDefault(); navigate(href); }}>{groupBy === 'session' ? fmtId(dimension, 13) : dimension}</a> : (dimension ? groupBy === 'session' ? fmtId(dimension, 13) : dimension : 'unattributed')}</td>
                      <td className="num">{fmtCount(observations)}</td>
                      {displayCategories.map(category => {
                        const cell = series.values[category];
                        return (
                          <td className="num" key={category}>
                            {!cell ? '—' : cell.value === null ? <>{'—'} <span className="id">{cell.unknownCount > 0 ? `+${cell.unknownCount} unk` : 'unk'}</span></> : <>{fmtTokens(cell.value)}{cell.unknownCount > 0 ? <span className="id"> +{cell.unknownCount} unk</span> : null}</>}
                          </td>
                        );
                      })}
                      <td><MeterBar fraction={total === null ? null : total / maxTotal} label={total === null ? 'unknown' : fmtTokens(total)} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>}
      </div>

      <div className="panel" data-surface="quota-history" data-surface-state={quotaState}>
        <div className="panel-head"><h2>Quota history</h2><Provenance snapshot={quota.data?.snapshotId} operation="getQuotaHistory" /></div>
        {quotaState === 'stale' ? <StaleBanner age={quota.receivedAt} onRefresh={quota.reload} detail="Quota observations are stale." /> : null}
        {quotaState === 'loading' ? <SkeletonRows rows={4} /> :
          !quota.data ? <FailureBlock failure={quota.failure!} noun="quota history" onRetry={quota.reload} provenance="getQuotaHistory" /> :
          quota.data.items.length === 0 ? <EmptyState noun="quota observations" body="No quota observations recorded yet. They appear after accounts report capacity." provenance="getQuotaHistory · 200" /> :
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Scrollable table">
            <table>
              <caption className="sr-only">Quota history</caption>
              <thead><tr><th>Account</th><th>Scope</th><th>Metric</th><th className="num">Value</th><th>Capacity</th><th>Observed</th><th>Resets</th></tr></thead>
              <tbody>
                {quota.data.items.map(item => (
                  <tr key={item.id}>
                    <td className="mono"><a className="rowlink" href={`/accounts/${encodeURIComponent(item.account)}`} onClick={event => { event.preventDefault(); navigate(`/accounts/${encodeURIComponent(item.account)}`); }}>{item.account}</a></td>
                    <td className="mono">{item.scope}</td>
                    <td className="mono">{item.metric}</td>
                    <td className="num">{item.value === null ? <span className="id">unknown</span> : `${fmtCount(item.value)}${item.unit && item.unit !== 'tokens' ? ` ${item.unit}` : ''}`}</td>
                    <td className="mono">{item.capacityClass}</td>
                    <td className="mono" title={fmtDateTime(item.observedAt)}>{fmtTime(item.observedAt)}</td>
                    <td className="mono">{item.resetAt ? fmtTime(item.resetAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
      </div>
    </div>
  );
}
