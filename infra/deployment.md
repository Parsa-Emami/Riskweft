# RiskWeft network and deployment boundaries (C32)

## Supported local launch

On pinned Linux/Node/npm, `npm run setup` and `npm start` serve only `http://127.0.0.1:4173`. No purchased domain, DNS record, TLS certificate, cloud account, database or provider daemon is required. `npm start -- --host ::1 --port 4173` is an explicit IPv6 loopback alternative where available. Open the exact origin consistently: localhost, 127.0.0.1, IPv6, ports and HTTPS are different browser origins and do not share IndexedDB or service-worker storage. Before changing origin, export and verify a portable archive; restore explicitly into an empty new origin. Never clear a valid browser profile to fix a network issue.

The server checks the actual bound listener and peer, literal local Host and port, Origin and Fetch Metadata. Forwarded identity/host headers never grant admission. Cross-origin subresources and explicit mismatched Origin are refused. Direct top-level navigation may enter the UI but grants no write/API authority. Only canonical static paths are served; query, credential, range, config, HTML, service worker and errors are no-store; immutable caching is limited to fingerprint-style JS/CSS paths. Browser offline cache checks pinned bytes and origin and excludes query/API/authorization requests. Server API remains disabled; no CORS permission or upload endpoint. `healthz` is process liveness, `readyz` shell only. Use browser diagnostics and C30 workflow for actual engine/provider readiness.

## Optional private TLS ingress (not certified deployment)

Use verified C31 runtime files under an immutable release directory, an unprivileged service account, and the provided systemd/Nginx templates. Bind the upstream explicitly to 127.0.0.1:4302. Supply the operator-owned TLS certificate and domain only if remote access is necessary; configure a private VPN/network or firewall allowlist. Keep the proxy default-deny, overwrite forwarding headers, pass the trusted local upstream Host and never expose upstream port. The Node app does not trust X-Forwarded-User, Authorization or forwarding headers to enable engine or tenant identity. Same-origin GET/HEAD browser shell requests work without an explicit Origin; do not relax origin checks to support cross-origin access. Verify rendered config with nginx -t and test denied access from outside the allowlist before use. IP allowlist is not per-user identity. Separate actual identity/provider acceptance is required for sensitive/private usage. No host/certificate/DNS was provisioned by C32.

## Recovery

Missing root/config, unsupported listener, occupied port and missing shell give explicit errors. Stop the old process, keep the same origin and restart from a verified artifact; check health/readiness then browser engine, accepted revision and offline cache. Roll back the runtime artifact without deleting IndexedDB. `npm run test:network` exercises real HTTP, launch failures, native browser origin separation, offline cache and restart. See `docs/evidence/C32.json` only after actual acceptance.

## Accepted evidence

C32 passed all five PR #32 workflows on the exact tested tree, including 461 cumulative runtime tests, real HTTP launch/restart and isolated native browser origin/cache/storage recovery. See `docs/evidence/C32.json`. Optional private TLS hosting remains documented, not deployed or independently certified.
