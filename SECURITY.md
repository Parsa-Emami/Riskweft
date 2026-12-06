# Security policy

## Supported scope

RiskWeft is an Apache-2.0 local-demo workspace, currently verified by milestone rather than a published supported-version promise. See [verified progress](plans/progress.json) and [release gates](plans/release-gates.json). C40 is the published release gate. No production private identity, multi-tenant authority, remote server engine, encrypted vault, external penetration-test certification, or guarantee of absence of vulnerabilities is claimed.

The default local profile uses the exact loopback origin, browser-local Workers and origin-scoped IndexedDB. The HTTP shell has no enabled engine API. A review decision or no matching findings is not proof of security. Unsigned portable exports are integrity-checked, not authenticated. Treat the host, browser profile, installed code and exported data as trusted local assets; use synthetic fixtures. See [deployment boundaries](infra/deployment.md), [user guide](docs/release/USER_GUIDE.md) and [artifact verification](docs/release/ARTIFACTS.md).

## Reporting a vulnerability

Do not open a public issue containing vulnerability details, exploit payloads, credentials, real architecture or incident data. The private reporting channel is GitHub's repository Security tab, **Report a vulnerability**:

- [Security tab](https://github.com/Parsa-Emami/Riskweft/security)
- [Private report form](https://github.com/Parsa-Emami/Riskweft/security/advisories/new)

**Private vulnerability reporting was confirmed enabled by the repository owner on 2026-12-05.** See [maintainer attestation record](https://github.com/Parsa-Emami/Riskweft/pull/35#issuecomment-7434846794). This is owner confirmation, not independent API verification or a submitted test report. Do not send details to an unverified address. If the form is unavailable, a public issue may ask only for a private reporting channel, without any vulnerability details or sensitive attachments.

In a private report, include affected commit/release, environment, impact, reproducible synthetic example, redacted logs, suggested remediation if known, and whether disclosure is coordinated. Minimize data; do not test against other people's systems without authorization. The maintainer should acknowledge, triage, reproduce, coordinate remediation and disclosure, and publish affected versions/fixes. No guaranteed response SLA is asserted.

For ordinary non-sensitive issues see [contributing](CONTRIBUTING.md). Preserve a verified archive and compatible reader before updates. Never clear accepted local history to troubleshoot.

The [local privacy and service policy](docs/release/SERVICE_POLICY.md) and [maintenance policy](docs/release/MAINTENANCE.md) define data retention, recovery, supported profiles, dependency updates and best-effort vulnerability handling. No additional authentication, hosted service or SLA is implied.
