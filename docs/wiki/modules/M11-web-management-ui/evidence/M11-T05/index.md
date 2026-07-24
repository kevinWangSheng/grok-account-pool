# M11-T05 execution evidence (R2 batch 2)

- Task: `M11-T05` — Dashboard observability and quota UI (R2 parity addendum layout)
- Execution date: 2026-07-24
- Candidate: executed current local worktree; visual acceptance stays with `M13-V06` human review
- Browsers: Playwright-managed Chromium + WebKit (fixture, product and assembled-e2e configs)

## What shipped

- `web/src/pages/DashboardV3.tsx` + `web/src/components/dashboard-cards.tsx` — codex-lb parity
  layout per the R2 addendum: header with 1d/7d/30d timeframe control (default 7d, persisted),
  last-observed stamp and manual refresh; 5 KPI cards with sparklines (Requests, Tokens with
  `Cached: … (…%)` sub-line, Credits substituting codex-lb "Est. API Cost" with observed
  subscription-credit used/limit in provider-raw units, Burn projection gated on projection
  prerequisites, Error rate with `Top: <class>`); Δ badges vs the previous window only when
  `canCompare` — deliberate deviation recorded in the task doc: error-rate ▲ colors red (bad-up),
  not codex-lb's symbol-only coloring; credits donuts render one per OBSERVED period kind (title
  from `periodKind`, never a hardcoded 5h/weekly label) with per-account segments, blurred legend
  labels and `Total X · Y% used` footer, plus a pace/depletion card only when
  `projections.prerequisites.satisfied`; ACCOUNTS grid with `N registered · N active · N
  unavailable` header, plan badges (R2 fallback channel), per-observed-window usage bars
  (remaining-tone ≥70 emerald / ≥30 amber / else red) with reset countdown and observed credits,
  card/list toggle + client-side sort persisted; batch-1 Request Logs table unchanged; StatusBar
  extended with last-observation time and product version. Warm-up and reset-credits are excluded
  (parity exclusions).
- `web/src/api.ts` / `web/src/types.ts` — typed snapshot normalizer for
  `grok-pool-dashboard-snapshot/v1`; `getDashboard({ timeframe })`; `AccountView.plan/planQuality`.
- Refresh semantics: 5s accounts+requests poll retained (cooldown self-heal), snapshot refetch
  every 30s + on timeframe change + manual refresh; `useResource` keeps the previous snapshot
  visible until the new one commits atomically.
- Display-only fix: M08 `errorRate` is a 0-1 ratio; the KPI converts ×100 before `fmtPercent`.
- `scripts/phase3-fixture-server.mjs` — fixture dashboard serves the full snapshot contract
  (schema-validated for every state × timeframe, deterministic, typed 400 on invalid timeframe).

## Verification (2026-07-24, all commands green)

```text
npm run web:typecheck
npm run web:build                    # vite build clean
npm run web:csp-check                # no inline styles; inline scripts whitelisted
npx playwright test                  # fixture: 104 passed; only the 6 pre-existing
                                     # m12-operations failures remain (documented pre-R2 baseline)
npm run web:test:product             # 19/20 + known webkit settings-toast flake (passes solo)
npm run web:test:e2e                 # 24/24 (J1–J11, Chromium+WebKit, real assembled backend)
npm test                             # 404/404
npm run evidence:check
```

- `test/browser/v3-dashboard.spec.ts` (17 passing checks × both engines): 5 KPI cards with values,
  quality attributes and codex-lb substitutions; timeframe control drives `?timeframe=` and
  persists; manual refresh re-queries; donut renders only observed period kinds with unobserved
  accounts listed by reason; pace card gating; plan badges + usage bars + list-view Plan/Usage
  columns; request logs unchanged; narrow 390px no horizontal overflow; axe serious/critical = 0 in
  light and dark (donut uses `role="img"` + label because Recharts keeps focusable nodes;
  sparklines are `aria-hidden` with `sr-only` trend summaries and `accessibilityLayer` disabled).
- `test/journeys/j11-dashboard-snapshot.spec.ts` (new, real backend): 7d default, 1d/30d switches
  assert response `timeframe.key` + `trends.length === bucketCount`, atomic refresh with fresh
  `snapshotId`, keyboard operation of the timeframe control, honest quota-unavailable rendering
  (`--` + `no-quota-observations`), dashboard→account deep link and back. `j7` assertion updated to
  the new accounts-header semantics (`N unavailable`).

## Candidate screenshots (pending M13-V06 human acceptance)

`candidates/` — dashboard light/dark × 1280/390 (fixture baseline run) and light/dark desktop
evidence shots, plus assembled product shots. Previous ACCEPTED baselines under
`docs/wiki/testing/evidence/v3/baselines/` were restored untouched; all unrelated screenshot churn
from the full Playwright run was reverted.

## Cleanup

Test profiles, traces and screenshots outside evidence removed with the Playwright output dirs; no
accepted baseline modified; no credential/PII in DOM, network logs or screenshots (privacy-blur
covers account labels in every new component).
