# REDESIGN_V2 — grok-account-pool web management UI

Status: proposal for owner review. Not committed as an approved decision.
Author: product-design pass, 2026-07-19. Mandate: "没有什么是不能动的" — IA, page
structure, fields, interactions, and the previously approved Direction C visual
language are all raw material, judged only by how well the single operator completes
their jobs.

All claims about the current UI are grounded in screenshots captured from the fixture
build (`npm run web:build` + fixture server) under
`docs/wiki/modules/M11-web-management-ui/redesign-v2-materials/`
(`{desktop|narrow}-{light|dark}-{surface}.png`). Field boundaries are from the
census in `redesign/available-data.md` — nothing below displays data that does not exist.

**One important caveat up front.** The current build already fixes several items on the
owner's friction list: the remove modal has **no** typed-phrase ceremony (it is a clean
impact table with a direct button — `desktop-dark-remove-modal.png`), plan/capabilities
are visible (`desktop-dark-accounts-detail.png`), exclusion reasons are plain language
(`desktop-dark-overview.png`). Those complaints describe an earlier build **or** the
real-data path, where fixtures paper over `unknown`. This proposal therefore separates
**what the screenshots prove is wrong now** from **what only bites on real data**, and
labels the latter as such.

---

## 1. Operator jobs

One operator, their own 2–10 Grok accounts, a local proxy. Jobs, by frequency:

### Job 1 — Routine check ("is it fine to leave running?"), many times/day, <60s
- **Needs:** one health verdict; how many accounts serving; is token/request volume normal.
- **Today:** Overview single screen — works, but the verdict is a small `READY` badge
  buried beside the page title (`desktop-dark-overview.png`), and the real answer ("2 need
  attention") is only inferable by scanning the table's EXCLUSION REASON column. The
  operator reads six metric cells and a seven-column table to answer a yes/no question.
- **Proposed:** a single plain-language verdict line is the top of the page and leads with
  the worst actionable state; the table below is the supporting detail, not the answer.

### Job 2 — Handle an alert ("which account, why, what do I click?"), several times/week, <5min
- **Needs:** which account, why it isn't serving, the one action that fixes it — adjacent.
- **Today:** the EXCLUSION REASON column does carry "Sign-in expired — reauthorize to
  restore serving → reauthorize" with an inline link (`desktop-dark-overview.png`). Good on
  desktop. **Broken on narrow:** the table scrolls horizontally and that column is entirely
  off-screen (`narrow-dark-overview.png`) — on a phone the operator cannot see why or what
  to click.
- **Proposed:** "why + fix" is a first-class, never-clipped element in every viewport.

### Job 3 — Investigate an anomaly (occasional)
- **Needs:** walk request → attempt (incl. side-effect determination) → timeline → session →
  account → migration → usage, all content-free.
- **Today:** spread across four separate top-level tabs (Requests, Sessions, Usage, Audit).
  The walk is cross-cutting but the IA splits it into siblings. Worse, the Requests attempts
  table **overflows its detail panel** — OUTPUT BOUNDARY and SIDE EFFECTS are clipped off
  the right edge (`desktop-dark-requests.png`), and side-effect state is exactly the field
  this job exists to answer.
- **Proposed:** one investigation surface ("Activity") with scopes and linked navigation;
  attempts rendered full-width so the boundary/side-effect columns always show.

### Job 4 — Protected change: add / remove / reweight / settings / backup / restore (low-frequency)
- **Needs:** see the impact before acting; clear pending/success/failure/restart-needed after.
- **Today:** mostly good. Remove modal is clean (`desktop-dark-remove-modal.png`); settings
  flags restart-required; restore is a 3-step stepper (`desktop-dark-system-backups.png`).
- **Proposed:** keep the structure; the only change is where these live (below).

### Job 5 — Point the grok CLI at the pool (one-time)
- **Needs:** the proxy URL and a one-line "set this env var" instruction.
- **Today:** **absent.** No surface tells the operator how to connect the CLI. Nothing in any
  screenshot addresses first-run setup; the app assumes the pool is already wired up.
- **Proposed:** a one-time setup affordance (empty-state on Pool + a line in System).

> Refinement to the brief's job list: **Job 5 is currently unserved by the UI** and Job 1's
> answer is under-surfaced. Those are the two highest-leverage gaps; everything else is
> layering and de-duplication.

---

## 2. Information architecture

**The current IA is enterprise-observability shape imposed on a personal tool.** Seven
co-equal tabs (Overview · Accounts · Requests · Sessions · Usage · Audit · System) imply
seven daily destinations. For this operator only **two** surfaces are visited routinely
(the pool's health, and the accounts); the rest are "when something's weird."

Two structural problems visible in the screenshots:

1. **Overview and Accounts are ~80% the same surface.** Both render the same account table
   with the same STATE/AUTH/HEALTH/CAPACITY badges (`desktop-dark-overview.png` vs
   `desktop-dark-accounts.png`). Overview's table has *more* columns than the Accounts list.
   The operator sees the same rows twice; Accounts merely adds a filter bar and a detail
   panel. That is duplication, not layering.
2. **Four investigation tabs for occasional use.** Requests, Sessions, Usage, Audit each
   claim top-level real estate for a job done occasionally, while the investigation flow is
   cross-cutting anyway.

### Proposed: 3 tabs

```
[G grok-pool]        Pool      Activity      System        [● live · t] [◐] [+ Add account]
```

- **Pool (`/`)** — merges today's Overview + Accounts into the single daily surface. Verdict
  line → compact metric strip → the accounts table (one row per account, resolved status +
  why + inline fix) → row click opens account detail (drawer on desktop, route on narrow).
  There is no separate "Accounts" tab because **the pool is the accounts.** Jobs 1, 2, and
  the entry to 4 live here.
- **Activity (`/activity`)** — one investigation surface with a scope switch: **Requests ·
  Sessions · Usage · Log**. Requests/Sessions/Migrations already interlink; Usage and the
  audit Log are the other two "when something's weird" reads. Job 3 lives here. (Migrations
  stay a sub-scope of Sessions, as today.)
- **System (`/system`)** — Settings · Backups & restore · Diagnostics, plus the new CLI-setup
  line. Unchanged grouping — it is already the right shape (`desktop-dark-system-settings.png`).

Routing (all deep-linkable, back-able, unchanged privacy posture):
`/`, `/accounts/:id` (detail; on desktop opens as drawer over `/`), `/activity/requests[/:id]`,
`/activity/sessions[/:id]`, `/activity/sessions/migrations[/:id]`, `/activity/usage`,
`/activity/log`, `/system/{settings|backups|diagnostics}`, `/oauth/callback`.

Old → new mapping: Overview+Accounts → **Pool**; Requests+Sessions+Usage+Audit → **Activity**
(scopes); System → **System**. Seven tabs → three.

Rationale for demoting **Audit** from a top-level tab: in a strictly single-operator tool the
operator is the only actor, so every audit row reads "operator did X"
(`desktop-dark-audit.png` — ACTOR column is uniformly `operator`). A log of your own actions
does not earn primary navigation; it earns a scope under Activity.

---

## 3. Per-surface target design

Only fields present in `available-data.md` appear. Every surface keeps a `data-surface` /
`data-surface-state` anchor so the migrated Playwright assertions can target it.

### 3.1 Pool (`/`)

**Purpose:** answer Job 1 in one glance and put Job 2's fix one click away.

**A. Verdict line (new; replaces the small `READY` badge as the primary read).**
One sentence, colored by the worst actionable state across loaded accounts:
- all serving → green: `Pool healthy — 4 of 6 serving, 2 off by choice.`
- action needed → red: `1 account needs you — spare-01 sign-in expired.` with the fix link inline.
- degraded/stale/disconnected → the shared state copy (§ states) takes over the line.
Derived client-side from the loaded accounts (same rule as the nav badge). `data-verdict`.

**B. Metric strip (compact; de-duplicated).** Today's six cells include three account-count
cells (ACCOUNTS / ELIGIBLE / ATTENTION) that restate what the per-row status already shows
(`desktop-dark-overview.png`). Collapse to four:
`Serving 4/6` · `Req/hr 412 (err 1.2%)` · `Tokens/24h 1.84M (in/out)` · `Sessions 3`.
Each keeps `data-metric` + `data-quality`; `unknown` renders the word "unknown", never `0`,
never a number-plus-unknown.

**C. Accounts table (the core).** One row per account. Columns:

| Column | Source | Notes |
|---|---|---|
| ACCOUNT | `label` + `id` | Label is the line; pseudonym is a muted mono sub-label / `title`, not a co-equal second line. |
| STATUS | resolved | **One** column replacing STATE+AUTH+HEALTH: `Serving` / `Cooling down` / `Action needed` / `Draining` / `Off`. Semantic color per `visual-foundation`. Raw enums live in the detail + `title` (provenance preserved). |
| CAPACITY | `capacity.capacityClass` | Kept — headroom is distinct from status (`available` / `quota-exhausted` / …). |
| LOAD | `scheduling.active` / `limit` | `x / limit`, `x / —` when limit null. **No utilization bar** — per-account load% does not exist. |
| WHAT TO DO | `scheduling.reasons[]` → copy | Plain "why + fix". First-class, **never clipped in any viewport.** Inline action link (reauthorize →, etc.). Empty when serving. |

Weight/priority move to the detail — they are not a daily-read column. Row `data-account-id`,
click → detail. Rationale for one STATUS column: four raw-enum badge columns
(`enabled / authorized / healthy / available`) is instrument thinking; the operator reads one
resolved word. The rollup is *already* computed for the nav badge and filter counts — the
table should show the same resolution instead of the raw enums.

States: loading = skeleton table; dashboard fails but accounts load → `partial` (verdict +
strip show the failure, table is trusted); 0 accounts → `empty` with **Job 5 setup** ("Add
your first account" + the CLI-connect line); disconnected → the "proxy is still serving,
accounts unaffected" copy (never confuse empty with disconnected).

**D. Account detail (drawer on desktop, route `/accounts/:id` on narrow).** Keep the current
structure — it is genuinely good (`desktop-dark-accounts-detail.png`): header (label + status
+ pseudonym + revision + updatedAt) → Authorization / Plan & capabilities / Scheduling KV →
action bar with a single primary action + Remove last. **One addition (real-data):** when
`profile.planClass` or a quota `quality` is `unknown`, render `unknown` **with a one-line
reason** ("x.ai token carries no plan claim") instead of a bare `unknown`. This is the owner's
"subscription invisible/unknown without explanation" complaint; the fixture hides it because
fixture plan = `pro · authoritative`, but real x.ai tokens may not carry the claim
(`account-identification-backlog`). Do not invent data — explain the absence.

**E. Event stream.** Demote from a co-equal column to a collapsible secondary panel. It is
ambient awareness, not a primary read; today it takes half the lower Overview
(`desktop-dark-overview.png`). Keep `data-event-type` / `data-event-cursor`, 50-row cap,
top-insert.

**F. Usage-24h + Health cards.** A compact by-model rollup and the health line stay on Pool
(Job 1 wants "is consumption normal"). The **drill-down** (analytics by account/session, quota
history) moves to Activity › Usage — layering, not duplication.

### 3.2 Activity (`/activity`)

Scope switch `Requests · Sessions · Usage · Log` (`data-subview`). Each scope keeps its
current table+detail from the corresponding screenshots, with two fixes:

- **Requests:** the attempts table must render **full-width** (attempts below the request
  header spanning the surface, not inside a narrow right panel), so ORDINAL / STATE / ACCOUNT
  / FAILURE / **OUTPUT BOUNDARY** / **SIDE EFFECTS** / times are all visible — today the last
  two are clipped (`desktop-dark-requests.png`). Timeline (causal chain) and the
  `timelineCompleteness = retention-gap` warn bar stay as specified.
- **Sessions / Migrations / Usage / Log:** carry over as-is (`desktop-dark-sessions.png`,
  `desktop-dark-usage.png`, `desktop-dark-audit.png`) — these surfaces are well-built; they
  are being *relocated*, not redesigned. Usage keeps honest known/unknown counts and the
  "never priced" note.

### 3.3 System (`/system`)

Settings / Backups & restore / Diagnostics unchanged (`desktop-dark-system-settings.png`,
`-backups.png`, `-diagnostics.png`) — restart-required banner, secret write-only + Replace,
3-step restore with token countdown, diagnostics KV + Download JSON all stay. **Add** a
"Connect the grok CLI" block: the pool's local proxy URL (already known to the server) + the
one env-var line the operator sets once (Job 5).

### 3.4 OAuth in-progress card (cross-page, unchanged placement)

Keep it shell-level and persistent. **Interaction fix:** lead the card with the action
("Continue sign-in") and the plain status, **not** the countdown. Today the headline is
`Authorization in progress · expires in mm:ss` and the countdown is derived from the backend
`expiresAt`; when `expiresAt` is null there is no timer and when it is already past the card
should flip to `expired` (`App.tsx:376-382`). The owner's "stuck in progress 00:00" is this
edge — make the primary line the action, and show the timer only as a secondary "expires in
mm:ss" when a valid future `expiresAt` exists; if it hits zero, say "Authorization expired —
start over," never a frozen 00:00.

---

## 4. Visual direction — keep Direction C, three adjustments

**Keep Direction C ("Instrument").** The screenshots show it is the right language for this
product: dense, honest about `unknown`/`stale`, tabular-nums, semantic-only color, no neon, no
calm-paper. The redesign's problems are **information architecture and field resolution**, not
aesthetics. Replacing the visual system would discard a good, accessible, AA-verified token
set (`visual-foundation.md`) to fix problems that are structural. Three adjustments:

1. **Demote provenance from permanent header furniture.** Every panel header today carries API
   op names and snapshot ids (`snapshot snap_fixture_0042 · listAccounts`,
   `getUsageAnalytics`, `compare-and-swap · revision-18`) — API-explorer residue in a personal
   tool, competing with the actual title on every surface. Keep them (engineering + audit
   value), but behind a hover / "details" affordance or a single muted footer line, not beside
   every heading. Adjusts the `content-and-states` provenance rule.
2. **One resolved STATUS color** on the Pool table, using the existing semantic palette
   (green = serving, amber = self-healing/cooldown, red = needs action, mute = off/unknown).
3. **Narrow reflow, not horizontal scroll.** Below 960px the accounts table becomes one card
   per account so WHAT TO DO stays visible (today it is scrolled off — `narrow-dark-overview.png`).
   Applies the same card-reflow to any table whose action column would otherwise clip.

---

## 5. Gap list vs. current implementation

Each item independent, classified P0 (blocks a job) / P1 (friction) / P2 (polish).

| # | Change | Class | Job | Evidence |
|---|---|---|---|---|
| G1 | Narrow accounts table clips WHAT-TO-DO — reflow to card-per-account | **P0** | 2 | `narrow-dark-overview.png` |
| G2 | Requests attempts table clips OUTPUT BOUNDARY + SIDE EFFECTS — render full-width | **P0** | 3 | `desktop-dark-requests.png` |
| G3 | No CLI-connect / first-run setup surface — add to Pool empty-state + System | **P0** | 5 | absent in all screenshots |
| G4 | `unknown` plan/quota shown bare — add one-line reason for the absence | **P0*** | 1,2 | real-data; fixture masks (`-accounts-detail.png`) |
| G5 | Merge Overview + Accounts into **Pool** (kill duplicate account table) | P1 | 1,2 | `-overview.png` vs `-accounts.png` |
| G6 | Collapse STATE+AUTH+HEALTH → one resolved STATUS column | P1 | 1,2 | `-overview.png` |
| G7 | Add plain-language verdict line as the top of Pool | P1 | 1 | `-overview.png` (only a small `READY` badge today) |
| G8 | 7 tabs → 3 (Pool / Activity / System); fold Requests/Sessions/Usage/Audit under Activity | P1 | 1,3 | nav in every screenshot |
| G9 | De-dup metric strip (drop redundant account-count cells; 6→4) | P1 | 1 | `-overview.png` |
| G10 | Demote event stream to collapsible secondary panel | P2 | 1 | `-overview.png` |
| G11 | Move API-op/snapshot provenance off every header into hover/footer | P2 | all | every screenshot header |
| G12 | Pseudonym as muted sub-label, not co-equal second line | P2 | 2 | `-overview.png`, `-accounts.png` |
| G13 | OAuth card: lead with action, timer secondary, never frozen 00:00 | P2 | 4 | `App.tsx:376-382` |

\* G4 is P0 on the real-data path (the owner's actual complaint) but cannot be reproduced in
the fixture; verify against a real x.ai token walkthrough (`PRODUCT_TEST_PLAN.md A4`).

---

## 6. Superseded decisions

Prior decisions this proposal replaces (all from the approved `redesign/` package):

- **7-tab navigation** (`wireframes.md`) → 3 tabs. Seven co-equal destinations overstate how
  often this operator visits anything but the pool.
- **Overview and Accounts as separate tabs** (`screen-specs.md` §1, §2) → merged into Pool.
  They render the same account table twice.
- **STATE / AUTH / HEALTH as three columns** (`screen-specs.md` §1, §2) → one resolved STATUS
  column. The operator reads one word, not three enums.
- **Audit as an independent top-level tab** (`wireframes.md` "Audit 从 Diagnostics 独立成标签")
  → folded under Activity › Log. Single operator = single actor; a self-action log isn't
  primary nav.
- **Provenance on every panel header** (`content-and-states.md` provenance rule) → on-demand.
  Permanent API-name furniture is API-explorer residue in a personal tool.
- **Requests attempts inside the narrow detail panel** (`screen-specs.md` §3) → full-width, so
  side-effect determination is never clipped.
- **Direction C is retained** — not superseded. Its visual foundation stands; only its IA and
  field resolution change.
