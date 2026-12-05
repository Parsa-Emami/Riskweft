# Contributing to RiskWeft

Read [open-source contract](OPEN_SOURCE.md), [agent entry point](AGENTS.md), [roadmap](plans/COMMIT_ROADMAP.md) and [user guide](docs/release/USER_GUIDE.md). For a non-sensitive problem use [issues](https://github.com/Parsa-Emami/Riskweft/issues); security issues follow [SECURITY.md](SECURITY.md), not public disclosure.

## Prepare

Use Linux x64 glibc, Node 24.19.0/npm 11.17.0 and Git for the pinned reference environment. Fork or clone; make a focused branch from the current accepted main:

```sh
npm run setup
npm run plan -- status
npm run plan -- next
npm run validate:plan
```

Read the complete selected task card and evidence. Keep domain invariants, UI projection, adapters and authority separate. Preserve Apache-2.0, upstream attribution, exact lockfiles, [DCO](DCO.md) and synthetic fixture provenance. No protected DB schema/migration/.env/Dockerfile changes. Do not disable gates, fabricate providers or write unverified evidence.

## Verify changes

```sh
npm run check
npx --no-install playwright install --with-deps chromium firefox
npm run test:domain
npm run test:browser
npm run test:clone -- --engine --c30
npm run test:runtime
```

For packaging use npm run test:release; for network use npm run test:network; for UX use npm run test:ux; for guide regression use npm run test:guide. Browser dependencies may require OS package installation in a dedicated dev/CI environment; the user runtime does not need this. Full Git history is required by previous-source compatibility and evidence checks. Record actual exact source/tree, fixture identities, command exits, tool/provider versions, failures and scope. See [CI integrity](docs/engineering/CI_SOURCE_INTEGRITY.md) and [execution contract](docs/agents/EXECUTION_CONTRACT.md). Do not mark progress verified on unrun tests.

## Submit

Use a focused Conventional Commit and `git commit -s`; open a PR with user-visible changes, reasoning, tests, evidence, rollback and remaining limits. Sign-off is a contribution declaration, not a cryptographic release signature. All required checks and applicable review gates must pass. No sensitive architecture, secrets, real incident data or user storage in the PR.

Support reports should include commit SHA, tool versions, exact origin (redact private hosts), reproduction with synthetic data, expected vs observed output and bounded error code. Do not include full browser storage or unredacted logs. Preserve the previous compatible reader and verified portable backup when upgrading. No support SLA or public release certification is promised.
