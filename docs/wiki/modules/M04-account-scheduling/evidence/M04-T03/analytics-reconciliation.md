# M04-T03 decision analytics reconciliation

The controlled fixture recorded 62 immutable scheduler decisions under pool policy revision 1: 60 weighted
decisions with one quota-exhausted exclusion each, one initial binding decision and one cooldown-migration
decision. It retained 185 candidate-evaluation rows because the migration excludes the cooled bound account
before evaluating two alternatives.

Observed aggregates:

- 62 decisions and selections;
- one `cooldown-migration` decision;
- 60 `capacity-quota-exhausted` exclusions;
- 185 recorded load evaluations, all with a finite configured limit and none at/over the limit;
- decision counts grouped by revision 1, selection account/share, exclusion reason, capacity treatment and final
  admission state.

The reconciliation path independently recounts decision rows, included/excluded evaluations, selection account,
recorded active-load sums/maxima/limit counts and admission state. Every equality returned true. A later decision
was then inserted at `T+1s`; querying the half-open window ending at `T+1s` still returned exactly the original
62 decisions and 62 admission states, and the bounded reconciliation remained true.

Privacy verification serialized distribution, decision pages, reconciliation, active policy and version history.
It found no fixture labels, upstream identity hashes, bearer/token patterns, prompts or responses. Analytics read
only scheduler records and expose generated account UUID pseudonyms.
