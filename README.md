# RiskWeft

[![Runtime engine](https://github.com/Parsa-Emami/Riskweft/actions/workflows/runtime.yml/badge.svg?branch=main)](https://github.com/Parsa-Emami/Riskweft/actions/workflows/runtime.yml?query=branch%3Amain) [![Contracts](https://github.com/Parsa-Emami/Riskweft/actions/workflows/contracts.yml/badge.svg?branch=main)](https://github.com/Parsa-Emami/Riskweft/actions/workflows/contracts.yml?query=branch%3Amain) [![Plan](https://github.com/Parsa-Emami/Riskweft/actions/workflows/plan.yml/badge.svg?branch=main)](https://github.com/Parsa-Emami/Riskweft/actions/workflows/plan.yml?query=branch%3Amain) [![Web](https://github.com/Parsa-Emami/Riskweft/actions/workflows/web.yml/badge.svg?branch=main)](https://github.com/Parsa-Emami/Riskweft/actions/workflows/web.yml?query=branch%3Amain)

RiskWeft is an Apache-2.0 browser-local architecture and threat-modeling workspace. Model components, flows and trust boundaries, evaluate a declarative rule pack, inspect evidence and record local review decisions, compare immutable revisions, and export or restore portable reports and project archives. The default profile is **local-demo**, for synthetic data and evaluation, not a private multi-user vault or a vulnerability scanner.

## Quick start

Download the [official v1.0.0 release](https://github.com/Parsa-Emami/Riskweft/releases/tag/v1.0.0) for verified runtime and source archives, checksums and SBOMs. The release page contains the install commands.

Use Linux x86_64 (glibc), Git and Node 24.19.0 with npm 11.17.0 for the pinned reference profile. Setup may download open-source dependencies; no paid account, cloud, database, public domain or provider daemon is required.

```sh
git clone https://github.com/Parsa-Emami/Riskweft.git
cd Riskweft
npm run setup
npm start
```

Open http://127.0.0.1:4173. Follow the [step-by-step user guide](docs/release/USER_GUIDE.md) with repository-owned synthetic inputs. Stop with Ctrl+C. Keep the same origin for stored data. See [clone and run](docs/engineering/CLONE_TO_RUN.md), [deployment boundaries](infra/deployment.md) and [reproducible artifacts](docs/release/ARTIFACTS.md).

## What the local core provides

- Typed browser-local engine and independent evaluation Workers, bounded validation and rule compilation, explained findings and review history.
- Native keyboard/table editor and SVG projection; layout changes do not change semantic identity. Draft edits/imports are not accepted writes.
- Explicit IndexedDB commit and retained immutable revision history, semantic comparison, read-only detached reports, archive restoration into empty storage, and offline shell.
- Local build and reproducible source/runtime archives with SBOM and notices; unsigned hashes are integrity checks, not authenticated publisher signatures.

C30 established the first locally usable reference workflow. C31 established reproducible local packaging and C32 local network boundaries. C33 records keyboard/table accessibility and prior-milestone compatibility on the locked Chromium profile. See [C30 evidence](docs/evidence/C30.json), [C32 evidence](docs/evidence/C32.json), [C33 evidence](docs/evidence/C33.json), [reference scenario](tests/scenarios/clone-to-value.json), [threat model](docs/security/THREAT_MODEL.md) and [runtime resources](ops/runtime-requirements.json). C40 verified the public v1.0.0 release and the full reference workflow from the installed package on a clean Linux runner. See [verified progress](plans/progress.json) and [C40 evidence](docs/evidence/C40.json).

## Help and development

Independent evaluations are welcome using the [synthetic evaluation issue template](https://github.com/Parsa-Emami/Riskweft/issues/new?template=independent-evaluation.yml). Repository-owned CI is not an independent security audit. Do not include sensitive data or undisclosed vulnerabilities.

[Local privacy and service policy](docs/release/SERVICE_POLICY.md) · [Maintenance policy](docs/release/MAINTENANCE.md) · [User guide](docs/release/USER_GUIDE.md) · [Open-source contract](OPEN_SOURCE.md) · [Contribution guide](CONTRIBUTING.md) · [Security reporting](SECURITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Engine tests](docs/engineering/ENGINE_TESTS.md) · [CI integrity](docs/engineering/CI_SOURCE_INTEGRITY.md).

```sh
npm run plan -- status
npm run plan -- next
npm run plan -- show C30
npm run check
```

Use the [commit roadmap](plans/COMMIT_ROADMAP.md), [agent entry point](AGENTS.md) and [execution contract](docs/agents/EXECUTION_CONTRACT.md) for development. No protected DB schema, migration, .env or Dockerfile changes. License: [Apache-2.0](LICENSE). Contributions require [DCO sign-off](DCO.md).

## Release readiness

`npm run release:check` fails closed until C01–C38 are verified. With the pinned Linux toolchain, installed dependencies and locked browsers, it reruns source integrity, upstream licenses/resources, full runtime, native recovery, clean onboarding, reproducible package and signed upgrade checks on the exact checkout. See `dist/release-gate/report.json` and `docs/evidence/v1-gate.json`. See the [C40 launch record](docs/evidence/launch.json) for the authorized public release, exact artifact digests and clean installation results.
