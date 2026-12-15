#!/usr/bin/env bash
# Copies the shared music (music/tunes.js, source of truth) into every game's vendor folder.
# .github/workflows/music.yml fails when a copy is out of date.
set -euo pipefail
cd "$(dirname "$0")/.."
for d in games/survivor/client games/siege/client games/moba/client games/lords/client games/cards games/gaul; do
  mkdir -p "$d/vendor/puddlehold-music"
  cp music/tunes.js "$d/vendor/puddlehold-music/"
done
for d in games/raid/src games/maze/src; do
  mkdir -p "$d/vendor/puddlehold-music"
  cp music/tunes.js music/tunes.d.ts "$d/vendor/puddlehold-music/"
done
echo "music copied into 8 games"
