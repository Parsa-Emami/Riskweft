# RiskWeft local service and privacy policy

Scope: repository-owned local-demo reference profile. This is an operational product policy, not a claim of regulatory compliance, an externally audited privacy service or a hosted contract. No mandatory paid feature, account, subscription, cloud, public domain, database daemon or provider service is required for the local core. Apache-2.0 source and compatible upstream licenses remain available.

## Data map and authority

| Location | Data and retention | User control |
|---|---|---|
| Browser memory / Workers | Drafts, file previews, compiled packs, transient evaluations, UI sessions; lost on reload unless explicitly exported or accepted. | Export needed inputs; close/reload to discard transient state. |
| Origin-scoped IndexedDB `riskweft-local-c05`, version 1, store `workspace` | Local-demo project-c03 accepted head, receipts, immutable revisions, review/control journals, restored archive and reset fence. No automatic timed deletion or silent eviction by RiskWeft. | Explicit commit, inspect/export, restore as draft, scoped deletion. |
| Cache Storage `riskweft-shell-v1-*` | Verified static shell and public runtime configuration only; no project data, API responses or user exports. Old shell versions removed on safe activation. | Repair shell without clearing IndexedDB; browser controls manage installed site data. |
| Downloaded model/report/archive/HTML files and backups | User-selected filesystem locations; outside application's retention and deletion controls. | Protect, inventory, back up and delete separately. |
| Local Node process | Static loopback server and bounded diagnostic codes in memory (32 events); no enabled engine/upload API. | Stop listener; review redacted diagnostics before sharing. |
| Source/build/release directories, Git and npm cache | Source, build outputs, immutable candidate release directories, package metadata and downloaded dependency cache. | Maintain separately; do not mistake these for browser backups. |

Origin = scheme + hostname + port; changing any isolates browser data, even on the same machine. Use the same profile and origin. OS/browser eviction, private browsing, disk loss, extensions, other same-origin code and anyone with host access can affect confidentiality or availability. Local-demo capabilities are not authenticated private identities; SHA-256 detects integrity mismatch, not malicious replacement of all records. No encrypted vault, secure physical erasure, multi-tenant isolation, scanner guarantee or production authorization.

The local application does not automatically upload model data or include application telemetry. Setup/verification may contact dependency registries and GitHub; browsers, extensions, OS and optional proxies may make their own requests or keep logs. Optional hosting is not certified by this policy. Do not enter confidential production architecture. No promise of zero network activity outside the application.

## Retention and capacity

Accepted history: at most 64 operations, no silent eviction; legacy receipt-only gaps remain unavailable. Local-demo capability expires after 900000 ms (15 minutes); expiry does not delete data. Review: at most 256 decisions, 2097152 bytes per journal and 2048 bytes per rationale. Control journal: at most 256 events. Project archive: 33554432 bytes (32 MiB); archive export requires complete retained revision history and a matching evaluated report. Portable exports are unsigned integrity envelopes, not authenticated reviewer authority. Not every input, control journal or transient result is contained in a project archive: keep needed rule/model inputs and separate records; inspect the actual export before relying on it. See the public user guide and the revision/review architecture contracts in the source repository.

## Backup, deletion and recovery

1. Before upgrade, origin change, maintenance or deletion, export and inspect the latest model, evaluated report and complete project archive where supported; retain rule packs and needed review/control records separately. Store verified copies in protected user-selected locations. Record origin, accepted semantic hash, generation and compatible reader; compare digests independently. Test restore into a separate empty profile before relying on backup.
2. Use Preview project deletion, inspect inventory, type the exact phrase DELETE project-c03 and explicitly confirm. Cancellation or changed inventory leaves accepted data unchanged. The transaction removes this project's persisted revision/receipt/review/control/restored-archive records, keeps a reset-v1 fence to invalidate stale sessions, and does not delete another scope, downloads, current in-memory draft or shell cache. Logical deletion is not forensic erasure; browser/OS backups may retain copies. Individual accepted revisions cannot be removed without breaking the chain.
3. After an interrupted or unacknowledged operation, recover/re-enable at the same origin and compare current head/receipt before retrying the identical operation. Do not blindly create a new operation or restore old data over newer accepted history. Quota/locked provider: free unrelated space or restore access; never erase accepted data to troubleshoot. The Canvas is a projection, not storage authority.
4. On offline-shell corruption, reconnect and use Repair or check offline shell. Preserve local data; avoid Clear site data. This browser-wide action can delete unrelated origin data too. After browser/OS failure recover only verified compatible exports; physical media recovery is not guaranteed.

## Support and boundaries

Verified reference: Linux x64 glibc, pinned Node/npm/Chromium documented in the toolchain lock; C26 separately tested Firefox portable recovery only. Physical phones, Safari, arbitrary platforms, remote server engine, external security/accessibility certification, automatic backup/sync and uptime guarantees are outside scope. C28 target workload is measured, not a universal performance promise. No paid support or guaranteed response SLA, no fixed retention service, and no official public v1 until C40. Ordinary bug reports must use synthetic redacted examples; vulnerability details belong in the private security channel. See MAINTENANCE.md and the repository SECURITY.md.
