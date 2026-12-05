# RiskWeft C31 release packaging

C31 packages the locally usable C30 browser engine. It does not publish a release, enable private identity or admit a server API. C31 passed actual reproducibility, source rebuild, extracted runtime and native failure/replay tests on PR #30. See docs/evidence/C31.json for exact tested source and artifact hashes.

## Build and inspect

On supported Linux x64 (glibc), Node 24.19.0, npm 11.17.0, Git, GNU tar and gzip, run from a clean committed checkout with C30 evidence:

```sh
npm run package:release
npm run package:release -- --verify
npm run test:release
```

The build reinstalls the exact npm lock without lifecycle scripts and regenerates the actual web/worker/offline build. The immutable output is `dist/releases/<source-commit>/`; `dist/releases/current.json` points to a checked manifest and checksum inventory. `npm run package:web` remains a compatibility web-only directory, not the C31 authority.

| File | Purpose |
|---|---|
| riskweft-runtime.tar.gz | Compiled React UI, actual domain workers, offline shell, local rule resource, static Node server, operations recipes, upstream notices and runtime SBOM |
| riskweft-source.tar.gz | Entire committed source, exact lockfiles, engine/rules, tests and build recipes; excludes untracked files and vendor dependencies |
| runtime-sbom.cdx.json | CycloneDX 1.6 inventory of bundled runtime npm dependencies |
| build-sbom.cdx.json | All locked npm source-build dependencies including platform alternatives; not a claim that these are shipped binaries |
| resource-inventory.json | Pinned runtime/toolchain and optional Composer inventory, license and rule digest |
| provenance.json | Unsigned source commit/tree, locked toolchain, recipe and subject hashes |
| manifest.json / SHA256SUMS.txt | Exact payload inventory and SHA-256 of every payload plus manifest |

## Install and verify

In the selected immutable release directory, run `sha256sum -c SHA256SUMS.txt`; compare the trusted manifest/checksum digest obtained separately. Hashes alone are not publisher authentication. Extract only a verified archive into a fresh directory:

```sh
tar -xzf riskweft-runtime.tar.gz
cd riskweft-runtime
sha256sum -c SHA256SUMS.txt
node scripts/serve-web.mjs --root web --port 4173 --config ops/web/runtime-config.json
```

Open http://127.0.0.1:4173. The runtime needs Node and a supported browser, not npm dependencies or a provider daemon. For source rebuild extract `riskweft-source.tar.gz`, run `npm run setup` and `npm start`; package provenance requires a clean Git checkout. A network or previously populated npm cache is needed for source build, not for local execution. Node/npm/browser binaries, dev dependencies and optional PHP vendor code are not redistributed. Runtime upstream license bytes are copied from the exact installed React, React DOM and scheduler packages; unknown runtime dependencies fail closed. Build-only license obligations and source URLs are inventoried separately. No legal or external supply-chain attestation is implied.

## Durability and reproducibility

GNU tar normalizes order, owner, modes and timestamp to the source commit; gzip suppresses filename/time metadata. Actual clean rebuilds on the pinned environment must match byte-for-byte; differing tool versions or source bytes may produce different archives. Files and directories are flushed, the candidate is verified and renamed into an immutable version, then the checked pointer is atomically replaced and its parent flushed. Process death leaves either prior or new complete authority; unreferenced staging directories are never accepted. Replay of identical bytes reuses the immutable version; a different manifest for the same source fails closed. Retain previous release directories for rollback. Never manually clear browser data. C31 tests kill a real child writer at staged and published boundaries, impose a real file-size limit, reject corrupt/extra files and run the full C30 scenario against the extracted runtime. A synthetic alternate commit identity is used only in isolated fault tests; it is not build provenance.
