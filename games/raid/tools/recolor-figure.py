#!/usr/bin/env python3
"""Recoloured copies of Siege HerpDerp figures for Raid's own people (revision 11.11.2026).

Friendly folk must not wear an enemy figure, and two people in one place need two looks. A
variant keeps every frame, anchor and pixel of its source figure and only swaps one colour
range. Output: scripts/extra/<variant>_*.png plus their manifest entries. Pack them with
`tools/add-gpt-atlas.py <variant>` (or a full scripts/build-atlas.py run).

    python3 tools/recolor-figure.py /path/to/siege/client/assets/herpderp abbot
"""
import json
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
EXTRA = os.path.join(HERE, '..', 'scripts', 'extra')

# variant: source figure, the hue range (degrees), minimum saturation and value range (0-255)
# that is swapped, and the new hue, saturation and value factor. Outlines (dark), skin and hair
# (light) and the gold belt (bright) lie outside the range and stay.
VARIANTS = {
    # Abbot Paunch: the old brother of Brother Kaspar and Brother Hops (vill3) in a slate habit.
    'abbot': {'src': 'vill3', 'hue': (5, 40), 'sat': 0.45, 'val': (40, 175), 'to': (220, 0.22, 0.7)},
}


def hsv(rgb):
    a = rgb.astype(np.float64) / 255
    mx, mn = a.max(-1), a.min(-1)
    d = mx - mn
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    h = np.zeros_like(mx)
    on = d > 0
    rm = on & (mx == r)
    gm = on & (mx == g) & ~rm
    bm = on & ~rm & ~gm
    h[rm] = ((g - b)[rm] / d[rm]) % 6
    h[gm] = (b - r)[gm] / d[gm] + 2
    h[bm] = (r - g)[bm] / d[bm] + 4
    s = np.where(mx > 0, d / np.maximum(mx, 1e-9), 0)
    return h * 60, s, mx * 255


def rgb(h, s, v):
    v = v / 255
    c = v * s
    x = c * (1 - np.abs((h / 60) % 2 - 1))
    z = np.zeros_like(h)
    k = (h // 60).astype(int) % 6
    out = np.stack([np.choose(k, [c, x, z, z, x, c]), np.choose(k, [x, c, c, x, z, z]), np.choose(k, [z, z, x, c, c, x])], -1)
    return (out + (v - c)[..., None]) * 255


def recolor(im, v):
    a = np.array(im.convert('RGBA'))
    h, s, val = hsv(a[..., :3])
    m = (a[..., 3] > 0) & (h >= v['hue'][0]) & (h <= v['hue'][1]) & (s >= v['sat']) & (val >= v['val'][0]) & (val <= v['val'][1])
    th, ts, tk = v['to']
    new = rgb(np.full_like(h, th), np.full_like(s, ts), val * tk)
    a[m, :3] = np.clip(np.round(new[m]), 0, 255).astype(np.uint8)
    return Image.fromarray(a, 'RGBA')


def main():
    src, names = sys.argv[1], sys.argv[2:] or list(VARIANTS)
    with open(os.path.join(src, 'manifest.json')) as f:
        siege = json.load(f)
    path = os.path.join(EXTRA, 'manifest.json')
    with open(path) as f:
        manifest = json.load(f)
    for name in names:
        v = VARIANTS[name]
        for k in [k for k in manifest if k.startswith(name + '_')]:
            del manifest[k]
            os.remove(os.path.join(EXTRA, f'{k}.png'))
        keys = sorted(k for k in siege if k.startswith(v['src'] + '_'))
        for k in keys:
            out = name + k[len(v['src']):]
            recolor(Image.open(os.path.join(src, f'{k}.png')), v).save(os.path.join(EXTRA, f'{out}.png'), optimize=True)
            m = siege[k]
            manifest[out] = {'ax': m['ax'], 'ay': m['ay'], 'h': m['h'], 'left': bool(m.get('left', False)), 'ss': m['ss'], 'w': m['w']}
        print(name, len(keys))
    with open(path, 'w') as f:
        json.dump(manifest, f, indent=1, sort_keys=True)


if __name__ == '__main__':
    main()
