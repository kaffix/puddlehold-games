#!/usr/bin/env python3
"""Removes the magenta fringe the chroma key leaves on sprite outlines.

    python3 scripts/defringe.py [--wide] client/assets/herpderp/blackKnight_*.png

An opaque pixel that still carries the key colour (pink at any brightness) takes the
mean colour of its opaque, non-pink neighbours (a pixel without such neighbours stays). Files are
rewritten in place; the count of touched pixels is printed per file.
"""
import sys
from PIL import Image

WIDE = False

def pinkish(r, g, b):
    # Any brightness of the key's hue (r == b, hardly any green); violet robes have r well below b.
    m = max(r, b)
    if WIDE:
        # --wide also takes the dull violet specks the key leaves on dark outlines; too wide for
        # sheets with real purple (robes, sparkles), so it is opt-in per call.
        return m >= 40 and g < 0.5 * min(r, b) and abs(r - b) <= 0.5 * m
    return m >= 20 and g < 0.3 * m and abs(r - b) <= 0.25 * m + 6

def defringe(path):
    im = Image.open(path).convert('RGBA')
    px = im.load()
    W, H = im.size
    total = 0
    # The fringe can be two or three pixels deep: repeat until a pass changes nothing.
    for _ in range(6):
        n = defringe_pass(px, W, H)
        total += n
        if not n:
            break
    # A pink island with no clean neighbour at all is a loose chroma speck (a stray blob the key
    # left next to the figure), not a fringe: small islands go transparent instead.
    total += clear_specks(px, W, H)
    if total:
        im.save(path, optimize=True)
    return total

SPECK_MAX = 64

def clear_specks(px, W, H):
    seen = set()
    cleared = 0
    for y in range(H):
        for x in range(W):
            if (x, y) in seen or px[x, y][3] == 0 or not pinkish(*px[x, y][:3]):
                continue
            comp, stack, clean = [], [(x, y)], False
            seen.add((x, y))
            while stack:
                cx, cy = stack.pop()
                comp.append((cx, cy))
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        nx, ny = cx + dx, cy + dy
                        if (dx or dy) and 0 <= nx < W and 0 <= ny < H:
                            r, g, b, a = px[nx, ny]
                            if a == 0: continue
                            if not pinkish(r, g, b): clean = True
                            elif (nx, ny) not in seen:
                                seen.add((nx, ny)); stack.append((nx, ny))
            if not clean and len(comp) <= SPECK_MAX:
                for cx, cy in comp: px[cx, cy] = (0, 0, 0, 0)
                cleared += len(comp)
    return cleared

def defringe_pass(px, W, H):
    fixes = []
    for y in range(H):
        for x in range(W):
            r, g, b, a = px[x, y]
            if a == 0 or not pinkish(r, g, b):
                continue
            nb = [px[x + dx, y + dy] for dx in (-1, 0, 1) for dy in (-1, 0, 1)
                  if (dx or dy) and 0 <= x + dx < W and 0 <= y + dy < H]
            good = [n for n in nb if n[3] > 0 and not pinkish(*n[:3])]
            if good:
                fixes.append((x, y, (sum(n[0] for n in good) // len(good), sum(n[1] for n in good) // len(good), sum(n[2] for n in good) // len(good), a)))
    for x, y, c in fixes:
        px[x, y] = c
    return len(fixes)

if __name__ == '__main__':
    if sys.argv[1:2] == ['--wide']: WIDE = True; sys.argv.pop(1)
    total = 0
    for p in sys.argv[1:]:
        n = defringe(p)
        total += n
        if n: print(f'{p}: {n}')
    print(f'{total} pixels in {len(sys.argv) - 1} files')
