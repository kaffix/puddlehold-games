#!/usr/bin/env python3
"""Adds the ChatGPT figures (scripts/extra, from tools/cut-gpt-sheets.py) to the committed
atlas without rebuilding the rest. A full `scripts/build-atlas.py` run packs them too; this
keeps the other sheets and the /v6/ sharing untouched when no Siege checkout or puddlehold.com
is at hand.
"""
import importlib.util
import json
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
OUT = os.path.join(ROOT, 'public', 'assets', 'atlas')
EXTRA = os.path.join(ROOT, 'scripts', 'extra')
SHEET, PAD = 2048, 1

spec = importlib.util.spec_from_file_location('cut', os.path.join(HERE, 'cut-gpt-sheets.py'))
cut = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cut)
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
import pixelgrid  # noqa: E402


def main():
    figs = sys.argv[1:] or list(cut.TEMPLATE)
    with open(os.path.join(EXTRA, 'manifest.json')) as f:
        manifest = json.load(f)
    with open(os.path.join(OUT, 'atlas.json')) as f:
        atlas = json.load(f)
    files, sprites = atlas['files'], atlas['sprites']
    known = {s['g'] for s in sprites.values()} | set(figs)
    for fig in figs:
        # Drop an earlier build of this figure.
        for k in [k for k, s in sprites.items() if s['g'] == fig]:
            del sprites[k]
        for name in [n for n in files if n and n.startswith(f'{fig}-')]:
            os.remove(os.path.join(OUT, name))
            files[files.index(name)] = None
        # 'kunoichi' must not take the frames of 'kunoichi_lady'
        longer = [o for o in known if o != fig and o.startswith(fig + '_')]
        keys = sorted(k for k in manifest if k.startswith(fig + '_') and not any(k.startswith(o + '_') for o in longer))
        raw = {k: Image.open(os.path.join(EXTRA, f'{k}.png')).convert('RGBA') for k in keys}
        meta = {k: manifest[k] for k in keys}
        # Painted frames go onto the HerpDerp pixel grid (scripts/pixelgrid.py); hard ones stay.
        if pixelgrid.is_painted(list(raw.values())):
            done = pixelgrid.pixelate_group({k: (raw[k], manifest[k]) for k in keys})
            raw = {k: done[k][0] for k in keys}
            meta = {k: done[k][1] for k in keys}
        imgs = sorted(raw.items(), key=lambda t: -t[1].height)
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
                m = meta[k]
                sprites[k] = {'f': len(files) - 1, 'g': fig, 'x': px, 'y': py, 'w': im.width, 'h': im.height,
                              'ax': m['ax'], 'ay': m['ay'], 'ss': m['ss'], 'left': bool(m.get('left', False))}
            sheet.save(os.path.join(OUT, name), 'WEBP', quality=90, alpha_quality=100, method=4)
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
    # Removed sheets leave holes: renumber the file indices.
    keep = [n for n in files if n]
    remap = {i: keep.index(n) for i, n in enumerate(files) if n}
    for s in sprites.values():
        s['f'] = remap[s['f']]
    atlas['files'] = keep
    with open(os.path.join(OUT, 'atlas.json'), 'w') as f:
        json.dump(atlas, f, separators=(',', ':'))


if __name__ == '__main__':
    main()
