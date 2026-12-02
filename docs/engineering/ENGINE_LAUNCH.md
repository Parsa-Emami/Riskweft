# Browser-local engine launch (C03)

`npm run setup` installs the locked dependencies and builds the React workspace plus the TypeScript domain module and module Worker. `npm start` serves the build on loopback; the browser launches the Worker automatically. No PHP, database, container, paid account, cloud provider or second terminal is required. The optional Laravel API is unchanged.

The engine reports version 0.0.4 and protocol 1 only after the actual Worker answers a correlated health request. `/healthz` and `/readyz` remain web-server probes; `engineReady: false` means no server engine admission/full core readiness. `/api` remains unavailable. CSP permits same-origin workers only.

The engine panel accepts the bounded C04 version 1 JSON contract (compatible with valid C03 minimal revisions). It validates project/revision IDs, component kinds, unique IDs and references, and computes deterministic topology counts and boundary-crossing flow IDs. Layout is ignored; order changes do not change the projection. This uses the C04 typed wire contract but is not threat evaluation, hashing, durable import or a security finding. Inputs are local and ephemeral; the browser reload clears current results. A restart reruns inspection from the same synthetic fixture; no persisted recovery is claimed.

Lifecycle: starting -> ready -> inspecting -> ready; stop terminates the actual Worker, clears pending deadlines and invalidates previous results; pending cancellation produces CANCELLED; start creates a new Worker. Protocol mismatch, load/crash/decode failure or 5-second timeout terminates the Worker and displays an explicit failure. Malformed model input returns a typed rejection without crashing. Restart is explicit and requires no server-side process. There are no providers to probe. Missing Node/build dependencies fail setup; occupied loopback port fails startup. If setup fails, rerun the locked setup before starting; do not claim partially built assets are accepted.

Run `npm run setup`, `npx --no-install playwright install chromium`, `npm run test:domain`, `npm run test:browser`, `npm run test:clone -- --engine` and `npm run validate:plan`. C06 expands integration coverage; C30 establishes actual full product recovery.

C05 adds explicit local-demo storage independent of inspection. See [storage proof](../architecture/STORAGE_PROOF.md). Inspection remains ephemeral; only explicitly committed accepted revisions are persisted.
