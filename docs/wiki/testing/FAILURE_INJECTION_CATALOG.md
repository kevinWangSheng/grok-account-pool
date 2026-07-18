# Failure-injection catalog

| Boundary/class | Fixture control | Required observation | Owning tasks |
|---|---|---|---|
| before request | reject before upstream dispatch | no upstream attempt or client output | M06-E01 |
| before headers | delay, abort, network rejection | typed no-output failure | M02-E02 / M06-E01 |
| before first content | headers followed by failure | output boundary remains no-content | M02-E02 / M06-E01 |
| partial text | one or more SSE chunks then disconnect | partial output recorded; no silent replay | M02-E02 / M06-E01 |
| tool event | tool-bearing event then failure | side-effect boundary recorded | M06-E01 |
| terminal event | terminal event then disconnect/duplicate | completion is idempotent | M02-E02 / M06-E01 |
| client cancellation | abort before and after output | upstream cancellation and typed result | M02-E02 |
| client disconnect | socket close | upstream aborted within accepted threshold | M02-E02 |
| malformed stream | invalid/truncated SSE | typed protocol failure, no fabricated event | M02-E02 |
| idle timeout | configurable inter-chunk delay | timeout classification and cleanup | M02-E02 |
| HTTP 4xx/429/5xx | selected status, headers, body shape | distinct normalized classes | M02-E02 / M07-E01 |
| refresh interruption | fail before/after rotated-token commit | recoverable authorization state | M03-E01 |
| persistence crash | terminate at transaction boundaries | accepted durable state after restart | M05-V01 |

The local mock fixture proves deterministic product reactions. Real-upstream tasks separately establish
which external condition maps to each class.

