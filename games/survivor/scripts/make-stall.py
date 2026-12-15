"""Own HerpDerp-style sprites for Stall-Merge (06.11.2026: nothing drawn in code,
every game gets its own sprites in the HerpDerp style). Most animals are HerpDerp figures
from client/assets/herpderp; this script makes the pen around them plus the two animals
HerpDerp lacks: the chick (drawn) and the cow (the ox from oxram_idle1, cut from its cart
and repainted black and white).

Usage: python3 scripts/make-stall.py
Writes client/stall/sprites/*.png plus sprites.json (size per sprite, file pixels).
Pen parts follow scripts/make-hops.py: art pixels drawn at 2x, dark 1 px outline, three-tone
shading, light from the top left, no smooth gradients. Chick and cow are drawn directly at
HerpDerp file resolution with the figures' 2 px ink outline, so they scale like the others.
"""
import json
import math
import os
import random
from collections import Counter

from PIL import Image, ImageDraw

SRC = 'client/assets/herpderp'

DST = 'client/stall/sprites'
SS = 2
INK = (43, 26, 14, 255)

WOOD = [(70, 40, 18, 255), (112, 70, 34, 255), (150, 100, 52, 255), (186, 136, 78, 255)]
BARN = [(52, 30, 16, 255), (78, 46, 24, 255), (98, 60, 30, 255), (118, 76, 40, 255)]
ROPE = [(120, 86, 44, 255), (176, 136, 80, 255), (220, 186, 120, 255)]
RED = [(122, 32, 18, 255), (196, 58, 34, 255), (240, 110, 70, 255)]
HOT = [(170, 40, 20, 255), (240, 80, 40, 255), (255, 170, 110, 255)]
IRON = [(52, 52, 60, 255), (98, 98, 110, 255), (160, 160, 172, 255)]
PALE = (255, 240, 200, 255)

meta = {}


def save(key, img):
    big = img.resize((img.width * SS, img.height * SS), Image.NEAREST)
    big.save(os.path.join(DST, f'{key}.png'), optimize=True)
    meta[key] = [big.width, big.height]


def barn_back():
    """Back wall of the pen: vertical boards with dark gaps, tiles in both directions."""
    rnd = random.Random(7)
    img = Image.new('RGBA', (24, 24))
    d = ImageDraw.Draw(img)
    for i, x0 in enumerate((0, 8, 16)):
        tone = BARN[1 + (i % 2)]
        d.rectangle([x0, 0, x0 + 7, 23], fill=tone)
        d.line([x0, 0, x0, 23], fill=BARN[0])                # gap between boards
        d.line([x0 + 1, 0, x0 + 1, 23], fill=BARN[3] if i != 1 else BARN[2])  # lit left edge
        for _ in range(2):                                   # grain
            gx, gy = x0 + rnd.randint(3, 6), rnd.randint(0, 18)
            d.line([gx, gy, gx, gy + rnd.randint(3, 5)], fill=BARN[0])
    # nail heads on a cross batten line
    for x0 in (0, 8, 16):
        img.putpixel((x0 + 4, 11), IRON[1])
    save('barn', img)


def post():
    """Side wall of the pen: a thick upright beam, tiles vertically."""
    img = Image.new('RGBA', (12, 16))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 11, 15], fill=WOOD[2])
    d.line([0, 0, 0, 15], fill=INK)
    d.line([11, 0, 11, 15], fill=INK)
    d.line([1, 0, 1, 15], fill=WOOD[3])
    d.line([2, 0, 2, 15], fill=WOOD[3])
    d.line([9, 0, 9, 15], fill=WOOD[1])
    d.line([10, 0, 10, 15], fill=WOOD[0])
    d.line([5, 2, 5, 7], fill=WOOD[1])
    d.line([7, 9, 7, 13], fill=WOOD[1])
    img.putpixel((6, 4), IRON[2])
    save('post', img)


def post_cap():
    img = Image.new('RGBA', (16, 8))
    d = ImageDraw.Draw(img)
    d.rectangle([1, 1, 14, 6], fill=WOOD[2])
    d.line([2, 1, 13, 1], fill=WOOD[3])
    d.line([2, 2, 2, 5], fill=WOOD[3])
    d.line([2, 6, 13, 6], fill=WOOD[1])
    d.rectangle([0, 0, 15, 7], outline=INK)
    save('cap', img)


def floor():
    """Bottom beam of the pen, tiles horizontally."""
    img = Image.new('RGBA', (16, 12))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 15, 11], fill=WOOD[1])
    d.line([0, 0, 15, 0], fill=INK)
    d.line([0, 1, 15, 1], fill=WOOD[3])
    d.line([0, 2, 15, 2], fill=WOOD[2])
    d.line([0, 11, 15, 11], fill=INK)
    d.line([0, 10, 15, 10], fill=WOOD[0])
    d.line([3, 5, 9, 5], fill=WOOD[0])
    d.line([11, 7, 14, 7], fill=WOOD[0])
    img.putpixel((1, 6), IRON[2])
    save('floor', img)


def rail():
    """Rail across the top of the pen that the hook runs along, tiles horizontally."""
    img = Image.new('RGBA', (16, 8))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 15, 7], fill=WOOD[2])
    d.line([0, 0, 15, 0], fill=INK)
    d.line([0, 7, 15, 7], fill=INK)
    d.line([0, 1, 15, 1], fill=WOOD[3])
    d.line([0, 6, 15, 6], fill=WOOD[1])
    d.line([4, 3, 10, 3], fill=WOOD[1])
    save('rail', img)


def trolley():
    img = Image.new('RGBA', (16, 10))
    d = ImageDraw.Draw(img)
    for cx in (4, 11):
        d.ellipse([cx - 3, 0, cx + 3, 6], fill=IRON[1])
        img.putpixel((cx - 1, 1), IRON[2])
        img.putpixel((cx, 3), IRON[0])
    d.rectangle([2, 5, 13, 8], fill=IRON[0])
    d.line([3, 5, 12, 5], fill=IRON[2])
    img = outline(img)
    save('trolley', img)


def rope():
    """Rope from the trolley to the hook, tiles vertically."""
    img = Image.new('RGBA', (4, 4))
    for y in range(4):
        img.putpixel((0, y), INK)
        img.putpixel((3, y), INK)
        img.putpixel((1, y), ROPE[2] if y % 2 == 0 else ROPE[1])
        img.putpixel((2, y), ROPE[0] if y % 2 == 0 else ROPE[1])
    save('rope', img)


def hook():
    img = Image.new('RGBA', (12, 12))
    d = ImageDraw.Draw(img)
    d.rectangle([4, 0, 7, 3], fill=IRON[1])
    d.line([5, 0, 5, 3], fill=IRON[2])
    d.arc([1, 2, 10, 11], 0, 200, fill=IRON[1], width=2)
    d.line([9, 5, 9, 7], fill=IRON[2])
    img = outline(img)
    save('hook', img)


def warn(key, pal):
    """The line the animals must stay below: a rope with little pennants, tiles horizontally."""
    img = Image.new('RGBA', (16, 9))
    d = ImageDraw.Draw(img)
    d.line([0, 1, 15, 1], fill=ROPE[1])
    d.line([0, 2, 15, 2], fill=ROPE[0])
    for x in range(0, 16, 3):
        img.putpixel((x, 1), ROPE[2])
    d.polygon([(4, 3), (11, 3), (7, 8)], fill=pal[1])
    d.line([5, 3, 8, 3], fill=pal[2])
    d.line([5, 4, 6, 5], fill=pal[2])
    d.line([10, 4, 8, 7], fill=pal[0])
    img = outline(img)
    save(key, img)


def dot():
    """Aim guide below the held animal."""
    img = Image.new('RGBA', (4, 4))
    d = ImageDraw.Draw(img)
    d.rectangle([1, 1, 2, 2], fill=PALE)
    img = outline(img)
    save('dot', img)


def outline(img, col=INK):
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


WICK = [(92, 52, 20, 255), (138, 84, 36, 255), (184, 124, 60, 255), (222, 170, 98, 255)]
STEEL = [(70, 74, 86, 255), (120, 126, 140, 255), (176, 182, 194, 255), (226, 230, 236, 255)]


def basket():
    """HUD icon for the basket slot, at HerpDerp file resolution: wicker body, rim and handle,
    lit from the top left, 2 px ink outline like the painted figures."""
    im = Image.new('RGBA', (60, 56))
    d = ImageDraw.Draw(im)
    d.arc([12, 2, 47, 36], 180, 360, fill=WICK[1], width=5)
    d.arc([13, 3, 46, 35], 190, 260, fill=WICK[3], width=2)
    body = [(4, 22), (55, 22), (49, 52), (10, 52)]
    d.polygon(body, fill=WICK[1])
    for row, y in enumerate(range(27, 51, 6)):  # woven rows, bricks offset per row
        inset = (y - 22) // 5
        for i, x in enumerate(range(6 + inset + (row % 2) * 4, 53 - inset, 8)):
            d.rectangle([x, y, x + 5, y + 3], fill=WICK[2])
            d.line([x, y, x + 4, y], fill=WICK[3])
        d.line([5 + inset, y + 5, 54 - inset, y + 5], fill=WICK[0])
    d.polygon([(10, 52), (49, 52), (50, 48), (9, 48)], fill=WICK[0])
    d.rectangle([2, 19, 57, 25], fill=WICK[2])  # rim
    d.line([3, 19, 56, 19], fill=WICK[3])
    d.line([3, 25, 56, 25], fill=WICK[0])
    for x in range(5, 56, 6):
        d.line([x, 21, x + 3, 23], fill=WICK[1])
    return outline(outline(im))


def pitchfork():
    """HUD icon for the pitchfork, at HerpDerp file resolution: three steel tines, bent
    crossbar, wooden shaft; 2 px ink outline."""
    im = Image.new('RGBA', (44, 64))
    d = ImageDraw.Draw(im)
    d.rectangle([19, 24, 24, 63], fill=WICK[1])  # shaft
    d.line([20, 24, 20, 63], fill=WICK[3])
    d.line([24, 24, 24, 63], fill=WICK[0])
    d.rectangle([17, 22, 26, 28], fill=STEEL[0])  # ferrule
    d.line([18, 23, 25, 23], fill=STEEL[2])
    d.arc([5, 4, 38, 30], 20, 160, fill=STEEL[1], width=4)  # crossbar
    d.arc([6, 5, 37, 29], 60, 130, fill=STEEL[3], width=1)
    for x0, top in ((6, 3), (20, 0), (34, 3)):  # tines with a lit edge and a point
        d.rectangle([x0, top + 3, x0 + 3, 21], fill=STEEL[1])
        d.line([x0, top + 3, x0, 21], fill=STEEL[3])
        d.line([x0 + 3, top + 3, x0 + 3, 21], fill=STEEL[0])
        d.polygon([(x0, top + 3), (x0 + 3, top + 3), (x0 + 1, top)], fill=STEEL[2])
    return outline(outline(im))


# UI icon of each animal (first frame), trimmed and fitted into one square so every slot shows
# its animal at the same size. Premultiplied downscale plus a hard alpha edge: no light fringe.
ICON = 64
ICON_OX_X = 126
ICON_SRC = ['chick_1', 'hen_idle1', 'goose_idle1', 'drop_goat', 'sheep_idle1', 'pig_idle1', 'cow',
            'oxram_idle1', 'angryGoose_idle1', 'cavetroll_idle1']


def icon(key, src):
    im = src.crop(src.getbbox())
    k = (ICON - 4) / max(im.width, im.height)
    w, h = max(1, round(im.width * k)), max(1, round(im.height * k))
    im = im.convert('RGBa').resize((w, h), Image.LANCZOS).convert('RGBA')
    px = im.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            px[x, y] = (r, g, b, 255) if a >= 128 else (0, 0, 0, 0)
    out = Image.new('RGBA', (ICON, ICON))
    out.alpha_composite(im, ((ICON - w) // 2, ICON - 2 - h))
    out.save(os.path.join(DST, f'{key}.png'), optimize=True)
    meta[key] = [ICON, ICON]


# ---------- animals at HerpDerp file resolution ----------
YEL = [(196, 128, 24, 255), (240, 180, 40, 255), (252, 214, 70, 255), (255, 240, 150, 255)]
ORA = [(170, 70, 20, 255), (232, 112, 30, 255), (255, 160, 60, 255)]


def save_hq(key, img, box=None):
    img = img.crop(box or img.getbbox())
    img.save(os.path.join(DST, f'{key}.png'), optimize=True)
    meta[key] = [img.width, img.height]


def blink(src, cx, cy, r):
    """Second frame of a resting animal (SM-06): the same picture with the eye at (cx, cy) closed.
    The eye disc is painted over with the fur colour around it and a short ink lid is drawn in it,
    so nothing else moves and both frames sit on one foot anchor."""
    im = src.copy().convert('RGBA')
    px = im.load()
    ring = []
    for y in range(cy - r - 5, cy + r + 6):
        for x in range(cx - r - 5, cx + r + 6):
            if 0 <= x < im.width and 0 <= y < im.height and r + 3 <= math.hypot(x - cx, y - cy) <= r + 5 and px[x, y][3] == 255:
                ring.append(px[x, y])
    skin = Counter(ring).most_common(1)[0][0]
    for y in range(cy - r - 2, cy + r + 3):
        for x in range(cx - r - 2, cx + r + 3):
            if 0 <= x < im.width and 0 <= y < im.height and math.hypot(x - cx, y - cy) <= r + 1.5 and px[x, y][3] == 255:
                px[x, y] = skin
    d = ImageDraw.Draw(im)
    d.arc([cx - r + 1, cy - r // 2 - 1, cx + r - 1, cy + r // 2 + 1], 15, 165, fill=INK, width=2)
    return im


def save_raw(key, img):
    """Same canvas as the source picture (no trim), so the foot anchor of the first frame still fits."""
    img.save(os.path.join(DST, f'{key}.png'), optimize=True)
    meta[key] = [img.width, img.height]


def chick(open_beak, bob):
    """Round yellow chick with the HerpDerp googly eye; frame 2 peeps and dips a pixel."""
    im = Image.new('RGBA', (54, 52))
    d = ImageDraw.Draw(im)
    o = bob
    for lx in (20, 29):  # legs and feet, the body covers their tops
        d.rectangle([lx, 40 + o, lx + 1, 47], fill=ORA[1])
        d.rectangle([lx - 3, 47, lx + 4, 48], fill=ORA[1])
        d.point([(lx - 3, 48), (lx + 4, 48)], fill=ORA[0])
    d.ellipse([6, 17 + o, 40, 45 + o], fill=YEL[1])
    d.ellipse([7, 17 + o, 37, 41 + o], fill=YEL[2])
    d.ellipse([10, 19 + o, 22, 27 + o], fill=YEL[3])
    d.ellipse([18, 4 + o, 44, 30 + o], fill=YEL[1])
    d.ellipse([18, 4 + o, 42, 27 + o], fill=YEL[2])
    d.ellipse([21, 6 + o, 30, 13 + o], fill=YEL[3])
    d.polygon([(28, 6 + o), (26, 0 + o), (31, 4 + o)], fill=YEL[2])
    d.polygon([(31, 5 + o), (33, 0 + o), (34, 6 + o)], fill=YEL[1])
    d.ellipse([9, 27 + o, 26, 38 + o], fill=YEL[1])
    d.ellipse([10, 27 + o, 24, 35 + o], fill=YEL[2])
    d.line([13, 35 + o, 22, 35 + o], fill=YEL[0])
    d.line([12, 32 + o, 15, 35 + o], fill=YEL[0])
    d.ellipse([34, 19 + o, 38, 22 + o], fill=(250, 150, 120, 255))
    if open_beak:
        d.polygon([(40, 13 + o), (50, 13 + o), (41, 17 + o)], fill=ORA[2])
        d.polygon([(40, 19 + o), (48, 21 + o), (40, 22 + o)], fill=ORA[1])
        d.polygon([(41, 17 + o), (44, 17 + o), (41, 19 + o)], fill=(120, 30, 20, 255))
    else:
        d.polygon([(40, 14 + o), (51, 17 + o), (40, 21 + o)], fill=ORA[1])
        d.polygon([(40, 14 + o), (51, 17 + o), (40, 17 + o)], fill=ORA[2])
        d.line([40, 17 + o, 48, 17 + o], fill=ORA[0])
    d.ellipse([28, 8 + o, 38, 19 + o], fill=INK)
    d.ellipse([29, 9 + o, 37, 18 + o], fill=(255, 255, 255, 255))
    d.rectangle([34, 12 + o, 36, 15 + o], fill=INK)
    d.point([(35, 12 + o)], fill=(255, 255, 255, 255))
    return outline(outline(im))


COW_W = [(128, 118, 124), (178, 170, 170), (214, 208, 200), (238, 232, 220)]
COW_B = [(24, 22, 28), (42, 40, 48), (62, 60, 68), (88, 86, 96)]


def cow():
    """The ox of oxram_idle1 without cart and harness, repainted as a black-and-white cow."""
    ox = Image.open(os.path.join(SRC, 'oxram_idle1.png')).convert('RGBA')
    c = ox.crop((100, 0, ox.width, ox.height))
    W, H = c.size
    k = 5  # the masks were measured on a 5x zoom of the crop

    def poly(pts):
        return [(x / k, y / k) for x, y in pts]
    cart = poly([(0, 0), (160, 0), (160, 172), (60, 212), (38, 260), (28, 400), (42, 560), (42, 700), (0, 700)])
    strap_v = poly([(250, 172), (312, 172), (268, 245), (240, 320), (232, 385), (240, 560), (248, 585), (192, 585),
                    (182, 470), (176, 380), (186, 300), (212, 226)])
    strap_h = poly([(220, 372), (382, 372), (382, 438), (220, 438)])
    m = Image.new('L', (W, H), 0)
    ImageDraw.Draw(m).polygon(cart, fill=255)
    ms = Image.new('L', (W, H), 0)
    ImageDraw.Draw(ms).polygon(strap_v, fill=255)
    ImageDraw.Draw(ms).polygon(strap_h, fill=255)
    px, M, MS = c.load(), m.load(), ms.load()
    for y in range(H):
        for x in range(W):
            if M[x, y]:
                px[x, y] = (0, 0, 0, 0)
    # paint over the harness by spreading the body colour in from both sides (never the ink)
    hole = {(x, y) for y in range(H) for x in range(W) if MS[x, y] and px[x, y][3]}
    filled = set()
    for _ in range(400):
        changed = 0
        for (x, y) in hole:
            acc, n = [0, 0, 0], 0
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (2, 0), (-2, 0)):
                xx, yy = x + dx, y + dy
                if not (0 <= xx < W and 0 <= yy < H):
                    continue
                p = px[xx, yy]
                if ((xx, yy) not in hole or (xx, yy) in filled) and p[3] and max(p[:3]) > 60:
                    acc = [a + b for a, b in zip(acc, p[:3])]
                    n += 1
            if n:
                nv = tuple(a // n for a in acc) + (255,)
                if px[x, y] != nv:
                    changed += 1
                px[x, y] = nv
                filled.add((x, y))
        if not changed:
            break
    # black patches, cream horns, keep ink, eye and pink muzzle
    spot = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(spot)
    for sx, sy, rx, ry in [(56, 60, 17, 13), (68, 70, 12, 10), (46, 72, 9, 8), (18, 48, 9, 10), (14, 62, 6, 6),
                           (113, 44, 11, 8), (104, 40, 6, 6), (64, 122, 6, 8)]:
        d.ellipse([sx - rx, sy - ry, sx + rx, sy + ry], fill=255)
    S = spot.load()
    for y in range(H):
        for x in range(W):
            r, g, b, a = px[x, y]
            if not a or max(r, g, b) < 55:
                continue
            lum = 0.3 * r + 0.59 * g + 0.11 * b
            if min(r, g, b) > 175:
                if y < 60 and x > 60:
                    px[x, y] = (236, 222, 180, 255) if lum > 215 else (196, 176, 132, 255)
                continue
            if r > 185 and r - g > 55 and g > 100:
                continue
            t = 0 if lum < 58 else 1 if lum < 74 else 2 if lum < 90 else 3
            px[x, y] = (COW_B if S[x, y] else COW_W)[t] + (255,)
    # udder between the legs
    d = ImageDraw.Draw(c)
    d.ellipse([33, 104, 51, 117], fill=INK)
    d.ellipse([35, 106, 49, 115], fill=(226, 140, 150, 255))
    d.ellipse([37, 107, 44, 111], fill=(246, 178, 184, 255))
    for tx in (38, 43, 47):
        d.rectangle([tx - 1, 114, tx + 1, 119], fill=INK)
        d.rectangle([tx, 114, tx, 118], fill=(226, 140, 150, 255))
    # 2 px ink outline along the cut rump and back
    px = c.load()
    solid = [[px[x, y][3] > 0 for x in range(W)] for y in range(H)]
    for y in range(H):
        for x in range(60):
            if solid[y][x] and any(not (0 <= x + dx and 0 <= y + dy) or not solid[y + dy][x + dx]
                                   for dx, dy in ((-1, 0), (-2, 0), (0, -1), (0, -2))):
                px[x, y] = INK
    return c


def main():
    os.makedirs(DST, exist_ok=True)
    for f in os.listdir(DST):
        if f.endswith('.png'):
            os.remove(os.path.join(DST, f))
    barn_back()
    post()
    post_cap()
    floor()
    rail()
    trolley()
    rope()
    hook()
    warn('warn', RED)
    warn('warn_hot', HOT)
    dot()
    # both chick frames share one box so the bird does not jump between them
    c1, c2 = chick(False, 0), chick(True, 1)
    b1, b2 = c1.getbbox(), c2.getbbox()
    box = (min(b1[0], b2[0]), min(b1[1], b2[1]), max(b1[2], b2[2]), max(b1[3], b2[3]))
    save_hq('chick_1', c1, box)
    save_hq('chick_2', c2, box)
    cow_img = cow()
    cow_img = cow_img.crop(cow_img.getbbox())
    save_hq('cow', cow_img)
    save_hq('cow_2', blink(cow_img, 102, 45, 5))
    # the goat is HerpDerp's drop_goat; its blink frame is our own derived picture
    save_raw('goat_2', blink(Image.open(os.path.join(SRC, 'drop_goat.png')), 47, 26, 6))
    save_hq('basket', basket())
    save_hq('pitchfork', pitchfork())
    for lv, k in enumerate(ICON_SRC):
        p = os.path.join(DST if k in ('chick_1', 'cow') else SRC, f'{k}.png')
        im = Image.open(p).convert('RGBA')
        if k == 'oxram_idle1':  # the ox alone reads better than ox plus cart at icon size
            im = im.crop((ICON_OX_X, 0, im.width, im.height))
            ImageDraw.Draw(im).rectangle([0, 0, 8, 40], fill=(0, 0, 0, 0))  # last bit of the cart
            pad = Image.new('RGBA', (im.width + 2, im.height))
            pad.alpha_composite(im, (2, 0))
            ink = outline(outline(pad))  # close the cut edge like the rest of the outline
            pad.alpha_composite(ink.crop((0, 0, 4, im.height)), (0, 0))
            im = pad
        icon(f'icon_{lv}', im)
    with open(os.path.join(DST, 'sprites.json'), 'w') as fh:
        fh.write(json.dumps(meta, indent=0, sort_keys=True) + '\n')
    print(f'{len(meta)} stall sprites written')


if __name__ == '__main__':
    main()
