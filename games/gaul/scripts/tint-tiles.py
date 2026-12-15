#!/usr/bin/env python3
"""Ground textures of the other lands, tinted from Land I's HerpDerp textures (assets/tiles):
the Sultanat's paving is the cobble in warm sandstone, its gardens the lush grass gone olive.

    python3 scripts/tint-tiles.py
"""
import colorsys
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
T = os.path.join(ROOT, 'assets/tiles')
# new name: (source, hue in degrees, saturation scale, lightness scale, lightness lift, hue band or None)
TINT = {
    'paving': ('cobble', 33, 0.95, 1.05, 0.08, None),
    'redrock': ('darkstone', 20, 0.55, 1.25, 0.08, None),  # the rocky valley in warm red stone
    'oasis': ('lush', 78, 0.62, 0.92, 0.0, (60, 170)),  # flowers keep their colour
}


def tint(src, hue, sat, scale, lift, band):
    im = Image.open(os.path.join(T, f'tex_{src}.png')).convert('RGBA')
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
            if band and not (band[0] / 360 <= h <= band[1] / 360):
                continue
            r2, g2, b2 = colorsys.hls_to_rgb(hue / 360, min(0.95, l * scale + lift), min(1, max(s, 0.25) * sat))
            px[x, y] = (round(r2 * 255), round(g2 * 255), round(b2 * 255), a)
    return im


for name, args in TINT.items():
    tint(*args).save(os.path.join(T, f'tex_{name}.png'), optimize=True)
    print('tex_' + name)
