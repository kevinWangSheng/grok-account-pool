# M11-T06 evidence index — Accounts and OAuth product completion

Task: [M11-T06](../../tasks/M11-T06-accounts-oauth-product-completion.md). Producer evidence,
2026-07-21 implementation with the 2026-07-24 evidence/assertion completion. Verified by M13-V07.

## Implementation surface

- `web/src/pages/AccountsV3.tsx` — operator list/detail on the M10-T06 operator contract:
  search/status-filter/sort with `?selected=` deep link; row density (label/pseudonym, resolved
  state, capacity, load, plan quality, next action); detail groups Identity / Authorization /
  Plan & capabilities (quota windows) / Scheduling & bindings / Recent failures / Related
  resources; controls label/priority/weight/enable/disable/drain/remove/refresh/reauthorize
  with committed state, If-Match conflict panel, second-confirm remove (focus-trapped
  `alertdialog` with Escape + focus return), why-not-serving reasons.
- `web/src/App.tsx` — OAuth workflow card: launch/manual code, pending countdown, expiry,
  denial, cancel, duplicate-identity dedup explanation, reauthorization; no secret material.
- Data access is exclusively the generated M10 client (`web/src/generated/management-client.ts`,
  49 operations; regenerated from the contract source via `npm run management:generate` — no
  hand edits). No codex-only auth export/import/reset-credit/proxy controls exist.

## Automated coverage

Fixture/component tier (`test/browser/v3-accounts.spec.ts`, Chromium + WebKit, 31 passing):
list badges/filter/sort/search/pagination, deep links, operator detail fields, edits,
transitions, reauthorize, OAuth denial, duplicate identity, If-Match conflict, remove
second-confirm, privacy-blur toggle (computed blur filter asserted), dialog focus trap /
Escape / focus return (Tab-wrap asserted on Chromium; WebKit's macOS keyboard-access default
keeps Tab off buttons), axe serious/critical = 0 in both themes.

Production-server tier (`test/journeys/` j1–j10 via `playwright.e2e.config.ts` — real
`scripts/production-server.mjs`, isolated IdP stub, upstream stub, SQLite server truth,
Chromium + WebKit): empty→add (j1), wrong-code start-over (j2), expiry countdown (j3),
remove/re-add (j4), control sequence + audit (j5), cooldown recovery (j6), invalid_grant →
reauthorize (j7), weighted two-account traffic (j9).

Known fixture-only cases for M13-V07 attention: duplicate identity, If-Match conflict,
related-resource deep links; no dedicated disconnected→recovery accounts case (App-level
permission/terminal gate exists with Refresh recovery).

## Visual candidates (20, regenerated 2026-07-24 against the current UI)

`accounts-list`, `accounts-detail`, `accounts-error` (unknown selected account → typed detail
failure), `oauth-pending`, `oauth-cancelled` — each in light/dark × desktop (1280×900) /
narrow (390×844). Candidates only: they do not overwrite accepted baselines before human
review (M11-V01 / M13-V07 gates).

## Commands (2026-07-24)

```text
npm run check
npm run web:typecheck
npm run web:build
npx playwright test test/browser/v3-accounts.spec.ts   # 31 passed, 1 skipped (evidence shot runs once)
npm run web:test                                       # 98 passed, 4 skipped
npm run web:test:product                               # 20 passed
npm run web:test:e2e                                   # 22 passed (Chromium + WebKit journeys)
npm run web:csp-check                                  # clean
npm run evidence:check                                 # zero secret findings
```

Note: the first 2026-07-24 e2e run was 20 failed/2 passed — every journey stalled at OAuth
completion because the new quota wiring wrapped the OAuth service in a `Proxy`, failing the
class private-field brand check (500 on every callback). Fixed by rebinding proxied methods
to the real instance (`src/runtime/application.mjs`); J6's detail selector was also updated
to the renamed "Scheduling & bindings" heading. 22/22 after both fixes.

## Open items

- M13-V07 automated + human acceptance (task completion condition).
- Human visual review of the 20 candidates; screen-reader pass (M11-V01 umbrella gate).
- Optional hardening if M13-V07 requires production-journey proof for the fixture-only cases.
