#!/usr/bin/env bash
set -euo pipefail
# Run the app as the invoking non-root user inside a fresh real cgroup v2 scope.
# Root is used only by systemd to apply resource limits, not to run the application.
if [[ $(id -u) == 0 ]]; then echo "Run as a non-root user with systemd scope permission" >&2; exit 1; fi
node_bin="$(command -v node)"
env_args=("HOME=$HOME" "PATH=$PATH")
if [[ -n ${PLAYWRIGHT_BROWSERS_PATH:-} ]]; then env_args+=("PLAYWRIGHT_BROWSERS_PATH=$PLAYWRIGHT_BROWSERS_PATH"); fi
if [[ -n ${GITHUB_SHA:-} ]]; then env_args+=("GITHUB_SHA=$GITHUB_SHA"); fi
exec sudo -n systemd-run --scope --quiet --collect -p CPUQuota=200% -p MemoryMax=4294967296 -p MemorySwapMax=0 -- /usr/bin/sudo -n -u "#$(id -u)" -- /usr/bin/env "${env_args[@]}" "$node_bin" scripts/benchmark-local.mjs --target
