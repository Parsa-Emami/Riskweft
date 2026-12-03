# RiskWeft C27 threat model

Status: verified on b33ded4 for supported local-demo scope; see docs/evidence/C27.json. Supported boundary: loopback browser-local Linux profile, repository-authored synthetic data, explicit local-demo capability, no remote execution, uploads, API authority, external provider or private identity. Assets, user draft, immutable revision history, review/control journals, portable report, rule/evaluation workers and cache are separate trust surfaces. Canvas is only a projection; layout is excluded from semantic identity.

| Threat | Control / boundary |
|---|---|
| Forged/missing/expired/revoked capability | WeakMap identity, expiry/revocation and owner/project checks before provider access and at transaction boundary. No header or frontend flag creates private authority. |
| Cross-project writes, stale/replayed mutation | Scope validation, generation/parent CAS, immutable revision ID and exact receipt replay; review/control journal sequence and evidence bindings. |
| Destructive confirmation reuse | Exact scoped preview, phrase and inventory CAS; cancellation invalidates adapter preview, reset marker fences old sessions; no automatic destructive retry. |
| XSS, malformed/ambiguous JSON, prototype pollution | Strict bounded domain parser, reject unsafe keys/duplicates, React text rendering, static escaped report with restrictive CSP, no arbitrary script rule operators. |
| Forged worker output / stale job | Typed messages, source recomputation, lifecycle fences, independent instances for report reproduction; no authority on worker claim alone. |
| Forged portable signer or tampered/replayed file | Recompute evidence, strict canonical envelope, detached unsigned result; recovery new-ID draft only. |
| HTTP host/path/alias abuse, provider escalation | Loopback bind, host allowlist, fixed static route allowlist and exact non-symlink file path; write methods denied, API always unavailable in default server, strict public config. |
| Cache poisoning / cross-version mix | Pinned digests, known public paths, verified install/repair, no API/query or project data cache; default waiting lifecycle. |

Out of scope: malicious same-origin code, hostile extensions, arbitrary DevTools modification, OS compromise, physical secure erasure and genuine multi-tenant authentication. The separate optional Laravel API is not exposed by the supported local server and is not certified for remote deployment by this phase. Its preserved control-plane CI exercises actual PostgreSQL, policy, bearer authentication, scope and idempotency regressions; production private profile remains blocked pending separately verified identity/provider boundary. C27 is internal negative UAT, not an external penetration-test certification.
