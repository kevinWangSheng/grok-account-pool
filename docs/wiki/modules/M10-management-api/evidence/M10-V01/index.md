# M10-V01 independent management API verification

Date: 2026-07-17  
Status: `accepted`  
Environment: macOS, Node 24.18.0, isolated loopback HTTP services and disposable M09 stores.

## Result

The canonical v1 surface contains 45 operations and every operation is bound to an executable M10-T01–T04
handler. Independent real-HTTP cases passed for assembled reads, protected mutations, stable/redacted
queries and exports, durable SSE replay, live restore handoff after response flush, and a disposable OAuth
start/launch/callback/replay/refresh lifecycle. No direct storage mutation was introduced where an M01–M09
owner service exists.

## Reproduction

```sh
npm run management:generate
npm run management:contract
npm run test:m10
npm test
npm run evidence:check
```

Observed final results: management contract 45/45; M10 35/35; whole Node regression 269/269; evidence
coverage 132 requirements and 74 tasks with zero secret findings.

## Coverage and artifacts

- `test/m10-v01-management-api.test.mjs`: separately authored assembled verifier.
- `contracts/management-v1.openapi.json`, generated registry, and generated browser client: synchronized.
- M10-T02/T03/T04 evidence packets: owner-service matrices, query consistency, restore/live/settings reports.
- Privacy: protection/body/content/token canaries are rejected without echo; account resources are opaque;
  exports, diagnostics, SSE, audit, and evidence are content-free.
- Cleanup: Node test hooks close management/model servers, stores, leases, keys, backups, OAuth state, and
  restore supervisors. No listener remained on the declared test ports after completion.

## Conclusion

M10-R01–R13 are accepted for the local management v1 boundary. M11 consumes this API only through the
generated same-origin client. Human UI acceptance remains outside this packet.
