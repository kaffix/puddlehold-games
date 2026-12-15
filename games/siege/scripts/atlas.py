#!/usr/bin/env python3
"""Packs a sprite set into a few atlas sheets so the client loads sheets, not 1000+ files.

    python3 scripts/atlas.py herpderp

Reads client/assets/<set>/manifest.json plus manifest.lod.json (zoom-step variants from
scripts/lod.py, when built; and the fallback set's manifest for the keys the set lacks) and
writes client/assets/<set>/atlas.json plus atlas-<hash>-<n>.webp (lossless; the 1x variants
are dense pixel noise that PNG packs at twice the size). The hash covers every packed sprite,
so a browser never reuses a stale sheet after a redraw. The sheets are build output (gitignored): the Pages workflow and `npm run atlas` create them;
without them the client falls back to the single files. A locally built atlas is not
rebuilt on its own: after changing sprites run this again or delete atlas.json, or the
client keeps showing the old packed pixels.

Figure sheets (one figure per sheet run, see scripts/v6.py) are named by their content,
v6-<hash>.webp, and marked `shared` in atlas.json where puddlehold.com/v6/ holds the same
sprites, so every game loads them from one place. With --v6 the script also writes v6.json,
the list of figure sheets the main site mirrors to /v6/.
"""
import argparse
import hashlib
import io
from concurrent.futures import ProcessPoolExecutor
import json
import os
import sys

from PIL import Image

from v6 import fetch_figures, figure_group, shared_groups, sheet_name, sprite_hash

SHEET = 2048  # safe texture size on old phones; a sprite taller than this cannot be packed
PAD = 1       # transparent gap so neighbouring sprites never bleed into each other

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'client', 'assets')


def load_set(name):
    base = os.path.join(ROOT, name)
    with open(os.path.join(base, 'manifest.json')) as f:
        manifest = json.load(f)
    # zoom-step variants (scripts/lod.py), when they were built
    lod = os.path.join(base, 'manifest.lod.json')
    if os.path.exists(lod):
        with open(lod) as f:
            manifest.update(json.load(f))
    return base, manifest


def sprite_entries(name, fallback):
    base, manifest = load_set(name)
    entries = [(key, m, os.path.join(base, m.get('file') or f'{key}.png'), name) for key, m in manifest.items()]
    if fallback:
        fbase, fmanifest = load_set(fallback)
        entries += [(key, m, os.path.join(fbase, m.get('file') or f'{key}.png'), fallback)
                    for key, m in fmanifest.items() if key not in manifest]
    return base, entries


def group_of(key, keys):
    """Sheets are packed per group so the client can fetch a figure's frames on demand and
    share them with the other games: a figure's frames (and, apart, its zoom-step variants) are
    a group of their own (scripts/v6.py), everything else (ground, buildings, props, fx) is
    `world`."""
    return figure_group(key, keys) or 'world'


def pack(entries):
    """Shelf packing per group: sprites sorted by height fill rows left to right, rows stack
    in sheets; a sheet never holds two groups. Returns the sheets, each tagged with its group,
    and the placement of every key."""
    keys = {e[0] for e in entries}
    sheets, placed = [], {}
    order = sorted(entries, key=lambda e: (group_of(e[0], keys), -e[1]['h'], -e[1]['w'], e[0]))
    cur = None
    for key, m, path, src in order:
        w, h = m['w'], m['h']
        if w + 2 * PAD > SHEET or h + 2 * PAD > SHEET:
            sys.exit(f'{key}: {w}x{h} does not fit a {SHEET} px sheet')
        group = group_of(key, keys)
        if cur is None or cur.group != group or not cur.place(key, w, h):
            cur = Sheet(len(sheets), group)
            sheets.append(cur)
            cur.place(key, w, h)
        placed[key] = (cur.index, *cur.pos[key])
    return sheets, placed


class Sheet:
    def __init__(self, index, group):
        self.index, self.group, self.pos = index, group, {}
        self.x = self.y = self.row_h = PAD
        # extent in use, so a sheet is saved no larger than its sprites need: decoded, a full
        # 2048 px sheet is 16 MB whatever it holds, and the client keeps every sheet decoded
        self.used = (0, 0)

    def place(self, key, w, h):
        if self.x + w + PAD > SHEET:
            self.x, self.y, self.row_h = PAD, self.y + self.row_h + PAD, 0
        if self.y + h + PAD > SHEET:
            return False
        self.pos[key] = (self.x, self.y)
        self.x += w + PAD
        self.row_h = max(self.row_h, h)
        self.used = (max(self.used[0], self.x), max(self.used[1], self.y + h + PAD))
        return True


def encode_sheet(job):
    im, hq = job
    if hq:
        # one figure per sheet: 256 colours keep the raw-sheet look (scripts/recut.py) at a
        # fraction of the truecolour size
        im = im.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).convert('RGBA')
    buf = io.BytesIO()
    im.save(buf, 'WEBP', lossless=True, quality=100, method=4)
    return buf.getvalue()


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('set')
    ap.add_argument('--fallback', help='set whose sprites fill the keys this set lacks')
    ap.add_argument('--v6', action='store_true', help='also write v6.json (figure sheets for puddlehold.com/v6/)')
    args = ap.parse_args()
    base, entries = sprite_entries(args.set, args.fallback)
    sheets, placed = pack(entries)
    digest = hashlib.sha1()
    images = [Image.new('RGBA', (SHEET, SHEET), (0, 0, 0, 0)) for _ in sheets]
    sprites = {}
    hq = set()
    keys = {e[0] for e in entries}
    figures = {}
    for key, m, path, src in sorted(entries, key=lambda e: e[0]):
        with open(path, 'rb') as f:
            data = f.read()
        digest.update(key.encode()); digest.update(data)
        im = Image.open(path).convert('RGBA')
        if im.size != (m['w'], m['h']):
            im = im.resize((m['w'], m['h']), Image.NEAREST)
        n, x, y = placed[key]
        images[n].paste(im, (x, y))
        if m.get('hq'):
            hq.add(n)
        entry = {'a': n, 'x': x, 'y': y, 'w': m['w'], 'h': m['h'], 'set': src}
        for k in ('ax', 'ay', 'ss', 'ss0', 'left', 'smooth'):
            if k in m:
                entry[k] = m[k]
        sprites[key] = entry
        g = figure_group(key, keys)
        if g:
            figures.setdefault(g, {})[key] = sprite_hash(path, m)
    tag = digest.hexdigest()[:10]
    for old in os.listdir(base):
        if old.startswith(('atlas-', 'v6-')) and old.endswith(('.png', '.webp')):
            os.remove(os.path.join(base, old))
    images = [im.crop((0, 0, min(SHEET, sh.used[0]), min(SHEET, sh.used[1]))) for im, sh in zip(images, sheets)]
    with ProcessPoolExecutor() as pool:
        blobs = list(pool.map(encode_sheet, [(im, n in hq) for n, im in enumerate(images)]))
    # world sheets carry the set's hash, figure sheets their own content (equal everywhere)
    files = [sheet_name(b) if sh.group != 'world' else f'atlas-{tag}-{n}.webp' for n, (b, sh) in enumerate(zip(blobs, sheets))]
    for name, b in zip(files, blobs):
        with open(os.path.join(base, name), 'wb') as f:
            f.write(b)
    groups = {}
    for sh in sheets:
        groups.setdefault(sh.group, []).append(sh.index)
    atlas = {'sheet': SHEET, 'files': files, 'groups': groups, 'sprites': sprites}
    shared = shared_groups(figures, fetch_figures())
    if shared:
        atlas['shared'] = shared
    with open(os.path.join(base, 'atlas.json'), 'w') as f:
        json.dump(atlas, f, separators=(',', ':'))
    if args.v6:
        v6 = {}
        for g, which in groups.items():
            # zoom-step variants stay with each game: Siege stores them lossless, which would
            # cost a game with lossy copies of its own several times their bytes
            if g == 'world' or '@' in g:
                continue
            local = {n: i for i, n in enumerate(which)}
            v6[g] = {'files': [files[n] for n in which],
                     'sprites': {k: {'a': local[sprites[k]['a']], 'x': sprites[k]['x'], 'y': sprites[k]['y'], 'h': figures[g][k]}
                                 for k in figures[g]}}
        with open(os.path.join(base, 'v6.json'), 'w') as f:
            json.dump({'groups': v6}, f, separators=(',', ':'))
    total = sum(os.path.getsize(os.path.join(base, n)) for n in files)
    print(f'{args.set}: {len(sprites)} sprites in {len(files)} sheets ({len(groups)} groups), {total // 1024} KB, {len(shared)} groups shared via /v6/')


if __name__ == '__main__':
    main()
