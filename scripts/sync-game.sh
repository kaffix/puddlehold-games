#!/usr/bin/env bash
# Pulls new commits from a game's former repo (ledestru/<repo>, main) into games/<game>/,
# history included. Rewriting is deterministic, so commits already imported keep their ids
# and only the new ones arrive. Needs git-filter-repo (pip install git-filter-repo).
# Usage: scripts/sync-game.sh <game> [repo]
set -euo pipefail
game="$1"
repo="${2:-$game}"
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
git clone -q --no-checkout "https://github.com/ledestru/$repo" "$tmp/src"
(cd "$tmp/src" && git filter-repo --force --quiet --to-subdirectory-filter "games/$game" --tag-rename ":$game-")
git fetch -q "$tmp/src" main
git merge --no-edit FETCH_HEAD -m "chore: sync $game from ledestru/$repo"
