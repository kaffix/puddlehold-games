#!/usr/bin/env python3
"""Faction variants of the HerpDerp 9-slice panel and ability slot.

    python3 scripts/ui-themes.py      # writes client/assets/ui/{panel,slot}_<faction>.png

Only the brown tones are recoloured (by luminance against the base colour), so the ink
outline, the gold corner ornaments and the steel slot rim stay identical across factions.
"""
import colorsys, os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UI = os.path.join(ROOT, 'client/assets/herpderp/ui')
OUT = os.path.join(ROOT, 'client/assets/ui')
# name -> (source file, base colour, per-faction target colour, value range of the pixels to recolour)
# Panel targets must match --wood, slot targets --wood-dark in client/css/rts.css.
PIECES = {
    'panel': ('panel.png', (110, 63, 28), {'sultanate': (31, 107, 104), 'shogunate': (138, 40, 30)}, (0.3, 0.68)),
    'slot': ('slot.png', (57, 29, 11), {'sultanate': (15, 58, 57), 'shogunate': (42, 20, 20)}, (0.1, 0.3)),
}

def lum(c):
    return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]

def is_wood(r, g, b, vr):
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    return 0.03 < h < 0.1 and s > 0.45 and vr[0] < v < vr[1]

def main():
    os.makedirs(OUT, exist_ok=True)
    for piece, (fname, base, themes, vr) in PIECES.items():
        src = Image.open(os.path.join(UI, fname)).convert('RGBA')
        for fac, target in themes.items():
            im = src.copy()
            px = im.load()
            for y in range(im.height):
                for x in range(im.width):
                    r, g, b, a = px[x, y]
                    if a and is_wood(r, g, b, vr):
                        k = lum((r, g, b)) / lum(base)
                        px[x, y] = tuple(max(0, min(255, round(c * k))) for c in target) + (a,)
            im.save(os.path.join(OUT, '%s_%s.png' % (piece, fac)), optimize=True)
            print('wrote %s_%s.png' % (piece, fac))

if __name__ == '__main__':
    main()
