#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [[ -z ${IN_NIX_SHELL:-} ]]; then
  exec nix develop -c bash ./dev.sh
fi

export OWNHOST_DATA_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/ownhost-dev"
export NEXT_TELEMETRY_DISABLED=1 ASTRO_TELEMETRY_DISABLED=1 OWNHOST_DEV_DOCS=1

[[ -x packages/web/node_modules/.bin/vite || -x node_modules/.bin/vite ]] || bun install --frozen-lockfile --linker hoisted --ignore-scripts
[[ -x cloud/node_modules/.bin/next && -d cloud/node_modules/@fontsource/jersey-10 ]] || npm --prefix cloud ci
[[ -x site/node_modules/.bin/astro ]] || npm --prefix site ci

if [[ ! -f $OWNHOST_DATA_DIR/ownhost.sqlite ]]; then
  echo "Setting up the local dashboard in $OWNHOST_DATA_DIR"
  bun packages/cli/index.ts init
fi

children=()
cleanup() {
  trap - INT TERM
  for pid in "${children[@]}"; do kill -TERM "$pid" 2>/dev/null || true; done
  wait
}
trap cleanup EXIT
trap 'exit 130' INT TERM

OWNHOST_DEV_WEB=1 bun packages/cli/index.ts runtime &
children+=("$!")
(
  export PATH="$PWD/packages/web/node_modules/.bin:$PWD/node_modules/.bin:$PATH"
  cd packages/web
  exec vite --port 5173
) &
children+=("$!")
(cd site && exec node_modules/.bin/astro dev --ignore-lock --host 127.0.0.1 --port 4321) &
children+=("$!")
(cd cloud && exec node_modules/.bin/next dev --hostname 127.0.0.1 --port 3000) &
children+=("$!")

printf '\nDashboard: http://127.0.0.1:5173\nPublic site: http://127.0.0.1:3000\nDocs: http://127.0.0.1:4321/docs/\nCtrl+C stops both servers.\n\n'
wait -n
