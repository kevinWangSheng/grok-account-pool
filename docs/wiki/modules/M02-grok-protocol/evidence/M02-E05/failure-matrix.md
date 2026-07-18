# M02-E05 actual-proxy failure matrix

| Boundary | Actual-path observation | Result |
|---|---|---|
| successful SSE | status, safe headers, bytes, order preserved | pass |
| non-stream JSON | status 202, header, JSON body preserved | pass |
| HTTP 429 | status, retry header, body preserved | pass; semantic exhaustion remains D07-owned |
| malformed SSE | bytes preserved; no terminal fabricated | pass |
| tool event | event bytes and terminal order preserved | pass |
| duplicate terminal | both events preserved for later typed classification | pass |
| partial disconnect | partial bytes observed, body terminated, no completion fabricated | pass |
| forged conversation identity | rejected before token/upstream dispatch | pass |
| 8/32/64 MiB slow client | wire exact; memory threshold violated | fail |
| 100 client cancellations | all observed; p99 759.24 ms | fail |
| five-second descriptor cleanup | delta 0 | pass |

The overall proposed outcome is `unsupported`; individual passing cells are not a narrower transport acceptance.
