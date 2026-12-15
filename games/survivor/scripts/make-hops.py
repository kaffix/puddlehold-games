"""Own HerpDerp-style sprites for Pfützenhüpfer (06.11.2026: nothing drawn in code,
every game gets its own sprites in the HerpDerp style).

Usage: python3 scripts/make-hops.py
Writes client/hops/sprites/*.png plus sprites.json (size and anchor per sprite, file pixels).
Same rules as scripts/make-drops.py: art pixels drawn at 2x, dark 1 px outline, three-tone
shading, no smooth gradients.
"""
import json
import math
import os
import random

from PIL import Image, ImageDraw

DST = 'client/hops/sprites'
SS = 2
OUTLINE = (40, 24, 16, 255)
INK = OUTLINE

WATER = [(34, 78, 138, 255), (62, 138, 204, 255), (118, 190, 238, 255), (214, 242, 255, 255)]
MUD = [(58, 36, 18, 255), (92, 60, 30, 255), (132, 92, 52, 255), (170, 130, 82, 255)]
WOOD = [(70, 40, 18, 255), (112, 70, 34, 255), (150, 100, 52, 255), (186, 136, 78, 255)]

meta = {}


def outline(img, col=OUTLINE):
    src, out = img.load(), img.copy()
    dst = out.load()
    for y in range(img.height):
        for x in range(img.width):
            if src[x, y][3]:
                continue
            if any(0 <= x + dx < img.width and 0 <= y + dy < img.height and src[x + dx, y + dy][3]
                   for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                dst[x, y] = col
    return out


def save(key, img, ax, ay):
    """img and anchors in art pixels."""
    big = img.resize((img.width * SS, img.height * SS), Image.NEAREST)
    big.save(os.path.join(DST, f'{key}.png'), optimize=True)
    meta[key] = [big.width, big.height, ax * SS, ay * SS]


def blob(d, cx, cy, rx, ry, col, lobes, k=1.0):
    d.ellipse([cx - rx * k, cy - ry * k, cx + rx * k, cy + ry * k], fill=col)
    for a, r, s in lobes:
        lx, ly = cx + math.cos(a) * rx * r * k, cy + math.sin(a) * ry * r * k
        d.ellipse([lx - s * k, ly - s * 0.55 * k, lx + s * k, ly + s * 0.55 * k], fill=col)


def puddle(half):
    """A puddle seen from the side-top: muddy rim, water in three tones, a pale bullseye ring
    and a sky glint. half = half width of the water in art pixels."""
    rnd = random.Random(half)
    rx, ry = half, max(5, half * 0.3)
    W, H = int(rx * 2 + 12), int(ry * 2 + 10)
    cx, cy = W / 2, H / 2
    lobes = [(rnd.uniform(0, 2 * math.pi), rnd.uniform(0.7, 0.95), rnd.uniform(3, 5)) for _ in range(6)]
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    blob(d, cx, cy + 1, rx + 3, ry + 2.5, MUD[1], lobes)
    blob(d, cx, cy + 1.5, rx + 1.5, ry + 1, MUD[0], lobes, 0.95)
    blob(d, cx, cy, rx, ry, WATER[0], lobes, 0.9)
    blob(d, cx, cy + 0.8, rx * 0.92, ry * 0.8, WATER[1], lobes, 0.85)
    # bullseye: dashed pale ring, 30 % of the half width (the game's perfect zone)
    br, bry = max(3, half * 0.3), max(2, ry * 0.38)
    for i in range(16):
        if i % 2:
            continue
        a0, a1 = i / 16 * 360, (i + 1) / 16 * 360
        d.arc([cx - br, cy + 1 - bry, cx + br, cy + 1 + bry], a0, a1, fill=WATER[2])
    # glint
    d.line([cx - rx * 0.6, cy - ry * 0.45, cx - rx * 0.2, cy - ry * 0.45], fill=WATER[3])
    d.line([cx - rx * 0.1, cy - ry * 0.45, cx - rx * 0.02, cy - ry * 0.45], fill=WATER[3])
    d.line([cx + rx * 0.35, cy + ry * 0.35, cx + rx * 0.55, cy + ry * 0.35], fill=WATER[2])
    save(f'puddle_{half}', outline(img), W // 2, int(cy))


def splash():
    """Water crown when the peasant lands in a puddle: 5 frames."""
    rnd = random.Random(5)
    drops = [(rnd.uniform(0.15, 0.85) * math.pi, rnd.uniform(0.7, 1.2)) for _ in range(9)]
    W, H = 56, 44
    for f in range(5):
        img = Image.new('RGBA', (W, H))
        d = ImageDraw.Draw(img)
        cx, cy = W / 2, H - 8
        t = (f + 1) / 5
        # crown walls
        if f < 3:
            for side in (-1, 1):
                x0 = cx + side * (6 + 6 * t)
                top = cy - (14 - 3 * f)
                d.polygon([(x0 - 3, cy), (x0 + side * 4, top), (x0 + side * 6, top + 2), (x0 + 3, cy)], fill=WATER[1])
                d.line([(x0 + side * 4, top + 1), (x0 + side * 2, cy - 2)], fill=WATER[3])
        # ring on the surface
        rx = 8 + 14 * t
        d.ellipse([cx - rx, cy - 3, cx + rx, cy + 3], outline=WATER[2] if f < 4 else WATER[1], width=2)
        # flying drops: thrown up and outwards, falling back (separate pixels, not a blob)
        for a, r in drops:
            side = -1 if a > math.pi / 2 else 1
            dx = cx + side * (8 + 22 * r * t)
            dy = cy - 4 - (34 * r * t - 30 * t * t)
            if f < 4 and dy < cy - 2:
                d.rectangle([dx - 1, dy - 1, dx + 1, dy + 1], fill=WATER[2])
                d.point((dx - 1, dy - 1), fill=WATER[3])
        save(f'splash_{f}', outline(img), W // 2, int(cy))


def mudsplat():
    """Mud clods flying when the peasant misses: 5 frames."""
    rnd = random.Random(9)
    clods = [(rnd.uniform(0.1, 0.9) * math.pi, rnd.uniform(0.7, 1.3), rnd.choice((1, 2))) for _ in range(10)]
    lobes = [(rnd.uniform(0, 2 * math.pi), rnd.uniform(0.6, 0.95), rnd.uniform(2, 4)) for _ in range(6)]
    W, H = 60, 40
    for f in range(5):
        img = Image.new('RGBA', (W, H))
        d = ImageDraw.Draw(img)
        cx, cy = W / 2, H - 7
        t = (f + 1) / 5
        blob(d, cx, cy, 10 + 8 * t, 3.5 + 1.5 * t, MUD[0], lobes)
        blob(d, cx, cy - 0.5, 8 + 7 * t, 2.5 + 1.2 * t, MUD[1], lobes, 0.9)
        d.line([cx - 5 - 4 * t, cy - 2, cx - 1, cy - 2], fill=MUD[3])
        for a, r, s in clods:
            side = -1 if a > math.pi / 2 else 1
            dx = cx + side * (6 + 22 * r * t)
            dy = cy - 3 - (30 * r * t - 28 * t * t)
            if f < 4 and dy < cy - 2:
                d.ellipse([dx - s - 0.5, dy - s, dx + s + 0.5, dy + s * 0.7], fill=MUD[2])
        save(f'mud_{f}', outline(img), W // 2, int(cy))


def shadow():
    img = Image.new('RGBA', (30, 8))
    ImageDraw.Draw(img).ellipse([0, 0, 29, 7], fill=(40, 24, 16, 90))
    save('shadow', img, 15, 4)


def sky():
    """Banded sky, 4 art px wide, tiled across and stretched to the horizon."""
    bands = [(120, 178, 222), (136, 190, 228), (152, 202, 234), (170, 214, 238), (190, 226, 240), (212, 236, 242)]
    H = 120
    img = Image.new('RGBA', (4, H))
    d = ImageDraw.Draw(img)
    for i, c in enumerate(bands):
        y0, y1 = i * H // len(bands), (i + 1) * H // len(bands)
        d.rectangle([0, y0, 3, y1], fill=c + (255,))
        if i:  # dithered seam so bands read as pixel art, not a gradient
            for x in range(0, 4, 2):
                d.point((x + (y0 % 2), y0), fill=bands[i - 1] + (255,))
    meta['sky'] = [4 * SS, H * SS, 0, 0]
    img.resize((4 * SS, H * SS), Image.NEAREST).save(os.path.join(DST, 'sky.png'), optimize=True)


def hills(key, H, base, light, periods, seed):
    """Seamless hill strip, 256 art px wide; tiles horizontally."""
    rnd = random.Random(seed)
    W = 256
    ph = [rnd.uniform(0, 6.28) for _ in periods]
    img = Image.new('RGBA', (W, H))
    px = img.load()
    tops = []
    for x in range(W):
        v = sum(math.sin(2 * math.pi * p * x / W + o) / (i + 1) for i, (p, o) in enumerate(zip(periods, ph)))
        tops.append(int(H * 0.45 - v * H * 0.22))
    for x, top in enumerate(tops):
        top = max(1, min(H - 4, top))
        for y in range(top, H):
            px[x, y] = base + (255,)
        for y in range(top, min(H, top + 3)):
            if (x + y) % 2 == 0 or y == top:
                px[x, y] = light + (255,)
        px[x, top - 1] = OUTLINE[:3] + (255,)
    # a few bushes as darker dots
    for _ in range(18):
        x, y = rnd.randrange(W), 0
        y = tops[x] + rnd.randrange(5, max(6, H - tops[x] - 2))
        if y < H - 1:
            px[x, y] = tuple(max(0, c - 34) for c in base) + (255,)
            px[(x + 1) % W, y] = tuple(max(0, c - 34) for c in base) + (255,)
    meta[key] = [W * SS, H * SS, 0, H * SS]
    img.resize((W * SS, H * SS), Image.NEAREST).save(os.path.join(DST, f'{key}.png'), optimize=True)


def cloud(i):
    rnd = random.Random(20 + i)
    W, H = 52 + i * 8, 22
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    puffs = [(rnd.uniform(10, W - 10), rnd.uniform(9, 13), rnd.uniform(6, 9)) for _ in range(5)]
    for x, y, r in puffs:
        d.ellipse([x - r, y - r * 0.8, x + r, y + r * 0.8], fill=(206, 224, 236, 255))
    for x, y, r in puffs:
        d.ellipse([x - r * 0.8, y - r * 0.85, x + r * 0.6, y + r * 0.3], fill=(255, 255, 255, 255))
    d.rectangle([6, H - 6, W - 6, H - 4], fill=(206, 224, 236, 255))
    img = outline(img, (96, 120, 140, 255))
    img = img.crop(img.getbbox())
    save(f'cloud_{i}', img, img.width // 2, img.height // 2)


def board():
    """Wooden board for 9-slicing: 24 art px, the outer 4 px are the frame."""
    S = 24
    img = Image.new('RGBA', (S, S))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, S - 1, S - 1], fill=OUTLINE)
    d.rectangle([1, 1, S - 2, S - 2], fill=WOOD[1])
    d.rectangle([3, 3, S - 4, S - 4], fill=WOOD[0])
    d.rectangle([4, 4, S - 5, S - 5], fill=(64, 38, 18, 240))
    d.line([2, 1, S - 3, 1], fill=WOOD[3])
    d.line([1, 2, 1, S - 3], fill=WOOD[2])
    for x, y in ((2, 2), (S - 3, 2), (2, S - 3), (S - 3, S - 3)):
        d.point((x, y), fill=(200, 200, 190, 255))
    meta['board'] = [S * SS, S * SS, 4 * SS, 4 * SS]
    img.resize((S * SS, S * SS), Image.NEAREST).save(os.path.join(DST, 'board.png'), optimize=True)


def bar_fills():
    """Fill pieces for power and time bars, stretched by the game: a lit top row, a dark bottom row."""
    for key, (dark, base, light) in {
        'fill_green': ((70, 128, 40), (126, 196, 72), (190, 236, 120)),
        'fill_yellow': ((170, 120, 20), (240, 196, 60), (255, 236, 150)),
        'fill_red': ((150, 50, 26), (230, 104, 60), (255, 170, 120)),
    }.items():
        img = Image.new('RGBA', (4, 6))
        d = ImageDraw.Draw(img)
        d.rectangle([0, 0, 3, 5], fill=base + (255,))
        d.line([0, 0, 3, 0], fill=light + (255,))
        d.line([0, 5, 3, 5], fill=dark + (255,))
        meta[key] = [4 * SS, 6 * SS, 0, 0]
        img.resize((4 * SS, 6 * SS), Image.NEAREST).save(os.path.join(DST, f'{key}.png'), optimize=True)


def main():
    os.makedirs(DST, exist_ok=True)
    for f in os.listdir(DST):
        if f.endswith('.png'):
            os.remove(os.path.join(DST, f))
    for half in range(12, 50, 2):
        puddle(half)
    splash()
    mudsplat()
    shadow()
    sky()
    hills('hills_far', 90, (150, 196, 146), (180, 216, 168), (2, 3, 5), 1)
    hills('hills_near', 54, (110, 168, 92), (146, 196, 112), (3, 4, 7), 2)
    for i in range(3):
        cloud(i)
    board()
    bar_fills()
    with open(os.path.join(DST, 'sprites.json'), 'w') as fh:
        fh.write(json.dumps(meta, indent=0, sort_keys=True) + '\n')
    print(f'{len(meta)} hops sprites written')


if __name__ == '__main__':
    main()
