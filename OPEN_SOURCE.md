# RiskWeft open-source contract

Project source is public under [Apache-2.0](LICENSE). The supported local core includes UI, domain engine, rules, synthetic examples, tests, build recipes and provider/resource instructions without mandatory paid accounts, cloud, proprietary entitlements, sibling repositories or public domain. `package.json` private=true prevents accidental npm publication; it does not restrict source reuse.

C30 verifies the local reference workflow, C31 reproducible source/runtime packaging, and C32 local network boundaries. See [progress](plans/progress.json) for exact accepted scope; official published OSS v1 is gated by C40. Optional hosting and the legacy control-plane adapter do not gate browser-local use. No private multi-user vault or deployment attestation is implied.

Upstream packages retain their own licenses. The pinned [toolchain inventory](docs/engineering/toolchain-lock.json), [third-party notices](THIRD_PARTY_NOTICES.md) and [artifact runbook](docs/release/ARTIFACTS.md) describe runtime/build SBOMs, redistributed license texts, dependency integrity, source-build recipes and unsigned provenance. Do not silently introduce unknown/restricted mandatory resources. Source archives include tracked source and locks, not local secrets or installed vendor dependencies. Verify upstream obligations for redistribution; no external legal certification is claimed.

[Install and use](docs/release/USER_GUIDE.md) · [Contribute](CONTRIBUTING.md) · [Agent instructions](AGENTS.md) · [Security](SECURITY.md). Use synthetic licensed inputs only; never commit private source, secrets, incident data or license-unknown examples.
