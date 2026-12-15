"""Shop icon of the scarecrow ward: the ward sprite from pixel-sprites.py in the wooden frame of
the painted item icons. The painted icons come from a ChatGPT sheet that has no scarecrow; the
shop used an emoji instead, and nothing may be drawn by code (revision 11.11.2026).

Usage: python3 scripts/item-scarecrow.py client/assets/herpderp
Writes item_scarecrow.png and its manifest entry ("own": "pixel", kept by manifest rebuilds).
"""
import importlib.util
import json
import math
import os
import sys

from PIL import Image

spec = importlib.util.spec_from_file_location('pixel', os.path.join(os.path.dirname(__file__), 'pixel-sprites.py'))
px = importlib.util.module_from_spec(spec)
spec.loader.exec_module(px)

N = 46  # art pixels; doubled like every HerpDerp sprite, about the size of the painted icons
WOOD = [(220, 104, 6), (190, 80, 5), (130, 56, 4)]  # outer to inner, sampled from item_cowl
PAPER = [(255, 228, 133), (252, 212, 112), (248, 192, 92)]  # centre to corners
RIVET = dict(hi=(244, 244, 252), lt=(222, 224, 240), dk=(150, 156, 184), dot=(64, 66, 84))
SHIRT = (120, 150, 200)  # the ward wears its team colour; the shop shows a neutral blue


def frame():
    a = px.Art(N, N)
    c = (N - 1) / 2
    for y in range(4, N - 4):
        for x in range(4, N - 4):
            d = math.hypot(x - c, y - c) / c
            a.set(x, y, PAPER[0] if d < 0.6 else PAPER[1] if d < 0.9 else PAPER[2])
    for i, col in enumerate(WOOD):
        lo, hi = 1 + i, N - 2 - i
        a.rect(lo, lo, hi, lo, col)
        a.rect(lo, hi, hi, hi, col)
        a.rect(lo, lo, lo, hi, col)
        a.rect(hi, lo, hi, hi, col)
    a.rect(4, 4, N - 5, 4, px.INK)
    a.rect(4, N - 5, N - 5, N - 5, px.INK)
    a.rect(4, 4, 4, N - 5, px.INK)
    a.rect(N - 5, 4, N - 5, N - 5, px.INK)
    return a


def rivets(a):
    for x0 in (1, N - 7):
        for y0 in (1, N - 7):
            a.rect(x0, y0, x0 + 5, y0 + 5, px.INK)
            a.rect(x0 + 1, y0 + 1, x0 + 4, y0 + 4, RIVET['lt'])
            a.rect(x0 + 1, y0 + 1, x0 + 3, y0 + 1, RIVET['hi'])
            a.rect(x0 + 1, y0 + 1, x0 + 1, y0 + 3, RIVET['hi'])
            a.rect(x0 + 4, y0 + 2, x0 + 4, y0 + 4, RIVET['dk'])
            a.rect(x0 + 2, y0 + 4, x0 + 4, y0 + 4, RIVET['dk'])
            a.rect(x0 + 2, y0 + 2, x0 + 3, y0 + 3, RIVET['dot'])


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    dst = sys.argv[1]
    px.GROUPS['scarecrow']()
    arts = {k: art for k, art, _, _ in px.OUT}
    body, shirt = arts['scarecrow'], arts['scarecrowShirt']
    icon = frame()
    # hat to shirt hem (rows 0..31 of the ward) centred in the paper, the post runs out of the frame
    dx, dy = (N - body.w) // 2, 4 + (N - 8 - 32) // 2
    for src, tint in ((body, None), (shirt, SHIRT)):
        for y in range(src.h):
            for x in range(src.w):
                p = src.get(x, y)
                tx, ty = x + dx, y + dy
                if not p[3] or not (5 <= tx < N - 5 and 5 <= ty < N - 5):
                    continue
                if tint and p[:3] != px.INK[:3]:
                    p = tuple(round(p[i] * tint[i] / 255) for i in range(3)) + (255,)
                icon.set(tx, ty, p)
    rivets(icon)
    icon.outline()
    big = icon.im.resize((N * px.SS, N * px.SS), Image.NEAREST)
    big.save(os.path.join(dst, 'item_scarecrow.png'))
    path = os.path.join(dst, 'manifest.json')
    manifest = json.load(open(path))
    manifest['item_scarecrow'] = {'w': big.width, 'h': big.height, 'ax': big.width // 2, 'ay': big.height - 4, 'left': False,
                                  'ss': px.SS, 'ss0': px.SS, 'file': 'item_scarecrow.png', 'own': 'pixel', 'hq': True}
    with open(path, 'w') as f:
        json.dump(manifest, f, indent=1)
        f.write('\n')
    print(f'item_scarecrow {big.width}x{big.height} -> {dst}')


if __name__ == '__main__':
    main()
