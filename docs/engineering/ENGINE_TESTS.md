# C06 actual runtime CI

The independent runtime-engine workflow executes on Ubuntu 24.04 x64 with the C02 locked Node/npm/TypeScript/Vite/Playwright versions, SHA-pinned actions, full Git history and a clean cache installation. Chromium is installed through the locked Playwright package and its actual browser version is compared with the package's browser registry. The hosted image and OS package revisions are not immutable; this is not a hermetic build claim. The existing web-foundation, contracts, plan, control-plane and Scorecard workflows are preserved.

Local reproduction from a clean full-history checkout:

```sh
npm ci --ignore-scripts
node scripts/verify-resources.mjs --online
npm run validate:plan
npm run validate:reviews
npm run build
npx --no-install playwright install --with-deps chromium
npm run test:runtime
```

The runtime runner verifies exact source bytes and all contiguous verified phase source identities, fixture digests and mandatory review checkpoint linkage. It recursively discovers tracked tests in tests/domain, tests/contracts, packages/domain/tests and tests/browser; missing baseline files, no collected tests, skipped, failed, todo, cancelled, retried or incomplete results fail. The baseline C03-C05 cases remain unchanged; per-file Node TAP counts and browser JSON counts are checked. All browser tests run against the built real application and actual Chromium Worker/IndexedDB. Runtime-integration exercises topology, storage, concurrent writers, stale/duplicate/invalid writes, transaction abort, expiration and reload/reinspection. The actual clone smoke tests setup, launch, Worker execution and persisted head recovery. Expiration is a C05 capability expiry, not a revision timestamp.

Outputs are ignored files in dist/runtime-ci: source inventories, prerequisite and resource reports, per-file TAP, Playwright JSON, clone log, signed evidence envelope and public key. The runner binds exact bytes to SHA-256 and signs the inventory with an ephemeral Ed25519 key generated within the run. Verification uses a separately supplied trusted key and expected source/required artifacts, not a key inside the envelope. Tests reject one-byte modification, missing reports, wrong signer and wrong source. The key is not a release identity, and the public key bundled with the artifact alone cannot establish signer authenticity; GitHub Actions provenance and out-of-band trust are separate. No private signing key is stored or uploaded. C35 handles durable release signing and trust policy. C06 does not authenticate arbitrary historical evidence against an independent external authority; it checks its binding to recorded Git source and previous acceptance records.

No user data, secrets, external providers, PHP/DB changes or server runtime admission. Browser fault injection is controlled, not physical crash or disk exhaustion. Full engine capacity, multi-user authorization, cross-browser support and full clone-to-value remain later gates. A failed run cannot mark C06 verified. Roll back the CI change without clearing browser storage. The source identity excludes evidence files by established convention; Git tree identity and signed inventory additionally bind exact source/evidence bytes.

The generated web project view is derived from committed product/plan inputs on every build; its exact output path is ignored and no longer tracked. This prevents a build from dirtying the tested source while keeping the committed inputs under full integrity verification.

C07 extends runtime discovery to require the model tests and browser integration; historical source verification now includes C06. Run `npm run test:model` after building and installing Chromium.

C10 extends discovery with strict portable import domain and browser tests, and verifies each accepted five-phase review against its historical tested commit. Run `npm run test:import` for the focused suite. The full runtime suite independently checks every contiguous verified milestone; the initial C10 implementation run checks C01-C09 and CR-01, while acceptance metadata runs additionally check C10 and CR-02.

C11 adds typed editor command and browser suites. Run `npm run test:editor` after build and locked Chromium setup; independent runtime discovery requires both test files and checks the complete collection. Editor actions validate shared draft only; explicit storage commit remains authoritative.

C12 adds deterministic diagram projection and layout-only command tests, plus actual pointer, keyboard, Worker hash and IndexedDB browser integration. Run `npm run test:canvas` after build and Chromium install. Independent discovery requires the dedicated suites.

C13 adds boundary command and keyboard/browser regression suites, including actual tab navigation, accessible row semantics, 320/360px reflow and immutable history. Run `npm run test:keyboard` after build and locked Chromium setup.

C14 adds strict rule compiler domain and actual module Worker browser tests. Run `npm run test:rules` after build and locked Chromium setup. Independent discovery requires both suites.

C15 adds `npm run test:stride`, eight positive and eight negative rule scenarios and actual contextual Worker browser checks. Run after build and locked Chromium setup; all suites are required by independent discovery.

C16 adds `npm run test:evaluation` for full-flow deterministic replay, pack binding, actual Worker cancellation/deadline/tamper rejection, immutable history and responsive findings. Required independent discovery includes `replay.test.ts` and `evaluation.spec.ts`.

C17 adds `npm run test:provenance` for exact C16 report compatibility, structured facts, tampering, actual Worker response binding and IndexedDB fresh-tab recovery. Both suites are mandatory in independent runtime discovery.

C18 adds `npm run test:triage` for lifecycle, chain integrity, source binding, real IndexedDB concurrency, abort/quota/lost acknowledgement and fresh-tab recovery. Both suites are mandatory in runtime discovery.
