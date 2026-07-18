# Real-account experiment policy

This policy defines planning requirements for tasks whose external facts cannot be proven by mock fixtures.

## Fixture classes

- One non-disposable authorized account may be used for non-destructive request/protocol observation.
- Destructive authorization cases such as revocation require a dedicated disposable account or a mock
  token endpoint; they are not run against the only retained account.
- Cross-account ownership and migration cases require two separately authorized user-owned accounts.
- Plan-specific quota conclusions identify the observed account class and remain conditional when other
  plan classes are unavailable.

## Data and evidence

- Credentials, authorization codes, raw prompts, and raw responses remain outside checked evidence.
- Evidence uses pseudonymous account labels such as `account-A` and records account class/capability only.
- Raw captures remain under ignored `.local/` storage for the shortest period needed to produce redacted
  structural evidence.
- Every run records Grok CLI version, OS, Node version, observation date, account fixture class, and exact
  commands or manual operations.

## Execution boundaries

- Each experiment names whether it can consume quota, rotate credentials, revoke authorization, create
  upstream conversations, or leave an account in cooldown.
- Cleanup confirms client processes stopped, pending OAuth state cleared, raw captures removed, and each
  retained account returned to its declared authorization/eligibility state.
- Unavailable account counts or plan classes produce `inconclusive` or `conditional` cells; they are not
  replaced by assumptions or used to reduce the arbitrary-account product scope.

