# Domain result consumed by M10

`OperationalAnalyticsQuery.summary({ timeframe })` accepts `1d` (default), `7d`, or `30d` and returns the
following content-free immutable shape. M08 owns these formulas; M10 may serialize or compose the result but
must not recompute global metrics from a paginated request list.

```text
{
  contractVersion: "grok-pool-operational-analytics/v1",
  timeframe,
  snapshotAt,
  window: { from, to, bucketSeconds, bucketCount },
  requests: { total, success, failed, cancelled, attempts, errorRate, lastHour },
  topError: null | { class, count },
  latency: null | { count, missingCount, averageMs, p50Ms, p95Ms },
  tokens: { input, output, reasoning, cached, total },
  buckets: [{ from, to, requests, attempts, success, failed, cancelled, errorRate }, ...],
  sessions: {
    total, active, ttlSeconds,
    definition: { bindingStates, turnStates, activityWindowSeconds, rule }
  },
  comparison: { canCompare, earliestRetainedAt, previous: null | <same window aggregate> }
}
```

Invalid timeframe values fail with `operational-analytics-timeframe-invalid`. The assembled runtime creates
this query with the same store, session query and clock used by the management services, and injects it into
the Dashboard handler as `operationalQuery`.
