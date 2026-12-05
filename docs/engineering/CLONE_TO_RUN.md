# RiskWeft: clone to run

## Runnable today

Install Git and Node 24.19+ within Node 24 (npm bundled), then:

```sh
git clone https://github.com/Parsa-Emami/Riskweft.git
cd Riskweft
npm run setup
npm start
```

Open http://127.0.0.1:4173. Setup installs the committed web lockfile with lifecycle scripts disabled, stops on errors and builds the workspace. No Python, Go, Rust, PHP, database, cloud account or domain is needed for the current web shell. It previews JSON structure locally, browses the roadmap and launches the typed browser-local topology Worker, supports C08 canonical hashes, C09 immutable demo revision storage and C10 portable JSON model import into a draft. It does not implement the full domain product. See [engine launch](ENGINE_LAUNCH.md).

`npm run setup -- --check` shows preparation without changes. `--skip-install` builds using already installed dependencies. `npm run doctor` reports actual web/core state. `npm run release:check` deliberately exits 2 until full evidence is ready. Ctrl+C stops the current web process. Ports can be selected with `npm start -- --port 4301` when running multiple projects.

## Local network boundaries (C32)

Use the exact loopback origin consistently. No domain or provider is required. `npm start -- --host 127.0.0.1 --port 4173` is the default supported launch; `::1` is optional where available. Non-loopback binds, forged hosts/origins and unsupported launch prerequisites fail closed. Port or hostname changes isolate browser storage; export a verified portable archive before migration and never clear accepted data. For optional private TLS ingress, network/cache boundaries and recovery see [deployment](../../infra/deployment.md). Test with `npm run test:network`.

## Full-product contract

The same clone/setup/start sequence must prepare and supervise the actual TypeScript engine and required self-hosted open-source resources by C30. No second undocumented terminal, paid account, sibling clone or owned public domain. C03 implements local lifecycle/health and C31 supplies verified convenience artifacts plus a documented source-build alternative. Downloads may be needed to prepare resources; user payloads are not sent to a compulsory proprietary service. No global runtime install, system trust change or user data deletion occurs implicitly.

Local resources: none beyond the selected runtime. Hardware target: 2 vCPU / 4096 MiB RAM / 2048 MiB free disk plus real dataset/provider/backup space. These are unmeasured targets until C28. Full engine support initially targets Linux x86_64; other hosts require their own actual C30/C33 evidence. Rootless workloads need Linux or a tested Linux/WSL2 host.

`local-demo` uses synthetic fixtures and isolated development providers; `local-private` requires real identity/permission, provider durability, revocation and restore evidence before sensitive use. A development provider mode never becomes a production vault/gateway by relabeling it.

## Reproducible reference profile

Use Linux x86_64 glibc, Node 24.19.0 and npm 11.17.0 for C02 evidence. The existing compatible shell range is not a claim of verification on every version. Run `node scripts/verify-resources.mjs` for offline lock metadata and installed-tool probes, or `node scripts/verify-resources.mjs --online` for upstream artifact verification. Initial installation uses `npm ci --ignore-scripts` and `npm run build`; no provider daemon or elevated privileges are required for the default profile. Browser-test OS packages are a separate CI prerequisite. See `docs/engineering/toolchain-lock.json` for license and immutable pins.

## Checks

```sh
npm run check
npx --no-install playwright install chromium
npm run test:domain
npm run test:storage
npm run test:browser
npm run test:clone -- --engine
npm run doctor
```

The current test:clone performs a real local Git clone of the staged/committed source, runs setup and verifies web readiness and disabled server engine admission. With --engine it also exercises the real browser Worker and C05 commit/recovery. C30 must extend it to the full tests/scenarios/clone-to-value.json workflow and real engine readiness. Current shell checks cannot certify domain functionality. See each C task for future engine commands and prerequisites. Optional hosting/package operations remain in WEB_RUNBOOK.md.

C11 adds the architecture component/data-flow editor for the shared draft. See [editor guide](../architecture/EDITOR.md). The separate explicit local-demo storage commit remains the authoritative write.

C13 adds accessible native tables for component, flow and trust boundary editing and keyboard layout controls. See [accessible editor](../architecture/ACCESSIBLE_EDITOR.md). Browser evidence is scoped to the locked Chromium profile; no full WCAG certification is claimed.
