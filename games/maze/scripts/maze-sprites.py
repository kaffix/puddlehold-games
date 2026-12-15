#!/usr/bin/env python3
"""Two small HerpDerp-style marker sprites for the Maze board (ink outline, light from the top left,
1x art grid, doubled with nearest neighbour). They replace the level badge and the diamond marks
the board used to paint with canvas shapes.

    python3 scripts/maze-sprites.py        # writes art/herpderp-maze/mk_*.png and merges manifest.json

Reuses the Art helpers of pixel-sprites.py (same file in every Puddlehold game, not changed here).
Run scripts/herpderp-sprites.py afterwards to pack them into the atlas.
"""
import importlib.util
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('pixel_sprites', os.path.join(HERE, 'pixel-sprites.py'))
ps = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ps)
Art = ps.Art

OUT = os.path.join(HERE, '..', 'art', 'herpderp-maze')


def badge():
    """Round gold level badge; the number is text on top."""
    a = Art(15, 15)
    a.ellipse(7.5, 7.5, 6.2, 6.2, None, ps.ramp((255, 212, 58)))
    a.outline()
    return a


def diamond():
    """Pale diamond, tinted per use (tower aura, gate pair colour)."""
    a = Art(13, 13)
    c = 6
    for y in range(13):
        half = 5 - abs(y - c)
        if half < 0:
            continue
        for x in range(c - half, c + half + 1):
            lit = x < c and y <= c
            a.set(x, y, (255, 255, 255) if lit else (214, 214, 214) if y <= c or x < c else (170, 170, 170))
    a.outline()
    return a


SPRITES = {'mk_badge': badge, 'mk_diamond': diamond}


def main():
    path = os.path.join(OUT, 'manifest.json')
    man = json.load(open(path))
    for key, fn in SPRITES.items():
        a = fn()
        big = a.im.resize((a.w * ps.SS, a.h * ps.SS), ps.Image.NEAREST)
        big.save(os.path.join(OUT, f'{key}.png'))
        man[key] = {'ax': big.width // 2, 'ay': big.height // 2, 'h': big.height, 'ss': ps.SS, 'w': big.width, 'hq': True}
    with open(path, 'w') as f:
        json.dump(dict(sorted(man.items())), f, indent=1)
        f.write('\n')
    print(f'{len(SPRITES)} sprites -> {OUT}')


if __name__ == '__main__':
    main()
