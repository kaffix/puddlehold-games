#!/usr/bin/env python3
"""Top bar icons and small map items for Gaul-Klau, pixel art like the HUD icons of the phone games (house rule
2026-11-06: small parts are made by pixel script, nothing drawn in code). 14x14 art pixels,
saved at 2x, 1 px ink outline (#2b1a0e), light from the top left. The shading class is the
one from games/survivor/scripts/make-hof.py.

Usage: python3 scripts/make-icons.py
Writes assets/ui/tb_*.png (top bar, 14x14 art px at 2x) and assets/sprites/items_top.png + .json
(pickups, shots, egg splat, outside stair; 2 px per art pixel like the other sheets, the bolt
in 16 headings).
"""
import json
import math
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DST = os.path.join(ROOT, 'assets/ui')
INK = (43, 26, 14, 255)
N = 14
R = {
    'wood': [(92, 54, 24), (140, 90, 44), (184, 130, 70), (222, 172, 104)],
    'iron': [(84, 88, 102), (138, 144, 158), (184, 190, 202), (232, 236, 244)],
    'gold': [(150, 96, 10), (222, 158, 26), (255, 212, 58), (255, 246, 170)],
    'horse': [(86, 44, 20), (134, 74, 34), (176, 108, 54), (212, 150, 90)],
    'mane': [(40, 22, 10), (62, 36, 16), (86, 52, 24), (110, 70, 34)],
    'red': [(126, 22, 20), (192, 42, 32), (234, 88, 66), (255, 168, 148)],
    'leather': [(100, 50, 22), (150, 84, 40), (190, 120, 64), (226, 164, 104)],
    'dark': [(60, 34, 16), (92, 56, 26), (122, 78, 38), (150, 100, 52)],
    'egg': [(150, 156, 108), (196, 200, 150), (226, 228, 186), (248, 250, 222)],
    'bread': [(128, 68, 22), (182, 108, 42), (220, 152, 72), (246, 200, 120)],
    'stone': [(84, 84, 88), (130, 128, 126), (170, 168, 160), (204, 202, 194)],
    'yolk': [(206, 120, 16), (248, 176, 36), (255, 216, 84), (255, 244, 176)],
    'white': [(184, 184, 196), (226, 228, 236), (246, 248, 252), (255, 255, 255)],
    'blue': [(28, 52, 120), (44, 86, 178), (84, 134, 222), (160, 196, 250)],
    'sand': [(170, 120, 50), (216, 170, 90), (240, 206, 130), (252, 236, 186)],
}
SUNK = (78, 46, 22, 255)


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



def save(key, img, ss=2):
    img.resize((img.width * ss, img.height * ss), Image.NEAREST).save(os.path.join(DST, key + '.png'), optimize=True)


def fork():
    a = Art(N, N)
    head = a.rect(0, 0, 3, 6) | a.rect(5, 0, 8, 6) | a.rect(10, 0, 13, 6) | a.rect(0, 4, 13, 6)
    a.shape(head, 'iron', hi=[(1, 1), (1, 2), (6, 1), (6, 2), (11, 1), (11, 2)])
    a.shape(a.rect(5, 6, 8, 13), 'wood', hi=[(6, 8), (6, 10)])
    return a.outline().image()


def faded(img):
    """Empty slot: the same silhouette as a dark sunken shape."""
    out = Image.new('RGBA', img.size)
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, al = img.getpixel((x, y))
            if al:
                out.putpixel((x, y), (43, 26, 14, 255) if (r, g, b) == INK[:3] else SUNK)
    return out


def heart():
    a = Art(N, N)
    a.shape(a.ell(0, 1, 7, 8) | a.ell(6, 1, 13, 8) | a.poly([(0, 5), (13, 5), (6.5, 13)]), 'red', hi=[(3, 3), (2, 4), (4, 3)])
    return a.outline().image()


def half(img):
    """Left half kept, right half sunken: one point of health left in that heart."""
    out = img.copy()
    for y in range(img.height):
        for x in range(7, img.width):
            r, g, b, al = img.getpixel((x, y))
            if al and (r, g, b) != INK[:3]:
                out.putpixel((x, y), SUNK)
    return out


def vest():
    a = Art(N, N)
    a.shape(a.poly([(1, 1), (5, 1), (7, 4), (9, 1), (13, 1), (13, 5), (12, 6), (12, 13), (2, 13), (2, 6), (1, 5)]), 'leather', hi=[(3, 3), (3, 5)])
    a.dot([(5, 2), (6, 3), (8, 3), (9, 2)], INK)
    a.dot([(7, y) for y in range(5, 12)], R['dark'][0])
    a.dot([(6, 6), (8, 6), (6, 8), (8, 8), (6, 10), (8, 10)], R['gold'][2])
    return a.outline().image()


def shoe(ramp='iron'):
    a = Art(N, N)
    m = a.ell(1, 0, 12, 12) - a.ell(4, 3, 9, 10) - a.rect(4, 7, 9, 13)
    m |= a.rect(1, 10, 3, 13) | a.rect(10, 10, 12, 13)
    a.shape(m, ramp, hi=[(3, 2), (2, 4)])
    a.dot([(2, 6), (11, 6), (3, 9), (10, 9)], R[ramp][0])
    return a.outline().image()


def sling():
    a = Art(N, N)
    a.shape(a.line([(7, 13), (7, 7)], 3) | a.line([(7, 8), (2, 2)], 3) | a.line([(7, 8), (12, 2)], 3), 'wood', hi=[(3, 3), (6, 10)])
    a.dot([(3, 3), (4, 4), (5, 5), (6, 5), (7, 5), (8, 5), (9, 4), (10, 3)], R['leather'][0])
    return a.outline().image()


def crossbow():
    a = Art(N, N)
    a.shape(a.line([(0, 6), (3, 4), (7, 3), (10, 4), (13, 6)], 2), 'iron', hi=[(3, 4), (4, 4)])
    a.dot([(1, 7), (3, 8), (5, 9), (8, 9), (10, 8), (12, 7)], R['white'][1])
    a.shape(a.rect(6, 2, 8, 13), 'wood', hi=[(7, 6), (7, 8)])
    a.shape(a.rect(6, 0, 8, 2), 'iron')
    return a.outline().image()


def eggs():
    a = Art(N, N)
    a.shape(a.ell(0, 5, 6, 12), 'egg', hi=[(2, 7)])
    a.shape(a.ell(7, 5, 13, 12), 'egg', hi=[(9, 7)])
    a.shape(a.ell(3, 0, 9, 8), 'egg', hi=[(5, 2), (5, 3)])
    a.dot([(4, 10), (10, 9), (7, 5)], (120, 140, 60, 255))  # rotten spots
    return a.outline().image()


def bread():
    a = Art(N, N)
    a.shape(a.ell(0, 3, 13, 11), 'bread', hi=[(3, 5), (4, 4), (5, 4)])
    a.dot([(4, 6), (5, 7), (7, 5), (8, 6), (10, 6), (11, 7)], R['bread'][3])
    return a.outline().image()


def stone():
    a = Art(4, 4)
    a.shape(a.ell(0, 0, 3, 3), 'stone', ink=False, hi=[(1, 1)])
    return a.outline().image()


def egg_shot():
    a = Art(5, 6)
    a.shape(a.ell(0, 0, 4, 5), 'egg', hi=[(1, 1)])
    return a.image()


def bolt():
    a = Art(4, 11)
    a.dot([(1, y) for y in range(2, 10)] + [(2, y) for y in range(2, 10)], R['wood'][2])
    a.dot([(1, 0), (2, 0), (1, 1), (2, 1)], R['iron'][3])
    a.dot([(0, 8), (3, 8), (0, 9), (3, 9)], R['red'][1])
    return a.outline().image()


def splat():
    a = Art(16, 12)
    a.shape(a.poly([(1, 5), (4, 1), (8, 2), (12, 0), (15, 4), (13, 8), (14, 11), (9, 10), (5, 11), (0, 9)]), 'white', ink=False)
    a.shape(a.ell(5, 3, 10, 8), 'yolk', ink=False, hi=[(6, 4)])
    return a.image()


def stair():
    """Outside wooden stair, 1 x 2 tiles (32 x 64 art px), rising north onto the roof."""
    a = Art(32, 64)
    for i, y in enumerate(range(2, 58, 6)):
        a.shape(a.rect(4, y, 27, y + 5), 'wood' if i < 5 else 'dark', hi=[(6, y + 1), (7, y + 1)])
    a.shape(a.rect(0, 0, 4, 63), 'dark', hi=[(1, 2), (1, 3)])
    a.shape(a.rect(27, 0, 31, 63), 'dark', hi=[(28, 2), (28, 3)])
    return a.image()


def with_shadow(img, dx=2, dy=2, pad=2):
    """Soft shadow down-right like the figures (cut-sheets.py), for loose items on the ground."""
    w, h = img.size
    out = Image.new('RGBA', (w + pad + dx, h + pad + dy))
    sh = Image.new('RGBA', img.size, (20, 12, 4, 96))
    out.paste(sh, (pad + dx, pad + dy), img.getchannel('A'))
    out.alpha_composite(img, (pad, pad))
    return out


def turn(img, deg):
    big = img.resize((img.width * 4, img.height * 4), Image.NEAREST).rotate(-deg, resample=Image.NEAREST, expand=True)
    return big.resize((math.ceil(big.width / 4), math.ceil(big.height / 4)), Image.NEAREST)


def items(icons):
    """Map sheet: every image at 2 px per art pixel, shelf-packed."""
    imgs = {('pk_' + k): with_shadow(v) for k, v in icons.items()}
    imgs.update({'shot_stone': stone(), 'shot_egg': egg_shot(), 'splat': splat(), 'stair': stair()})
    b = bolt()
    for d in range(16):
        imgs[f'shot_bolt@{d}'] = turn(b, d * 22.5)
    imgs = {k: v.resize((v.width * 2, v.height * 2), Image.NEAREST) for k, v in imgs.items()}
    x = y = shelf = 0
    pos = {}
    for k, v in sorted(imgs.items(), key=lambda kv: -kv[1].height):
        if x + v.width > 512:
            x, y, shelf = 0, y + shelf + 2, 0
        pos[k] = [x, y, v.width, v.height]
        x += v.width + 2
        shelf = max(shelf, v.height)
    sheet = Image.new('RGBA', (512, y + shelf))
    for k, v in imgs.items():
        sheet.paste(v, tuple(pos[k][:2]))
    out = os.path.join(ROOT, 'assets/sprites')
    sheet.save(os.path.join(out, 'items_top.png'), optimize=True)
    with open(os.path.join(out, 'items_top.json'), 'w') as fh:
        json.dump({'dirs': 16, 'frames': pos}, fh, separators=(',', ':'), sort_keys=True)


def coin():
    a = Art(N, N)
    a.shape(a.ell(1, 1, 12, 12), 'gold', hi=[(4, 3), (3, 4)])
    a.shape(a.rect(6, 4, 7, 9), 'gold', ink=False)
    a.dot([(6, y) for y in range(4, 10)], R['gold'][0])
    return a.outline().image()


def horse():
    a = Art(N, N)
    a.shape(a.poly([(5, 1), (8, 1), (11, 4), (13, 8), (13, 13), (6, 13), (6, 10), (3, 10), (1, 11), (0, 9), (0, 7), (3, 3)]), 'horse',
            hi=[(4, 4), (5, 3), (3, 6)])
    a.shape(a.poly([(5, 0), (7, 0), (7, 2), (5, 2)]), 'horse')          # ear
    a.dot([(8, 2), (9, 3), (10, 4), (11, 5), (11, 6), (12, 7), (12, 8), (12, 9), (12, 10), (12, 11), (12, 12)], R['mane'][1])
    a.dot([(9, 2), (10, 3), (11, 4)], R['mane'][2])
    a.dot([(5, 5)], INK)                                               # eye
    a.dot([(1, 9)], R['mane'][0])                                      # nostril
    a.dot([(6, 9), (7, 9), (7, 10)], R['horse'][0])                    # jaw line
    return a.outline().image()


def paint():
    """Paint pot of the horse painters, with a brush in it."""
    a = Art(N, N)
    a.shape(a.rect(8, 0, 9, 6), 'wood')
    a.shape(a.poly([(1, 5), (12, 5), (11, 13), (2, 13)]), 'wood', hi=[(3, 8), (3, 10)])
    a.dot([(x, 10) for x in range(3, 11)], R['iron'][0])
    a.shape(a.ell(1, 3, 12, 7), 'blue', hi=[(3, 4), (4, 4)])
    a.dot([(3, 7), (3, 8), (4, 7), (10, 7), (10, 8)], R['blue'][1])
    a.dot([(8, 3), (9, 3), (8, 4), (9, 4)], R['wood'][0])
    return a.outline().image()


def flag():
    """Pennant on a pole: the job's goal on the map."""
    a = Art(N, N)
    a.shape(a.rect(2, 0, 3, 13), 'wood', hi=[(2, 3)])
    a.shape(a.poly([(4, 0), (13, 4), (4, 9)]), 'red', hi=[(5, 3), (6, 3)])
    return a.outline().image()


def glass():
    """Hourglass for the job timer."""
    a = Art(N, N)
    a.shape(a.rect(2, 0, 11, 1), 'wood')
    a.shape(a.rect(2, 12, 11, 13), 'wood')
    a.shape(a.poly([(3, 2), (10, 2), (7, 7), (6, 7)]) | a.poly([(6, 6), (7, 6), (10, 11), (3, 11)]), 'white', hi=[(4, 3)])
    a.dot([(5, 4), (6, 4), (7, 4), (8, 4), (6, 5), (7, 5), (6, 8), (7, 8), (5, 10), (6, 10), (7, 10), (8, 10), (6, 9), (7, 9)], R['sand'][2])
    return a.outline().image()


def board():
    """Notice board on two posts: where jobs are handed out."""
    a = Art(N, N)
    a.shape(a.rect(2, 7, 3, 13) | a.rect(10, 7, 11, 13), 'dark')
    a.shape(a.rect(0, 1, 13, 9), 'wood', hi=[(1, 2), (2, 2)])
    a.dot([(3, 4), (4, 4), (5, 4), (8, 3), (9, 3), (10, 3), (8, 6), (9, 6), (10, 6)], R['white'][1])
    a.dot([(4, 3), (9, 5)], R['red'][1])
    return a.outline().image()


if __name__ == '__main__':
    f = fork()
    save('tb_fork', f)
    save('tb_fork_off', faded(f))
    save('tb_coin', coin())
    save('tb_horse', horse())
    hrt = heart()
    save('tb_heart', hrt)
    save('tb_heart_half', half(hrt))
    save('tb_heart_off', faded(hrt))
    icons = {'vest': vest(), 'shoe': shoe(), 'sling': sling(), 'bow': crossbow(), 'eggs': eggs(), 'bread': bread(), 'gold': shoe('gold')}
    for k, v in icons.items():
        save('tb_' + k, v)
    items(icons)
    for k, fn in (('paint', paint), ('flag', flag), ('glass', glass), ('board', board)):
        save('tb_' + k, fn())
    print('top bar icons and items_top written')
