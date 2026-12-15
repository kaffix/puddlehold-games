#!/usr/bin/env python3
"""Draws the map mouse cursors in HerpDerp pixel style (fill + 1-px ink outline + hard shadow,
then exact 2x upscale). Output: src/assets/ui/cursor_{move,attack,aim}.png, 32x32 each.
Hotspots (in 2x pixels) are printed and must match src/style.css. Copied from ledestru/dotp so all Puddlehold games share one cursor."""
from pathlib import Path
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / 'src' / 'assets' / 'ui'
PAL = {
    'K': (18, 11, 5, 255),      # ink outline
    'W': (255, 246, 208, 255),  # highlight
    'G': (255, 208, 96, 255),   # gold
    'D': (192, 128, 32, 255),   # dark gold
    'S': (216, 222, 232, 255),  # steel
    's': (128, 138, 158, 255),  # steel shade
    'R': (214, 58, 42, 255),    # red
    'r': (138, 30, 20, 255),    # dark red
    'B': (110, 64, 30, 255),    # leather
}
SHADOW = (0, 0, 0, 110)
N = 16


def build(fill):
    """fill: dict (x, y) -> palette key. Adds 8-neighbour ink outline and a 1-px shadow."""
    px = {}
    for (x, y), c in fill.items():
        px[(x, y)] = c
    for (x, y) in list(fill):
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                q = (x + dx, y + dy)
                if q not in px:
                    px[q] = 'K'
    img = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    for (x, y) in px:  # shadow first, offset down-right
        if 0 <= x + 1 < N and 0 <= y + 1 < N and (x + 1, y + 1) not in px:
            img.putpixel((x + 1, y + 1), SHADOW)
    for (x, y), c in px.items():
        assert 0 <= x < N and 0 <= y < N, (x, y)
        img.putpixel((x, y), PAL[c])
    return img.resize((N * 2, N * 2), Image.NEAREST)


def rows(lines, ox=0, oy=0):
    out = {}
    for y, line in enumerate(lines):
        for x, c in enumerate(line):
            if c not in '. ':
                out[(x + ox, y + oy)] = c
    return out


def arrow():
    return rows([
        'W',
        'WG',
        'WGG',
        'WGGG',
        'WGGGG',
        'WGGGGG',
        'WGGGGGG',
        'WGGGGGGG',
        'WGGGGDDDD',
        'WGD.GG',
        'WD...GG',
        'D....GD',
        '......GD',
    ], 1, 1)


def sword():
    f = {}
    for i in range(1, 9):          # blade along the diagonal, tip top-left
        f[(i, i)] = 'W'
        if i > 1:
            f[(i, i - 1)] = 'S'
            f[(i - 1, i)] = 's'
    for k in range(-3, 4):          # cross guard
        f[(9 + k, 9 - k)] = 'G'
        if k != 3:
            f[(10 + k, 9 - k)] = 'D'
    for i in (10, 11):              # grip
        f[(i, i)] = 'R'
        f[(i + 1, i)] = 'r'
    for p in ((12, 12), (13, 12), (12, 13), (13, 13)):
        f[p] = 'G'
    f[(13, 13)] = 'D'
    return f


def aim():
    f = {}
    c = 7
    ring = [(-2, -4), (-1, -4), (1, -4), (2, -4), (-4, -2), (-4, -1), (-4, 1), (-4, 2),
            (4, -2), (4, -1), (4, 1), (4, 2), (-2, 4), (-1, 4), (1, 4), (2, 4),
            (-3, -3), (3, -3), (-3, 3), (3, 3)]
    for dx, dy in ring:
        f[(c + dx, c + dy)] = 'G'
    for d in (5, 6):               # ticks outside the ring
        for dx, dy in ((0, -d), (0, d), (-d, 0), (d, 0)):
            f[(c + dx, c + dy)] = 'W'
    f[(c, c)] = 'R'
    return f


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for name, fill, hot in (('move', arrow(), (1, 1)), ('attack', sword(), (1, 1)), ('aim', aim(), (7, 7))):
        build(fill).save(OUT / f'cursor_{name}.png', optimize=True)
        print(name, 'hotspot', hot[0] * 2, hot[1] * 2)
