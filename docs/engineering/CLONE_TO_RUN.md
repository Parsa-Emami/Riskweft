# RiskWeft: clone to run

## Supported local reference profile

Use Git, Linux x86_64 glibc, Node 24.19.0 and npm 11.17.0. The compatible shell accepts Node 24.19+ within Node 24, but only pinned observed profiles are verified. First setup may require network or populated npm cache; no cloud account, paid entitlement, public domain, database, PHP service or external provider daemon.

```sh
git clone https://github.com/Parsa-Emami/Riskweft.git
cd Riskweft
npm run setup
npm start
```

Open http://127.0.0.1:4173. Follow [user guide](../release/USER_GUIDE.md) for a synthetic complete model-to-review-to-archive workflow. C30 verified clean clone and actual reference workflow, C31 verified packaging, C32 local network isolation. See [C30 evidence](../evidence/C30.json), [reference scenario](../../tests/scenarios/clone-to-value.json) and [progress](../../plans/progress.json) for exact commands, tool versions and accepted later milestones. Repository-owned tests do not certify independent security, untested hosts or production workloads. Ctrl+C stops the server. Setup installs the committed npm lock with lifecycle scripts disabled and rebuilds; it fails on errors. `npm run setup -- --check` is a non-installing preparation check; `--skip-install` uses existing dependencies. `npm run doctor` checks local built HTML entry JS/CSS references, reports missing/invalid assets and separates historical core readiness from unobserved live browser/Worker/storage health. A successful doctor is not a browser proof. `npm run release:check` remains gated until full evidence.

Use the exact origin consistently. Port/hostname/scheme changes isolate IndexedDB and Cache Storage. Export and inspect before changing origin. `npm start -- --host 127.0.0.1 --port 4301` uses another isolated origin; IPv6 loopback is optional where available. Non-loopback bind, forged host/origin and invalid launch prerequisites fail closed. See [deployment](../../infra/deployment.md). Health endpoints prove shell liveness/readiness, not Worker/storage readiness.

## Resources, packaging and recovery

Hardware target 2 vCPU / 4 GiB RAM / 2 GiB free disk plus actual data/backup space; see [C28 measured evidence](../evidence/C28.json). No blanket performance or other-platform guarantee. Run `node scripts/verify-resources.mjs` for pinned resources, with `--online` for upstream verification. [Toolchain lock](toolchain-lock.json) records licenses and exact pins.

For clean reproducible source/runtime archives, checksums, notices and source-build recipes follow [artifacts](../release/ARTIFACTS.md). Browser data stays scoped local; local-demo is not a production vault. Retain verified archives and compatible reader. Do not erase accepted data on update or storage/cache failure. See the user guide's recovery table.

## Developer checks

```sh
npm run check
npx --no-install playwright install --with-deps chromium firefox
npm run test:domain
npm run test:browser
npm run test:clone -- --engine --c30
npm run test:runtime
npm run doctor
```

The clone check transports actual committed/staged Git source, runs setup and web startup, then actual engine/storage and complete C30 workflow. Full history is needed for C33 previous milestone source replay and evidence checks. Browser-test OS dependencies are dev/CI requirements, not user-runtime providers. Additional checks: npm run test:release, npm run test:network, npm run test:ux, npm run test:guide. [Web runbook](WEB_RUNBOOK.md) covers local development. Only actual evidence can certify supported operation; no public v1 release is claimed before C40.
