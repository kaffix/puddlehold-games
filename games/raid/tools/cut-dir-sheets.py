#!/usr/bin/env python3
"""Cuts the ChatGPT direction sheets of Lande unter's people (revision 11.11.2026: Hökerhans,
the smith and the pickpocket stood the same way whatever way they faced).

    python3 tools/cut-dir-sheets.py [treasurer smithmaster thief]
    python3 tools/add-gpt-atlas.py treasurer smithmaster thief

Each sheet art/chatgpt-raid/dir/<fig>_<view>.png (view s, se, ne, n) is 1536x1024 with 3 rows,
walk 8, hit 2, idle 4, like the hero sheets in heroes-dir. Frames keep their raw pixels; `ss`
makes the standing figure as tall as the figure's own side view (scripts/extra/<fig>_idle*).
Output: scripts/extra/<fig>_<view>_<anim><n>.png plus manifest entries. The renderer picks
<fig>_<view>_walk/idle for those facings and keeps the side frames for e, w and the actions.
"""
import importlib.util
import json
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
SRC = os.path.join(ROOT, 'art', 'chatgpt-raid', 'dir')
OUT = os.path.join(ROOT, 'scripts', 'extra')

spec = importlib.util.spec_from_file_location('cut', os.path.join(HERE, 'cut-gpt-sheets.py'))
cut = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cut)

FIGS = ['treasurer', 'smithmaster', 'thief']
VIEWS = ['s', 'se', 'ne', 'n']
ROWS = [('walk', 8), ('hit', 2), ('idle', 4)]
ALPHA = 128  # figure pixels are ~250; the haze some sheets carry stays below this


def main():
    figs = sys.argv[1:] or FIGS
    path = os.path.join(OUT, 'manifest.json')
    with open(path) as f:
        manifest = json.load(f)
    for fig in figs:
        side_h = float(np.median([m['h'] / m['ss'] for k, m in manifest.items() if k.startswith(f'{fig}_idle')]))
        for view in VIEWS:
            src = os.path.join(SRC, f'{fig}_{view}.png')
            pre = f'{fig}_{view}_'
            for k in [k for k in manifest if k.startswith(pre)]:
                del manifest[k]
                p = os.path.join(OUT, f'{k}.png')
                if os.path.exists(p):
                    os.remove(p)
            if not os.path.exists(src):
                print(f'{fig}_{view}: no sheet')
                continue
            a = cut.key_haze(np.array(Image.open(src).convert('RGBA')))
            a[..., 3][a[..., 3] <= ALPHA] = 0
            rows, cut.ROWS = cut.ROWS, ROWS
            try:
                boxes = cut.frames_of(a)
            finally:
                cut.ROWS = rows
            frames = {}
            for anim, bs in boxes.items():
                for i, (x0, y0, x1, y1) in enumerate(bs):
                    img = cut.edge_splinters(a[y0:y1, x0:x1].copy())
                    ys, xs = np.nonzero(img[..., 3] > 8)
                    frames[f'{pre}{anim}{i + 1}'] = img[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
            idle_h = [im.shape[0] for k, im in frames.items() if k.startswith(f'{pre}idle')]
            ss = round(float(np.median(idle_h)) / side_h, 3)
            for k, img in frames.items():
                ax, ay = cut.foot_anchor(img, False)
                Image.fromarray(img).save(os.path.join(OUT, f'{k}.png'), optimize=True)
                manifest[k] = {'w': int(img.shape[1]), 'h': int(img.shape[0]), 'ax': ax, 'ay': ay, 'left': False, 'ss': ss}
            print(f'{fig}_{view:2s} ss={ss:5.2f} frames={len(frames)}')
    with open(path, 'w') as f:
        json.dump(manifest, f, indent=1, sort_keys=True)


if __name__ == '__main__':
    main()
