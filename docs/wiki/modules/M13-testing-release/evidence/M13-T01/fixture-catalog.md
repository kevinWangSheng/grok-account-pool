# M13-T01 fixture catalog

| Fixture | Control | Observable boundary |
|---|---|---|
| `success` | ordered SSE chunks and terminal event | complete stream |
| `selectedStatus` | status, headers, JSON body | HTTP 429 before content |
| `delayed` | per-chunk delay plus client abort | cancellation before content |
| `malformed` | non-SSE line and invalid event data | protocol parse failure |
| `partialDisconnect` | flush one chunk, then destroy response | failure after partial output |
| coverage defects | unknown requirement, absent verifier, unknown verifier ID | three distinct report failures |
| secret classes | synthetic values for five prohibited classes | rejection without value echo |
| account arrays | generated counts 0, 1, 2, 10, 100 | no fixed account slots |
