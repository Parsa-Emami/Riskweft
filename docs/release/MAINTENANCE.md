# RiskWeft maintenance and dependency policy

Scope: local-demo open-source project, best-effort maintainer service. No contractual SLA, guaranteed patch deadline, paid core entitlement, indefinite LTS, official published version or production certification is promised. C40 is the publication gate; until then verified Git milestones, not release tags, define tested support.

## Supported profiles and versions

- Current supported reference is the exact accepted Linux x64/glibc toolchain and browser profile in docs/engineering/toolchain-lock.json and source-bound evidence. A compatible Node version is not automatically a verified version. Firefox coverage is limited to the measured C26 portable recovery. Other hosts/browsers require separate proof.
- After authorized OSS publication, prioritize the latest verified supported release. A previous reader is supported for recovery only when separately verified compatible with the latest accepted data (C33/C35 evidence); no general N-1 compatibility or indefinite backport promise. Document affected and fixed versions, compatibility changes, and any end-of-support decision explicitly. No release or EOL dates are invented here.
- Maintain Apache-2.0 core access; no mandatory hosted subscription, paid feature, proprietary entitlement or sibling clone.

## Maintenance procedure

1. Review dependency advisories, upstream support and repository security reports before each release and on receipt of an actionable issue. Best-effort periodic review is an operational intention, not a completed scheduled service.
2. Reproduce with synthetic fixtures, assess severity/exposure and data-loss impact, preserve original evidence. Prioritize critical/high vulnerabilities and unsafe upgrade/recovery regressions; do not ship a known unresolved critical/high release-blocking finding. Keep unresolved risks explicit.
3. Update dependencies only in a reviewable change: exact version, lockfile, official artifact/checksum/integrity, source URL, license, source-build instructions, inventory, SBOM and redistributed notices. Reject unknown or restricted mandatory dependencies. No unreviewed broad lock refresh or automated production update. Optional API resources remain separate.
4. Run plan/contracts, pinned resource verification, actual build, native engine/storage and browser tests, independent clean onboarding, reproducible packaging and signed upgrade/recovery. Record exact commit/tree, fixture hashes, toolchain and results; C39/C40 gates remain mandatory. No skipped or fabricated tests.
5. Publish change notes identifying affected supported scope, migration/compatibility, recovery and residual risks. Release signing requires independent authorized trust material and protected sequence floor; CI's ephemeral signer is not a publisher. No private keys in Git. Key compromise: stop trusting affected channel/key, coordinate privately, independently distribute a replacement trusted policy and reverify before use; no automatic key rotation is implemented.

## Update / rollback

Export and verify the latest accepted data and needed inputs before stopping the listener; keep the previous verified runtime and the same origin/profile. Verify authorized next package and detached Ed25519 signature using independently trusted policy, source and sequence. Extract into fresh directory, restart, re-enable storage/reviews, recompile appropriate pack and inspect accepted generation, head and retained records before writes. Never clear IndexedDB or lower forward sequence floor to roll back. A compatible previous reader may recover newer accepted state only after explicit verification; otherwise use forward repair. Cache upgrade waits for tabs to close and never deletes project history. Immutable artifact publication and native transactions are tested against interrupted writers, replay, lost acknowledgement and controlled quota/file-size failures, not every physical failure. See ARTIFACTS.md in source.

## Vulnerability intake and lifecycle

Use the GitHub private report form at https://github.com/Parsa-Emami/Riskweft/security/advisories/new; availability was owner-attested, not independently tested. If unavailable, request a private channel without public vulnerability details. Acknowledge when possible, triage, reproduce safely, coordinate remediation/disclosure and identify affected/fixed versions. Avoid collecting private architecture, credentials or raw logs. Public issues only for ordinary synthetic reproductions. No guaranteed acknowledgement/fix deadline, third-party audit, market validation or legal certification.

## Acceptance and maintenance records

Track milestone evidence in docs/evidence/, versioned source and review records; maintain the C38 policy and test contracts alongside implementation changes. Before any later release, confirm current support/limits, actual resource inventory, release readiness and authorized signing/publication. A documentation claim cannot establish a provider, durability, market or deployment capability.
