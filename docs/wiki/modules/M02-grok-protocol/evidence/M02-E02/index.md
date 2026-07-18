# M02-E02 evidence

- Date: 2026-07-17
- Result: conditional; mock boundaries reproducible, real cancellation mapping not claimed
- Command: `node --test test/phase1-discovery.test.mjs`

The programmable upstream reproduced ordered success, 400, 401, 403, 429, 500, malformed events, partial
output disconnect, tool-event disconnect, duplicate terminal events, delayed cancellation, and cleanup.
Normalization distinguishes `no-output`, `partial-output`, and `side-effect`; 429 remains
`rate-limit-or-exhaustion` unless an independently accepted signal disambiguates it. Cancellation reached
the mock within the declared 280 ms observation window. No output or body content is retained.

| Boundary | Normalized outcome |
|---|---|
| before content | no-output plus typed HTTP/transport class |
| partial text | partial-output; never silent replay |
| tool event | side-effect; manual action |
| malformed/truncated | protocol failure; no fabricated terminal |
| duplicate terminal | detected duplicate completion |
| client abort | cancelled and upstream close observed |
