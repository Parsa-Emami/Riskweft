# Security policy

## Supported scope

RiskWeft is an Apache-2.0 local-demo workspace, currently verified by milestone rather than a published supported-version promise. See [verified progress](plans/progress.json) and [release gates](plans/release-gates.json). C40 is the published release gate. No production private identity, multi-tenant authority, remote server engine, encrypted vault, external penetration-test certification, or guarantee of absence of vulnerabilities is claimed.

The default local profile uses the exact loopback origin, browser-local Workers and origin-scoped IndexedDB. The HTTP shell has no enabled engine API. A review decision or no matching findings is not proof of security. Unsigned portable exports are integrity-checked, not authenticated. Treat the host, browser profile, installed code and exported data as trusted local assets; use synthetic fixtures. See [deployment boundaries](infra/deployment.md), [user guide](docs/release/USER_GUIDE.md) and [artifact verification](docs/release/ARTIFACTS.md).

## Reporting a vulnerability

Do not open a public issue containing vulnerability details, exploit payloads, credentials, real architecture or incident data. The intended private channel is GitHub's repository Security tab, **Report a vulnerability**, if the feature is enabled:

- [Security tab](https://github.com/Parsa-Emami/Riskweft/security)
- [Private report form](https://github.com/Parsa-Emami/Riskweft/security/advisories/new)

**Availability has not yet been confirmed.** The maintainer must enable and verify private vulnerability reporting or publish another explicitly authorized private route before C34 can be accepted and before a public release. Do not send details to an unverified address. If the form is unavailable, a public issue may ask only for a private reporting channel, without any vulnerability details or sensitive attachments.

Once a private channel is confirmed, include affected commit/release, environment, impact, reproducible synthetic example, redacted logs, suggested remediation if known, and whether disclosure is coordinated. Minimize data; do not test against other people's systems without authorization. The maintainer should acknowledge, triage, reproduce, coordinate remediation and disclosure, and publish affected versions/fixes. No guaranteed response SLA is asserted before the reporting process is confirmed.

For ordinary non-sensitive issues see [contributing](CONTRIBUTING.md). Preserve a verified archive and compatible reader before updates. Never clear accepted local history to troubleshoot.
