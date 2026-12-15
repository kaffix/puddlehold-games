#!/usr/bin/env bash
# Gives each phone game its own top-level address (/gulp/ instead of /survivor/gulp/).
# The games stay in games/survivor/client/<name>/ because they share Survivor's sprites,
# menu skin and scripts. Each new page is the game's index.html with a <base> that points
# back at /survivor/<name>/, so every relative path resolves exactly as before.
# The old /survivor/<name>/ page becomes a redirect that keeps ?query and #hash.
# Usage: scripts/phone-games.sh <site dir>   (run after the survivor dist is in <site>/survivor)
set -euo pipefail
site="$1"
games="angeln brunnen gulp haufen heu hof hops kegeln rumpel sort stack stall stau village"
# Phone games that went into a bigger game: their old pages forward to the new address, without
# depending on the old folder or another game's build (Zaunwacht at /zaun/, Wanderjahre in Lande unter)
moved="zaun:/zaun/ wanderjahre:/landeunter/"

for g in $games; do
  src="$site/survivor/$g/index.html"
  test -f "$src" || { echo "::error::$src missing"; exit 1; }
  test ! -e "$site/$g" || { echo "::error::$site/$g already exists"; exit 1; }
  mkdir -p "$site/$g"
  # <base> must come before the first relative URL, so it goes right after <head>.
  sed "0,/<head>/s##<head>\n  <base href=\"/survivor/$g/\">#" "$src" > "$site/$g/index.html"
  grep -q "<base href=\"/survivor/$g/\">" "$site/$g/index.html"
  cat > "$src" <<EOF
<!doctype html>
<html><head><meta charset="utf-8">
<title>Puddlehold</title>
<meta http-equiv="refresh" content="0; url=/$g/">
<link rel="canonical" href="https://puddlehold.com/$g/">
<script>location.replace('/$g/' + location.search + location.hash);</script>
</head><body><a href="/$g/">puddlehold.com/$g/</a></body></html>
EOF
done

# /survivor/<name>/ always forwards; /<name>/ too, unless the new game lives there itself
for m in $moved; do
  g="${m%%:*}"; to="${m#*:}"
  pages="survivor/$g"
  [ "$to" = "/$g/" ] || pages="$pages $g"
  for p in $pages; do
    mkdir -p "$site/$p"
    cat > "$site/$p/index.html" <<EOF
<!doctype html>
<html><head><meta charset="utf-8">
<title>Puddlehold</title>
<meta http-equiv="refresh" content="0; url=$to">
<link rel="canonical" href="https://puddlehold.com$to">
<script>location.replace('$to' + location.search + location.hash);</script>
</head><body><a href="$to">puddlehold.com$to</a></body></html>
EOF
  done
done
