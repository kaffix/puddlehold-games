#!/usr/bin/env python3
"""Dissolve effect frames at the cell edges they were cut off at.

The HerpDerp effect sheets were cut into fixed cells, and the biggest frames of a burst
(the beam of fx_levelup_2, the halo of fx_greatAbsolution_2) run past the cell: in the game
they end in a flat line. Where a run of opaque pixels sits on a frame's top edge, the first rows
are thinned with an ordered dither towards that edge, so the effect dissolves into sparks
instead of being sliced. Binary alpha only (pixel art keeps its hard pixels).

    python3 scripts/fx-edge-fade.py [--set herpderp] [--depth 10] [--min 16] [keys...]
    python3 scripts/fx-edge-fade.py --smooth KEY...

The dither still read as a cut on the tall beams (1.11.2026): --smooth fades the named
frames' top part (up to 44 asset px, 38 % of the height) with a soft alpha ramp instead.
"""
import argparse
import glob
import os

from PIL import Image

BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]


def fade(im, depth, min_run):
    a = im.getchannel('A')
    px = im.load()
    w, h = im.size
    opaque = lambda x, y: px[x, y][3] > 40
    # Only the top edge: a burst rising past its cell is the visible cut. A flat bottom
    # reads as the ground the effect stands on, and side cuts are rare and small.
    edges = {'top': sum(opaque(x, 0) for x in range(w))}
    done = []
    for edge, n in edges.items():
        if n < min_run:
            continue
        done.append(edge)
        for y in range(h):
            for x in range(w):
                d = {'top': y, 'bottom': h - 1 - y, 'left': x, 'right': w - 1 - x}[edge]
                if d >= depth:
                    continue
                # keep share (d + 1) / (depth + 1) of the pixels, fewer towards the edge;
                # the raster works in 2x2 blocks: the art is pixel art doubled for the sheet
                # (one art pixel = one game pixel), and a doubled frame must stay doubled
                keep = (d // 2 + 1) / (depth // 2 + 1)
                if BAYER[(y // 2) % 4][(x // 2) % 4] / 16 >= keep:
                    r, g, b, _ = px[x, y]
                    px[x, y] = (r, g, b, 0)
    return done


def smooth(im):
    """Soft alpha ramp over the top of a beam that runs past its cell (glow, not hard pixels)."""
    px = im.load()
    w, h = im.size
    depth = min(44, int(h * 0.38))
    for y in range(depth):
        t = (y + 0.5) / depth
        k = t * t * (3 - 2 * t)
        for x in range(w):
            r, g, b, a = px[x, y]
            px[x, y] = (r, g, b, round(a * k))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('keys', nargs='*', help='sprite keys (default: every fx_* frame except the tele discs)')
    ap.add_argument('--set', default='herpderp')
    ap.add_argument('--depth', type=int, default=10, help='rows faded, in asset px')
    ap.add_argument('--min', type=int, default=16, help='opaque px on the edge that count as a cut')
    ap.add_argument('--smooth', action='store_true', help='soft alpha ramp on the named keys')
    args = ap.parse_args()
    base = os.path.join(os.path.dirname(__file__), '..', 'client', 'assets', args.set)
    files = [os.path.join(base, f'{k}.png') for k in args.keys] if args.keys else sorted(
        f for f in glob.glob(os.path.join(base, 'fx_*.png')) if not os.path.basename(f).startswith('fx_tele_'))
    n = 0
    if args.smooth:
        for f in files:
            im = Image.open(f).convert('RGBA')
            smooth(im)
            im.save(f)
            print(f'{os.path.basename(f)}: smooth top')
        return
    for f in files:
        im = Image.open(f).convert('RGBA')
        done = fade(im, args.depth, args.min)
        if done:
            im.save(f)
            n += 1
            print(f'{os.path.basename(f)}: {", ".join(done)}')
    print(f'{n} frames faded')


if __name__ == '__main__':
    main()
