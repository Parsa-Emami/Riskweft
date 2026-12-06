# C36 — clean-environment onboarding

Status: implementation verified on the exact tested merge tree; acceptance metadata pending merge. No human participant or customer demand is claimed.

The C35-accepted source is the entry prerequisite. A distinct GitHub Actions job uses a clean Ubuntu 24.04 runner with pinned Node/npm and no application build or dependency cache. It transport-clones the exact checked-out commit with Git (not a moving public default branch), verifies its Git tree, uses a new npm cache and runs the public guide's `npm run setup`. The browser observer provisions a separate locked Chromium installation. Playwright starts the cloned application with `npm start` and executes the ten documented steps using the public guide and its exact synthetic files. A second documented negative walkthrough and an actual persistent-browser process restart check malformed data, missing shell launch prerequisite, temporarily unavailable native IndexedDB, accepted-byte integrity and Canvas projection invariance. No existing user profile is touched.

Run `npm run test:onboarding` from a clean committed checkout in a disposable supported Linux environment with network access and permission to install Chromium OS prerequisites. This is a maintainer verification command, not an end-user runtime dependency. The local transport clone substitutes only for the guide's remote URL to test the exact proposed commit; the rest of the public setup and workflow is exercised in that clone. The C01 frozen scenario is byte-for-byte preserved. The separate tests/scenarios/onboarding-c36.json contract identifies the automated onboarding workflow without changing C01 historical fixture hashes.

The report at dist/onboarding-c36/onboarding.json records actual command exits, per-command and browser-test durations, unexpected failures, fixture and guide SHA-256, exact commit/tree, platform/toolchain and recovery observations. Browser JSON is retained separately. CI uploads reports on success and failure. An expected rejected launch is recorded separately from unexpected failures. Automated duration includes dependency and browser provisioning overhead; it is not a novice human's time or proof of adoption. Release and private deployment claims remain outside this scope.

Final source-bound measurements are recorded below. See docs/evidence/C36.json and plans/progress.json.

## Observed first attempt failures

Run 47509363153 and runtime job 145640844610 failed the resource checksum gate because C36 had modified the immutable C01 scenario. Restore the original Git blob and keep the new scenario in a separate file. Job 145640844355 successfully ran setup, installed Chromium and rejected missing shell root, but all three browser scenarios failed (C34 engine readiness missing). Preserve the actual browser JSON on failure; verify HTTP success, allow a bounded readiness observation and log synthetic page/startup diagnostics. The precise cause of browser readiness failure is not yet established. Fresh CI required; no provider or outcome is assumed successful.

## C35 prerequisite closed — 2026-12-06

C35 acceptance merged at `1fe52a3d35a3c1b20e590c3a1ffcb30155bea83a` after all five PR checks passed. The C36 run 47514257929 had an empty rendered body after successful public setup, matching the C35 fingerprinted JavaScript regression. Integrate the accepted server correction and actual-built-asset tests; preserve the C01 frozen scenario. New reports retain exact source/tree and stage even on failure, reject preexisting browser caches, and compare the observed Chromium process version with the locked registry. Fresh C36 evidence remains pending.

## Source-bound successful repeat

All five checks passed on `5d613f1ecdafee3491fc2a906ee41fe86dd84fe0`; actual merge `9d361b07f143d5ac896727be1e4b51b20c1c15b0` has the identical Git tree. Dedicated onboarding job [145991491042](https://github.com/Parsa-Emami/Riskweft/actions/runs/47620894457/job/145991491042) completed three scenarios with zero unexpected failures in 54769 ms (automated infrastructure and workflow). Public setup 2320 ms; browser suite 8457 ms. Missing root rejected as expected. All 470 cumulative runtime tests passed, including 167 browser tests. C35 signed distribution and recovery also passed. No independent human claim. Prior recorded failures are resolved by the successful repeat. See C36.json for exact evidence.
