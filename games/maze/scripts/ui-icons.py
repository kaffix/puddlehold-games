#!/usr/bin/env python3
"""HUD icons for Zaunwacht in the HerpDerp pixel style (ink outline, light from the top left, 1x art grid).
They replace the inline SVG symbols of the header, the tool bar and the hero buttons (ZAU-31).

    python3 scripts/ui-icons.py        # writes src/ui/herpderp/icons/*.png (12 x 12, shown at 2x with pixelated scaling)

Reuses the Art helpers of pixel-sprites.py (same file in every Puddlehold game, not changed here).
"""
import importlib.util
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('pixel_sprites', os.path.join(HERE, 'pixel-sprites.py'))
ps = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ps)
Art, ramp = ps.Art, ps.ramp

OUT = os.path.join(HERE, '..', 'src', 'ui', 'herpderp', 'icons')
N = 12
CREAM = ramp((246, 232, 196))
RED = ramp((217, 96, 79))
GOLD = ramp((240, 200, 103))
BLUE = ramp((59, 110, 168))
WOOD = ramp((150, 112, 70))
YEL = ramp((255, 214, 74))
ORA = ramp((255, 138, 61))


def pixmap(rows, pal, ox=None, oy=None):
    """Art from a character map; '.' stays clear, the ink outline is added around the shape."""
    a = Art(N, N)
    h, w = len(rows), max(len(r) for r in rows)
    ox = (N - w) // 2 if ox is None else ox
    oy = (N - h) // 2 if oy is None else oy
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch != '.':
                a.set(ox + x, oy + y, pal[ch])
    return a.outline()


def heart():
    return pixmap([
        '.hl...lm.',
        'hllm.lmmd',
        'lllmmmmmd',
        'lmmmmmmmd',
        '.mmmmmmd.',
        '..mmmmd..',
        '...mmd...',
        '....d....',
    ], {'h': RED['hi'], 'l': RED['lt'], 'm': RED['md'], 'd': RED['dk']})


def coin():
    a = Art(N, N)
    a.ellipse(6, 6, 4.6, 4.6, None, GOLD)
    for ang in range(0, 360, 8):  # stamped inner ring
        r = math.radians(ang)
        a.set(6 + 2.4 * math.cos(r) - 0.5, 6 + 2.4 * math.sin(r) - 0.5, GOLD['dk'])
    return a.outline()


def flag():
    return pixmap([
        'wbbbbbb',
        'wbhllb.',
        'wblmm..',
        'wbmmdb.',
        'wbbbbbb',
        'w......',
        'w......',
        'w......',
        'w......',
    ], {'w': WOOD['lt'], 'b': BLUE['dk'], 'h': BLUE['hi'], 'l': BLUE['lt'], 'm': BLUE['md'], 'd': BLUE['sh']})


def play():
    return pixmap([
        'h.....',
        'hl....',
        'hll...',
        'hlmm..',
        'hlmmm.',
        'hlmmmd',
        'hlmmd.',
        'hmmd..',
        'hmd...',
        'hd....',
    ], {'h': CREAM['hi'], 'l': CREAM['lt'], 'm': CREAM['md'], 'd': CREAM['dk']})


def speed(n):
    chev = ['l..', 'll.', '.ll', '..m', '.mm', 'md.', 'd..']
    rows = []
    for r in chev:
        rows.append((r + '.') * (n - 1) + r)
    return pixmap(rows, {'l': CREAM['lt'], 'm': CREAM['md'], 'd': CREAM['dk']})


def reset():
    a = Art(N, N)
    cx = cy = 6
    for y in range(N):
        for x in range(N):
            dx, dy = x + 0.5 - cx, y + 0.5 - cy
            d = math.hypot(dx, dy)
            ang = math.degrees(math.atan2(dy, dx))
            if 2.6 <= d <= 4.4 and not (-80 <= ang <= -10):
                a.set(x, y, CREAM['lt'] if dy < 0 or dx < 0 else CREAM['md'])
    for x, y in ((7, 1), (8, 1), (9, 1), (8, 2), (9, 2), (9, 3)):  # arrow head at the gap
        a.set(x, y, CREAM['hi'])
    return a.outline()


def info():
    a = Art(N, N)
    a.ellipse(6, 6, 4.8, 4.8, None, CREAM)
    for x, y in ((6, 3), (5, 5), (6, 5), (6, 6), (6, 7), (6, 8), (5, 8), (7, 8)):
        a.set(x - 0.5 + 0.5, y, ps.INK)
    return a.outline()


def bolt():
    return pixmap([
        '...hl',
        '..hl.',
        '.hlm.',
        'hlmmm',
        '..lm.',
        '.lm..',
        '.md..',
        'md...',
        'd....',
    ], {'h': YEL['hi'], 'l': YEL['lt'], 'm': YEL['md'], 'd': YEL['dk']})


def fire():
    return pixmap([
        '...h...',
        '...lh..',
        '..lmh..',
        '.lmm.l.',
        '.lmyml.',
        'lmyyymd',
        'lmyhymd',
        'lmyyymd',
        '.mmmmd.',
    ], {'h': ORA['hi'], 'l': ORA['lt'], 'm': ORA['md'], 'd': ORA['dk'], 'y': YEL['lt']})


ICONS = {'heart': heart, 'coin': coin, 'flag': flag, 'play': play, 'speed1': lambda: speed(1), 'speed2': lambda: speed(2),
         'speed3': lambda: speed(3), 'reset': reset, 'info': info, 'bolt': bolt, 'fire': fire}


def main():
    os.makedirs(OUT, exist_ok=True)
    for key, fn in ICONS.items():
        fn().im.save(os.path.join(OUT, f'{key}.png'), optimize=True)
    print(f'{len(ICONS)} icons -> {OUT}')


if __name__ == '__main__':
    main()
