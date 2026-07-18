# M11-T01 route, state, and live-event matrix

All domain/state/live payload fixtures below are simulated unless the row explicitly says canonical-contract
transport.

## Route matrix

| Path | Identity/title | Owner after T01 | T01 proof |
|---|---|---|---|
| `/` | Overview | M11-T01 | production dashboard shell, refresh, global status |
| `/accounts` | Accounts | M11-T02 | URL/deep-link/focus shell; domain work remains pending |
| `/requests` | Requests | M11-T03 | URL/deep-link/focus shell; domain work remains pending |
| `/sessions` | Sessions | M11-T03 | direct load, refresh, back/forward, focus restoration |
| `/usage` | Usage | M11-T03 | client navigation, history, title, focus restoration |
| `/settings` | Settings | M11-T04 | URL/deep-link/focus shell; domain work remains pending |
| `/backups` | Backups | M11-T04 | URL/deep-link/focus shell; domain work remains pending |
| `/diagnostics` | Diagnostics | M11-T04 | accessibility/CSP/privacy/zoom focused route |
| `/recovery` | Recovery | M11-T03 | URL/deep-link/focus shell; domain work remains pending |
| unknown | Route not found | M11-T01 | terminal state and safe recovery to `/` |

## Shared state matrix

| State | Trigger | Visible contract | Recovery |
|---|---|---|---|
| loading | initial request | live status and labelled loading panel | completes into committed state |
| empty | zero accounts | zero-count snapshot, no false unavailable claim | Accounts destination |
| partial | account collection unavailable | dashboard retained; unavailable surface named | refresh |
| stale | degraded health/stale capacity | source and observation time retained | refresh/live reconcile |
| unknown | unknown source/value | unknown remains explicit, never becomes zero/exhausted | refresh |
| error | non-retryable typed failure | typed problem title/correlation-safe message | manual retry |
| conflict | 409/412/428 | optimistic value rolled back to committed snapshot | refresh then retry |
| disconnected | fetch/network-disconnected | committed snapshot preserved | reconnect/manual reconcile |
| retrying | retryable typed failure | one bounded automatic retry | manual retry after bound |
| forbidden | request protection rejection | no protection material displayed | refresh protection |
| terminal | incompatible/schema/resource terminal | no hidden fallback | explicit route/reload recovery |

## Live matrix

| Condition | Expected behavior | Focused evidence |
|---|---|---|
| ordered/resume | reconnect includes last cursor and accepts the next sequence | normal stream reconnect |
| duplicate | sequence at or below accepted sequence is ignored | `live-duplicate` reaches event 1 |
| gap | sequence or `stream.gap` mismatch is announced | GAP banner plus snapshot reconcile |
| overflow | backlog limit or `stream.overflow` is announced | OVERFLOW banner plus snapshot reconcile |
| disconnect | stream closes, committed snapshot remains, bounded reconnect starts | global live banner |
| snapshot reconcile | gap/overflow invokes validated HTTP snapshot reload | focused gap/overflow cases |
