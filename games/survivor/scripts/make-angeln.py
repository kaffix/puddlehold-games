"""Own HerpDerp-style sprites for Angelpfütze (06.11.2026: nothing drawn in code,
every game gets its own sprites in the HerpDerp style).

Usage: python3 scripts/make-angeln.py
Writes client/angeln/sprites/*.png plus sprites.json (size and anchor per sprite, file pixels).
Same rules as scripts/make-drops.py: art pixels drawn at 2x, dark 1 px outline, three-tone
shading, no smooth gradients.
"""
import json
import math
import os
import random
from collections import deque

import numpy as np
from PIL import Image, ImageDraw

DST = 'client/angeln/sprites'
# Raw art at 1x (one file pixel per art pixel), kept out of the deployed client.
RAW = 'art/angeln'
SS = 2
INK = (40, 24, 16, 255)

MUD = [(58, 36, 18, 255), (92, 60, 30, 255), (132, 92, 52, 255), (170, 130, 82, 255)]
STONE = [(62, 62, 70, 255), (104, 104, 112, 255), (150, 148, 152, 255), (196, 192, 186, 255)]
WATERS = {
    'dorf': [(62, 70, 48, 255), (98, 112, 76, 255), (150, 164, 120, 255), (214, 222, 180, 255)],
    'wald': [(26, 64, 52, 255), (40, 98, 76, 255), (74, 140, 104, 255), (170, 214, 170, 255)],
    'graben': [(30, 58, 104, 255), (52, 96, 150, 255), (96, 148, 198, 255), (200, 230, 250, 255)],
}
WOOD = [(70, 40, 18, 255), (112, 70, 34, 255), (150, 100, 52, 255), (186, 136, 78, 255)]
LEAF = [(30, 70, 24, 255), (56, 112, 36, 255), (98, 160, 54, 255), (160, 210, 96, 255)]

meta = {}


def outline(img, col=INK):
    src, out = img.load(), img.copy()
    dst = out.load()
    for y in range(img.height):
        for x in range(img.width):
            if src[x, y][3]:
                continue
            if any(0 <= x + dx < img.width and 0 <= y + dy < img.height and src[x + dx, y + dy][3] > 200
                   for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                dst[x, y] = col
    return out


def square(img, n=14):
    """Centre an icon on an n x n canvas: every HUD icon then shows at the same pixel scale."""
    out = Image.new('RGBA', (n, n))
    out.paste(img, ((n - img.width) // 2, (n - img.height) // 2))
    return out


def pad(img, p=1):
    out = Image.new('RGBA', (img.width + 2 * p, img.height + 2 * p))
    out.paste(img, (p, p))
    return out


def save(key, img, ax, ay):
    """img and anchors in art pixels."""
    big = img.resize((img.width * SS, img.height * SS), Image.NEAREST)
    big.save(os.path.join(DST, f'{key}.png'), optimize=True)
    img.save(os.path.join(RAW, f'{key}.png'), optimize=True)
    meta[key] = [big.width, big.height, ax * SS, ay * SS]


def blob(d, cx, cy, rx, ry, col, lobes, k=1.0):
    d.ellipse([cx - rx * k, cy - ry * k, cx + rx * k, cy + ry * k], fill=col)
    for a, r, s in lobes:
        lx, ly = cx + math.cos(a) * rx * r * k, cy + math.sin(a) * ry * r * k
        d.ellipse([lx - s * k, ly - s * 0.6 * k, lx + s * k, ly + s * 0.6 * k], fill=col)


# --- puddles: three places, three water levels each -------------------------------------------
def _mask(W, H, cx, cy, rx, ry, lobes):
    m = Image.new('L', (W, H))
    d = ImageDraw.Draw(m)
    blob(d, cx, cy, rx, ry, 255, lobes)
    return np.array(m) > 0


def _dist(mask):
    """Euclidean distance (rounded down) from each inside pixel to the nearest outside pixel."""
    H, W = mask.shape
    m = np.pad(mask, 1)
    border = m & ~(np.roll(m, 1, 0) & np.roll(m, -1, 0) & np.roll(m, 1, 1) & np.roll(m, -1, 1))
    by, bx = np.nonzero(border[1:-1, 1:-1])
    yy, xx = np.nonzero(mask)
    out = np.zeros(mask.shape, int)
    for i in range(0, len(yy), 4000):
        d = np.hypot(yy[i:i + 4000, None] - by[None, :], xx[i:i + 4000, None] - bx[None, :]).min(1)
        out[yy[i:i + 4000], xx[i:i + 4000]] = d.astype(int)
    return out


def _grass_cols():
    t = Image.open('client/assets/herpderp/tex_grass.png').convert('RGB')
    return [(30, 96, 8, 255), (52, 132, 6, 255), (85, 183, 3, 255), (140, 214, 40, 255)]


def puddle(kind, level):
    """Seen from above at a slant. level 2 = full, 1 = half, 0 = nearly empty (wet bed shows).
    Banded, dithered shading: shadow lip under the far bank, shine line at the near bank,
    deeper middle, sky streaks. Light from the top left like all HerpDerp props."""
    rnd = random.Random(kind)
    W, H = 168, 98
    cx, cy = W / 2, H / 2
    rx, ry = 74, 40
    lobes = [((i + 0.5) / 7 * 2 * math.pi + rnd.uniform(-0.25, 0.25), rnd.uniform(0.8, 0.92), rnd.uniform(10, 15)) for i in range(7)]
    rx, ry = rx - 5, ry - 3
    wat = WATERS[kind]
    stone = kind == 'graben'
    mask = _mask(W, H, cx, cy, rx, ry, lobes)
    dist = _dist(mask)
    R = 6 if stone else 4
    drop = (10, 5, 0)[level]
    img = Image.new('RGBA', (W, H))
    px = img.load()
    bed = STONE if stone else MUD
    for y in range(H):
        for x in range(W):
            if not mask[y, x]:
                continue
            dd = dist[y, x]
            chk = (x + y) % 2 == 0
            up = y < cy
            if dd < R:
                # bank: dark outer band, lit far bank, wet glint on the near inner edge
                c = bed[1]
                if dd == 0:
                    c = bed[0]
                elif dd == R - 1:
                    c = bed[0] if up else bed[3]
                elif up and dd == 1:
                    c = bed[2]
                px[x, y] = c
            elif dd < R + drop:
                # exposed wet bed, darker towards the water, cracks when nearly dry
                v = dd - R
                c = MUD[1] if v < drop / 2 else MUD[0]
                if v == int(drop / 2) and chk:
                    c = MUD[0]
                px[x, y] = c
            else:
                v = dd - R - drop
                c = wat[1]
                if v == 0:
                    c = wat[0] if up else wat[2]
                elif up and v <= 3:
                    c = wat[0] if (v < 3 or chk) else wat[1]
                # deeper middle: an ellipse, not a distance band, so it keeps the puddle's shape
                ee = math.hypot((x - cx) / rx, (y - cy - 3) / ry)
                k = (0.42, 0.5, 0.56)[level]
                if v > 2 and (ee < k or (ee < k + 0.06 and chk)):
                    c = wat[0]
                px[x, y] = c
    d = ImageDraw.Draw(img)
    # cracks in the dry bed
    if level == 0:
        for i in range(10):
            a = rnd.uniform(0, 2 * math.pi)
            x0, y0 = cx + math.cos(a) * rx * 0.83, cy + math.sin(a) * ry * 0.8
            x1, y1 = x0 + rnd.uniform(-4, 4), y0 + rnd.uniform(-2, 2)
            if mask[int(y0), int(x0)]:
                d.line([x0, y0, x1, y1], fill=MUD[0])
    # sky streaks on the water, pale tips
    for i in range(9):
        gx = cx + rnd.uniform(-0.55, 0.55) * rx
        gy = cy + rnd.uniform(-0.1, 0.65) * ry
        ln = rnd.randint(4, 9)
        if all(0 <= int(gx + k) < W and dist[int(gy), int(gx + k)] > R + drop + 2 for k in range(ln + 3)):
            d.line([gx, gy, gx + ln, gy], fill=wat[2])
            d.point((gx + ln + 2, gy), fill=wat[3])
            if i % 3 == 0:
                d.point((gx, gy), fill=wat[3])
    # bank props: pebbles or cobbles
    n = 22 if stone else 9
    for i in range(n):
        a = i / n * 2 * math.pi + rnd.uniform(-0.12, 0.12)
        sx, sy = cx + math.cos(a) * (rx + 1.5), cy + math.sin(a) * (ry + 1)
        if stone:
            s = rnd.uniform(3.2, 4.6)
            d.ellipse([sx - s - 1, sy - s * 0.7 - 1, sx + s + 1, sy + s * 0.7 + 1], fill=INK)
            d.ellipse([sx - s, sy - s * 0.7, sx + s, sy + s * 0.7], fill=STONE[1])
            d.ellipse([sx - s, sy - s * 0.7, sx + s * 0.3, sy], fill=STONE[2])
            d.point((sx - s * 0.5, sy - s * 0.4), fill=STONE[3])
            d.line([sx - s * 0.4, sy + s * 0.6, sx + s * 0.6, sy + s * 0.6], fill=STONE[0])
        elif rnd.random() < 0.8:
            d.rectangle([sx - 1, sy - 1, sx + 1, sy], fill=STONE[1])
            d.point((sx - 1, sy - 1), fill=STONE[3])
            d.point((sx + 1, sy), fill=STONE[0])
    img = outline(pad(img, 2))
    # grass tufts hanging over the bank (after the outline, they carry their own)
    g = _grass_cols()
    tufts = Image.new('RGBA', img.size)
    td = ImageDraw.Draw(tufts)
    for i in range(14):
        a = rnd.uniform(0, 2 * math.pi)
        tx, ty = 2 + cx + math.cos(a) * (rx + 3), 2 + cy + math.sin(a) * (ry + 2)
        for k in range(-2, 3):
            h = 4 - abs(k) + rnd.randint(0, 1)
            td.line([tx + k, ty, tx + k + (k // 2), ty - h], fill=g[1 + (k % 2)])
        td.point((tx, ty - 4), fill=g[3])
    tufts = outline(pad(tufts, 0))
    img.alpha_composite(tufts)
    save(f'puddle_{kind}_{level}', img, img.width // 2, img.height // 2)


def ground():
    """The meadow under the scene, 180 x 300 art px = the 360 x 600 world. Composed from the
    HerpDerp ground textures (grass, lush, dirt) with dithered seams, a trodden path to the
    bank, darker wet grass round the puddle and small flowers, tufts and pebbles."""
    rnd = random.Random(42)
    W, H = 180, 300
    grass = Image.open('client/assets/herpderp/tex_grass.png').convert('RGBA')
    lush = Image.open('client/assets/herpderp/tex_lush.png').convert('RGBA')
    dirt = Image.open('client/assets/herpderp/tex_dirt.png').convert('RGBA')
    tile = lambda t: np.array(t)[np.arange(H)[:, None] % 64, np.arange(W)[None, :] % 64]
    G, Lh, D = tile(grass), tile(lush), tile(dirt)
    yy, xx = np.mgrid[0:H, 0:W]
    chk = (xx + yy) % 2 == 0
    out = G.copy()
    # lush patches, kept away from the border so the tiles outside still match
    lm = np.zeros((H, W), float)
    for cxp, cyp, r in ((30, 60, 26), (150, 40, 22), (160, 200, 30), (20, 230, 24), (100, 285, 18)):
        lm = np.maximum(lm, 1 - np.hypot((xx - cxp) / r, (yy - cyp) / (r * 0.7)))
    edge = np.minimum.reduce([xx, yy, W - 1 - xx, H - 1 - yy])
    lm[edge < 6] = 0
    sel = (lm > 0.25) | ((lm > 0.12) & chk)
    out[sel] = Lh[sel]
    # wet, darker grass around the puddle (centre 90,125)
    e = np.hypot((xx - 90) / 88, (yy - 126) / 52)
    wet = (e < 1.0) | ((e < 1.08) & chk)
    out[wet, :3] = (out[wet, :3] * 0.86).astype(np.uint8)
    # trodden path from the bottom to the near bank, widening towards the water
    pth = np.zeros((H, W), bool)
    jit = 0.0
    for y in range(160, 296):
        t = (y - 160) / 136
        jit = max(-1.5, min(1.5, jit + rnd.uniform(-0.6, 0.6)))
        c = 88 + math.sin(t * 2.6) * 6 + jit
        w = 12 - t * 4 + rnd.uniform(-0.8, 0.8)
        if y > 280:
            w *= (296 - y) / 16
        pth[y] |= np.abs(xx[y] - c) < w
        pth[y] |= (np.abs(xx[y] - c) < w + 1.5) & chk[y]
    # trampled spot where the angler stands
    pth |= (np.hypot((xx - 86) / 20, (yy - 258) / 8) < 1) | ((np.hypot((xx - 86) / 20, (yy - 258) / 8) < 1.15) & chk)
    out[pth] = D[pth]
    # path border: one darker pixel on the grass side below, lighter above
    pad_ = np.zeros_like(pth); pad_[1:, :] |= pth[:-1, :]
    bord = pad_ & ~pth
    out[bord, :3] = (out[bord, :3] * 0.65).astype(np.uint8)
    img = Image.fromarray(out, 'RGBA')
    d = ImageDraw.Draw(img)
    g = _grass_cols()
    flowers = [((236, 236, 220, 255), (255, 255, 255, 255)), ((255, 210, 60, 255), (255, 240, 160, 255)),
               ((90, 140, 240, 255), (180, 210, 255, 255)), ((230, 90, 120, 255), (255, 170, 190, 255))]
    def free(x, y):
        return 4 <= x < W - 4 and 6 <= y < H - 4 and not pth[y, x] and e[y, x] > 1.15
    for i in range(70):
        x, y = rnd.randrange(W), rnd.randrange(H)
        if not free(x, y):
            continue
        k = rnd.random()
        if k < 0.35:
            c, hi = rnd.choice(flowers)
            d.line([x, y, x, y - 2], fill=g[0])
            for p in ((x - 1, y - 3), (x + 1, y - 3), (x, y - 4), (x, y - 2)):
                d.point(p, fill=c)
            d.point((x, y - 3), fill=(255, 220, 60, 255) if c[2] > 200 else hi)
        elif k < 0.8:
            for j in range(-2, 3):
                hgt = 3 - abs(j) // 1 + rnd.randint(0, 1)
                d.line([x + j, y, x + j + (1 if j > 0 else -1 if j < 0 else 0), y - hgt], fill=g[0] if j % 2 else g[3])
        else:
            d.rectangle([x, y, x + 2, y + 1], fill=STONE[1])
            d.point((x, y), fill=STONE[3]); d.point((x + 2, y + 1), fill=STONE[0])
            d.line([x - 1, y + 2, x + 3, y + 2], fill=(30, 60, 10, 255))
    big = img.resize((W * SS, H * SS), Image.NEAREST)
    big.save(os.path.join(DST, 'ground.png'), optimize=True)
    meta['ground'] = [big.width, big.height, 0, 0]
    RAW and img.save(os.path.join(RAW, 'ground.png'))


def bucket():
    """Wooden bucket beside the angler, a tail sticking out."""
    W, H = 18, 20
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    d.polygon([(2, 6), (15, 6), (14, 18), (3, 18)], fill=WOOD[1])
    for x in (5, 9, 12):
        d.line([x, 7, x, 17], fill=WOOD[0])
    d.line([3, 7, 3, 17], fill=WOOD[3])
    d.ellipse([2, 3, 15, 8], fill=WOOD[2])
    d.ellipse([4, 4, 13, 7], fill=WATERS['graben'][1])
    d.line([5, 5, 7, 5], fill=WATERS['graben'][3])
    d.line([2, 10, 15, 10], fill=STONE[1]); d.line([3, 15, 14, 15], fill=STONE[1])
    d.point((2, 10), fill=STONE[3]); d.point((3, 15), fill=STONE[3])
    # tail fin of the last catch
    d.polygon([(10, 5), (14, 0), (15, 3), (12, 6)], fill=(120, 126, 134, 255))
    d.line([12, 2, 14, 1], fill=(170, 176, 182, 255))
    # handle
    d.arc([1, -2, 16, 10], 200, 340, fill=STONE[0])
    img = outline(pad(img))
    save('bucket', img, img.width // 2, img.height - 2)


# --- fish shadows swimming in the puddle (no outline: they are under water) --------------------
def shadow(size):
    L = {'s': 12, 'm': 18, 'l': 26}[size]
    for f in range(2):
        img = Image.new('RGBA', (L + 4, L // 2 + 4))
        d = ImageDraw.Draw(img)
        h = max(3, L // 4)
        cy = img.height / 2
        d.ellipse([4, cy - h / 2, L + 2, cy + h / 2], fill=(10, 18, 24, 120))
        sway = (-1, 1)[f]
        d.polygon([(5, cy), (0, cy - h / 2 - 1 + sway), (0, cy + h / 2 + 1 + sway)], fill=(10, 18, 24, 120))
        save(f'shadow_{size}_{f}', img, img.width // 2, int(cy))


# --- bobber, line, ripples, splash, bang ------------------------------------------------------
RED = [(120, 20, 16, 255), (196, 40, 30, 255), (236, 90, 64, 255)]
WHITE = [(170, 160, 150, 255), (226, 220, 206, 255), (255, 252, 240, 255)]


def bobber():
    for f, depth in enumerate((0, 3, 6)):
        img = Image.new('RGBA', (9, 14))
        d = ImageDraw.Draw(img)
        # stick, red cap, white belly
        d.line([4, 0, 4, 3], fill=INK)
        d.ellipse([1, 3, 7, 8], fill=RED[1])
        d.point((2, 4), fill=RED[2]); d.point((3, 4), fill=RED[2])
        d.ellipse([1, 6, 7, 11], fill=WHITE[1])
        d.rectangle([1, 7, 7, 7], fill=WHITE[0])
        d.point((2, 8), fill=WHITE[2])
        img = outline(pad(img))
        # sink: cut off everything below the waterline
        if depth:
            px = img.load()
            for y in range(img.height - depth, img.height):
                for x in range(img.width):
                    px[x, y] = (0, 0, 0, 0)
            img = img.crop((0, 0, img.width, img.height - depth))
        save(f'bobber_{f}', img, img.width // 2, img.height - 1)


def linedot():
    img = Image.new('RGBA', (1, 1), (236, 228, 206, 230))
    save('linedot', img, 0, 0)


def ripples(kind='ripple', col=(214, 238, 255, 255)):
    for f in range(4):
        W, H = 30, 14
        img = Image.new('RGBA', (W, H))
        d = ImageDraw.Draw(img)
        rx, ry = 4 + f * 3.4, 2 + f * 1.6
        a = 255 - f * 55
        d.ellipse([W / 2 - rx, H / 2 - ry, W / 2 + rx, H / 2 + ry], outline=col[:3] + (a,))
        if f < 2:
            d.ellipse([W / 2 - rx / 2, H / 2 - ry / 2, W / 2 + rx / 2, H / 2 + ry / 2], outline=col[:3] + (a,))
        save(f'{kind}_{f}', img, W // 2, H // 2)


def splash():
    rnd = random.Random(3)
    drops = [(rnd.uniform(0.1, 0.9) * math.pi, rnd.uniform(0.6, 1.2)) for _ in range(9)]
    W, H = 40, 30
    w = WATERS['graben']
    for f in range(4):
        img = Image.new('RGBA', (W, H))
        d = ImageDraw.Draw(img)
        cx, cy = W / 2, H - 6
        t = (f + 1) / 4
        for a, r in drops:
            s = 14 * r * t
            dx, dy = cx - math.cos(a) * s * 1.2, cy - math.sin(a) * s * 1.4 + 18 * t * t
            if dy < cy + 2:
                d.rectangle([dx - 1, dy - 1, dx, dy], fill=w[2])
                d.point((dx - 1, dy - 1), fill=w[3])
        rx = 4 + 9 * t
        d.ellipse([cx - rx, cy - 2, cx + rx, cy + 2], outline=w[2])
        save(f'splash_{f}', outline(img), W // 2, int(cy))


def bang():
    img = Image.new('RGBA', (6, 14))
    d = ImageDraw.Draw(img)
    gold = [(176, 110, 10, 255), (255, 200, 40, 255), (255, 240, 150, 255)]
    d.polygon([(1, 0), (4, 0), (3, 8), (2, 8)], fill=gold[1])
    d.line([2, 1, 2, 5], fill=gold[2])
    d.rectangle([2, 10, 3, 11], fill=gold[1])
    save('bang', outline(pad(img)), 4, 15)


# --- shore props -------------------------------------------------------------------------------
def reeds(n):
    rnd = random.Random(n * 7)
    W, H = 18, 30
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    for i in range(5):
        x0 = 3 + i * 3 + rnd.randint(-1, 1)
        top = rnd.randint(2, 12)
        bend = rnd.choice((-2, -1, 1, 2))
        d.line([x0, H - 1, x0 + bend, top], fill=LEAF[1 + (i % 2)])
        if i in (1, 3):
            # bulrush head
            d.rectangle([x0 + bend - 1, top - 1, x0 + bend, top + 4], fill=MUD[1])
            d.point((x0 + bend - 1, top), fill=MUD[2])
    save(f'reeds_{n}', outline(img), W // 2, H - 1)


def lily(n):
    W, H = 16, 10
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    d.ellipse([1, 1, 14, 8], fill=LEAF[1])
    d.ellipse([3, 2, 11, 6], fill=LEAF[2])
    d.polygon([(8, 4), (14, 2), (14, 5)], fill=(0, 0, 0, 0))
    d.point((5, 3), fill=LEAF[3])
    if n == 1:
        pink = [(170, 60, 110, 255), (230, 120, 170, 255), (255, 210, 230, 255)]
        d.ellipse([5, 1, 9, 5], fill=pink[1])
        d.point((6, 2), fill=pink[2]); d.point((7, 3), fill=(255, 220, 80, 255))
    save(f'lily_{n}', outline(img), W // 2, H // 2)


def firefly():
    for f in range(2):
        img = Image.new('RGBA', (5, 5))
        d = ImageDraw.Draw(img)
        a = (255, 245, 140, 255 if f == 0 else 150)
        d.point((2, 2), fill=a)
        if f == 0:
            for p in ((1, 2), (3, 2), (2, 1), (2, 3)):
                d.point(p, fill=(255, 220, 80, 120))
        save(f'firefly_{f}', img, 2, 2)


def glint(name, cols):
    W, H = 22, 8
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    d.ellipse([3, 1, 18, 6], fill=cols[0])
    d.ellipse([6, 2, 15, 5], fill=cols[1])
    d.line([1, 4, 2, 4], fill=cols[0]); d.line([19, 4, 20, 4], fill=cols[0])
    save(name, img, W // 2, H // 2)


def tint(name, rgba):
    save(name, Image.new('RGBA', (2, 2), rgba), 0, 0)


# --- HUD icons 12x12 -----------------------------------------------------------------------------
SUN = [(200, 110, 10, 255), (255, 196, 40, 255), (255, 240, 150, 255)]
MOON = [(150, 150, 170, 255), (220, 220, 236, 255), (255, 255, 255, 255)]


def icons():
    def base():
        return Image.new('RGBA', (12, 12))

    # morning: half sun over a line
    img = base(); d = ImageDraw.Draw(img)
    d.pieslice([2, 4, 10, 12], 180, 360, fill=SUN[1]); d.point((4, 6), fill=SUN[2])
    for x, y in ((1, 5), (6, 1), (11, 5), (3, 2), (9, 2)):
        d.point((x, y), fill=SUN[1])
    d.line([0, 8, 11, 8], fill=WATERS['graben'][2])
    save('time_morgen', square(outline(pad(img))), 7, 7)
    # day: full sun with rays
    img = base(); d = ImageDraw.Draw(img)
    d.ellipse([3, 3, 8, 8], fill=SUN[1]); d.point((4, 4), fill=SUN[2]); d.point((5, 4), fill=SUN[2])
    for x, y in ((5, 0), (6, 0), (5, 11), (6, 11), (0, 5), (0, 6), (11, 5), (11, 6), (1, 1), (10, 1), (1, 10), (10, 10)):
        d.point((x, y), fill=SUN[1])
    save('time_tag', square(outline(pad(img))), 7, 7)
    # evening: low red sun
    img = base(); d = ImageDraw.Draw(img)
    d.pieslice([2, 5, 10, 13], 180, 360, fill=(236, 110, 50, 255)); d.point((4, 7), fill=SUN[2])
    d.line([0, 9, 11, 9], fill=(150, 60, 90, 255)); d.line([2, 11, 9, 11], fill=(150, 60, 90, 255))
    save('time_abend', square(outline(pad(img))), 7, 7)
    # night: crescent and a star
    img = base(); d = ImageDraw.Draw(img)
    d.ellipse([1, 1, 10, 10], fill=MOON[1]); d.ellipse([4, 0, 12, 8], fill=(0, 0, 0, 0))
    d.point((2, 4), fill=MOON[2]); d.point((10, 10), fill=SUN[1])
    save('time_nacht', square(outline(pad(img))), 7, 7)
    # small fish for the bite counter
    img = Image.new('RGBA', (12, 8)); d = ImageDraw.Draw(img)
    d.ellipse([3, 1, 11, 6], fill=WATERS['graben'][2]); d.polygon([(4, 3), (0, 0), (0, 7)], fill=WATERS['graben'][1])
    d.point((9, 3), fill=INK); d.line([5, 5, 9, 5], fill=WATERS['graben'][3])
    save('icon_fish', square(outline(pad(img))), 7, 7)
    # empty fish (used up bite)
    px = img.load()
    for y in range(img.height):
        for x in range(img.width):
            if px[x, y][3]:
                px[x, y] = (80, 64, 50, 255)
    save('icon_fish_empty', square(outline(pad(img))), 7, 7)
    # book
    img = Image.new('RGBA', (12, 11)); d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 11, 10], fill=(120, 40, 26, 255)); d.rectangle([1, 1, 10, 9], fill=(170, 64, 40, 255))
    d.line([2, 9, 11, 9], fill=(240, 226, 190, 255)); d.line([5, 3, 8, 3], fill=SUN[1]); d.line([5, 5, 8, 5], fill=SUN[1])
    save('icon_book', square(outline(pad(img))), 7, 7)
    # lock for closed puddles
    img = Image.new('RGBA', (9, 11)); d = ImageDraw.Draw(img)
    d.arc([1, 0, 7, 8], 180, 360, fill=STONE[2]); d.line([1, 4, 1, 5], fill=STONE[2]); d.line([7, 4, 7, 5], fill=STONE[2])
    d.rectangle([0, 5, 8, 10], fill=SUN[0]); d.rectangle([1, 6, 7, 9], fill=SUN[1]); d.point((4, 7), fill=INK)
    save('icon_lock', square(outline(pad(img))), 7, 7)
    # star for "today's catch"
    img = Image.new('RGBA', (11, 11)); d = ImageDraw.Draw(img)
    pts = []
    for i in range(10):
        r = 5 if i % 2 == 0 else 2.2
        a = -math.pi / 2 + i * math.pi / 5
        pts.append((5 + math.cos(a) * r, 5.5 + math.sin(a) * r))
    d.polygon(pts, fill=SUN[1]); d.point((4, 4), fill=SUN[2])
    save('icon_star', square(outline(pad(img))), 7, 7)


def bars():
    """Fill tiles for the tension and reel bars (stretched by CSS, pixelated)."""
    for name, cols in (('fill_green', [(40, 110, 30, 255), (90, 180, 60, 255), (170, 230, 120, 255)]),
                       ('fill_yellow', [(170, 110, 10, 255), (240, 190, 40, 255), (255, 236, 140, 255)]),
                       ('fill_red', [(120, 24, 14, 255), (200, 50, 30, 255), (250, 120, 90, 255)]),
                       ('fill_water', [(30, 58, 104, 255), (52, 96, 150, 255), (120, 170, 220, 255)])):
        img = Image.new('RGBA', (4, 6), cols[1])
        d = ImageDraw.Draw(img)
        d.line([0, 1, 3, 1], fill=cols[2]); d.line([0, 5, 3, 5], fill=cols[0])
        save(name, img, 0, 0)
    img = Image.new('RGBA', (4, 6), (58, 36, 18, 255))
    save('fill_empty', img, 0, 0)


# --- catches: fish ---------------------------------------------------------------------------------
def fish(key, L, Hh, cols, belly, fin, *, eye=1, stripes=0, spots=0, fork=True, long_tail=False,
         crown=False, lantern=False, whiskers=False, coins=False, mouth_down=False, seed=1):
    """Side view facing right. cols = dark, mid, light body tones."""
    rnd = random.Random(seed)
    W, H = L + 8, Hh + 12
    img = Image.new('RGBA', (W, H))
    px = img.load()
    d = ImageDraw.Draw(img)
    cy = H / 2 + 2
    tail = max(5, L // 5)
    body0, body1 = tail + 1, L + 2
    # dorsal and belly fins first, body paints over their base
    mid = body0 + (body1 - body0) * 0.45
    d.polygon([(mid - L * 0.18, cy - Hh / 2 + 1), (mid - L * 0.05, cy - Hh / 2 - 4), (mid + L * 0.12, cy - Hh / 2 - 2),
               (mid + L * 0.14, cy - Hh / 2 + 1)], fill=fin[0])
    d.line([mid - L * 0.1, cy - Hh / 2 - 1, mid + L * 0.08, cy - Hh / 2 - 2], fill=fin[1])
    d.polygon([(mid - L * 0.02, cy + Hh / 2 - 1), (mid + L * 0.06, cy + Hh / 2 + 3), (mid + L * 0.12, cy + Hh / 2 - 1)], fill=fin[0])
    # tail
    tc = body0 + 1
    if long_tail:
        d.polygon([(tc, cy - 1), (1, cy - 2), (1, cy + 2), (tc, cy + 1)], fill=fin[0])
    elif fork:
        d.polygon([(tc, cy), (1, cy - Hh / 2 - 1), (tail // 2 + 1, cy), (1, cy + Hh / 2 + 1)], fill=fin[0])
        d.line([2, cy - Hh / 2, tc - 1, cy - 1], fill=fin[1])
    else:
        d.polygon([(tc, cy), (1, cy - Hh / 2), (1, cy + Hh / 2)], fill=fin[0])
        d.line([2, cy - Hh / 2 + 1, tc - 1, cy - 1], fill=fin[1])
    # body, pixel by pixel with banded shading
    for x in range(body0, body1):
        t = (x - body0) / (body1 - body0)
        prof = math.sin(math.pi * min(1, max(0.0, t * 0.92 + 0.08))) ** 0.65
        if t > 0.85:
            prof *= 1 - (t - 0.85) * 2.2
        h = Hh / 2 * prof
        for y in range(int(cy - h), int(cy + h) + 1):
            v = (y - (cy - h)) / max(1, 2 * h)
            c = cols[0] if v < 0.22 else cols[1] if v < 0.55 else (cols[2] if v < 0.78 else belly)
            px[x, y] = c
    # stripes and spots
    for i in range(stripes):
        sx = body0 + (body1 - body0) * (0.25 + i * 0.5 / max(1, stripes))
        d.line([sx, cy - Hh / 2 + 1, sx - 1, cy + Hh / 4], fill=cols[0])
    for i in range(spots):
        sx = rnd.uniform(body0 + 3, body1 - 6)
        sy = rnd.uniform(cy - Hh / 3, cy + Hh / 6)
        if px[int(sx), int(sy)][3]:
            px[int(sx), int(sy)] = fin[1]
    if coins:
        gold = SUN
        for i in range(6):
            sx, sy = body0 + 4 + (i % 3) * 5, cy - 2 + (i // 3) * 4
            d.ellipse([sx - 1, sy - 1, sx + 1, sy + 1], fill=gold[1])
            d.point((sx - 1, sy - 1), fill=gold[2])
    # gill, eye, mouth
    gx = body0 + (body1 - body0) * 0.74
    d.arc([gx - 3, cy - Hh / 3, gx + 1, cy + Hh / 3], 280, 80, fill=cols[0])
    ex, ey = body1 - max(4, L // 8), cy - Hh / 6
    if eye == 2:
        d.ellipse([ex - 2, ey - 2, ex + 2, ey + 2], fill=(255, 255, 240, 255))
        d.rectangle([ex, ey - 1, ex + 1, ey], fill=INK)
    else:
        d.rectangle([ex - 1, ey - 1, ex, ey], fill=(255, 255, 240, 255))
        d.point((ex, ey), fill=INK)
    my = cy + (2 if mouth_down else 1)
    d.line([body1 - 3, my, body1 - 1, my], fill=cols[0])
    if whiskers:
        d.line([body1 - 2, my + 1, body1 + 2, my + 5], fill=cols[0])
        d.line([body1 - 4, my + 1, body1 - 3, my + 6], fill=cols[0])
    if lantern:
        d.line([ex - 2, cy - Hh / 2, ex + 2, cy - Hh / 2 - 6], fill=cols[0])
        d.line([ex + 2, cy - Hh / 2 - 6, ex + 5, cy - Hh / 2 - 5], fill=cols[0])
        d.ellipse([ex + 4, cy - Hh / 2 - 6, ex + 7, cy - Hh / 2 - 3], fill=SUN[2])
    if crown:
        cx0 = ex - 6
        top = cy - Hh / 2 - 5
        d.polygon([(cx0, top + 5), (cx0, top), (cx0 + 2, top + 3), (cx0 + 4, top - 1), (cx0 + 6, top + 3), (cx0 + 8, top),
                   (cx0 + 8, top + 5)], fill=SUN[1])
        d.point((cx0 + 4, top + 3), fill=(220, 40, 60, 255))
        d.point((cx0 + 1, top + 2), fill=SUN[2])
    img = outline(img)
    bbox = img.getbbox()
    img = img.crop(bbox)
    save(key, img, img.width // 2, img.height // 2)


def frog():
    W, H = 22, 18
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    g = LEAF
    d.ellipse([2, 9, 9, 16], fill=g[1]); d.ellipse([13, 9, 20, 16], fill=g[1])  # legs
    d.ellipse([3, 4, 19, 16], fill=g[2])
    d.ellipse([5, 9, 17, 16], fill=(214, 220, 150, 255))
    d.ellipse([3, 1, 8, 6], fill=g[2]); d.ellipse([14, 1, 19, 6], fill=g[2])
    d.rectangle([5, 3, 6, 4], fill=(255, 255, 240, 255)); d.point((6, 4), fill=INK)
    d.rectangle([16, 3, 17, 4], fill=(255, 255, 240, 255)); d.point((16, 4), fill=INK)
    d.line([8, 10, 14, 10], fill=g[0]); d.point((7, 9), fill=g[0]); d.point((15, 9), fill=g[0])
    d.point((6, 7), fill=g[3]); d.point((9, 6), fill=g[3]); d.point((12, 13), fill=g[1])
    img = outline(pad(img))
    save('frog', img, img.width // 2, img.height // 2)


def boot():
    """An old boot, the classic thing to fish out of a puddle."""
    W, H = 20, 22
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    b = [(60, 34, 16, 255), (100, 60, 28, 255), (140, 92, 48, 255)]
    d.rectangle([4, 1, 12, 15], fill=b[1])
    d.polygon([(4, 12), (4, 19), (19, 19), (19, 15), (12, 12)], fill=b[1])
    d.rectangle([3, 19, 19, 20], fill=b[0])
    d.line([5, 2, 5, 14], fill=b[2]); d.line([4, 1, 12, 1], fill=b[2])
    for y in (4, 7, 10):
        d.point((10, y), fill=(220, 210, 180, 255)); d.point((11, y + 1), fill=(220, 210, 180, 255))
    d.point((15, 17), fill=b[0]); d.point((17, 16), fill=WATERS['graben'][2]); d.point((8, 21 - 4), fill=b[2])
    img = outline(pad(img))
    save('boot', img, img.width // 2, img.height // 2)


def bottle():
    """Message in a bottle: green glass, cork and a rolled note, upright so it reads at book size."""
    W, H = 14, 24
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    g = [(24, 80, 40, 255), (44, 128, 62, 255), (96, 182, 110, 255), (190, 240, 200, 255)]
    d.rectangle([5, 0, 8, 2], fill=(150, 100, 52, 255)); d.line([5, 0, 8, 0], fill=(186, 136, 78, 255))
    d.rectangle([5, 3, 8, 7], fill=g[1])
    d.polygon([(5, 7), (8, 7), (12, 11), (1, 11)], fill=g[1])
    d.rectangle([1, 11, 12, 22], fill=g[1])
    d.line([1, 22, 12, 22], fill=g[0]); d.line([12, 11, 12, 22], fill=g[0])
    # rolled note inside
    d.rectangle([4, 12, 9, 19], fill=(232, 214, 160, 255)); d.line([4, 12, 9, 12], fill=(250, 238, 200, 255))
    d.line([5, 15, 8, 15], fill=(150, 110, 60, 255)); d.line([5, 17, 7, 17], fill=(150, 110, 60, 255))
    d.point((4, 19), fill=(200, 170, 110, 255)); d.point((9, 19), fill=(200, 170, 110, 255))
    # glass shine
    d.line([2, 12, 2, 20], fill=g[2]); d.point((2, 13), fill=g[3]); d.point((6, 4), fill=g[2])
    img = outline(pad(img))
    save('bottle', img, img.width // 2, img.height // 2)


def clean_rim(img, rounds=2):
    """Strip the light parchment fringe the flood leaves outside the art's dark outline, then close
    the outline where the source had gaps, so no pale pixels sit on the rim."""
    import numpy as np
    a = np.array(img.convert('RGBA'))
    a[a[..., 3] < 128] = 0
    a[..., 3] = np.where(a[..., 3] > 0, 255, 0)

    def rim(al):
        p = np.pad(al, 1)
        inner = p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
        return al & ~inner

    for _ in range(rounds):
        al = a[..., 3] > 0
        light = a[..., :3].max(-1) > 120
        a[rim(al) & light] = 0
    al = a[..., 3] > 0
    p = np.pad(al, 1)
    near = p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    # transparent pixels touching a pale rim pixel get ink
    pale = np.pad(rim(al) & (a[..., :3].max(-1) > 90), 1)
    near_pale = pale[:-2, 1:-1] | pale[2:, 1:-1] | pale[1:-1, :-2] | pale[1:-1, 2:]
    a[~al & near & near_pale] = INK
    out = Image.fromarray(a, 'RGBA')
    out = pad(out)
    return out.crop(out.getbbox())


def relic_items():
    """HerpDerp relic cards without their frame and parchment, so they can fly out of the water and
    show a readable silhouette in the book. Source art stays untouched (file pixels, already 2x)."""
    for n in ('ente', 'socke', 'pantoffel', 'kronkorken', 'topfdeckel', 'hufeisen', 'wurstbrot', 'kerze',
              'ablassbrief', 'gral'):
        im = Image.open(f'client/assets/herpderp/relic_{n}.png').convert('RGBA')
        W, H = im.size
        c = im.crop((14, 14, W - 14, H - 12))
        p, (w, h) = c.load(), c.size
        for x in range(w):
            for y in range(h):
                if x < 2 or y < 2 or x >= w - 2 or y >= h - 2:
                    p[x, y] = (0, 0, 0, 0)
        # flood the parchment away from the edges
        seen, q = set(), deque([(x, 2) for x in range(w)] + [(x, h - 3) for x in range(w)] + [(2, y) for y in range(h)] + [(w - 3, y) for y in range(h)])
        while q:
            a, b = q.popleft()
            if (a, b) in seen or not (0 <= a < w and 0 <= b < h):
                continue
            seen.add((a, b))
            col = p[a, b]
            if col[3] > 0 and not (sum(col[:3]) > 430 and col[0] > col[2] + 20):
                continue
            p[a, b] = (0, 0, 0, 0)
            q.extend(((a + 1, b), (a - 1, b), (a, b + 1), (a, b - 1)))
        c = c.crop(c.getbbox())
        c = clean_rim(c)
        c.save(os.path.join(DST, f'item_{n}.png'), optimize=True)
        meta[f'item_{n}'] = [c.width, c.height, c.width // 2, c.height // 2]


# Rod tip relative to the foot anchor of angler_1..4 (file pixels); the game hangs the line here.
ROD_TIP = (50, -116)


def angler():
    """The HerpDerp peasant from behind with a fishing rod instead of his pitchfork: the metal
    tines are cut away, the wooden shaft grows into a tapered rod with guides and a reel.
    Works on the file pixels (hq art), so the rest of the figure stays untouched."""
    import colorsys
    man = json.load(open('client/assets/herpderp/manifest.json'))
    for f in (1, 2, 3, 4):
        key = f'peasant_n_idle{f}'
        im = Image.open(f'client/assets/herpderp/{key}.png').convert('RGBA')
        W, H = im.size
        px = im.load()
        ax, ay = man[key]['ax'], man[key]['ay']

        def kind(x, y):
            r, g, b, a = px[x, y]
            if a < 128:
                return '.'
            h, s_, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if v < 0.25:
                return '#'
            if s_ < 0.18:
                return 'm'
            return 'o'
        # metal of the fork head: grey pixels right of the hat brim, above the hand
        metal = {(x, y) for x in range(70, W) for y in range(0, 58) if kind(x, y) == 'm'}
        x0 = min(x for x, _ in metal)
        cut = set(metal)
        # its ink outline, unless that ink also borders the hat or the shaft
        for x in range(x0 - 3, W):
            for y in range(0, 58):
                if kind(x, y) != '#':
                    continue
                nb = [(x + dx, y + dy) for dx in (-2, -1, 0, 1, 2) for dy in (-2, -1, 0, 1, 2)]
                near_metal = any(q in metal for q in nb)
                near_body = any(0 <= q[0] < W and 0 <= q[1] < H and q not in metal and kind(*q) == 'o' for q in nb
                                if abs(q[0] - x) + abs(q[1] - y) <= 1)
                if near_metal and not near_body:
                    cut.add((x, y))
        for q in cut:
            px[q] = (0, 0, 0, 0)
        # drop leftover crumbs of the fork: keep only the biggest connected figure
        seen, comps = set(), []
        for y0 in range(H):
            for x0_ in range(W):
                if px[x0_, y0][3] == 0 or (x0_, y0) in seen:
                    continue
                comp, st = [], [(x0_, y0)]
                seen.add((x0_, y0))
                while st:
                    x, y = st.pop(); comp.append((x, y))
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                        q = (x + dx, y + dy)
                        if 0 <= q[0] < W and 0 <= q[1] < H and q not in seen and px[q][3] > 0:
                            seen.add(q); st.append(q)
                comps.append(comp)
        comps.sort(key=len)
        for comp in comps[:-1]:
            for q in comp:
                px[q] = (0, 0, 0, 0)
        # shaft top: lowest row the metal reached, its middle column
        my = max(y for _, y in metal)
        row = [x for x, y in metal if y == my]
        sx, sy = (min(row) + max(row)) / 2, my
        # sample the shaft wood just below
        wood = [px[int(sx), int(sy) + k] for k in range(4, 14) if px[int(sx), int(sy) + k][3] > 200 and kind(int(sx), int(sy) + k) == 'o']
        wood = sorted(wood, key=lambda c: sum(c[:3])) or [WOOD[1], WOOD[2]]
        dark, light = wood[0], wood[-1]
        tx, ty = ax + ROD_TIP[0], ay + ROD_TIP[1]
        # canvas grows upwards so the rod fits
        top = max(0, -int(ty) + 4)
        out = Image.new('RGBA', (W + 8, H + top))
        out.paste(im, (0, top))
        d = ImageDraw.Draw(out)
        sy += top; ty += top
        n = int(math.hypot(tx - sx, ty - sy))
        pts = [(sx + (tx - sx) * k / n, sy + 4 + (ty - sy - 4) * k / n) for k in range(n + 1)]
        # ink first, then wood: tapered from 5 to 2 px
        for k, (x, y) in enumerate(pts):
            w = 5 - 3 * k / n
            d.ellipse([x - w / 2 - 2, y - w / 2 - 2, x + w / 2 + 2, y + w / 2 + 2], fill=INK)
        for k, (x, y) in enumerate(pts):
            w = 5 - 3 * k / n
            d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=dark)
        for k, (x, y) in enumerate(pts):
            w = 5 - 3 * k / n
            if w > 2.6:
                d.point((x - 1, y), fill=light)
        # guides
        for k in (0.35, 0.6, 0.85):
            x, y = pts[int(n * k)]
            d.rectangle([x - 3, y - 1, x + 2, y + 1], fill=INK)
            d.point((x + 1, y), fill=STONE[2])
        # reel beside the hand
        rx, ry = sx + 7, sy + 22
        d.ellipse([rx - 6, ry - 6, rx + 6, ry + 6], fill=INK)
        d.ellipse([rx - 4, ry - 4, rx + 4, ry + 4], fill=STONE[1])
        d.ellipse([rx - 2, ry - 2, rx + 2, ry + 2], fill=STONE[2])
        d.point((rx - 2, ry - 3), fill=STONE[3])
        d.line([rx, ry, rx + 5, ry + 3], fill=INK, width=2)
        out.save(os.path.join(DST, f'angler_{f}.png'), optimize=True)
        meta[f'angler_{f}'] = [out.width, out.height, ax, ay + top]


def main():
    os.makedirs(DST, exist_ok=True)
    os.makedirs(RAW, exist_ok=True)
    ground(); bucket()
    for kind in WATERS:
        for lv in range(3):
            puddle(kind, lv)
    for s in 'sml':
        shadow(s)
    bobber(); linedot(); ripples(); splash(); bang()
    reeds(0); reeds(1); lily(0); lily(1); firefly()
    glint('glint_sun', [(255, 240, 160, 150), (255, 255, 230, 220)])
    glint('glint_moon', [(200, 220, 255, 140), (240, 248, 255, 220)])
    tint('tint_morgen', (255, 170, 120, 40))
    tint('tint_abend', (150, 50, 90, 70))
    tint('tint_nacht', (10, 20, 70, 150))
    icons(); bars()

    grey = [(70, 74, 80, 255), (120, 126, 134, 255), (170, 176, 182, 255)]
    brown = [(70, 50, 24, 255), (120, 92, 46, 255), (160, 132, 76, 255)]
    fish('fish_stint', 18, 6, grey, (220, 224, 226, 255), [(90, 96, 104, 255), (150, 156, 164, 255)], seed=1)
    fish('fish_karpfen', 30, 13, brown, (210, 190, 130, 255), [(100, 70, 34, 255), (150, 110, 60, 255)],
         spots=10, fork=False, whiskers=True, seed=2)
    fish('fish_rotflosse', 24, 9, [(80, 90, 70, 255), (140, 150, 120, 255), (190, 196, 170, 255)], (236, 236, 220, 255),
         [(180, 40, 30, 255), (240, 110, 80, 255)], seed=3)
    fish('fish_schlammbeisser', 36, 6, [(40, 32, 22, 255), (78, 62, 40, 255), (112, 92, 60, 255)], (150, 128, 90, 255),
         [(50, 40, 26, 255), (90, 74, 50, 255)], long_tail=True, whiskers=True, spots=6, seed=4)
    fish('fish_glotzbarsch', 24, 12, [(60, 90, 40, 255), (120, 150, 60, 255), (180, 196, 90, 255)], (236, 220, 170, 255),
         [(200, 80, 30, 255), (240, 140, 60, 255)], eye=2, stripes=4, seed=5)
    fish('fish_hecht', 40, 9, [(40, 70, 40, 255), (80, 120, 60, 255), (140, 170, 100, 255)], (220, 220, 180, 255),
         [(70, 90, 50, 255), (120, 150, 80, 255)], spots=14, mouth_down=True, seed=6)
    fish('fish_forelle', 30, 10, [(70, 80, 90, 255), (150, 150, 140, 255), (230, 150, 150, 255)], (250, 240, 230, 255),
         [(110, 110, 110, 255), (170, 160, 150, 255)], spots=12, seed=7)
    fish('fish_mondgruendling', 22, 8, [(110, 130, 170, 255), (170, 190, 220, 255), (220, 232, 250, 255)], (250, 252, 255, 255),
         [(140, 160, 200, 255), (210, 220, 250, 255)], eye=2, seed=8)
    fish('fish_wels', 38, 12, [(30, 30, 36, 255), (66, 64, 72, 255), (100, 98, 104, 255)], (170, 160, 140, 255),
         [(40, 40, 46, 255), (80, 80, 90, 255)], fork=False, whiskers=True, lantern=True, seed=9)
    fish('fish_zehntbarsch', 26, 12, [(90, 70, 20, 255), (150, 120, 40, 255), (200, 170, 80, 255)], (240, 220, 160, 255),
         [(120, 90, 30, 255), (190, 150, 60, 255)], coins=True, stripes=2, seed=10)
    fish('fish_sonntagskarpfen', 30, 13, SUN, (255, 250, 210, 255), [(210, 130, 20, 255), (255, 210, 80, 255)],
         fork=False, whiskers=True, spots=6, seed=11)
    fish('fish_koenigin', 34, 13, [(120, 40, 120, 255), (190, 80, 170, 255), (240, 150, 210, 255)], (255, 230, 240, 255),
         [(110, 40, 140, 255), (200, 120, 230, 255)], crown=True, eye=2, seed=12)
    frog(); boot(); bottle(); relic_items(); angler()

    with open(os.path.join(DST, 'sprites.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'))
    print(f'{len(meta)} sprites -> {DST}')


if __name__ == '__main__':
    main()
