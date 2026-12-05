# RiskWeft

[![Runtime engine](https://github.com/Parsa-Emami/Riskweft/actions/workflows/runtime.yml/badge.svg?branch=main)](https://github.com/Parsa-Emami/Riskweft/actions/workflows/runtime.yml?query=branch%3Amain) · [Engine test guide](docs/engineering/ENGINE_TESTS.md)

[![Source](https://github.com/Parsa-Emami/Riskweft/actions/workflows/contracts.yml/badge.svg?branch=main)](https://github.com/Parsa-Emami/Riskweft/actions/workflows/contracts.yml?query=branch%3Amain) [![Plan](https://github.com/Parsa-Emami/Riskweft/actions/workflows/plan.yml/badge.svg?branch=main)](https://github.com/Parsa-Emami/Riskweft/actions/workflows/plan.yml?query=branch%3Amain) [![Web](https://github.com/Parsa-Emami/Riskweft/actions/workflows/web.yml/badge.svg?branch=main)](https://github.com/Parsa-Emami/Riskweft/actions/workflows/web.yml?query=branch%3Amain) [![API](https://github.com/Parsa-Emami/Riskweft/actions/workflows/backend.yml/badge.svg?branch=main)](https://github.com/Parsa-Emami/Riskweft/actions/workflows/backend.yml?query=branch%3Amain)

[CI source integrity and dependency updates](docs/engineering/CI_SOURCE_INTEGRITY.md)


Open-source local-first web application under [Apache-2.0](LICENSE). **Current evidence: C30 records a clean-clone local threat-modeling workflow with explained findings, review, semantic diff, portable archive, clean-profile import, native restore and restart. C32 records local network-boundary checks.** These are repository-owned test records, not a published v1 or independent security audit.

## Clone and run the current workspace

Prerequisites: Git and Node 24.19+ within Node 24 (npm included).

```sh
git clone https://github.com/Parsa-Emami/Riskweft.git
cd Riskweft
npm run setup
npm start
```

Open http://127.0.0.1:4173. Model a synthetic architecture, evaluate the selected rule pack, inspect explained findings, review them, save revisions, compare semantic changes and export a portable archive. Start with the documented [C30 scenario](tests/scenarios/clone-to-value.json) and [C30 evidence](docs/evidence/C30.json). The local browser uses Web Workers, IndexedDB and Web Crypto; do not use confidential production data merely because a test passed. [Architecture editor](docs/architecture/EDITOR.md) · [Clone guide](docs/engineering/CLONE_TO_RUN.md) · [Threat model](docs/security/THREAT_MODEL.md).

## Full product endpoint

Open synthetic model -> add boundary -> evaluate -> inspect explained threat -> edit flow -> semantic diff -> export -> import on clean browser.

[C30 evidence](docs/evidence/C30.json) records a tested local workflow, including restart/restore. [C32 evidence](docs/evidence/C32.json) records network-boundary tests. [C40](plans/commits/C40.md) remains the public v1 acceptance gate. See [runtime resources](ops/runtime-requirements.json).

## Implement the next commit

```sh
npm run plan -- status
npm run plan -- next
npm run plan -- show C30
npm run check
```

Each [work card](plans/COMMIT_ROADMAP.md) specifies paths, actions, resources, fixtures, acceptance, negative tests, command availability and rollback. [AGENTS.md](AGENTS.md) and [execution contract](docs/agents/EXECUTION_CONTRACT.md) let an agent resume from this repository alone. [فارسی](docs/ROADMAP_FA.md).

[Open-source contract](OPEN_SOURCE.md) · [Contributing](CONTRIBUTING.md) · [Third-party inventory](THIRD_PARTY_NOTICES.md) · [Definition of done](docs/release/DEFINITION_OF_DONE.md) · [Security](SECURITY.md). No DB schema, migration, .env or Dockerfile changes are authorized.

C12 adds a canonical SVG architecture diagram with draft-only layout editing, pan/zoom and shared selection. See [canvas architecture](docs/architecture/CANVAS.md). Layout is not part of accepted semantic history.

C13 adds native accessible entity tables, keyboard-only editing and trust boundary commands. See [accessible editor](docs/architecture/ACCESSIBLE_EDITOR.md). No automatic accepted history changes.

C14 adds the bounded declarative rule compiler, local Worker and explicit draft digest attachment. See [rule compiler](docs/architecture/RULE_COMPILER.md). Compilation is not threat evaluation.

C15 adds eight contextual STRIDE rules and a single-flow preview, with explicit pack binding and explanations. See [STRIDE architecture](docs/architecture/STRIDE.md). Full architecture evaluation remains C16.

C16 evaluates every data flow against the selected compiled pack in separate primary and verifier Workers. Stable finding IDs and report digest, complete-only results, bounded pagination, cancellation and stale draft fencing are documented in [evaluation architecture](docs/architecture/EVALUATION.md).

C17 adds structured threat evidence, stable mitigation identity and source-recomputed provenance in both evaluation Workers. See [Threat provenance](docs/architecture/THREAT_PROVENANCE.md).

C18 adds evidence-bound local threat triage, explicit reopen, stale/inactive distinction and atomic review history. See [Threat triage](docs/architecture/THREAT_TRIAGE.md).
