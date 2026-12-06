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

## C35 detached release verification

The immutable C31 package bytes and reproducible source-build path stay unchanged. A detached Ed25519 statement binds product, release channel, sequence, exact source commit/tree, manifest and checksum digests, key fingerprint, issue time and expiry. The signature is outside the immutable release directory. It is not the unsigned portable project-report format. Never ship or commit the private key. A locally generated test key is not publisher authorization.

Use the verification script from a separately trusted source checkout, never from an unverified downloaded archive. An operator obtains the public key and expected source identity/sequence through an independently authenticated release channel. Keep a protected policy outside downloaded artifacts; an attacker-supplied public key or policy proves nothing. Set minimum_sequence to the last accepted forward release and expected_sequence/source_commit/source_tree to the independently authorized target. The policy JSON must be compact (JSON.stringify), with exact fields schema_version:1, product:"RiskWeft", channel, key_id (SHA-256 of Ed25519 SPKI DER), public_key_pem, expected_sequence, minimum_sequence, expected_source_commit and expected_source_tree. Use a trusted system clock. The verifier rejects noncanonical or malformed evidence, missing files, modified bytes, unexpected inventory, wrong key/channel, invalid signature, stale identity/sequence and expired/not-yet-valid statements. Do not extract or execute files before verification. Use a private local directory with no concurrent untrusted writer; verification is not a filesystem sandbox.

Offline signing by an authorized key custodian:

```sh
node scripts/verify-release.mjs sign RELEASE_DIRECTORY PRIVATE_KEY_FILE NEW_SIGNATURE_JSON CHANNEL SEQUENCE EXPIRY_UTC_ISO
npm run verify:release -- RELEASE_DIRECTORY SIGNATURE_JSON TRUSTED_POLICY_JSON
```

The signature file and trusted policy use compact JSON. For an authenticated runtime install, verify the detached statement and package inventory before extracting; verify extracted SHA256SUMS.txt before launch. Source archives retain the same verified C31 source-build alternative. No automatic key generation, production signing, public publication, key rotation or external signing service is claimed. C40 remains the publication gate.

For upgrade, stop the old listener and browser, retain the verified previous runtime and portable backup, verify the exact next authorized release, extract into a fresh directory and restart the same loopback origin/profile. Re-enable the local storage and local review sessions after restarting, compile the applicable rule pack and inspect the accepted head and retained review/revision history before making new writes. Export a freshly evaluated accepted revision with the review session enabled. Never clear browser storage or restore an older backup over current authority. Rollback means switching to a separately pinned, known-compatible previous reader, not lowering the forward release sequence floor. Reverify that previous reader with its independent policy and confirm that it reads the latest accepted revision; if incompatible, stop and use forward repair with the latest bytes and reader. No arbitrary historical versions are certified. Run npm run test:distribution for actual two-source signed package and persistent browser upgrade/reader rollback coverage. See [C35 evidence](../evidence/C35.json) and [CR-07 review](../reviews/C35.json) for exact measured scope and residual risks. The C35 CI uses an ephemeral signer; official public publication remains gated by C40.
