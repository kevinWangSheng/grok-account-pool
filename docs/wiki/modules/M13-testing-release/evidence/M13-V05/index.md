# M13-V05 Phase 3 assembled acceptance evidence

Date: 2026-07-17  
Status: `in-progress`; every automated prerequisite passed, final human M11 gate pending.

## Assembled automated verdict

- Canonical management contract/client/registry: 45 operations synchronized.
- M10 independent verifier: accepted, 35/35 M10 cases.
- Whole Node regression: 269/269.
- M13-T04 Phase 3 harness: 16/16 with 45 operation rows, negative controls, privacy channels, cleanup,
  accessibility/visual separation, and asset threshold controls.
- M11 fixture browser: 42/42, Chromium and WebKit.
- M11 real-stack product browser: 18/18 (9/9 per engine) complete owner/detail/mutation/OAuth/query/system/
  live/accessibility paths in Chromium and WebKit; no automated WCAG A/AA findings.
- Real assembled large-stack browser: 1/1 in Chromium against the actual M01-M11 runtime with exactly
  1,000 accounts, 10,000 requests, 1,000 sessions, and 10,000 retained events. Complete cursor traversal
  reconciled all request/session rows; the UI loaded two genuine bounded request pages, recovered a
  10,000-event replay overflow to `live` within two seconds, and remained bounded at 2,073 DOM nodes.
- Large-fixture API request-list p95: 5.0105 ms against the 250 ms ceiling. First-page payloads were
  43,858 bytes for accounts, 9,235 bytes for requests, and 11,461 bytes for sessions, each below 1 MiB.
- Static/evidence: syntax, typecheck, build, management contract, and evidence scan pass; no secret finding.

The independent audit initially rejected the packet because the UI consumed only summary/list operations.
That objection caused implementation of the missing OAuth, controls, detail/timeline, quota, audit,
readiness, restore-status, live replay, and focus-restoration paths before this evidence was written.

## Commands

```sh
npm run management:generate
npm run management:contract
npm run check
npm run web:typecheck
npm run web:build
npm test
npm run test:m10
npm run phase3:harness
npm run web:test
npm run web:test:product
npm run web:test:scale
npm run evidence:check
```

## Decision boundary

Automated acceptance is `pass`. Phase 3 itself is **not accepted yet** because M11-V01 requires explicit
human visual and screen-reader review. No release, deploy, push, or M12 operation was performed. If the human
gate accepts, M11-V01 and M13-V05 can move to `accepted`; otherwise the exact human finding returns the
affected M11 task to `in-progress` without narrowing the requirement.
