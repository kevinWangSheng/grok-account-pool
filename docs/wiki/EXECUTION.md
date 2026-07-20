# Task model and execution

This document defines the complete path from accepted requirements to task execution, verification,
evidence review, and acceptance. Planning a task does not claim that its experiment or implementation has
run.

## Relationship between plans and tasks

- `SYSTEM_PLAN.md` owns the complete product and major modules.
- Each module `PLAN.md` owns that module's detailed requirements, boundaries, submodules, and completion
  criteria.
- Task files own bounded work and its verification contract.
- `PROGRESS.md` reports what is planned, implemented, verified, and accepted.

Tasks are created from accepted module requirements, not directly from current code structure.

## Task location and identity

```text
docs/wiki/modules/Mxx-name/
  PLAN.md
  tasks/
    Mxx-E01-evidence-name.md
    Mxx-T01-name.md
    Mxx-T02-name.md
    Mxx-V01-verification-name.md
  evidence/
    Mxx-E01/
    Mxx-T01/
```

- `E` identifies an executable experiment that resolves an upstream, protocol, product, or architecture
  unknown with recorded evidence.
- `T` identifies implementation or product-delivery work.
- `V` identifies an independent verification packet when verification is too large or distinct to remain
  inside one implementation task.
- Every `E` and `T` task contains verification cases or links to a separate `V` task.

Decision outcomes discovered by an `E` task are recorded in the owning module plan. A decision does not
need a separate task prefix: when a decision requires work, the evidence-producing `E` task owns it.

## Task status model

Tasks use one of these statuses:

- `draft`: content or dependencies are incomplete; the task cannot run.
- `ready`: the readiness conditions below are satisfied and execution may begin.
- `in-progress`: execution has started.
- `executed`: the experiment or implementation ran and its claimed evidence has been recorded, but the
  result has not yet passed verification.
- `verified`: the required evidence and verification cases passed.
- `accepted`: the verified result has been reviewed against its requirements and incorporated into the
  module plan and follow-on work.
- `blocked`: a named dependency or unresolved condition prevents meaningful progress.
- `superseded`: a later accepted requirement or task replaces this task; the replacement is linked.

The normal flow is:

```text
draft -> ready -> in-progress -> executed -> verified -> accepted
                       |             |          |
                       +----------> blocked <---+
```

Code presence, an experiment log, or a passing unit test alone does not skip `verified` or `accepted`.

Task status does not propagate implicitly across files. An accepted `V` task may satisfy a downstream
dependency through its recorded decision while the implementation task remains `executed`; if the verifier
is intended to advance the implementation task, its `Result update` must say so and the implementation task
status must be updated explicitly. A `ready` task may depend on an `executed` artifact only when its
`Depends on` line names that exact state and the task explains which later verifier contains the remaining
risk. Generic wording such as `T01/T02 accepted` is invalid when the task files are only `executed`.

## Readiness conditions

A task may be `ready` only when:

- its owning requirements exist and have stable IDs;
- its question or observable deliverable is unambiguous;
- dependencies and required decisions are satisfied or explicitly supplied by the task;
- the fixture, account count, tool, protocol version, and failure injection needed to run it are named;
- expected evidence is defined with credential and personal-data redaction rules;
- verification cases distinguish success, failure, and inconclusive outcomes;
- rollback or cleanup is defined when execution changes credentials, data, or runtime state.

## Evidence contract

- Evidence is stored under `docs/wiki/modules/<module>/evidence/<task-id>/` unless it contains secrets or
  raw personal data.
- Secret-bearing raw captures remain under ignored `.local/` storage. The task evidence directory stores
  only a redacted report, hashes where correlation is needed, commands, environment metadata, and the
  conclusion.
- Every evidence bundle contains an `index.md` naming the task, date, environment, commands/procedure,
  artifacts, redactions, observed result, and conclusion.
- Real-account evidence records account class and capability, not credentials. Account identifiers are
  pseudonymous outside account-management evidence.
- A task may cite automated output, redacted traces, screenshots, database inspection, or a human check,
  but the evidence must be reproducible enough to challenge the conclusion.

## Experiment result contract

Every `E` task defines outcomes before it runs:

- `supported`: evidence answers the question and supports the proposed requirement or contract;
- `unsupported`: evidence shows the proposed behavior cannot be relied upon;
- `conditional`: behavior works only under named versions, account classes, states, or timing boundaries;
- `inconclusive`: evidence is insufficient; the task stays unaccepted and names the next question.

On acceptance, the result is written back to the owning module plan under `Accepted decisions and
evidence`. Affected requirements and downstream tasks are created, changed, blocked, or superseded. Raw
observation never silently becomes a product guarantee.

## Verification and acceptance ownership

- Execution records what happened; verification checks the evidence against the predeclared cases.
- Verification may be part of the same task when it is deterministic and independently repeatable.
- A separate `V` task is required for cross-module behavior, real-account matrices, destructive recovery,
  long-running tests, UI end-to-end flows, or conclusions whose verification setup is materially distinct.
- `verified` means the stated checks passed. `accepted` additionally means requirement coverage, module
  contracts, progress state, and affected tasks were updated.
- Failed verification returns the task to `in-progress` or marks it `blocked`; it is not rewritten as a
  successful narrower claim without updating the requirement and recording the change.

## Requirement coverage

Each module plan maintains a requirement-to-task table. Every requirement must have:

- at least one owning `E` or `T` task;
- explicit verification cases in that task or a linked `V` task;
- a final accepted evidence link before the module can be complete.

Cross-module requirements have one owner and link the dependent contracts. Duplicate ownership is not
used to hide a missing integration task.

## Required task content

```md
# Mxx-Tyy — Task name

Status: draft
Module: Mxx
Requirements: <stable requirement IDs>
Depends on: <tasks, module contracts, or decisions>

## What to build
The observable capability or system change this task must deliver.

## Scope
- Included behavior and components.
- Explicitly excluded behavior.

## Expected behavior
- Normal behavior.
- State changes and outputs.
- Error and edge-case behavior.

## How to verify
- Verification levels required: unit, component, integration, real runtime, UI, or operational.
- Test setup, fixtures, accounts, and failure injection.
- Commands or runtime procedure.

## Verification cases
- Happy paths.
- Boundary and concurrency cases.
- Failure and recovery cases.
- Security, privacy, and data-integrity cases where relevant.

## Required evidence
- Test/build output.
- Runtime logs or redacted traces.
- UI screenshots or browser checks where relevant.
- Real-account evidence when the requirement depends on the live service.

## Cleanup and rollback
- State, credentials, fixtures, and processes to restore or remove after execution.

## Result update
- Module-plan decisions, requirements, coverage entries, and downstream tasks to update after acceptance.

## Completion condition
The exact observable condition required before the task can be marked complete.
```

## Decomposition rules

- A task delivers one coherent observable capability; it is not a miscellaneous checklist.
- A task must be small enough to verify independently but large enough to produce meaningful behavior.
- Data model, API, backend behavior, UI behavior, and verification may be separate tasks when they have
  independent contracts.
- Cross-module work names one owning module and links all dependent module contracts.
- Unknown protocol or upstream behavior becomes an evidence task with a concrete question and acceptance
  result; it is not hidden inside implementation work.
- A task is not complete because code exists. Its required verification evidence must also exist.
- Product scope is not reduced to make a task easier. Simulated or bounded fixtures are verification
  instruments; the requirements and production model continue to support the complete accepted scope.
- Account-count cases include zero, one, two, and larger simulated sets where applicable. Two real
  accounts are a cross-account fixture, not a product-size limit.

## Next decomposition step

Execute the evidence-bearing protocol, account, session, migration, quota, and verification work according
to [PHASE1.md](PHASE1.md) after explicit implementation authorization. Use accepted evidence to constrain
M01, M04, M08, and M09 interfaces before their implementation tasks become ready. Continue through
M10–M12 while maintaining cross-module dependencies and requirement coverage. Module IDs define ownership,
not a mandatory numeric execution order.
