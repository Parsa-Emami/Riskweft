# C37 — installation and workflow blocker resolution

Status: exact implementation tree passed all five checks and was merged; formal acceptance metadata pending merge. No invented user feedback.

| Observed issue | Actual correction / retained regression | Fresh acceptance check |
|---|---|---|
| C30 CR06-01/02 incomplete history and lost detached declarations after restart | 5e99e0e / 72a3bcd; complete archive and stored detached declarations | clone-to-value, clean clone and archive tests |
| C30 CR06-03 uninitialized native snapshot timeout | 58ecd2d bounded helper, initializes storage | native recovery and public guide |
| C33 previous tree omitted transitive JSON schemas | 6198bc8 extracts entire previous C32 tree | full-workflow-accessibility, previous milestone test |
| C35 run 47500843220 archive download timed out | b6815a6 / 5430171 restore review session and selection | test:distribution |
| C35 run 47514147337 and web run 47514147280 / C36 job 145656146983 empty workspace | bae5248 admits hyphens in Vite base64url suffix; actual built byte tests | test:blockers, runtime, separate clean onboarding |
| C36 runs 47509363153/47509363167 C01 checksum mismatch | preserve frozen C01 fixture and separate C36 contract | resource and source integrity checks |
| C37 source inspection: doctor reported historical core readiness as live engine readiness and only checked index.html | check built entry JS/CSS existence and paths; explicit unobserved Worker/storage, separate coreReady | real doctor and missing entry/assets tests |

C36 implementation merged at 9d361b07f143d5ac896727be1e4b51b20c1c15b0. Its separate automated clean run completed 3 scenarios with zero unexpected failures; 470 cumulative tests passed. Historical results are not retests of the new C37 tree.

Run `npm run test:blockers` after setup and locked browser installation. Runtime CI repeats C30-C36 including signed distribution and independent clean onboarding. C37 additionally checks malformed import, controlled native IndexedDB unavailability, semantic layout invariance, same-origin reload recovery, and exact accepted-byte preservation. No data clearing, disabled tests, or artificial success. The doctor only verifies entry-file presence, not all transitive chunks, runtime health, or publisher authenticity. Full built asset and browser checks remain separate.

Unresolved: formal C37 acceptance metadata merge; supported Linux/Chromium automated scope only. No human feedback, physical device, production, market validation or independent audit claim.

## Actual successful repeat

Runtime run 47621872024 and all four other workflows passed on e0b80940daa3e40e5ae22c1c34ba814b17c92062. Actual merge 3bb3756bff09cbfe41509585c3b44b5dbbd93b2e has identical tree 889c63eaddc61c57472ac283b143e1e32b254d1b. 471 cumulative runtime tests (168 browser); C37 targeted checks, C36 independent onboarding (zero unexpected failures), C31 packaging and C35 signed upgrade all passed. See `docs/evidence/C37.json` for actual hashes, commands and observed recovery.
