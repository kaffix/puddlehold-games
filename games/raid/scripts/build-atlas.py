#!/usr/bin/env python3
"""Packs the HerpDerp sprites Raid uses into lossless WebP atlas sheets.

    python3 scripts/build-atlas.py /path/to/siege/client/assets/herpderp

The HerpDerp set lives in the Puddlehold: Siege repo. Raid takes the keys listed in
scripts/sprites.json: one group per figure (fetched only when a mission needs it) plus the
`world` (ground, props), `fx` and `ui` groups. Output goes to public/assets/atlas/ and is
committed, so the game builds without a Siege checkout.

Figures that puddlehold.com/v6/ holds byte for byte (scripts/v6.py; V6_URL may name a local
copy of figures.json) are marked `shared`: the game loads them from /v6/sheets/, the copy
every Puddlehold game uses, and falls back to its own sheets.
"""
import json
import os
import re
import sys

from PIL import Image

from v6 import fetch_figures, shared_groups, sprite_hash
import pixelgrid

SHEET = 2048
PAD = 1
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'assets', 'atlas')


def main():
    src = sys.argv[1]
    with open(os.path.join(src, 'manifest.json')) as f:
        manifest = json.load(f)
    with open(os.path.join(HERE, 'sprites.json')) as f:
        spec = json.load(f)
    # Sprites drawn for Raid that Siege does not have.
    extra = os.path.join(HERE, 'extra')
    with open(os.path.join(extra, 'manifest.json')) as f:
        for k, m in json.load(f).items():
            manifest[k] = {**m, 'file': os.path.join(extra, f'{k}.png')}

    groups = {}
    for fig in spec['figures']:
        keys = [k for k in manifest if k.startswith(fig + '_')]
        if not keys:
            sys.exit(f'figure {fig} not found')
        groups[fig] = keys
    for group, patterns in spec['groups'].items():
        keys = []
        for pat in patterns:
            rx = re.compile('^' + pat.replace('*', '.*') + '$')
            hits = [k for k in manifest if rx.match(k)]
            if not hits:
                sys.exit(f'no sprite matches {pat}')
            keys += hits
        groups[group] = sorted(set(keys))

    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        os.remove(os.path.join(OUT, f))

    files, sprites, pixelated = [], {}, set()
    for group, keys in groups.items():
        imgs = []
        for k in keys:
            m = manifest[k]
            im = Image.open(os.path.join(src, m.get('file') or f'{k}.png')).convert('RGBA')
            imgs.append((k, m, im))
        # Painted ChatGPT groups go onto the HerpDerp pixel grid (scripts/pixelgrid.py).
        if pixelgrid.is_painted([im for _, _, im in imgs]):
            done = pixelgrid.pixelate_group({k: (im, m) for k, m, im in imgs})
            imgs = [(k, done[k][1], done[k][0]) for k, _, _ in imgs]
            pixelated.add(group)
        imgs.sort(key=lambda t: -t[2].height)
        sheet_items, x, y, row_h, sheet_no = [], 0, 0, 0, 0

        def flush():
            nonlocal sheet_items, sheet_no
            if not sheet_items:
                return
            w = max(px + im.width for _, _, im, px, py in sheet_items)
            h = max(py + im.height for _, _, im, px, py in sheet_items)
            sheet = Image.new('RGBA', (w, h), (0, 0, 0, 0))
            for k, m, im, px, py in sheet_items:
                sheet.paste(im, (px, py))
                sprites[k] = {
                    'f': len(files), 'g': group, 'x': px, 'y': py, 'w': im.width, 'h': im.height,
                    'ax': m.get('ax', im.width // 2), 'ay': m.get('ay', im.height),
                    'ss': m.get('ss', 2), 'left': bool(m.get('left', False)),
                }
            name = f'{group}-{sheet_no}.webp'
            # Lossy colour with exact alpha: about a third of the lossless size, no visible change
            # at game zoom (the sheets are drawn scaled down by `ss`).
            sheet.save(os.path.join(OUT, name), 'WEBP', quality=90, alpha_quality=100, method=6)
            files.append(name)
            sheet_no += 1
            sheet_items = []

        for k, m, im in imgs:
            if x + im.width > SHEET:
                x, y, row_h = 0, y + row_h + PAD, 0
            if y + im.height > SHEET:
                flush()
                x, y, row_h = 0, 0, 0
            sheet_items.append((k, m, im, x, y))
            x += im.width + PAD
            row_h = max(row_h, im.height)
        flush()

    atlas = {'files': files, 'sprites': sprites}
    # (an `extra` sprite's file is absolute; join keeps it)
    # A pixelated group differs from its source files: never swap in another game's copy of it.
    figures = {fig: {k: sprite_hash(os.path.join(src, manifest[k].get('file') or f'{k}.png'), manifest[k]) for k in groups[fig]}
               for fig in spec['figures'] if fig not in pixelated}
    shared = shared_groups(figures, fetch_figures())
    if shared:
        atlas['shared'] = shared
    with open(os.path.join(OUT, 'atlas.json'), 'w') as f:
        json.dump(atlas, f, separators=(',', ':'))
    total = sum(os.path.getsize(os.path.join(OUT, n)) for n in files)
    print(f'{len(sprites)} sprites, {len(files)} sheets, {total / 1e6:.1f} MB, {len(shared)} figures shared via /v6/')


if __name__ == '__main__':
    main()
