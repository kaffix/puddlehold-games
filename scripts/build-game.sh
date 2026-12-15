#!/usr/bin/env bash
# Tests and builds one game from games/<name>/ into games/<name>/dist/.
# Each case repeats the steps of that game's former Pages workflow in its own repo,
# so the published files stay the same as before the move.
set -euo pipefail
game="$1"
cd "$(dirname "$0")/../games/$game"

case "$game" in
  survivor)
    npm run check
    npm test
    pip install -q pillow
    npm run atlas
    npm run build:static
    ;;
  siege)
    npm ci
    npm run check
    npm test
    # pinned: shared figure sheets are named by their bytes, so a rebuild must encode them alike
    pip install -q pillow==12.3.0 numpy scipy
    npm run sprites:lod
    npm run atlas
    node scripts/build-static.js
    node ../../scripts/stamp-modules.mjs dist
    ;;
  lords)
    npm ci
    npm run check
    npm test
    pip install -q pillow==12.3.0 numpy
    node scripts/build-static.js
    node ../../scripts/stamp-modules.mjs dist
    ;;
  moba)
    npm ci
    npm run check
    npm test
    pip install -q pillow numpy scipy
    npm run sprites:lod
    npm run atlas
    node scripts/build-static.js
    node ../../scripts/stamp-modules.mjs dist
    ;;
  raid)
    npm ci
    npm run typecheck
    npm test
    pip install -q numpy pillow
    python3 tools/size-check.py
    # MUMPITZ_SAVE_SECRET comes from the environment; keyed saves only stay valid with the same value.
    # Pull requests get no secrets: their check build uses the dev key and is never published.
    if [ -z "${MUMPITZ_SAVE_SECRET:-}" ] && [ "${CHECK_BUILD:-}" = 1 ]; then
      env -u CI npx vite build
    elif [ -z "${MUMPITZ_SAVE_SECRET:-}" ]; then
      # Without the real key a published build would break every keyed save, so raid is left
      # out and keeps coming from its former repo until the secret is set here.
      echo "::warning::MUMPITZ_SAVE_SECRET is not set: raid is not published from this repo"
      rm -rf dist
      exit 0
    else
      npx vite build
    fi
    ;;
  maze)
    npm ci
    npm test
    # published at /zaun/ (Zaunwacht grew out of Maze); /maze/ is a redirect in the site root
    BASE=/zaun/ npm run build
    ;;
  gaul)
    # probe without a build step: tests, then the page and its files as they are
    node --test test/sim.test.mjs test/gangs.test.mjs test/vehicles.test.mjs test/jobs.test.mjs test/news.test.mjs test/stud.test.mjs test/riot.test.mjs test/classic.test.mjs test/multi.test.mjs test/lands.test.mjs
    rm -rf dist && mkdir dist && cp -r index.html css js assets vendor dist/
    node ../../scripts/stamp-modules.mjs dist
    ;;
  cards)
    node --test test/engine.test.mjs test/reiche.test.mjs
    rm -rf dist && mkdir dist && cp -r index.html css js assets vendor dist/
    ;;
  *)
    echo "unknown game: $game" >&2
    exit 1
    ;;
esac
test -f dist/index.html
