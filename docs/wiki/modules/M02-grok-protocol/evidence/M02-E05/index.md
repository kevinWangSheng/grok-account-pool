# M02-E05 evidence

- Task: [M02-E05](../../tasks/M02-E05-actual-proxy-streaming.md)
- Date: 2026-07-17
- Result: `unsupported` for the current proxy transport; independently accepted by M02-V02

## Environment and external impact

- macOS Darwin 25.1.0 arm64, Node v24.18.0.
- The actual `pool.mjs` child process used a temporary mode-0600 synthetic account store, local OIDC/token
  service, local programmable upstream, temporary port, and invented credentials.
- No real account, upstream request, quota, authorization, retained store, or cooldown state was touched.

## Commands

- `npm run test:m02:followup`
- `npm run m02:e05:measure`

## Artifacts

- [resource, cancellation, and cleanup report](measurement-report.json)
- [actual-proxy boundary matrix](failure-matrix.md)
- Source: `src/evidence/actual-pool-fixture.mjs`, `scripts/m02-e05-measure.mjs`, and
  `test/m02-actual-pool.test.mjs`.

## Observed result

- Direct and proxy 8/32/64 MiB bodies matched status, byte count, SHA-256 digest, and ordering exactly.
- The 64 MiB proxy run increased proxy RSS by 47,677,440 bytes above the idle direct-control delta. This
  exceeds the 33,554,432-byte threshold; its 0.7105 byte/payload-byte slope exceeds 0.25.
- All 100 client cancellations were observed at the programmable upstream, but p99 close latency was
  759.24 ms, exceeding the predeclared 500 ms threshold.
- File descriptors returned from 16 to 16 after five seconds, satisfying the cleanup delta of at most two.
- Non-stream JSON, 429 status/header/body, malformed bytes, tool event bytes, duplicate terminal bytes, and
  partial disconnect termination passed the actual path without fabricated completion.
- A separate actual-path check exposed and fixed a disabled-observer interface crash; the no-log observer
  now implements the same capture/stream/finish surface as the enabled observer.

## Conclusion

The current proxy is reproducibly `unsupported` for the complete E05 contract because memory/backpressure
and cancellation thresholds fail. Wire fidelity and eventual cleanup passing do not narrow or override
those failures. M02-T02 must replace the unbounded write loop and propagate downstream cancellation before
the transport can become supported. M02-V02 independently reproduced and accepted the failures.
