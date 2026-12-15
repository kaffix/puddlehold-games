"""Own HerpDerp-style sprites for Pfützenschlucker (client/gulp/): the puddles in eight waters,
their faces, splash, bubble and crown. house rule (06.11.2026): nothing drawn in code.

Usage: python3 scripts/make-gulp.py
Writes client/gulp/sprites/*.png plus sprites.json ([w, h, anchorX, anchorY] in file pixels).
Same rules as scripts/make-hops.py: art pixels at 2x, dark 1 px outline, banded shading.
"""
import json
import math
import os
import random

from PIL import Image, ImageDraw

DST = 'client/gulp/sprites'
SS = 2
OUTLINE = (40, 24, 16, 255)
WHITE = (255, 250, 236, 255)

# dark, mid, light, glint
WATERS = {
    'blue': [(34, 78, 138), (62, 138, 204), (118, 190, 238), (214, 242, 255)],
    'mud': [(70, 44, 22), (112, 76, 40), (152, 112, 66), (210, 180, 130)],
    'green': [(32, 84, 36), (66, 136, 54), (124, 186, 74), (214, 240, 160)],
    'violet': [(66, 34, 96), (112, 64, 150), (166, 112, 200), (232, 206, 250)],
    'orange': [(132, 58, 14), (200, 104, 30), (240, 160, 62), (255, 228, 160)],
    'grey': [(58, 66, 74), (98, 110, 120), (146, 160, 168), (226, 234, 238)],
    'red': [(110, 24, 30), (176, 46, 50), (226, 96, 90), (255, 210, 200)],
    'teal': [(18, 88, 84), (36, 146, 134), (96, 204, 186), (210, 250, 240)],
}
MUD_RIM = [(58, 36, 18), (92, 60, 30)]
GOLD = [(150, 92, 16), (226, 160, 30), (255, 214, 64), (255, 246, 190)]

meta = {}


def rgba(c):
    return (*c[:3], 255)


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
    big = img.resize((img.width * SS, img.height * SS), Image.NEAREST)
    big.save(os.path.join(DST, f'{key}.png'), optimize=True)
    meta[key] = [big.width, big.height, ax * SS, ay * SS]


def blob(d, cx, cy, rx, ry, col, lobes, k=1.0):
    d.ellipse([cx - rx * k, cy - ry * k, cx + rx * k, cy + ry * k], fill=col)
    for a, r, s in lobes:
        lx, ly = cx + math.cos(a) * rx * r * k, cy + math.sin(a) * ry * r * k
        d.ellipse([lx - s * k, ly - s * 0.55 * k, lx + s * k, ly + s * 0.55 * k], fill=col)


HALF = 112  # half width of the water in art pixels; drawn at about 1 device px per art px


def ellipse(d, cx, cy, rx, ry, col):
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=col)


def puddle(name, pal, frame):
    """Seen from above at the iso tilt (2:1). Muddy rim lit from the top left, a shadow band under
    the far rim, lighter shallow water in front, a sky reflection and ripples that move between
    the three frames. The game anchors it at the centre and scales it with the puddle's size."""
    rnd = random.Random(7)
    rx, ry = HALF, HALF // 2
    W, H = rx * 2 + 24, ry * 2 + 24
    cx, cy = W // 2, H // 2
    lobes = [(i / 13 * 2 * math.pi + rnd.uniform(-0.15, 0.15), rnd.uniform(0.86, 0.96), rnd.uniform(10, 16)) for i in range(13)]
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    # rim: dark mud, a lit lip on the far (top left) side
    blob(d, cx, cy + 2, rx + 6, ry + 5, rgba(MUD_RIM[0]), lobes)
    blob(d, cx - 1, cy, rx + 5, ry + 4, rgba(MUD_RIM[1]), lobes, 0.985)
    blob(d, cx, cy + 2, rx + 3, ry + 3, rgba(MUD_RIM[0]), lobes, 0.975)
    # water: deep under the far rim, mid in the middle, shallow towards the viewer
    blob(d, cx, cy + 1, rx, ry, rgba(pal[0]), lobes, 0.95)
    blob(d, cx, cy + 5, rx - 3, ry - 4, rgba(pal[1]), lobes, 0.93)
    ellipse(d, cx + 6, cy + ry * 0.38, rx * 0.62, ry * 0.42, rgba(pal[2]))
    ellipse(d, cx + 4, cy + ry * 0.32, rx * 0.5, ry * 0.32, rgba(pal[1]))
    # sky reflection, top left, two bands
    ellipse(d, cx - rx * 0.42, cy - ry * 0.25, rx * 0.28, ry * 0.2, rgba(pal[2]))
    ellipse(d, cx - rx * 0.46, cy - ry * 0.3, rx * 0.16, ry * 0.11, rgba(pal[3]))
    # ripples: short arcs that drift
    s = frame * 4
    for i, (gx, gy, gl) in enumerate([(-0.15, -0.55, 0.22), (0.45, -0.3, 0.16), (0.2, 0.62, 0.2), (-0.62, 0.35, 0.14), (0.68, 0.2, 0.1)]):
        x0 = cx + rx * gx + (s if i % 2 == 0 else -s)
        y0 = cy + ry * gy
        w = rx * gl
        d.arc([x0 - w, y0 - 3, x0 + w, y0 + 3], 200, 340, fill=rgba(pal[3] if i < 2 else pal[2]), width=2)
    # a few pebbles and grass tufts on the rim
    for i in range(7):
        a = rnd.uniform(0, 2 * math.pi)
        px, py = cx + math.cos(a) * (rx + 3), cy + math.sin(a) * (ry + 3)
        if rnd.random() < 0.5:
            d.rectangle([px - 2, py - 1, px + 1, py + 1], fill=(150, 140, 120, 255))
            d.point([px - 1, py - 1], fill=(200, 190, 170, 255))
        else:
            for k in (-2, 0, 2):
                d.line([px + k, py, px + k + (k // 2), py - 4], fill=(88, 150, 50, 255))
    save(f'puddle_{name}_{frame}', outline(img), cx, cy)


REED = [(46, 70, 24), (78, 112, 36), (122, 156, 58)]
LILY = [(40, 96, 40), (72, 140, 60), (240, 200, 220)]

# Half widths in art pixels of the four village ponds (the game draws every sprite at one scale).
POND_HALVES = [266, 200, 244, 178]


def pond(idx):
    """Village pond: stays put, never swallows. Calm blue with a reed bed and lily pads,
    so it reads as scenery next to the puddles with faces."""
    rnd = random.Random(40 + idx)
    pal = WATERS['blue']
    rx = POND_HALVES[idx]
    ry = rx // 2
    big = rx / 64
    W, H = rx * 2 + 16, ry * 2 + 30
    cx, cy = W / 2, H - ry - 8
    lobes = [(i / 11 * 2 * math.pi + rnd.uniform(-0.25, 0.25), rnd.uniform(0.8, 0.95), rnd.uniform(7, 12) * big) for i in range(11)]
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    blob(d, cx, cy + 1.5, rx + 3, ry + 3, rgba(MUD_RIM[1]), lobes)
    blob(d, cx, cy + 2, rx + 1.5, ry + 1.5, rgba(MUD_RIM[0]), lobes, 0.97)
    blob(d, cx, cy, rx, ry, rgba(pal[0]), lobes, 0.92)
    blob(d, cx, cy + 2, rx * 0.9, ry * 0.8, rgba(pal[1]), lobes, 0.86)
    d.ellipse([cx - rx * 0.55, cy - ry * 0.4 + 3, cx + rx * 0.55, cy + ry * 0.4 + 3], fill=rgba(pal[2]))
    d.ellipse([cx - rx * 0.45, cy - ry * 0.3 + 4, cx + rx * 0.45, cy + ry * 0.3 + 4], fill=rgba(pal[1]))
    for gx, gy, gl in [(-0.5, -0.45, 0.2), (0.2, -0.55, 0.12), (0.35, 0.4, 0.15)]:
        d.line([cx + rx * gx, cy + ry * gy, cx + rx * (gx + gl), cy + ry * gy], fill=rgba(pal[3]))
    # lily pads
    for _ in range(int(4 * big)):
        a = rnd.uniform(0, 2 * math.pi)
        x, y = cx + math.cos(a) * rx * rnd.uniform(0.3, 0.75), cy + math.sin(a) * ry * rnd.uniform(0.3, 0.7)
        d.ellipse([x - 4, y - 2, x + 4, y + 2], fill=rgba(LILY[1]))
        d.line([x, y, x + 3, y - 1], fill=rgba(LILY[0]))
        if rnd.random() < 0.5:
            d.rectangle([x - 1, y - 2, x, y - 1], fill=rgba(LILY[2]))
    img = outline(img)
    # reed bed on the back left and right edge, drawn over the rim
    d = ImageDraw.Draw(img)
    for side in (-1, 1):
        bx = cx + side * rx * rnd.uniform(0.55, 0.75)
        by = cy - ry * 0.75
        for k in range(int(7 * big)):
            x = bx + rnd.uniform(-9, 9) * big
            y = by + rnd.uniform(-3, 5)
            h = rnd.randint(9, 17)
            d.line([x, y, x + rnd.choice((-1, 0, 1)), y - h], fill=rgba(REED[rnd.randint(0, 1)]))
            if rnd.random() < 0.5:
                d.rectangle([x - 1, y - h - 3, x, y - h + 1], fill=(110, 66, 30, 255))
    save(f'pond_{idx}', img, int(cx), int(cy))


EYE_SHADE = (206, 200, 186, 255)
LIP = (92, 26, 18, 255)
TONGUE = (220, 92, 92, 255)


def eye(key, lid):
    """Big cartoon eye (the pupil is a separate sprite so it can look around).
    lid = 0 open, 1 half shut (worried), 2 shut (blink)."""
    img = Image.new('RGBA', (22, 26))
    d = ImageDraw.Draw(img)
    if lid == 2:
        d.arc([2, 6, 19, 20], 20, 160, fill=OUTLINE, width=3)
        save(key, img, 11, 13)
        return
    d.ellipse([1, 1, 20, 24], fill=WHITE)
    d.ellipse([3, 14, 18, 24], fill=EYE_SHADE)
    d.ellipse([3, 12, 18, 22], fill=WHITE)
    if lid == 1:
        d.rectangle([0, 0, 21, 10], fill=(0, 0, 0, 0))
        d.line([1, 11, 20, 9], fill=OUTLINE, width=2)
    save(key, outline(img), 11, 13)


def pupil():
    img = Image.new('RGBA', (10, 11))
    d = ImageDraw.Draw(img)
    d.ellipse([0, 0, 9, 10], fill=OUTLINE)
    d.ellipse([2, 2, 4, 4], fill=WHITE)
    d.point([6, 7], fill=(120, 110, 100, 255))
    save('pupil', img, 5, 5)


def mouth(key, kind):
    img = Image.new('RGBA', (34, 22))
    d = ImageDraw.Draw(img)
    if kind == 'smile':
        d.chord([5, -8, 28, 14], 15, 165, fill=LIP)
        d.chord([11, 6, 22, 14], 0, 180, fill=TONGUE)
        d.line([7, 5, 26, 5], fill=LIP)
        save(key, outline(img), 17, 5)
    elif kind == 'open':
        d.ellipse([7, 2, 26, 21], fill=LIP)
        d.ellipse([11, 12, 22, 21], fill=TONGUE)
        d.line([12, 5, 20, 5], fill=(140, 50, 40, 255))
        save(key, outline(img), 17, 11)
    else:  # worried wobble
        pts = [(4, 12), (9, 8), (14, 12), (19, 8), (24, 12), (29, 8)]
        d.line(pts, fill=LIP, width=3, joint='curve')
        save(key, outline(img), 17, 10)


def splash(frame):
    """Water jumps up where something sinks: a column, then droplets flying out and a ring
    that spreads, 5 frames, anchored on the water line."""
    pal = WATERS['blue']
    W, H = 72, 52
    cx, cy = W // 2, H - 12
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    k = (frame + 1) / 5
    rx, ry = 8 + 22 * k, 3 + 7 * k
    if frame < 4:
        d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=rgba(pal[2]), width=3)
        d.arc([cx - rx + 2, cy - ry + 1, cx + rx - 2, cy + ry - 1], 200, 340, fill=rgba(pal[3]))
    if frame < 3:
        h = 22 - frame * 8
        d.ellipse([cx - 5, cy - 3, cx + 5, cy + 3], fill=rgba(pal[2]))
        d.rectangle([cx - 4, cy - h, cx + 4, cy], fill=rgba(pal[2]))
        d.ellipse([cx - 5, cy - h - 4, cx + 5, cy - h + 4], fill=rgba(pal[3]))
        d.line([cx - 2, cy - h + 2, cx - 2, cy - 2], fill=rgba(pal[3]))
    if frame >= 1:
        for i in range(8):
            a = math.pi + (i + 0.5) / 8 * math.pi
            dist = 8 + 24 * k
            x = cx + math.cos(a) * dist * 1.15
            y = cy + math.sin(a) * dist * 0.9 + 30 * k * k - 6
            r = 3 if frame < 3 else 2
            d.ellipse([x - r, y - r, x + r, y + r], fill=rgba(pal[2] if i % 2 else pal[3]))
    save(f'splash_{frame}', outline(img, rgba(pal[0])), cx, cy)


def crown():
    img = Image.new('RGBA', (22, 16))
    d = ImageDraw.Draw(img)
    d.polygon([(2, 14), (2, 5), (6, 9), (11, 2), (16, 9), (20, 5), (20, 14)], fill=rgba(GOLD[1]))
    d.rectangle([2, 11, 20, 14], fill=rgba(GOLD[0]))
    d.line([3, 10, 19, 10], fill=rgba(GOLD[2]))
    d.line([11, 3, 11, 6], fill=rgba(GOLD[3]))
    for x, c in ((6, (210, 40, 40)), (11, (60, 140, 230)), (16, (210, 40, 40))):
        d.rectangle([x - 1, 12, x, 13], fill=rgba(c))
    save('crown', outline(img), 11, 15)


def arrow():
    """Edge marker that points to a rival off screen, one per water and per eighth of a turn
    (drawn upright, never rotated in the game, so its pixels stay on the grid)."""
    shape = [(-7, -6), (8, 0), (-7, 6), (-3, 0)]
    for name, pal in WATERS.items():
        for k in range(8):
            a = k * math.pi / 4
            rot = lambda p: (10 + p[0] * math.cos(a) - p[1] * math.sin(a), 10 + p[0] * math.sin(a) + p[1] * math.cos(a))
            img = Image.new('RGBA', (21, 21))
            d = ImageDraw.Draw(img)
            d.polygon([rot(p) for p in shape], fill=rgba(pal[1]))
            d.polygon([rot(p) for p in [(-6, -5), (7, 0), (-3, 0)]], fill=rgba(pal[2]))
            d.line([rot((-5, -4)), rot((5, -1))], fill=rgba(pal[3]))
            save(f'arrow_{name}_{k}', outline(img), 10, 10)


def main():
    os.makedirs(DST, exist_ok=True)
    for name, pal in WATERS.items():
        for f in range(3):
            puddle(name, pal, f)
    for i in range(len(POND_HALVES)):
        pond(i)
    eye('eye', 0)
    eye('eye_half', 1)
    eye('eye_shut', 2)
    pupil()
    mouth('mouth_smile', 'smile')
    mouth('mouth_open', 'open')
    mouth('mouth_worry', 'worry')
    for f in range(5):
        splash(f)
    crown()
    arrow()
    with open(os.path.join(DST, 'sprites.json'), 'w') as fh:
        json.dump(meta, fh, indent=0, sort_keys=True)
    print(f'{len(meta)} sprites -> {DST}')


if __name__ == '__main__':
    main()
