#!/usr/bin/env python3
"""Fills pinholes the chroma key leaves inside a sprite.

    python3 scripts/fill-holes.py [--max N] client/assets/herpderp/karl_*.png

A transparent region that is enclosed by opaque pixels and no larger than N pixels
(default 8, i.e. two art pixels on a 2x sheet) is a key-colour pixel that got cut out,
not a gap the artist drew; it takes the mean colour of its opaque neighbours. Larger
enclosed regions (between arm and body, inside a bow) stay. Files are rewritten in
place; the count of filled pixels is printed per file.
"""
import sys
from collections import deque
from PIL import Image

def fill(path, limit):
    im = Image.open(path).convert('RGBA'); px = im.load(); W, H = im.size
    seen = [[False] * W for _ in range(H)]; q = deque()
    for x in range(W):
        for y in (0, H - 1):
            if px[x, y][3] == 0 and not seen[y][x]: seen[y][x] = True; q.append((x, y))
    for y in range(H):
        for x in (0, W - 1):
            if px[x, y][3] == 0 and not seen[y][x]: seen[y][x] = True; q.append((x, y))
    while q:
        x, y = q.popleft()
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < W and 0 <= ny < H and not seen[ny][nx] and px[nx, ny][3] == 0: seen[ny][nx] = True; q.append((nx, ny))
    filled = 0
    for y in range(H):
        for x in range(W):
            if px[x, y][3] == 0 and not seen[y][x]:
                q = deque([(x, y)]); seen[y][x] = True; comp = []
                while q:
                    cx, cy = q.popleft(); comp.append((cx, cy))
                    for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                        if 0 <= nx < W and 0 <= ny < H and not seen[ny][nx] and px[nx, ny][3] == 0: seen[ny][nx] = True; q.append((nx, ny))
                if len(comp) > limit: continue
                for cx, cy in comp:
                    nb = [px[nx, ny] for nx in range(cx - 1, cx + 2) for ny in range(cy - 1, cy + 2) if 0 <= nx < W and 0 <= ny < H and px[nx, ny][3] > 0]
                    if nb:
                        px[cx, cy] = tuple(sum(c[i] for c in nb) // len(nb) for i in range(3)) + (255,); filled += 1
    if filled: im.save(path, optimize=True)
    return filled

if __name__ == '__main__':
    args = sys.argv[1:]; limit = 8
    if args and args[0] == '--max': limit = int(args[1]); args = args[2:]
    total = 0
    for p in args:
        n = fill(p, limit); total += n
        if n: print(f'{p}: {n}')
    print(f'{total} pixels in {len(args)} files')
