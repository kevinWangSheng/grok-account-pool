# M13-T03 test report

| Command | Result |
|---|---|
| `npm run check` | pass; all JavaScript module syntax checked |
| `npm run phase2:harness` | pass; 10 tests, 0 failed |
| clean-root harness run A | pass; 10 tests, 0 failed |
| clean-root harness run B | pass; 10 tests, 0 failed |
| `npm test` | pass; 35 tests, 0 failed |
| `npm run evidence:check` | pass; 51 requirements, 35 tasks, 0 coverage errors, 0 secret findings |

The dedicated cases include intentional failures for undeclared crash points, SSE resource overflow, live
event backlog overflow, omitted assembled coverage, missing evidence labels/thresholds, and a credential
canary. These failures were asserted as expected behavior rather than suppressed.
