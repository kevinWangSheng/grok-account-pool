# M07-E03 evidence — clean Grok billing source capture

- Date: 2026-07-21
- Run ID: `df359635-3cd0-4596-83c2-f79a01ab2880`
- Producer state: executed; source decisions require M07-V03
- Provider scope: one CLI OAuth subscription account class
- Private evidence: retained under ignored `.local/evidence/M07-E03/`; not tracked or deleted

## Execution result

One process claimed one O_EXCL lock and completed one lineage. Three required GET routes and the conditional
minimal `/responses` route each executed once. Credential preflight required zero refreshes; no route retry
occurred. The conditional response was permitted because none of the three GET responses supplied an
allowlisted rate-limit header.

The private raw captures, in-process sanitized observations, completion marker and offline reanalysis share
one run ID. Status, observation timestamp, body hash, body byte count and normalized field-path/type set
correlate for all four routes. All private directories are mode 0700 and JSON/lock files are mode 0600.

## Candidate source outcomes

- Billing current-period boundaries are present and ordered. Period metadata is provider/account-class
  scoped; it is not a universal schedule or capacity mapping.
- Billing history, monthly limit/used, on-demand cap/used and prepaid numeric shapes are present, but their
  units are not established. They remain conditional and must not be labelled USD or credits.
- `subscriptionTier` is a provider-scoped string label, not capacity.
- Five usage token categories are present on one non-streaming response.
- `usage.cost_in_usd_ticks` is present as a finite nonnegative number on that response. Presence does not
  establish conversion, billing semantics, streaming availability or cross-request stability.
- Request/token limit and remaining headers are present with integer shapes on the minimal response only.
  No reset header or plan-specific exhaustion discriminator was observed.

## Artifacts

- [`field-matrix.json`](field-matrix.json)
- [`request-budget.json`](request-budget.json)
- [`classification-matrix.json`](classification-matrix.json)
- [`redaction-report.json`](redaction-report.json)
- [`verification-report.json`](verification-report.json)
- [`commands.txt`](commands.txt)

No response value, body, token, credential, account identity, email or private credential path is included
in this tracked packet. M07-E02/V02 remains a separate unresolved provenance incident.
