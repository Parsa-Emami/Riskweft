# C27 security acceptance matrix

Verified on b33ded4; see docs/evidence/C27.json. Tests are synthetic and isolated, no live user data.

| Surface | Required negative test | Evidence source |
|---|---|---|
| Revision/review/control/deletion adapters | Missing, forged, expired, revoked, wrong owner and project across read/write/erase; no IndexedDB open; unavailable provider; cancelled preview | tests/browser/security.spec.ts (native harness) |
| Model/editor/canvas | Duplicate/unsafe keys, malformed input, foreign scope, projection-only layout | security.spec.ts, import.spec.ts, canvas.spec.ts, hash.spec.ts |
| Rules/evaluation/provenance | Unknown operator, forged worker output, stale and unsupported input | rules.spec.ts, evaluation.spec.ts, provenance.spec.ts |
| Journal/control | Literal XSS sentinel, invalid binding, tamper, stale writes | security.spec.ts, triage.spec.ts, controls.spec.ts |
| Merge/diff/history | Cross-scope, stale choices, expired deletion, non-destructive cancellation, reset fence | conflicts.spec.ts, diff.spec.ts, history.spec.ts, security.spec.ts |
| Bundle/report | Tamper, unsupported signer, stale replay, HTML XSS, forged output | bundle.spec.ts, report.spec.ts, portable.spec.ts, security.spec.ts |
| HTTP/config/provider | Forged host/header, encoded traversal, internal symlink alias, arbitrary asset type/path, POST, API unavailable | tests/domain/security.test.mjs, tests/web/foundation.test.mjs |
| PWA/cache | Cache poisoning, query/API bypass, failed upgrade, no IDB deletion | offline.spec.ts |
| Optional API (not supported profile) | Existing unauthenticated/non-member/viewer/replay/policy/secret provider tests | control-plane CI; no remote certification |

Run npm run validate:plan, npm run test:security, npm run test:domain, npm run test:browser, npm run test:runtime. Actual proof must retain exact SHA, fixture hashes, observed native authorization outcomes and workflow results; no zero-critical/high claim until review and regression complete.
