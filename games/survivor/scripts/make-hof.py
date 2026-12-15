"""Own HerpDerp-style sprites for Hofgeschichte (client/hof/). house rule (2026-11-06/07):
nothing drawn in code, missing sprites are made here as pixel art. The farm buildings, figures and
portraits are HerpDerp sprites from client/assets/herpderp; this script makes the merge items,
their producers and the board pieces.

Usage: python3 scripts/make-hof.py
Writes client/hof/sprites/*.png plus sprites.json (size per sprite, file pixels).

Board pieces and items share one 24x24 art grid saved at 1x, so the game draws a whole board
cell with one integer device-pixel step per art pixel (HerpDerp v6). Shapes are filled in a
mid tone, lit on their top/left rim and darkened on the bottom/right rim (light from the top
left), with the 1 px ink outline (#2b1a0e) of the other Puddlehold sprites. HUD icons are
14x14 art pixels saved at 2x like Angelpfütze's.
"""
import json
import os
import random

from PIL import Image, ImageDraw

DST = 'client/hof/sprites'
INK = (43, 26, 14, 255)
N = 24

R = {
    'wood': [(92, 54, 24), (140, 90, 44), (184, 130, 70), (222, 172, 104)],
    'dark': [(60, 34, 16), (92, 56, 26), (122, 78, 38), (150, 100, 52)],
    'straw': [(150, 104, 30), (206, 158, 52), (240, 204, 96), (255, 236, 160)],
    'egg': [(190, 168, 136), (234, 222, 198), (250, 246, 234), (255, 255, 255)],
    'white': [(184, 184, 196), (226, 228, 236), (246, 248, 252), (255, 255, 255)],
    'yolk': [(206, 120, 16), (248, 176, 36), (255, 216, 84), (255, 244, 176)],
    'iron': [(38, 38, 46), (66, 66, 78), (104, 104, 118), (156, 156, 170)],
    'cloth': [(150, 120, 80), (204, 178, 134), (232, 214, 176), (250, 240, 214)],
    'bread': [(128, 68, 22), (182, 108, 42), (220, 152, 72), (246, 200, 120)],
    'cake': [(150, 88, 40), (200, 132, 70), (232, 176, 110), (250, 214, 160)],
    'green': [(38, 92, 30), (66, 138, 40), (108, 182, 58), (168, 220, 98)],
    'lime': [(86, 130, 30), (134, 180, 44), (180, 214, 74), (222, 240, 140)],
    'red': [(126, 22, 20), (192, 42, 32), (234, 88, 66), (255, 168, 148)],
    'pink': [(190, 104, 136), (232, 156, 184), (250, 204, 222), (255, 240, 246)],
    'clay': [(116, 58, 34), (166, 88, 50), (204, 124, 78), (234, 168, 118)],
    'stone': [(84, 84, 88), (130, 128, 126), (170, 168, 160), (204, 202, 194)],
    'roof': [(110, 30, 20), (160, 50, 34), (200, 80, 56), (232, 120, 90)],
    'gold': [(150, 96, 10), (222, 158, 26), (255, 212, 58), (255, 246, 170)],
    'soil': [(96, 64, 36), (122, 84, 48), (142, 100, 60), (162, 118, 74)],
    'grass': [(52, 100, 36), (70, 124, 44), (92, 150, 54), (122, 176, 70)],
    'leaf': [(28, 74, 32), (44, 108, 40), (72, 146, 52), (118, 188, 76)],
    'water': [(40, 86, 150), (60, 120, 190), (100, 160, 220), (170, 210, 245)],
}
meta = {}


def rgba(c):
    return c if len(c) == 4 else (*c, 255)


class Art:
    """A small pixel canvas built from shaded shapes."""

    def __init__(self, w=N, h=N):
        self.w, self.h = w, h
        self.px = {}

    def mask(self, fn):
        m = Image.new('1', (self.w, self.h))
        fn(ImageDraw.Draw(m))
        return {(x, y) for y in range(self.h) for x in range(self.w) if m.getpixel((x, y))}

    def ell(self, x0, y0, x1, y1):
        return self.mask(lambda d: d.ellipse([x0, y0, x1, y1], fill=1))

    def rect(self, x0, y0, x1, y1):
        return {(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)}

    def poly(self, pts):
        return self.mask(lambda d: d.polygon(pts, fill=1))

    def line(self, pts, w=1):
        return self.mask(lambda d: d.line(pts, fill=1, width=w))

    def shape(self, m, ramp, ink=True, flat=False, hi=None):
        """Fill mask m: ink rim, then light top/left and dark bottom/right inner rim."""
        r = R[ramp] if isinstance(ramp, str) else ramp
        rim = {p for p in m if any((p[0] + dx, p[1] + dy) not in m for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))}
        inner = m - rim if ink else m
        if ink:
            for p in rim:
                self.px[p] = INK
        for (x, y) in inner:
            c = r[1]
            if not flat:
                dn = (x + 1, y) not in inner or (x, y + 1) not in inner
                up = (x - 1, y) not in inner or (x, y - 1) not in inner
                if dn:
                    c = r[0]
                elif up:
                    c = r[2]
            self.px[(x, y)] = rgba(c)
        for p in hi or []:
            if p in inner:
                self.px[p] = rgba(r[3])
        return self

    def dot(self, pts, c):
        for p in pts:
            if 0 <= p[0] < self.w and 0 <= p[1] < self.h:
                self.px[p] = rgba(c)
        return self

    def outline(self):
        """Close any open edge of the silhouette with ink."""
        add = {}
        for (x, y), c in self.px.items():
            if c == INK:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                q = (x + dx, y + dy)
                if q not in self.px and 0 <= q[0] < self.w and 0 <= q[1] < self.h:
                    add[q] = INK
        self.px.update(add)
        return self

    def image(self):
        img = Image.new('RGBA', (self.w, self.h))
        for p, c in self.px.items():
            img.putpixel(p, c)
        return img


def save(key, img, ss=1):
    if ss != 1:
        img = img.resize((img.width * ss, img.height * ss), Image.NEAREST)
    img.save(os.path.join(DST, f'{key}.png'), optimize=True)
    meta[key] = [img.width, img.height]


def egg_at(a, cx, cy, rx=3, ry=4):
    a.shape(a.ell(cx - rx, cy - ry, cx + rx, cy + ry), 'egg', hi=[(cx - 1, cy - ry + 2)])


# ---------- egg chain: hen house ----------
def eggs():
    a = Art()
    a.shape(a.ell(6, 3, 17, 20), 'egg', hi=[(9, 7), (9, 8), (10, 6)])
    a.dot([(13, 16), (14, 15)], R['egg'][0])
    save('egg_1', a.outline().image())

    a = Art()
    egg_at(a, 9, 11, 3, 4)
    egg_at(a, 15, 11, 3, 4)
    egg_at(a, 12, 12, 3, 4)
    a.shape(a.ell(2, 12, 21, 21), 'straw')
    for x in range(4, 20, 3):
        a.dot([(x, 14), (x + 1, 15)], R['straw'][0])
        a.dot([(x + 1, 18)], R['straw'][3])
    save('egg_2', a.outline().image())

    a = Art()
    a.shape(a.line([(5, 12), (5, 6), (8, 3), (15, 3), (18, 6), (18, 12)], 2), 'wood', ink=False)
    for cx in (8, 12, 16):
        egg_at(a, cx, 11, 3, 4)
    a.shape(a.poly([(2, 12), (21, 12), (19, 21), (4, 21)]), 'wood')
    for y in (14, 17):
        for x in range(4, 20, 2):
            a.dot([(x, y)], R['wood'][3] if (x // 2) % 2 else R['wood'][0])
    save('egg_3', a.outline().image())

    a = Art()
    a.shape(a.rect(16, 13, 22, 15), 'dark')
    a.shape(a.ell(1, 7, 18, 20), 'iron')
    a.shape(a.ell(3, 9, 16, 18), 'white', ink=False, flat=True)
    a.shape(a.poly([(4, 13), (6, 10), (10, 9), (14, 11), (15, 15), (11, 17), (6, 16)]), 'white', ink=False)
    a.shape(a.ell(7, 10, 11, 14), 'yolk', hi=[(8, 11)])
    save('egg_4', a.outline().image())

    a = Art()
    a.shape(a.ell(1, 16, 22, 22), 'white')
    for i, y in enumerate((14, 11, 8, 5)):
        a.shape(a.ell(4 - (i % 2), y, 19 + (i % 2), y + 5), 'cake')
    a.shape(a.rect(9, 5, 13, 7), 'yolk', hi=[(10, 5)])
    a.dot([(6, 9), (16, 12), (7, 15)], R['cake'][0])
    save('egg_5', a.outline().image())

    a = Art()
    a.shape(a.rect(11, 1, 12, 5), 'yolk', ink=True)
    a.dot([(11, 0), (12, 0)], R['yolk'][2])
    a.shape(a.rect(6, 5, 17, 11), 'cake')
    a.shape(a.rect(6, 5, 17, 7), 'white', ink=False)
    a.shape(a.rect(2, 11, 21, 21), 'cake')
    a.shape(a.rect(2, 11, 21, 13), 'white', ink=False)
    for x in (4, 8, 12, 16, 20):
        a.dot([(x, 14)], R['white'][1])
    for x in (5, 11, 17):
        a.shape(a.ell(x - 1, 8, x + 1, 10), 'red', ink=False, hi=[(x - 1, 8)])
    for x in (5, 10, 15):
        a.shape(a.ell(x, 15, x + 3, 18), 'red', hi=[(x + 1, 16)])
    save('egg_6', a.outline().image())


# ---------- grain chain: field ----------
def ear(a, x, y, h, lean=0):
    a.shape(a.line([(x, y + h), (x + lean, y + 3)], 1), 'lime', ink=False, flat=True)
    for i in range(0, h - 3, 2):
        yy = y + i
        a.dot([(x + lean - 1, yy), (x + lean + 1, yy + 1)], R['straw'][2])
        a.dot([(x + lean, yy + 1)], R['straw'][1])
    a.dot([(x + lean, y - 1)], R['straw'][3])


def grain():
    # a small seed pouch, open, grains spilling in front
    a = Art()
    rnd = random.Random(3)
    a.shape(a.poly([(6, 9), (17, 9), (20, 20), (3, 20)]), 'cloth')
    a.shape(a.ell(5, 6, 18, 11), 'straw', hi=[(8, 7), (9, 7)])
    for _ in range(10):
        x, y = rnd.randint(7, 16), rnd.randint(7, 9)
        a.dot([(x, y)], R['straw'][0] if rnd.random() < 0.5 else R['straw'][3])
    a.dot([(x, 15) for x in range(5, 19)], R['cloth'][0])
    for (x, y) in ((4, 21), (8, 22), (15, 22), (19, 21)):
        a.shape(a.ell(x - 1, y - 1, x + 1, y + 1), 'straw', ink=False, hi=[(x - 1, y - 1)])
    save('grain_1', a.outline().image())

    a = Art()
    a.shape(a.line([(12, 22), (12, 9)], 2), 'lime', ink=False)
    a.shape(a.poly([(13, 14), (19, 9), (20, 11)]), 'lime')
    for i, y in enumerate(range(3, 13, 2)):
        a.shape(a.ell(9, y, 12, y + 3), 'straw', hi=[(10, y + 1)])
        a.shape(a.ell(12, y + 1, 15, y + 4), 'straw', hi=[(13, y + 2)])
    a.dot([(12, 1), (12, 2), (11, 0)], R['straw'][3])
    save('grain_2', a.outline().image())

    a = Art()
    for i, x in enumerate(range(6, 19, 3)):
        lean = (x - 12) // 3
        a.shape(a.line([(12 + (x - 12) // 2, 21), (x + lean, 9)], 2), 'straw', ink=False)
    for i, x in enumerate(range(4, 21, 3)):
        a.shape(a.ell(x - 2, 2 + abs(x - 12) // 2, x + 2, 9 + abs(x - 12) // 2), 'straw', hi=[(x - 1, 4 + abs(x - 12) // 2)])
    a.shape(a.rect(7, 13, 16, 15), 'wood')
    a.dot([(9, 14), (13, 14)], R['wood'][3])
    save('grain_3', a.outline().image())

    a = Art()
    a.shape(a.poly([(5, 8), (18, 8), (21, 21), (2, 21)]), 'cloth')
    a.shape(a.ell(5, 4, 18, 10), 'white', hi=[(8, 5), (9, 5)])
    a.shape(a.rect(8, 9, 15, 10), 'wood')
    a.dot([(9, 15), (10, 15), (13, 15), (14, 15), (11, 14), (12, 14), (11, 16), (12, 16), (11, 17), (12, 17)], R['cloth'][0])
    save('grain_4', a.outline().image())

    a = Art()
    a.shape(a.ell(2, 7, 21, 19), 'bread', hi=[(6, 9), (7, 9), (8, 9)])
    for x in (7, 11, 15):
        a.dot([(x, 10), (x + 1, 11), (x + 2, 12)], R['bread'][0])
        a.dot([(x + 1, 10), (x + 2, 11)], R['bread'][3])
    save('grain_5', a.outline().image())

    a = Art()
    a.shape(a.poly([(16, 2), (19, 3), (12, 15), (9, 14)]), 'bread', hi=[(16, 3)])
    a.shape(a.ell(3, 7, 14, 15), 'bread', hi=[(5, 9), (6, 8)])
    a.dot([(6, 11), (7, 10), (9, 12), (10, 11)], R['bread'][0])
    a.shape(a.ell(11, 9, 20, 15), 'straw', hi=[(13, 10)])
    a.shape(a.poly([(1, 13), (22, 13), (20, 21), (3, 21)]), 'wood')
    for y in (15, 18):
        for x in range(3, 21, 2):
            a.dot([(x, y)], R['wood'][3] if (x // 2) % 2 else R['wood'][0])
    save('grain_6', a.outline().image())


# ---------- wood chain: woodpile ----------
def log_end(a, cx, cy, r=2):
    a.shape(a.ell(cx - r, cy - r, cx + r, cy + r), 'wood', hi=[(cx, cy)])
    a.dot([(cx, cy)], R['wood'][0])


def wood():
    a = Art()
    a.shape(a.line([(4, 19), (19, 6)], 2), 'wood', ink=True)
    a.shape(a.line([(11, 13), (10, 8)], 1), 'wood', ink=False)
    a.shape(a.ell(15, 2, 21, 7), 'leaf', hi=[(17, 3)])
    a.shape(a.ell(6, 4, 11, 9), 'leaf', hi=[(7, 5)])
    save('wood_1', a.outline().image())

    a = Art()
    a.shape(a.rect(3, 8, 16, 17), 'wood')
    for x in (6, 10, 13):
        a.dot([(x, 11), (x + 1, 11), (x - 1, 14), (x, 14)], R['wood'][0])
    a.shape(a.ell(12, 7, 20, 18), 'straw', hi=[(14, 9)])
    a.shape(a.ell(14, 10, 18, 15), 'straw', ink=False, flat=True)
    a.dot([(16, 12)], R['straw'][0])
    save('wood_2', a.outline().image())

    a = Art()
    for (y, x0) in ((13, 2), (8, 4), (13, 8)):
        a.shape(a.rect(x0, y, x0 + 12, y + 6), 'wood')
        log_end(a, x0 + 12, y + 3, 3)
    a.shape(a.rect(8, 7, 9, 20), 'clay', ink=False)
    save('wood_3', a.outline().image())

    a = Art()
    for i, y in enumerate((17, 13, 9, 5)):
        x0 = 2 + (i % 2) * 2
        a.shape(a.rect(x0, y, x0 + 17, y + 3), 'wood')
        a.dot([(x0 + 4, y + 1), (x0 + 11, y + 2)], R['wood'][0])
    save('wood_4', a.outline().image())

    a = Art()
    a.shape(a.rect(3, 4, 20, 20), 'wood')
    a.shape(a.rect(3, 4, 20, 6), 'dark')
    a.shape(a.rect(3, 18, 20, 20), 'dark')
    a.shape(a.line([(5, 17), (18, 7)], 2), 'dark', ink=False)
    for p in ((5, 5), (18, 5), (5, 19), (18, 19)):
        a.dot([p], R['iron'][3])
    save('wood_5', a.outline().image())

    # barrel
    a = Art()
    a.shape(a.ell(4, 2, 19, 21), 'wood', hi=[(8, 6), (8, 7), (8, 8)])
    a.shape(a.rect(5, 2, 18, 21), 'wood')
    for x in (8, 12, 16):
        a.dot([(x, y) for y in range(4, 20)], R['wood'][0])
    for y in (5, 17):
        a.shape(a.rect(4, y, 19, y + 1), 'iron', ink=False, hi=[(6, y)])
    a.shape(a.ell(5, 0, 18, 4), 'dark')
    save('wood_6', a.outline().image())


# ---------- apple chain: apple tree ----------
def apple_at(a, x, y, ramp='red', r=3):
    a.shape(a.ell(x - r, y - r, x + r, y + r), ramp, hi=[(x - 1, y - r + 1), (x - 2, y - r + 2)])
    a.dot([(x, y - r - 1)], R['dark'][1])


def apples():
    a = Art()
    for (x, y) in ((12, 5), (17, 10), (15, 16), (9, 16), (7, 10)):
        a.shape(a.ell(x - 4, y - 4, x + 4, y + 4), 'pink')
    a.shape(a.ell(9, 8, 15, 14), 'yolk', hi=[(11, 9)])
    a.dot([(12, 11)], R['yolk'][0])
    save('apple_1', a.outline().image())

    a = Art()
    apple_at(a, 12, 13, 'lime', 7)
    a.shape(a.ell(13, 2, 19, 6), 'leaf')
    save('apple_2', a.outline().image())

    a = Art()
    apple_at(a, 11, 13, 'red', 8)
    a.shape(a.line([(11, 5), (12, 2)], 1), 'dark', ink=False)
    a.shape(a.ell(13, 1, 20, 6), 'leaf', hi=[(15, 2)])
    save('apple_3', a.outline().image())

    a = Art()
    for (x, y) in ((7, 10), (12, 9), (17, 10), (10, 7), (15, 7)):
        apple_at(a, x, y, 'red', 3)
    a.shape(a.poly([(1, 11), (22, 11), (19, 21), (4, 21)]), 'straw')
    for y in (13, 16, 19):
        for x in range(3, 21, 2):
            a.dot([(x, y)], R['straw'][3] if (x // 2 + y) % 2 else R['straw'][0])
    save('apple_4', a.outline().image())

    a = Art()
    a.shape(a.line([(15, 9), (20, 10), (20, 15), (16, 17)], 2), 'clay')
    a.shape(a.ell(3, 7, 17, 22), 'clay', hi=[(6, 11), (6, 12)])
    a.shape(a.rect(7, 3, 13, 8), 'clay')
    a.shape(a.rect(8, 2, 12, 3), 'yolk', ink=False)
    a.shape(a.rect(5, 14, 15, 16), 'red', ink=False, flat=True)
    apple_at(a, 6, 19, 'red', 3)
    save('apple_5', a.outline().image())

    a = Art()
    a.shape(a.ell(1, 9, 22, 21), 'iron')
    a.shape(a.ell(2, 7, 21, 18), 'cake', hi=[(6, 9), (7, 9)])
    a.shape(a.ell(5, 9, 18, 16), 'red', ink=False)
    for x in range(6, 18, 3):
        a.dot([(x, y) for y in range(9, 17) if (x, y) in a.px], R['cake'][2])
    for y in (11, 14):
        a.dot([(x, y) for x in range(5, 19) if (x, y) in a.px], R['cake'][2])
    save('apple_6', a.outline().image())


# ---------- producers ----------
def producers():
    # hen house: small red-roofed coop with a hen in the door
    a = Art()
    a.shape(a.rect(4, 10, 19, 21), 'wood')
    for x in (7, 11, 15):
        a.dot([(x, y) for y in range(12, 21)], R['wood'][0])
    a.shape(a.poly([(1, 11), (12, 2), (22, 11)]), 'roof', hi=[(10, 5), (8, 7)])
    a.shape(a.rect(9, 14, 14, 21), 'dark')
    a.shape(a.ell(10, 15, 14, 19), 'white', hi=[(11, 16)])
    a.dot([(12, 14), (13, 14)], R['red'][1])
    a.dot([(14, 17)], R['yolk'][1])
    a.dot([(11, 17)], INK)
    save('gen_egg', a.outline().image())

    # field: tilled square with ripe wheat rows
    a = Art()
    a.shape(a.poly([(1, 13), (12, 7), (22, 13), (11, 20)]), 'soil')
    for i in range(4):
        for j in range(4):
            x, y = 6 + i * 3 - j * 2 + 2, 9 + j * 2 + i
            ear(a, x, y - 3, 6)
    save('gen_grain', a.outline().image())

    # chopping block with an axe and a log
    a = Art()
    a.shape(a.rect(2, 15, 13, 20), 'wood')
    log_end(a, 13, 17, 3)
    a.shape(a.ell(5, 6, 18, 11), 'straw', hi=[(8, 7)])
    a.shape(a.rect(5, 9, 18, 16), 'wood')
    a.shape(a.ell(5, 6, 18, 11), 'straw', ink=True)
    a.dot([(10, 8), (11, 8), (12, 9)], R['straw'][0])
    a.shape(a.line([(13, 8), (18, 1)], 2), 'dark')
    a.shape(a.poly([(15, 1), (21, 2), (20, 6), (17, 5)]), 'iron', hi=[(19, 2)])
    save('gen_wood', a.outline().image())

    # apple tree
    a = Art()
    a.shape(a.rect(10, 13, 13, 21), 'wood')
    a.shape(a.ell(2, 1, 21, 16), 'leaf', hi=[(6, 4), (7, 3), (8, 3)])
    for (x, y) in ((6, 9), (12, 6), (17, 10), (10, 12), (15, 4)):
        a.shape(a.ell(x - 1, y - 1, x + 1, y + 1), 'red', ink=False, hi=[(x - 1, y - 1)])
    save('gen_apple', a.outline().image())


# ---------- board pieces ----------
def board():
    rnd = random.Random(11)
    for key, base in (('tile_a', R['soil'][2]), ('tile_b', R['soil'][1])):
        img = Image.new('RGBA', (N, N), rgba(base))
        for _ in range(9):
            x, y = rnd.randint(1, N - 2), rnd.randint(1, N - 2)
            img.putpixel((x, y), rgba(R['soil'][0]))
            img.putpixel((x + 1, y), rgba(R['soil'][3]))
        for _ in range(3):
            x, y = rnd.randint(2, N - 3), rnd.randint(2, N - 3)
            img.putpixel((x, y), rgba(R['grass'][2]))
            img.putpixel((x, y - 1), rgba(R['grass'][3]))
        save(key, img)

    # frame around the board: a wooden plank, 5 art px thick, horizontal and vertical
    img = Image.new('RGBA', (8, 5))
    for x in range(8):
        for y, c in enumerate((R['wood'][3], R['wood'][2], R['wood'][1], R['wood'][0], INK[:3])):
            img.putpixel((x, y), rgba(c))
    img.putpixel((3, 2), rgba(R['wood'][0]))
    save('rail_h', img)
    save('rail_v', img.transpose(Image.Transpose.ROTATE_90).transpose(Image.Transpose.FLIP_LEFT_RIGHT))

    # bramble that covers a cell: a thorny bush on the soil
    for k in range(2):
        a = Art()
        rnd = random.Random(20 + k)
        a.shape(a.rect(0, 0, N - 1, N - 1), [R['grass'][0], R['grass'][1], R['grass'][1], R['grass'][2]], ink=False, flat=True)
        for (x, y, r) in ((7, 9, 6), (16, 8, 6), (11, 15, 7), (18, 16, 5), (5, 17, 5)):
            a.shape(a.ell(x - r, y - r, x + r, y + r), 'leaf', hi=[(x - r // 2, y - r // 2)])
        for _ in range(7):
            x, y = rnd.randint(3, 20), rnd.randint(3, 20)
            a.dot([(x, y)], R['red'][1] if rnd.random() < 0.4 else R['leaf'][3])
        for _ in range(5):
            x, y = rnd.randint(2, 21), rnd.randint(2, 21)
            a.dot([(x, y), (x + 1, y - 1)], R['straw'][0])
        save(f'bush_{k}', a.image())

    # producer plate: a stone ring under producers so they read as different from items
    a = Art()
    a.shape(a.ell(1, 13, 22, 22), 'stone', hi=[(5, 14), (6, 14)])
    a.shape(a.ell(4, 15, 19, 20), 'grass', ink=False)
    save('plate', a.image())

    # selection: four gold corner brackets
    img = Image.new('RGBA', (N, N))
    for (x, y, sx, sy) in ((0, 0, 1, 1), (N - 1, 0, -1, 1), (0, N - 1, 1, -1), (N - 1, N - 1, -1, -1)):
        for i in range(5):
            img.putpixel((x + sx * i, y), INK)
            img.putpixel((x, y + sy * i), INK)
            if i < 4:
                img.putpixel((x + sx * (i + 1), y + sy), rgba(R['gold'][2]))
                img.putpixel((x + sx, y + sy * (i + 1)), rgba(R['gold'][2]))
    save('sel', img)

    # hint glint and merge sparkle (small four-point stars)
    for k, size in (('glint', 2), ('spark', 4)):
        a = Art(11, 11)
        c = 5
        for i in range(-size, size + 1):
            a.dot([(c + i, c), (c, c + i)], R['gold'][3] if abs(i) < 2 else R['gold'][2])
        a.dot([(c, c)], (255, 255, 255))
        save(k, a.outline().image())

    # building plot on the farm: a wooden stake with a little sign
    a = Art(16, 20)
    a.shape(a.rect(7, 8, 8, 19), 'wood')
    a.shape(a.rect(2, 3, 13, 9), 'straw')
    a.dot([(5, 6), (6, 6), (8, 6), (9, 6), (10, 6)], R['wood'][0])
    save('stake', a.outline().image(), 2)


# ---------- HUD icons (14x14 art at 2x) ----------
def hud():
    a = Art(14, 14)
    a.shape(a.ell(1, 1, 12, 12), 'gold', hi=[(4, 3), (3, 4)])
    a.shape(a.rect(6, 4, 7, 9), 'gold', ink=False)
    a.dot([(6, 4), (6, 5), (6, 6), (6, 7), (6, 8), (6, 9)], R['gold'][0])
    save('icon_coin', a.outline().image(), 2)

    a = Art(14, 14)
    a.shape(a.poly([(6.5, 0), (8.5, 4.5), (13, 5), (9.5, 8), (10.5, 13), (6.5, 10.5), (2.5, 13), (3.5, 8), (0, 5), (4.5, 4.5)]), 'gold', hi=[(6, 3), (5, 5)])
    save('icon_star', a.outline().image(), 2)

    # strength: a tankard of cider
    a = Art(14, 14)
    a.shape(a.line([(9, 4), (12, 5), (12, 9), (9, 10)], 2), 'wood')
    a.shape(a.rect(2, 3, 10, 12), 'wood')
    a.dot([(4, y) for y in range(5, 12)], R['wood'][3])
    a.shape(a.ell(1, 1, 11, 5), 'white', hi=[(3, 2), (4, 2)])
    a.dot([(x, 7) for x in range(3, 10)] + [(x, 10) for x in range(3, 10)], R['iron'][2])
    save('icon_power', a.outline().image(), 2)

    a = Art(14, 14)
    a.shape(a.rect(1, 6, 12, 12), 'gold', hi=[(3, 7)])
    a.shape(a.line([(3, 6), (3, 3), (5, 1), (8, 1), (10, 3), (10, 6)], 2), 'iron', ink=False)
    a.dot([(6, 8), (7, 8), (6, 9), (7, 9), (6, 10)], INK)
    save('icon_lock', a.outline().image(), 2)

    a = Art(14, 14)
    a.shape(a.poly([(1, 7), (5, 11), (12, 2), (13, 4), (5, 13), (0, 9)]), 'green', hi=[(11, 3)])
    save('icon_check', a.outline().image(), 2)

    # field / farm switch icons
    a = Art(14, 14)
    a.shape(a.rect(1, 1, 12, 12), 'soil')
    for x in (4, 9):
        for y in (4, 9):
            a.shape(a.rect(x - 2, y - 2, x + 1, y + 1), 'straw', hi=[(x - 1, y - 1)])
    save('icon_field', a.outline().image(), 2)

    a = Art(14, 14)
    a.shape(a.rect(2, 6, 11, 12), 'wood')
    a.shape(a.poly([(0, 7), (6.5, 1), (13, 7)]), 'roof', hi=[(6, 3)])
    a.shape(a.rect(5, 8, 8, 12), 'dark')
    save('icon_farm', a.outline().image(), 2)


def main():
    os.makedirs(DST, exist_ok=True)
    eggs()
    grain()
    wood()
    apples()
    producers()
    board()
    hud()
    with open(os.path.join(DST, 'sprites.json'), 'w') as f:
        json.dump(meta, f, indent=0, sort_keys=True)
    print(f'{len(meta)} sprites -> {DST}')


if __name__ == '__main__':
    main()
