#!/usr/bin/env bash
# Copies the shared game menu (hud/) and lobby (lobby/), the sources of truth, into every game's
# vendor folder. .github/workflows/hud-lobby.yml fails when a copy is out of date.
# The games' own menu.d.ts / lobby.d.ts / report.d.ts (maze, raid) are not touched.
# The games' `npm run hud:import` / `lobby:import` copy a fixed file list; this script is the one
# that also picks up new files (hud icons), so run it after every change in hud/ or lobby/.
set -euo pipefail
cd "$(dirname "$0")/.."

HUD_FILES=(hud/menu.js hud/menu.css hud/panel.png hud/README.md hud/ico_*.png)
LOBBY_FILES=(lobby/lobby.js lobby/report.js lobby/lobby.css lobby/panel.png lobby/README.md lobby/ico_*.png)

# survivor, siege, moba, lords keep vendor/ under client/, maze and raid under src/, cards and gaul at their root
for d in games/survivor/client games/siege/client games/moba/client games/lords/client games/raid/src games/maze/src games/cards games/gaul; do
  mkdir -p "$d/vendor/puddlehold-hud"
  cp "${HUD_FILES[@]}" "$d/vendor/puddlehold-hud/"
done
for d in games/survivor/client games/siege/client games/moba/client games/lords/client games/raid/src games/maze/src games/gaul; do
  mkdir -p "$d/vendor/puddlehold-lobby"
  cp "${LOBBY_FILES[@]}" "$d/vendor/puddlehold-lobby/"
done
echo "hud copied into 8 games, lobby into 7 games"
