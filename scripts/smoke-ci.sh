#!/usr/bin/env bash
# Runs the browser smoke test (scripts/smoke.mjs) for one built game in CI.
# playwright-core is installed into a temp dir only (no package.json of the repo gets a new
# dependency) and drives the Chrome that the GitHub runner already has: no browser download.
# Usage: scripts/smoke-ci.sh <game>   (after scripts/build-game.sh <game>; survivor also checks the phone games)
set -euo pipefail
game="$1"
here="$(cd "$(dirname "$0")" && pwd)"

if [ ! -f "$here/../games/$game/dist/index.html" ]; then
  # raid without its save secret builds nothing (see build-game.sh) and is not published either
  echo "::warning::smoke $game: no dist, skipped"
  exit 0
fi

mods="$(mktemp -d)"
(cd "$mods" && npm init -y >/dev/null && npm i --no-save --no-audit --no-fund --loglevel=error playwright-core@1.63.0)
export SMOKE_MODULES="$mods"
export CHROME_PATH="${CHROME_PATH:-/usr/bin/google-chrome}"
status=0
node "$here/smoke.mjs" "$game" || { echo "::error::$game: browser smoke test failed"; status=1; }
# The phone games ship inside the Survivor build and go live with it (scripts/phone-games.sh).
if [ "$game" = survivor ]; then
  node "$here/smoke.mjs" phone || { echo "::error::phone games: browser smoke test failed"; status=1; }
fi
exit "$status"
