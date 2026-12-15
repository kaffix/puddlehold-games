#!/usr/bin/env python3
"""Packs the single-file sprite sets into a few atlas sheets for the static build, so the browser
loads 8 sheets instead of ~1600 single files.

    python3 scripts/build-atlas.py <assets-dir> [--keys keys.json]

For each set (lords, factions, rts, herpderp) it reads manifest.json and writes atlas.json plus
atlas_<n>.webp next to it. Pixels stay bit-exact (lossless WebP), except the `hq` figures, which
get lossy sheets of their own. Sheets are packed per group (HerpDerp v6, like Siege): one group
per figure, `world` for everything else, so a figure's frames sit on sheets of their own and the
client keeps one decoded bitmap per sheet instead of a canvas per sprite. --keys limits
the atlas to the sprite keys the client asks for (assets.js wantedSprites); without it every
manifest entry is packed.
Run by scripts/build-static.js on dist/, never on client/ (the atlas files are not committed).
"""
import argparse, json, os, sys
from PIL import Image

from v6 import fetch_figures, shared_groups, sprite_hash

SETS = ['lords', 'factions', 'rts', 'herpderp']
SHEET = 2048
PAD = 2  # transparent gap so linear filtering never bleeds into a neighbour


def group_of(key, keys):
    """A key whose prefix names a figure (its `_idle`, `_idle1` or `_s_idle1` is in the set) is in
    that figure's group, everything else is `world`. The longest such prefix wins, since Lords
    figure names may hold underscores (siege/scripts/atlas.py checks the first segment only)."""
    parts = key.split('_')
    for i in range(len(parts) - 1, 0, -1):
        seg = '_'.join(parts[:i])
        if any(f'{seg}{s}' in keys for s in ('_idle', '_idle1', '_s_idle1')):
            return seg
    return 'world'


def pack(sizes):
    """Shelf packing, tallest first. sizes: {key: (w, h)} -> ({key: (sheet, x, y)}, [(w, h)])."""
    order = sorted(sizes, key=lambda k: (-sizes[k][1], -sizes[k][0], k))
    place, sheets = {}, []
    x = y = shelf = 0
    for k in order:
        w, h = sizes[k]
        if not sheets or x + w > SHEET:
            x, y, shelf = 0, y + shelf + (PAD if shelf else 0), 0
        if not sheets or y + h > SHEET:
            sheets.append([0, 0])
            x = y = shelf = 0
        place[k] = (len(sheets) - 1, x, y)
        s = sheets[-1]
        s[0], s[1] = max(s[0], x + w), max(s[1], y + h)
        x += w + PAD
        shelf = max(shelf, h)
    return place, sheets


def save(sheet, path, lossy=False):
    if lossy:
        # figures re-cut from the raw sheets in full colour (`hq`): lossy colour shows no
        # artefacts at game size and is a fraction of the lossless bytes; alpha stays exact
        sheet.save(path, 'WEBP', quality=82, alpha_quality=100, method=6, exact=True)
        return
    # Lossless WebP: about half the bytes of the single PNGs and bit-exact pixels.
    sheet.save(path, 'WEBP', lossless=True, quality=100, method=6, exact=True)


def build(base, keys, figures_v6):
    mpath = os.path.join(base, 'manifest.json')
    if not os.path.exists(mpath):
        return
    manifest = json.load(open(mpath))
    images, sizes, paths = {}, {}, {}
    for key, m in manifest.items():
        if keys is not None and key not in keys:
            continue
        f = os.path.join(base, m.get('file') or f'{key}.png')
        if not os.path.exists(f):
            continue
        im = Image.open(f).convert('RGBA')
        if im.width > SHEET or im.height > SHEET:
            continue  # stays a single file
        images[key] = im
        sizes[key] = im.size
        paths[key] = f
    if not images:
        # an empty atlas keeps the client from probing a missing atlas.json (404 in the console)
        json.dump({'files': [], 'groups': {}, 'sprites': {}}, open(os.path.join(base, 'atlas.json'), 'w'))
        return
    # one run of sheets per group and quality (hq figures are stored lossy)
    runs = {}
    for k in sizes:
        runs.setdefault((group_of(k, sizes.keys()), bool(manifest[k].get('hq'))), []).append(k)
    place, dims, lossy, groups = {}, [], set(), {}
    for (group, hq), ks in sorted(runs.items()):
        gplace, gdims = pack({k: sizes[k] for k in ks})
        place.update({k: (a + len(dims), x, y) for k, (a, x, y) in gplace.items()})
        idx = list(range(len(dims), len(dims) + len(gdims)))
        groups.setdefault(group, []).extend(idx)
        if hq:
            lossy.update(idx)
        dims += gdims
    sheets = [Image.new('RGBA', d, (0, 0, 0, 0)) for d in dims]
    sprites = {}
    for key, (a, x, y) in place.items():
        im = images[key]
        sheets[a].paste(im, (x, y))
        sprites[key] = {**manifest[key], 'a': a, 'x': x, 'y': y, 'w': im.width, 'h': im.height}
    files = []
    for i, s in enumerate(sheets):
        name = f'atlas_{i}.webp'
        save(s, os.path.join(base, name), i in lossy)
        files.append(name)
    atlas = {'files': files, 'groups': groups, 'sprites': sprites}
    # figures puddlehold.com/v6/ holds byte for byte come from there (one cache for every game);
    # the own sheets above stay as the fallback
    figures = {}
    for k in sprites:
        g = group_of(k, sizes.keys())
        if g != 'world':
            figures.setdefault(g, {})[k] = sprite_hash(paths[k], manifest[k])
    shared = shared_groups(figures, figures_v6)
    if shared:
        atlas['shared'] = shared
    json.dump(atlas, open(os.path.join(base, 'atlas.json'), 'w'), separators=(',', ':'))
    total = sum(os.path.getsize(os.path.join(base, f)) for f in files)
    print(f'{os.path.basename(base)}: {len(sprites)} sprites -> {len(files)} sheets ({len(groups)} groups), {total / 1e6:.2f} MB, {len(shared)} groups shared via /v6/')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('assets')
    ap.add_argument('--keys')
    a = ap.parse_args()
    keys = set(json.load(open(a.keys))) if a.keys else None
    figures_v6 = fetch_figures()
    for s in SETS:
        build(os.path.join(a.assets, s), keys, figures_v6)


if __name__ == '__main__':
    sys.exit(main())
