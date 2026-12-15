#!/usr/bin/env bash
# Raid and Wanderjahre live on in "Lande unter": the raid build is published at /landeunter/,
# and the old addresses (/raid/, /wanderjahre/, /survivor/wanderjahre/) become redirects that
# keep ?query and #hash. Saves stay where they are: same origin, same browser storage.
# Usage: scripts/lande-unter.sh <site dir>   (run after the games and scripts/phone-games.sh)
set -euo pipefail
site="$1"

if [ ! -f "$site/raid/index.html" ]; then
  # No raid build (save secret missing): leave every address as it is.
  echo "::warning::no raid build, /landeunter/ is not published"
  exit 0
fi
test ! -e "$site/landeunter" || { echo "::error::$site/landeunter already exists"; exit 1; }
mv "$site/raid" "$site/landeunter"

redirect() {
  mkdir -p "$site/$1"
  cat > "$site/$1/index.html" <<'EOF'
<!doctype html>
<html><head><meta charset="utf-8">
<title>Puddlehold: Lande unter</title>
<meta http-equiv="refresh" content="0; url=/landeunter/">
<link rel="canonical" href="https://puddlehold.com/landeunter/">
<script>location.replace('/landeunter/' + location.search + location.hash);</script>
</head><body><a href="/landeunter/">puddlehold.com/landeunter/</a></body></html>
EOF
}

redirect raid
for d in wanderjahre survivor/wanderjahre; do
  # The prototype's page is replaced; its assets may stay, nothing links to them any more.
  if [ -d "$site/$d" ]; then redirect "$d"; fi
done
