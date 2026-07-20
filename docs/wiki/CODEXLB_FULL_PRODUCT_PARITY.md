# codex-lb 全产品对标与 grok-account-pool 补充规划

Status: source audit complete; planning only; no implementation or product test executed (2026-07-19)

Related:

- [Dashboard research](CODEXLB_GROK_DASHBOARD_RESEARCH_REPORT.md)
- [Dashboard execution packet](DASHBOARD_EXECUTION_PACKET.md)
- [System plan](SYSTEM_PLAN.md)
- [Management surface matrix](testing/MANAGEMENT_SURFACE_MATRIX.md)

## 1. Scope correction

The Dashboard packet is one complete vertical slice, not complete codex-lb product parity. The remaining
work must cover all operator jobs and product surfaces while preserving Grok-specific capabilities that
codex-lb does not have.

Audited codex-lb source: `/Users/shenghuikevin/dev/AI/codex-lb`, upstream
[`Soju06/codex-lb`](https://github.com/Soju06/codex-lb), commit
`feeebb67e1291044885424f9c330e7b101bd35c9`.

codex-lb has six primary routes:

- Dashboard;
- Reports;
- Accounts;
- Automations;
- APIs;
- Settings.

It also has a persistent header/status bar, login/guest/TOTP boundary, language/privacy controls, runtime
version/update state, request archive and detailed account/API-key/settings subflows.

grok-account-pool currently has five primary navigation pills—Dashboard, Accounts, Activity, Usage and
System. Audit remains a directly addressable route linked from the status area rather than a sixth pill.
It has Grok-specific session affinity, migration/recovery, request timelines, diagnostics and local
operations, but several surfaces expose only a thin subset of their planned backend meaning.

## 2. Parity principle

We imitate codex-lb's product discipline, not its provider-specific nouns or every feature:

- copy information hierarchy, operator workflow clarity, detail density, filters, charts, state handling,
  responsive behavior and source-to-view completeness;
- translate ChatGPT/Codex credits, reset credits, user-agent cost and prompt automation into Grok facts only
  where the current product has an equivalent capability;
- retain Grok-only Activity/Sessions/Migrations/Recovery and local-operations surfaces even though codex-lb
  has no direct page equivalent;
- do not introduce remote/multi-tenant authentication, API keys, firewall, scheduled prompts, auth export,
  upstream proxy pools or model-source administration merely to match a navigation label;
- any such expansion requires a separate accepted product requirement, threat model and backend owner.

## 3. Page-by-page mapping

### 3.1 Global shell and status

codex-lb provides six navigation pills, responsive sheet navigation, privacy/language/auth actions, live sync,
routing strategy, runtime version/update and repository status.

Target Grok behavior:

- persistent product identity, desktop/narrow navigation, theme/privacy and add-account action;
- live management state, last sync, readiness, current scheduling policy, serving/attention counts, Grok CLI
  compatibility and current product version;
- actionable degraded/update/restart-required state;
- no login/TOTP/guest/firewall controls while the accepted product remains same-origin loopback local-only.
- no language switch in the current parity tranche: localization/i18n is conditional on a separate accepted
  locale/content requirement. The shell must not display a nonfunctional language action.

Current gap: shell exists, but operator status is fragmented, scheduling policy is not configurable/exposed as
a first-class product concept, and compatibility/update/restart state lacks one coherent operator summary.

### 3.2 Accounts and OAuth

codex-lb uses a list/detail layout with sort/status filters, import/OAuth, alias, plan/workspace/seat, auth
token states, multiple quota windows, 7-day trends, request/tokens/cost, routing policy, pause/probe/reset,
proxy binding, auth export and deletion/history choices.

Target Grok behavior:

- list/detail and arbitrary account counts;
- label plus pseudonym, administrative/authorization/scheduler/capacity states kept distinct;
- plan/capabilities/source/freshness, authorized/refreshed/expiry/error state;
- quota windows and trends only after accepted Grok discovery;
- current load/concurrency, priority, weight, bindings, recent failures and why-not-serving explanation;
- add/OAuth/expiry/cancel/retry/reauthorize/refresh, enable/disable/drain/remove;
- related requests/sessions/usage/audit deep links.

Do not copy codex auth-file export, ChatGPT reset credits, workspace/seat fields, upstream proxy binding or
manual usage reset unless a Grok source/requirement is separately accepted.

Current gap: M03/M04 hold much of the state, but the canonical Account schema is too thin, list/detail do not
expose the full source/freshness and related-resource contract, and cross-page investigation is incomplete.

### 3.3 Reports and Usage

codex-lb Reports provides date presets/custom range, account/model/user-agent filters, summary/comparison,
cost/token daily charts, model/user-agent distribution and daily details.

Target Grok Reports:

- presets and custom UTC-aware range;
- filters by account, model, session and client/route class where observed;
- request, success/error, latency, input/output/reasoning/cached/total token summaries and previous period;
- daily/hourly trends, model/account/client distribution and accessible detail table;
- source/quality/freshness and retained-data coverage;
- quota window/history shown as a separate capacity domain, never mixed into token usage.

Cost is excluded for CLI OAuth until an authoritative channel-specific source is accepted. `user-agent` is
replaced by the observed Grok client/version or route class; absent client identity remains unattributed.

Current gap: Usage issues multiple weak aggregate calls, has no full date-range report/comparison/distribution
contract, and cannot reconcile one report snapshot to details.

### 3.4 Activity, requests, sessions and migrations

This is a Grok-specific first-class operator surface. codex-lb contributes recent-request/archive patterns,
but does not replace our richer requirement.

Target behavior:

- Requests: search/range/state/route/model/account/session filters, stable pagination/export, state/latency/
  tokens/error summary, request detail, all attempts and causal timeline;
- Sessions: identity/mapping quality, binding/current turn, usage, lifecycle, fork/source lineage and related
  requests;
- Migrations: source/target, reason, replay/context eligibility, transition history, current outcome,
  recover/manual action and audit;
- Audit: searchable administrative/security timeline with correlation and redacted export;
- bidirectional deep links across account/request/session/migration/usage/audit.

Current gap: pages exist, but list DTOs remain intentionally thin, some columns show `—`, filters and
cross-resource summaries are incomplete, and Audit still uses the old surface rather than the V3 system.

### 3.5 Pool policy and automation position

codex-lb Automations schedules prompts against selected accounts/models and records job/run detail. That is
not part of grok-account-pool's accepted product definition and must not be copied as a fake equivalent.

The corresponding operator need in Grok is **Pool policy**:

- explain and configure the accepted priority/weight/capacity/load policy;
- view eligible/excluded accounts, effective weights, concurrency/load, cooldown/circuit and recovery probes;
- configure only accepted global policy knobs and per-account overrides;
- inspect recent scheduling decisions and distribution/fairness;
- understand sticky bindings, drain and migration consequences before changes.

Current gap: scheduling implementation is explainable and weighted, but global policy/settings and a
dedicated operator surface are absent. This is a real SYSTEM_PLAN/M04-R02 gap, unlike scheduled prompts.

### 3.6 Client access and API position

codex-lb APIs manages local API keys, scope/account/model limits, regeneration, expiry and per-key usage.

The accepted Grok product currently serves a local Grok CLI-compatible endpoint and exposes connection
guidance. Its equivalent surface is **Client access**:

- model endpoint/base URL, supported clients/versions and copyable setup;
- current protocol compatibility and unsupported-path explanation;
- active client/session/request counts and recent compatibility failures;
- safe connectivity test and diagnostic steps;
- no local API-key management while the service is loopback/single-operator and no access-control
  requirement exists.

If non-loopback or multi-client trust boundaries become a requirement, API keys/firewall move into a new
security project slice; they are not hidden inside UI parity work.

Current gap: CLI connection exists as a small System card, but not as a complete setup/compatibility/
troubleshooting workflow.

### 3.7 System, settings, backup, diagnostics and audit

codex-lb Settings includes routing strategies, sticky thresholds, session/cache, limit warmup, import,
authentication/guest/API-key privacy, firewall, quota planner, sticky-session controls, model sources and
upstream proxy routing.

Target Grok System:

- typed product settings grouped by Runtime, Pool policy, Sessions/recovery, Management and Secrets;
- defaults/source/current/effective value, validation, revision conflict and restart-required state;
- backups/restore with history, download, preflight, confirmation, progress/recovery and audit;
- compatibility/readiness/dependency/storage/credential/scheduler/protocol diagnostics and redacted export;
- searchable Audit as a V3 System subview or first-class link;
- integrate M12 start/stop/restart/status/doctor/upgrade only after its tasks execute.

Do not copy quota warmup/reset, guest access, firewall, model-source or upstream-proxy settings unless their
backend capability and threat/product requirements are accepted.

Current gap: only four generic settings exist; M04 policy, session/recovery, runtime and operational settings
are not represented as a reviewed typed catalog. Backups/diagnostics are stronger, but Audit is visually and
navigationally inconsistent, and M12 remains planned rather than implemented.

## 4. Target information architecture

The complete product uses six primary destinations, matching codex-lb's navigational density while using
Grok semantics:

1. **Dashboard** — immediate health, traffic, quota and attention.
2. **Reports** — historical usage, requests, errors, latency and distribution.
3. **Accounts** — account/OAuth lifecycle and account detail.
4. **Activity** — Requests, Sessions, Migrations and Audit investigation.
5. **Pool** — scheduling policy, capacity, bindings, decisions and recovery state.
6. **System** — Client access, Settings, Backups/restore, Diagnostics and local operations.

`Usage` becomes part of Reports rather than a separate top-level destination. `Audit` becomes an Activity
subview while remaining directly linkable. This retains all current deep links through redirects.

This IA is a planning recommendation and requires human acceptance before M11 navigation implementation.
Field/content contracts may proceed without waiting for the navigation move.

## 5. Capability decision matrix

| codex-lb capability | Grok decision | Owning product area |
|---|---|---|
| Dashboard KPI/quota/pace | adapt with accepted Grok sources | Dashboard packet |
| Reports/date/distribution/table | direct adapt without unsupported cost | Reports |
| Account list/detail/OAuth/trends | direct adapt with Grok lifecycle | Accounts |
| Import/auth export | excluded pending explicit secure requirement | Accounts/security |
| ChatGPT reset credits/warmup | not applicable without Grok evidence | M07 discovery |
| Scheduled prompt Automations | not in accepted product | separate future scope |
| Automation nav position | replace with Pool operator surface | Pool/M04 |
| API-key management/limits | conditional future trust-boundary scope | Client access/security |
| API nav position | replace with Client access inside System | M02/M10/M11 |
| Routing/sticky/session settings | direct adapt where M04/M05 accepts knobs | Pool/System |
| Guest/TOTP/firewall | excluded for local loopback product | security future scope |
| Language switch/i18n | conditional on accepted localization requirement; excluded from current tranche | Shell/M11 future scope |
| Model sources/upstream proxy pools | excluded pending provider requirement | protocol future scope |
| Quota planner | adapt only after M07 projection acceptance | Dashboard/Pool |
| Status/version/update | direct adapt | Shell/System/M12 |
| Grok requests/sessions/migrations/audit | retain and strengthen; Grok-only | Activity |
| Backup/restore/diagnostics/local ops | retain and strengthen; Grok-only | System/M12 |

## 6. Supplemental workstreams

The Dashboard tasks remain valid. Full-product completion additionally requires:

- Account/OAuth contract and product-completeness slice;
- Reports/usage analytics slice;
- Activity/investigation/audit slice;
- Pool policy/settings/decision slice;
- Client access/compatibility slice;
- System/local-operations integration slice;
- full-product harness, browser/visual matrix and acceptance slice.

These workstreams are decomposed in `FULL_PRODUCT_EXECUTION_PACKET.md`. They do not retroactively mark
already executed T01–T04 tasks incomplete; they are explicit extensions discovered by the codex-lb parity
audit and current product walkthrough.
