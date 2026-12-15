#!/usr/bin/env python3
"""Adds Siege HerpDerp figures to the committed atlas without rebuilding the rest (like
tools/add-gpt-atlas.py does for the ChatGPT figures). A full scripts/build-atlas.py run packs
them too once they are listed in scripts/sprites.json.

    python3 tools/add-siege-atlas.py /path/to/siege/client/assets/herpderp catapult
"""
import json
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'assets', 'atlas')
SHEET, PAD = 2048, 1
sys.path.insert(0, os.path.join(HERE, '..', 'scripts'))
from v6 import fetch_figures, shared_groups, sprite_hash  # noqa: E402


def main():
    src, figs = sys.argv[1], sys.argv[2:]
    with open(os.path.join(src, 'manifest.json')) as f:
        manifest = json.load(f)
    with open(os.path.join(OUT, 'atlas.json')) as f:
        atlas = json.load(f)
    files, sprites = atlas['files'], atlas['sprites']
    for fig in figs:
        for k in [k for k, s in sprites.items() if s['g'] == fig]:
            del sprites[k]
        for name in [n for n in files if n and n.startswith(f'{fig}-')]:
            os.remove(os.path.join(OUT, name))
            files[files.index(name)] = None
        keys = sorted(k for k in manifest if k.startswith(fig + '_'))
        if not keys:
            sys.exit(f'figure {fig} not found')
        imgs = sorted(((k, Image.open(os.path.join(src, f'{k}.png')).convert('RGBA')) for k in keys), key=lambda t: -t[1].height)
        placed, x, y, row_h, no = [], 0, 0, 0, 0

        def flush():
            nonlocal placed, no
            if not placed:
                return
            w = max(px + im.width for _, im, px, _ in placed)
            h = max(py + im.height for _, im, _, py in placed)
            sheet = Image.new('RGBA', (w, h), (0, 0, 0, 0))
            name = f'{fig}-{no}.webp'
            files.append(name)
            for k, im, px, py in placed:
                sheet.paste(im, (px, py))
                m = manifest[k]
                sprites[k] = {'f': len(files) - 1, 'g': fig, 'x': px, 'y': py, 'w': im.width, 'h': im.height,
                              'ax': m['ax'], 'ay': m['ay'], 'ss': m['ss'], 'left': m.get('left', False)}
            # lossy colour with exact alpha, as scripts/build-atlas.py packs the same figures
            sheet.save(os.path.join(OUT, name), 'WEBP', quality=90, alpha_quality=100, method=6)
            no += 1
            placed = []

        for k, im in imgs:
            if x + im.width > SHEET:
                x, y, row_h = 0, y + row_h + PAD, 0
            if y + im.height > SHEET:
                flush()
                x, y, row_h = 0, 0, 0
            placed.append((k, im, x, y))
            x += im.width + PAD
            row_h = max(row_h, im.height)
        flush()
        print(fig, len(keys))
    # Figures the /v6/ sheets hold byte for byte load from there, as after a full build
    # (V6_URL may name a local copy of figures.json, V6_URL=off skips it).
    hashes = {fig: {k: sprite_hash(os.path.join(src, f'{k}.png'), manifest[k]) for k in manifest if k.startswith(fig + '_')} for fig in figs}
    shared = atlas.get('shared', {})
    for fig in figs:
        shared.pop(fig, None)
    shared.update(shared_groups(hashes, fetch_figures()))
    if shared:
        atlas['shared'] = shared
    keep = [n for n in files if n]
    remap = {i: keep.index(n) for i, n in enumerate(files) if n}
    for s in sprites.values():
        s['f'] = remap[s['f']]
    atlas['files'] = keep
    with open(os.path.join(OUT, 'atlas.json'), 'w') as f:
        json.dump(atlas, f, separators=(',', ':'))


if __name__ == '__main__':
    main()
