# M10-T01 typed transport error catalog

| Class | Codes |
|---|---|
| namespace/routing | `route-not-found`, `method-not-allowed`, `unsupported-api-version` |
| validation/protocol | `invalid-request`, `invalid-content-type`, `request-too-large`, `response-schema-violation` |
| request protection | `loopback-required`, `forbidden-origin`, `request-token-required`, `request-token-invalid`, `request-token-expired`, `request-token-replayed` |
| mutation concurrency | `precondition-required`, `idempotency-key-invalid` |
| pagination | `invalid-cursor`, `cursor-expired`, `cursor-context-mismatch` |
| resource limits/lifecycle | `management-rate-limited`, `management-overloaded`, `admission-closed`, `request-timeout` |
| dependency boundary | `endpoint-not-executable`, `internal-error` |

Every HTTP failure uses `application/problem+json` with `type`, `title`, status, stable code, correlation
identity and retryability. Optional field errors contain schema paths/codes only. Optional details are
allowlisted to numeric limits, implementation-task IDs, and allowed HTTP methods.
