# M07-E01 evidence

- Date: 2026-07-17
- Result: conditional for the available account class; unavailable values remain unknown

Real response structure exposed request/token limit and remaining header names plus a zero-data-retention
signal. Values were intentionally not retained, so scope, reset time, plan tier, and exhaustion meaning are
not claimed. No safe exhaustion or reset event occurred. The mock taxonomy proves that HTTP 429 alone is
ambiguous among transient rate limit and exhaustion. The accounting fixture deduplicates attempt IDs,
reconciles known input/output exactly once, and preserves missing usage as unknown rather than zero.

| Metric | Quality rule |
|---|---|
| observed limit/remaining headers | authoritative only for that response and account class |
| token categories in accepted upstream events | authoritative when present; unknown when missing |
| reset time and plan capability | unknown in current evidence |
| projected exhaustion | derived, never upstream-authoritative |
| 429 exhaustion | conditional on an accepted error discriminator; otherwise ambiguous |
