# RiskWeft user guide — local reference profile

This guide uses only synthetic repository files. RiskWeft is locally usable as established by C30; C31 packages it and C32 verifies local network boundaries. Later milestones are tracked in [progress](../../plans/progress.json). No official public v1 release or private identity is claimed.

## 1. Install and open

Prerequisites: Linux x86_64 glibc, Git, Node 24.19.0, npm 11.17.0 and a supported browser (locked Chromium in reference CI). Initial installation needs network access or the locked npm cache. For the measured hardware workload see [C28 evidence](../evidence/C28.json); target 2 vCPU, 4 GiB RAM and at least 2 GiB free disk plus data/backup space is not an unrestricted performance guarantee.

```sh
git clone https://github.com/Parsa-Emami/Riskweft.git
cd Riskweft
npm run setup
npm start
```

Open http://127.0.0.1:4173. Wait for the engine to be ready. In the Local storage region, choose **Enable local demo storage**. Keep the same scheme, host and port across sessions. This exercise expects an empty browser profile; use a new profile instead of deleting existing data. No login or paid service.

## 2. Run the reference task

The following numbered sequence is the supported beginner walkthrough. Tab/Shift+Tab move focus; Enter/Space activate buttons. Use the native file chooser to select the local file. Use F2 on a table Edit button to focus its selector. Escape returns to the selector. The diagram is a projection, not the accepted architecture.

<!-- c34-guide-begin -->
1. Choose **Choose portable model** and open `tests/fixtures/riskweft/C34/model.json`. Expect Imported as draft. It has client, api and store, request and persist flows, and no boundary.
2. Open `tests/fixtures/riskweft/C34/rule-pack.json` in a text editor and copy its contents into **Rule pack JSON**. Choose **Compile rule pack**, then **Attach compiled digest**. Expect one compiled rule and Digest attached.
3. Choose **Commit revision locally**. Expect accepted generation 1.
4. Use **Skip diagram to table editor**. Set **Draft revision ID** to c34-boundary and choose **Set revision ID**. In Trust boundaries enter service as **Boundary ID** and choose **Create boundary**. In Components select **Edit component api**, choose service in **Trust boundary**, and choose **Update component**. Repeat for store with **Edit component store** and **Update component**. Client stays outside. Commit locally; expect generation 2.
5. Choose **Evaluate architecture**. Expect one finding RW-REF-SPOOF-001. Evaluate again and compare the stable finding ID and evaluation digest. Expand the finding to inspect facts, rule and suggested mitigation. Choose **Enable local demo reviews**, select the finding in Threat management, enter **Reviewer rationale** as C34 synthetic review; authenticate request at boundary. Choose **Record review decision**. Expect review sequence 1.
6. Set Draft revision ID to c34-authenticated. In Data flows choose **Edit flow request**, enter verified-client in **Flow authentication**, then **Update flow**. Evaluate again: expect 0 findings from this rule and retained review history. This is not proof of security. Commit locally; generation 3.
7. In Revision comparison select c34-boundary as **Base revision**, c34-authenticated as **Target revision**, then **Compare revisions**. Inspect the authentication change and **Comparison identity**. Layout changes are excluded.
8. Choose **Export portable report** and **Export project archive**. Save both files and note the displayed SHA-256 payload digests. Retain them securely. A report is a detached evaluated snapshot and review declarations; the archive retains complete available history and semantic comparisons.
9. In a new clean browser profile at the same URL, enable local demo storage. Select **Report file**, optionally enter **Expected report SHA-256 (optional)**, then **Inspect portable report**. Expect unsigned-untrusted; inspection does not import authority. Select **Project archive file**, optionally enter **Expected archive SHA-256 (optional)**, then **Inspect project archive**. Expect 3 retained revisions, 2 semantic comparisons, 1 retained review decision. Verify the head hash. Type RESTORE project-c03 in **Restore confirmation**, then choose **Restore archive into empty local history**. Enable local storage again and expect generation 3 and the same semantic hash. Local review sequence stays 0; review declarations are detached.
10. Reload at the same origin and enable local demo storage. Choose **Load saved project archive** to inspect detached declarations. In the original profile, reload and enable storage; choose c34-boundary in **Restore source**, enter c34-restored in **New restore revision ID**, then **Stage restored revision**. The head stays unchanged until an explicit commit; commit to generation 4. Recompile the same rule pack if needed and evaluate; the original finding reappears.
<!-- c34-guide-end -->

Do not confuse the JSON structure preview with model import or a draft with accepted history. A report has no signer trust, and historical review declarations are not current control evidence. See [review lifecycle](../architecture/THREAT_TRIAGE.md), [evaluation](../architecture/EVALUATION.md), [revision storage](../architecture/REVISION_PERSISTENCE.md) and [portable model import](../architecture/PORTABLE_MODEL_IMPORT.md).

### Synthetic before/after trust-boundary review

This worked example isolates steps 4 to 7 above. It uses the local workflow only; no application or rule change is made. One flow is changed after a trust boundary is introduced, and the same compiled rule pack is evaluated before and after.

Tested version recorded for the automated walkthrough behind this example: RiskWeft v1.0.0 (`package.json` version 1.0.0, C40 verified commit `e23b6683d4c5b883fae25485d10fe49aa4c40911` in [C40 evidence](../evidence/C40.json)) on the pinned reference environment (Node 24.19.0, npm 11.17.0, Playwright 1.64.1, Chromium 156.0.8078.4 revision 1248, as recorded in [C34 evidence](../evidence/C34.json)). Fixture: synthetic Apache-2.0 model `tests/fixtures/riskweft/C34/model.json` (SHA-256 `5166f40099ac9a6b3ad6aab8fe662b5e54f4795e5d50dc2053d37376e67ed8d1`) and rule pack `tests/fixtures/riskweft/C34/rule-pack.json` (SHA-256 `801926a4e48c13875a159edc70cb1e9b12df303d0c9696553ac38c505c1e719e`), with expected values in `tests/fixtures/riskweft/C34/positive.json` (SHA-256 `fdb6d4ea4a3f0d4d3a4fdca556644f6f0dce0b54a757179a56bbd7b21f519fe1`). Verify those hashes before starting; if a fixture hash differs, stop and treat the rerun as a new, separate observation rather than this example.

The model has `client` (external actor), `api` (process) and `store` (data store), with flows `request` (client to api) and `persist` (api to store). Step 4 creates boundary `service` containing `api` and `store` and leaves `client` outside, so `request` now crosses the boundary. The only later change is in step 6: set `Flow authentication` on flow `request` to `verified-client` in draft revision `c34-authenticated`. Components, boundaries and the rule pack do not change.

Finding that changed: `RW-REF-SPOOF-001` version 1, "Unauthenticated crossing into process" (high, spoofing). It matches when a flow crosses a boundary into a process with no authentication recorded. Its pack mitigation is "Require authenticated requests at the trust boundary."

| Stage | Expected result (fixture and steps above) | Observed result (recorded automated walkthrough) |
|---|---|---|
| Before: revision `c34-boundary`, flow `request` crosses into `api` with no authentication | One finding, `RW-REF-SPOOF-001` | One finding with rule `RW-REF-SPOOF-001`; repeat evaluation kept the same finding ID and evaluation digest, and recording the synthetic review gave review sequence 1 |
| After: revision `c34-authenticated`, only `request` authentication set to `verified-client` | Zero findings from `RW-REF-SPOOF-001`; earlier review history retained | Evaluation summary showed 0 findings from this rule and the review timeline still showed the recorded rationale |
| Comparison: `c34-boundary` to `c34-authenticated` | Only the authentication change listed; layout changes excluded | Revision comparison listed the `authentication` change to `verified-client` |

"Expected" is what the fixture and step text predict before running. "Observed" summarizes the recorded automated guide walkthrough in [C34 evidence](../evidence/C34.json) (`passed: true`), exercised by `tests/browser/user-guide.spec.ts`. Zero findings from this single synthetic rule is not proof of security.

## 3. Data, privacy and limits

Model/rule parsing and evaluation run in the local browser; the static loopback server has no enabled engine API or upload endpoint. Setup retrieves dependencies; the browser may still make normal browser/OS requests outside the application. Browser-local data is not an encrypted vault; protect the host/profile and exported files. Do not use confidential production architecture in local-demo. Accepted revisions and local review/control journals are in origin-scoped IndexedDB; drafts and transient results in memory; shell-only offline assets in Cache Storage. Explicit commit is required. Browser clearing/eviction or changing origin can lose access. Export and inspect backups before upgrades or deletion. Imports are validated data, not executable scripts.

| Bound | Supported current contract |
|---|---|
| Validated model import | 1 MiB UTF-8 JSON; 5-second deadline; no remote URLs or archive extraction |
| Model | 200 components, 500 flows, bounded rule/model validation |
| Rule pack/evaluation | 128 KiB pack, 64 rules, 5-second deadline; 4096 findings and 4 MiB encoded result cap |
| Accepted history | 64 operations; no silent eviction; legacy receipt-only gaps remain unavailable |
| Review journal | 256 decisions, 2 MiB, 2048-byte rationale |
| Portable report/project archive | 32 MiB each; unsigned SHA-256 integrity; complete archive needs complete retained history |
| Browser | Reference Linux Chromium; C26 separately verified Firefox portable report recovery. Physical phone, Safari and full accessibility conformance are not certified. |

See [storage](../architecture/REVISION_PERSISTENCE.md), [privacy/security boundaries](../../SECURITY.md) and [C33 UX scope](../engineering/UX_ACCEPTANCE.md) for exact evidence. At a narrow viewport use tables rather than dragging a diagram; a zero-finding report is not security assurance.

## 4. Errors and recovery

| Symptom | Action |
|---|---|
| INVALID_JSON / INVALID_BUNDLE / INTEGRITY_MISMATCH | Keep accepted state; correct the input or use a known-good export and separately obtained digest. Never repair by accepting malformed bytes. |
| Empty graph or no matching risk indicators | Add valid components/flows through native tables; evaluate again. |
| CANCELLED / DEADLINE_EXCEEDED / Worker not ready | No complete result is published; restart the engine or retry the exact valid draft. |
| PROVIDER_UNAVAILABLE / STORAGE_BLOCKED | Keep original profile and data; restore access to IndexedDB, close conflicting tabs if needed, reload and recover accepted revision. |
| STALE_GENERATION / REPLAY_CONFLICT | Recover current accepted head; compare and stage a new unique revision ID. Never overwrite newer accepted history. |
| QUOTA_EXCEEDED / INTERRUPTED | Keep previous accepted bytes; free unrelated space or recover provider; retry only after verifying the head. |
| EADDRINUSE / WEB_UNAVAILABLE | Stop conflicting process or choose a new port only after exporting; a new port is a different browser origin. |
| Empty workspace after launch / SHELL_ASSET_UNAVAILABLE | Stop the listener, run `npm run doctor`, rebuild using `npm run setup` and restart the same origin. Do not clear browser storage. The doctor checks entry assets, not live Worker or IndexedDB health. |
| Offline shell unavailable | Reconnect and use Repair or check offline shell; never clear IndexedDB to repair shell cache. |

Enable the offline shell only after a successful online build/load. The shell verifies cached bytes and does not cache user API data. Browser eviction and physical disk failure are outside the guarantee. Do not downgrade to an incompatible reader; retain last compatible source/archive and test forward repair.

## 5. Build and package from source

See [artifact runbook](ARTIFACTS.md). On a clean committed checkout with pinned tools:

```sh
npm run package:release
npm run package:release -- --verify
```

Use the immutable output directory referenced by `dist/releases/current.json`. Verify SHA256SUMS.txt and separately trusted digest before extracting into a fresh directory. The runtime archive uses `node scripts/serve-web.mjs --root web --port 4173 --config ops/web/runtime-config.json` from the extracted root. The source archive builds via npm run setup and npm start. No mandatory paid entitlement. These are local candidate artifacts, not an official release.

## 6. Help, contributions and vulnerability reports

Use the repository [issue tracker](https://github.com/Parsa-Emami/Riskweft/issues) for non-sensitive usability/bug reports and the [contributing guide](../../CONTRIBUTING.md). Include commit SHA, platform, minimal synthetic reproduction, expected/actual result and redacted error code. Never attach real data, tokens, full local storage or sensitive logs. For vulnerabilities follow [SECURITY.md](../../SECURITY.md); private reporting availability is a separate release gate. See [license](../../LICENSE), [upstream notices](../../THIRD_PARTY_NOTICES.md) and [open-source contract](../../OPEN_SOURCE.md).

See [local privacy and service policy](SERVICE_POLICY.md) and [maintenance policy](MAINTENANCE.md) for the complete data-location, deletion, backup and supported-version boundaries. Project deletion retains a reset fence and does not remove downloads, current draft or shell cache.
