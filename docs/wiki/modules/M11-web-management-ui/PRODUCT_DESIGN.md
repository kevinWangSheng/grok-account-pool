# M11 product design — Poolhouse

Status: historical Phase 3 redesign baseline; information architecture superseded by
`../../CODEXLB_FULL_PRODUCT_PARITY.md`
Date: 2026-07-18

## Product definition

M11 is a local operations product for the person responsible for keeping a multi-account Grok pool safe,
available, and understandable. It is not an API explorer and it is not a generic metrics dashboard.

The operator must be able to answer four questions in order:

1. Is the pool safe to leave running?
2. What needs attention now, and how urgent is it?
3. What changed, why did it change, and which account/session/request was involved?
4. What will a proposed action affect, and how can the operator recover if it fails?

The interface continues to expose the complete M10 management capability. The redesign changes the
product hierarchy, interaction language, and visual system; it does not narrow Phase 3 scope or bypass the
accepted M10 security, privacy, state-quality, pagination, live-event, or audit contracts.

## Primary user and operating contexts

The primary user is a technically capable local operator, usually the owner of the machine and pool. They
use M11 in three contexts:

- **Routine check:** confirm readiness, available capacity, account attention, traffic, and freshness in
  under a minute.
- **Investigation:** follow a privacy-safe path from an anomalous request to its attempts, session,
  account selection, migration, and usage evidence.
- **Protected change:** add or reauthorize an account, change routing controls, update a setting, create a
  backup, or restore state with clear scope, preconditions, audit identity, and recovery expectations.

## Information architecture

Historical note: the Operate/Investigate/Maintain grouping below documents the implemented Phase 3 design.
It is not the execution target for the planned six-destination full-product parity extension. Current IA,
route compatibility and human-gate decisions are owned by
[CODEXLB_FULL_PRODUCT_PARITY.md](../../CODEXLB_FULL_PRODUCT_PARITY.md).

Navigation is grouped by operator intent rather than backend ownership:

- **Operate:** Overview, Accounts.
- **Investigate:** Requests, Sessions, Usage, Recovery.
- **Maintain:** Settings, Backups, Diagnostics.

Overview is the decision surface. Accounts is the capacity and authorization workspace. Requests and
Sessions are the causal investigation path. Usage explains consumption and source quality. Recovery owns
migration/manual-action work. Settings, Backups, and Diagnostics contain lower-frequency system work.

Every resource page uses the same reading order: page purpose and source state, decision metrics, filters
and primary action, actionable records, then bounded pagination. Technical detail remains available on
demand instead of dominating the initial view.

## Core interaction rules

- Status copy says what the state means for the operator; codes and operation IDs remain secondary evidence.
- Unknown, stale, estimated, partial, and disconnected states are first-class and never collapse into zero
  or healthy defaults.
- Primary actions are singular and contextual. Secondary inspection/export actions remain visually quieter.
- Mutations report pending, committed, rejected, and reconciled outcomes in a persistent page-level status.
- Destructive operations show exact scope, system impact, recovery behavior, and typed confirmation. Focus
  is contained and restored.
- OAuth is presented as a resumable task with pending, cancelled, failed, expired, and completed states;
  transient authorization material is never rendered.
- Dense data remains server-paginated and gets a usable narrow-layout card treatment without removing
  meaning or actions.

## Content design

The voice is calm, direct, and operational. Labels use familiar nouns and verbs (`Add account`, `Check
readiness`, `Create backup`) while internal module/task names and API operations are treated as provenance.
Warnings explain consequence and next action. Empty states distinguish “there is no data” from “the data
source is unavailable.”

## Visual system

The visual direction is **calm operations**: a warm paper-like work surface, deep ink typography, a dark
navigation spine, and restrained safety-orange signals. It intentionally replaces the former black/neon
terminal aesthetic.

- Display type: a high-contrast editorial serif for decisions and key values.
- Interface type: a humanist sans serif for controls and reading; monospaced type only for identifiers and
  provenance.
- Color: warm canvas and white cards; ink and slate text; cobalt for selected/action states; orange-red for
  attention/destructive states; green only for confirmed healthy/committed states.
- Shape: soft but not playful radii, thin warm borders, layered paper shadows, and a circular live pulse.
- Motion: one restrained entrance sequence plus functional hover/live indicators; reduced-motion removes
  non-essential animation.

## Acceptance consequences

The existing M11 functional, privacy, accessibility, browser, scale, and live-state contracts remain the
implementation floor. Visual acceptance should additionally judge whether the overview supports a
one-minute routine check, whether action priority is obvious without reading API terminology, and whether
desktop, narrow, zoomed, reduced-motion, and keyboard flows retain the same decision hierarchy.
