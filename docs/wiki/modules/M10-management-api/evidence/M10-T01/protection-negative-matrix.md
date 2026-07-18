# M10-T01 protection and negative matrix

| Challenge | Observed result |
|---|---|
| foreign `Origin` on safe or mutation request | `403 forbidden-origin` |
| missing mutation request token | `403 request-token-required` |
| expired signed token | `403 request-token-expired` |
| replayed signed token | `409 request-token-replayed` |
| missing/invalid `If-Match` | `428 precondition-required` |
| malformed idempotency identity | `400 idempotency-key-invalid` |
| unknown/duplicate query | `400 invalid-request`, field name only |
| invalid/extra body field | `400 invalid-request`, no value echo |
| body larger than configured bound | `413 request-too-large` |
| management rate window exhausted | `429 management-rate-limited` |
| management concurrency exhausted | `429 management-overloaded` |
| unsupported management version | `404 unsupported-api-version` |
| model route on management listener | `404 route-not-found` |
| management route on model listener | `404 route-not-found` |
| malformed response from injected handler | `500 response-schema-violation` |
| documented domain route before T02–T04 | `503 endpoint-not-executable` |
| management port occupied during startup | startup fails, model/store/lease rolled back |

All responses include a correlation identity, no-store/nosniff/frame/referrer/content policy, and omit CORS
allowance. Token/body canaries were absent from responses and audit evidence.
