#!/usr/bin/env python3
"""Paints HerpDerp-style checkpoint flags and levers (Siege has none): thick ink outline,
cel shading, palette sampled from Siege's crate, brazier, pillar and statue.
Three designs each; the chosen ones are saved as flag_up/flag_down and lever_on/lever_off.

    python3 scripts/extra/hd_props.py [--flag a|b|c] [--lever a|b|c] [--all DIR]

then scripts/build-atlas.py. --all DIR writes every design into DIR for previews."""
import argparse
import json
import math
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

S = 4
INK = (16, 9, 4, 255)

PAL = {
    'wood': (176, 88, 8), 'woodDk': (108, 48, 4), 'woodDk2': (70, 30, 4), 'woodHi': (220, 132, 40),
    'iron': (64, 64, 66), 'ironDk': (34, 34, 36), 'ironHi': (120, 120, 124),
    'gold': (252, 192, 0), 'goldMd': (226, 152, 0), 'goldDk': (190, 120, 0), 'goldDk2': (120, 64, 0), 'goldHi': (255, 236, 130),
    'stone': (216, 192, 144), 'stoneDk': (140, 122, 86), 'stoneDk2': (96, 82, 56), 'stoneHi': (238, 222, 184),
    'grey': (176, 178, 184), 'greyDk': (118, 120, 128), 'greyHi': (220, 222, 228),
    'cloth': (252, 240, 192), 'clothDk': (214, 192, 132), 'clothDk2': (170, 146, 92),
    'red': (240, 30, 0), 'redDk': (160, 16, 0), 'redHi': (255, 110, 70),
    'blue': (0, 102, 228), 'blueDk': (0, 58, 150), 'blueHi': (70, 150, 250),
    'green': (60, 180, 60), 'greenDk': (24, 110, 30), 'greenHi': (140, 230, 110),
}


def C(name, a=255):
    c = PAL[name] if isinstance(name, str) else name
    return tuple(c[:3]) + ((c[3],) if len(c) == 4 else (a,))


class Canvas:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.img = Image.new('RGBA', (w * S, h * S), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.img)

    def _p(self, pts):
        return [(x * S, y * S) for x, y in pts]

    def poly(self, pts, fill, ink=1.6):
        self.d.polygon(self._p(pts), fill=C(fill))
        if ink:
            self.line(list(pts) + [pts[0]], ink, INK)

    def line(self, pts, width, fill, cap=True):
        col = C(fill) if not (isinstance(fill, tuple) and len(fill) == 4) else fill
        pp = self._p(pts)
        self.d.line(pp, fill=col, width=max(1, round(width * S)), joint='curve')
        if cap:
            r = width * S / 2
            for x, y in (pp[0], pp[-1]):
                self.d.ellipse((x - r, y - r, x + r, y + r), fill=col)

    def ellipse(self, cx, cy, rx, ry, fill, ink=1.6):
        if ink:
            k = ink / 2
            self.d.ellipse(((cx - rx - k) * S, (cy - ry - k) * S, (cx + rx + k) * S, (cy + ry + k) * S), fill=INK)
        self.d.ellipse(((cx - rx + (ink / 2 if ink else 0)) * S, (cy - ry + (ink / 2 if ink else 0)) * S,
                        (cx + rx - (ink / 2 if ink else 0)) * S, (cy + ry - (ink / 2 if ink else 0)) * S), fill=C(fill))

    def dot(self, cx, cy, r, fill):
        self.d.ellipse(((cx - r) * S, (cy - r) * S, (cx + r) * S, (cy + r) * S), fill=C(fill) if isinstance(fill, str) else fill)

    def finish(self, outline=1.4):
        img = self.img
        if outline:
            a = img.split()[3].point(lambda v: 255 if v > 90 else 0)
            k = round(outline * S) * 2 + 1
            grown = a.filter(ImageFilter.MaxFilter(k))
            base = Image.new('RGBA', img.size, INK)
            base.putalpha(grown)
            base.alpha_composite(img)
            img = base
        small = img.resize((self.w, self.h), Image.LANCZOS)
        # keep edges crisp like the source art
        px = small.load()
        for y in range(self.h):
            for x in range(self.w):
                r, g, b, a = px[x, y]
                if a < 70:
                    px[x, y] = (0, 0, 0, 0)
                elif a < 255:
                    px[x, y] = (r, g, b, min(255, int(a * 1.4)))
        return small


def lerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def iso_box(cv, cx, by, hw, hh, h, cols, ink=1.6):
    """Iso box standing on a diamond centred at (cx, by). cols = (top, left, right)."""
    N, E, Sx, W = (cx, by - hh), (cx + hw, by), (cx, by + hh), (cx - hw, by)
    up = lambda p: (p[0], p[1] - h)
    cv.poly([W, Sx, up(Sx), up(W)], cols[1], ink)
    cv.poly([Sx, E, up(E), up(Sx)], cols[2], ink)
    cv.poly([up(N), up(E), up(Sx), up(W)], cols[0], ink)
    return dict(N=up(N), E=up(E), S=up(Sx), W=up(W), n=N, e=E, s=Sx, w=W)


def pole(cv, x, y0, y1, w=5.0):
    """Vertical wooden pole from y0 (top) to y1 (ground) with cel shading."""
    cv.poly([(x - w / 2, y0), (x + w / 2, y0), (x + w / 2, y1), (x - w / 2, y1)], 'wood')
    cv.line([(x - w / 2 + 1.3, y0 + 1.5), (x - w / 2 + 1.3, y1 - 1.5)], 1.1, 'woodHi')
    cv.line([(x + w / 2 - 1.2, y0 + 1.5), (x + w / 2 - 1.2, y1 - 1.5)], 1.2, 'woodDk')


def stones(cv, cx, cy, spec):
    """spec: list of (dx, dy, rx, ry). Rough beige stones like Siege's pillar rubble."""
    for dx, dy, rx, ry in spec:
        x, y = cx + dx, cy + dy
        pts = []
        for i in range(8):
            a = i / 8 * math.tau + 0.3
            k = 1 + 0.12 * math.sin(i * 2.7 + dx)
            pts.append((x + math.cos(a) * rx * k, y + math.sin(a) * ry * k))
        cv.poly(pts, 'stone')
        cv.poly([(x - rx * 0.6, y - ry * 0.55), (x + rx * 0.3, y - ry * 0.75), (x + rx * 0.55, y - ry * 0.2),
                 (x - rx * 0.2, y - ry * 0.05)], 'stoneHi', 0)
        cv.line([(x + rx * 0.2, y + ry * 0.6), (x + rx * 0.8, y + ry * 0.1)], 1.0, 'stoneDk', cap=False)


def rivet(cv, x, y, r=1.3):
    cv.dot(x, y, r + 0.6, INK)
    cv.dot(x, y, r, 'greyHi')


def surface(cv, fn, u0, u1, v0, v1, fill, ink=1.4, n=14):
    """Polygon of a cloth patch given a (u, v) -> (x, y) mapping."""
    pts = [fn(u0 + (u1 - u0) * i / n, v0) for i in range(n + 1)]
    pts += [fn(u1, v0 + (v1 - v0) * i / n) for i in range(1, n + 1)]
    pts += [fn(u1 - (u1 - u0) * i / n, v1) for i in range(1, n + 1)]
    pts += [fn(u0, v1 - (v1 - v0) * i / n) for i in range(1, n)]
    cv.poly(pts, fill, ink)

def clip_group(base_cv, w, h, draw_fill, draw_shade, draw_ink):
    """Cloth: fill shapes, then shading clipped to the fill, then ink lines on top."""
    fill = Canvas(w, h)
    draw_fill(fill)
    shade = Canvas(w, h)
    draw_shade(shade)
    m = fill.img.split()[3]
    sa = shade.img.split()[3]
    shade.img.putalpha(ImageChops.multiply(sa, m))
    fill.img.alpha_composite(shade.img)
    inkc = Canvas(w, h)
    draw_ink(inkc)
    fill.img.alpha_composite(inkc.img)
    base_cv.img.alpha_composite(fill.img)


# ---------- flag A: cream swallowtail with red cross, spear tip, rubble base ----------
def flag_a(up):
    W, H = 96, 160
    cv = Canvas(W, H)
    px, gy = 22, 150
    if up:
        top, L, Hc = 24, 64, 40

        def fn(u, v):
            wave = 4.5 * math.sin(u * 5.6 - 0.4) * (u ** 0.7)
            return (px + 2.5 + u * L, top + v * Hc * (1 - 0.18 * u) + wave + u * 3)

        def outline(n=16):
            pts = [fn(i / n, 0) for i in range(n + 1)]
            pts += [fn(0.8, 0.5), fn(1, 1)]
            pts += [fn(1 - i / n, 1) for i in range(1, n + 1)]
            return pts
    else:
        top, L, Hc = 94, 20, 46

        def fn(u, v):
            sway = 2.2 * math.sin(v * 3.4 + u * 1.5)
            return (px + 2.5 + u * L * (1 - 0.2 * v) + sway * v, top + v * Hc + u * 4 + 2 * math.sin(u * 4) * v)

        def outline(n=16):
            pts = [fn(0, i / n) for i in range(n + 1)]
            pts += [fn(0.5, 0.8), fn(1, 1)]
            pts += [fn(1, 1 - i / n) for i in range(1, n + 1)]
            return pts

    # base rubble behind the pole foot
    stones(cv, px, gy, [(-9, -1, 8, 5), (9, -2, 7, 4.5)])
    pole(cv, px, 18, gy, 5.2)
    # spear tip + collar like the banner charge pole
    cv.poly([(px, 3), (px + 4.5, 12), (px, 20), (px - 4.5, 12)], 'gold')
    cv.poly([(px, 5), (px + 1.6, 12), (px, 17)], 'goldHi', 0)
    cv.poly([(px - 4, 19), (px + 4, 19), (px + 4, 23), (px - 4, 23)], 'goldDk')
    stones(cv, px, gy + 3, [(-3, 0, 6, 4)])

    def fill(c):
        c.poly(outline(), 'cloth', 0)
        if up:
            surface(c, fn, 0.28, 0.42, 0, 1, 'red', 0)
            surface(c, fn, 0, 0.86, 0.38, 0.6, 'red', 0)
        else:
            surface(c, fn, 0.36, 0.62, 0, 1, 'red', 0)
            surface(c, fn, 0, 1, 0.22, 0.38, 'red', 0)

    def shade(c):
        dark = (90, 40, 0, 95)
        if up:
            for a, b in ((0.12, 0.26), (0.5, 0.66), (0.86, 1.0)):
                surface(c, fn, a, b, 0, 1, dark, 0)
            for a, b in ((0.02, 0.08), (0.36, 0.44), (0.72, 0.78)):
                surface(c, fn, a, b, 0.05, 0.95, (255, 255, 230, 80), 0)
        else:
            for a, b in ((0.7, 1.0),):
                surface(c, fn, a, b, 0, 1, dark, 0)
            surface(c, fn, 0.05, 0.2, 0.05, 0.9, (255, 255, 230, 80), 0)

    def ink(c):
        pts = outline()
        c.line(pts + [pts[0]], 1.8, INK, cap=False)
        if up:
            for u in (0.26, 0.66):
                c.line([fn(u, 0.15), fn(u + 0.03, 0.55)], 0.9, (60, 30, 0, 200))
        else:
            c.line([fn(0.7, 0.1), fn(0.66, 0.7)], 0.9, (60, 30, 0, 200))

    clip_group(cv, W, H, fill, shade, ink)
    # rope ties on the pole
    y0 = top + 2
    for y in (y0, y0 + (Hc - 6 if not up else Hc * 0.85)):
        cv.poly([(px - 3.6, y - 1.6), (px + 3.6, y - 1.6), (px + 3.6, y + 1.8), (px - 3.6, y + 1.8)], 'clothDk', 1.2)
    return cv.finish(), (px, gy)


# ---------- flag B: blue heraldic standard on a crossbar, stone socket ----------
def crown(cv, cx, cy, s=1.0):
    p = lambda x, y: (cx + x * s, cy + y * s)
    cv.poly([p(-8, 5), p(-9, -5), p(-4.5, -1), p(0, -8), p(4.5, -1), p(9, -5), p(8, 5)], 'gold', 1.4)
    cv.poly([p(-8, 5), p(8, 5), p(8, 8), p(-8, 8)], 'goldDk', 1.4)
    for x, y in ((-9, -5), (0, -8), (9, -5)):
        cv.dot(*p(x, y - 1.2), 1.6 * s, 'goldHi')
    cv.dot(*p(0, 1.5), 1.6 * s, 'red')


def flag_b(up):
    W, H = 84, 160
    cv = Canvas(W, H)
    px, gy = 42, 150
    iso_box(cv, px, gy - 2, 15, 7.5, 11, ('greyHi', 'grey', 'greyDk'))
    cv.line([(px - 15, gy - 7), (px, gy + 0.5)], 1.0, 'greyDk', cap=False)
    cv.line([(px, gy + 0.5), (px + 15, gy - 7)], 1.0, (80, 82, 90), cap=False)
    pole(cv, px, 20, gy - 12, 5.4)
    cv.ellipse(px, 15, 5, 5, 'gold')
    cv.dot(px - 1.6, 13.4, 1.6, 'goldHi')
    bar_y = 30
    x0, x1 = px - 22, px + 22
    if up:
        bot, tip = 92, 106

        def fn(u, v):
            x = x0 + 1.5 + u * (x1 - x0 - 3) + 1.4 * math.sin(v * 3 + u * 2) * v
            yb = bot + (tip - bot) * (1 - abs(u - 0.5) * 2)
            return (x, bar_y + 2 + v * (yb - bar_y - 2))

        def fill(c):
            surface(c, fn, 0, 1, 0, 1, 'blue', 0)
            surface(c, fn, 0.06, 0.94, 0.0, 0.93, 'gold', 0)
            surface(c, fn, 0.12, 0.88, 0.0, 0.88, 'blue', 0)

        def shade(c):
            surface(c, fn, 0.7, 1.0, 0, 1, (0, 20, 70, 110), 0)
            surface(c, fn, 0.3, 0.42, 0, 1, (0, 20, 70, 60), 0)
            surface(c, fn, 0.14, 0.24, 0.02, 0.85, (255, 255, 255, 50), 0)

        def ink(c):
            pts = [fn(i / 16, 0) for i in range(17)] + [fn(1, i / 16) for i in range(1, 17)]
            pts += [fn(1 - i / 16, 1) for i in range(1, 17)] + [fn(0, 1 - i / 16) for i in range(1, 16)]
            c.line(pts + [pts[0]], 1.8, INK, cap=False)

        clip_group(cv, W, H, fill, shade, ink)
        crown(cv, *fn(0.5, 0.42), 1.25)
        # tassel at the tip
        t = fn(0.5, 1)
        cv.line([t, (t[0], t[1] + 5)], 1.6, 'goldDk')
        cv.poly([(t[0] - 2.6, t[1] + 4), (t[0] + 2.6, t[1] + 4), (t[0] + 3.4, t[1] + 11), (t[0] - 3.4, t[1] + 11)], 'gold', 1.3)
    # crossbar with gold caps
    cv.poly([(x0, bar_y - 2.6), (x1, bar_y - 2.6), (x1, bar_y + 2.6), (x0, bar_y + 2.6)], 'wood')
    cv.line([(x0 + 1, bar_y - 1.2), (x1 - 1, bar_y - 1.2)], 1.0, 'woodHi', cap=False)
    for x in (x0, x1):
        cv.ellipse(x, bar_y, 3.4, 3.4, 'gold', 1.4)
    if not up:
        # banner rolled up under the bar, tied with gold cords
        r0, r1 = bar_y + 3, bar_y + 13
        cv.poly([(x0 + 3, r0), (x1 - 3, r0), (x1 - 3, r1), (x0 + 3, r1)], 'blue')
        cv.ellipse(x1 - 3, (r0 + r1) / 2, 2.4, 5, 'blueDk', 1.4)
        cv.line([(x0 + 5, r0 + 2.4), (x1 - 6, r0 + 2.4)], 1.4, 'blueHi', cap=False)
        cv.line([(x0 + 5, r1 - 2), (x1 - 6, r1 - 2)], 1.4, 'blueDk', cap=False)
        cv.line([(x0 + 4, r1 - 0.5), (x1 - 5, r1 - 0.5)], 1.2, 'gold', cap=False)
        for x in (x0 + 10, x1 - 12):
            cv.poly([(x - 2, r0 - 1), (x + 2, r0 - 1), (x + 2, r1 + 1), (x - 2, r1 + 1)], 'gold', 1.2)
            cv.line([(x, r1 + 1), (x - 1, r1 + 7)], 1.3, 'goldDk')
    return cv.finish(), (px, gy)


# ---------- flag C: long red pennant with a yellow stripe, plank cross foot ----------
def flag_c(up):
    W, H = 104, 160
    cv = Canvas(W, H)
    px, gy = 22, 150
    # cross foot: two planks
    for a, b in (((px - 16, gy - 6), (px + 16, gy + 6)), ((px - 14, gy + 6), (px + 14, gy - 6))):
        dx, dy = (b[0] - a[0]), (b[1] - a[1])
        n = math.hypot(dx, dy)
        nx, ny = -dy / n * 3, dx / n * 3
        cv.poly([(a[0] + nx, a[1] + ny), (b[0] + nx, b[1] + ny), (b[0], b[1] - 3), (a[0], a[1] - 3)], 'wood')
        cv.poly([(a[0] + nx, a[1] + ny), (b[0] + nx, b[1] + ny), (b[0] + nx, b[1] + ny + 2.5), (a[0] + nx, a[1] + ny + 2.5)], 'woodDk', 1.2)
    rivet(cv, px - 6, gy - 4)
    pole(cv, px, 14, gy - 1, 5.0)
    cv.ellipse(px, 10, 5.2, 5.2, 'gold')
    cv.dot(px - 1.6, 8.4, 1.7, 'goldHi')
    if up:
        top, L, Hc = 18, 68, 30

        def fn(u, v):
            wave = 4 * math.sin(u * 6.0 - 0.3) * (u ** 0.8)
            hh = Hc * (1 - u * 0.92)
            return (px + 2.5 + u * L, top + Hc * 0.5 * u * 0.92 + v * hh + wave + u * 4)
    else:
        top, L, Hc = 70, 54, 22

        def fn(u, v):
            hh = Hc * (1 - u * 0.9)
            sway = 2 * math.sin(u * 4)
            return (px + 2.5 + v * hh * 0.9 + sway * u + u * 3, top + Hc * 0.45 * u * 0.9 + u * L * 0.9 + v * 2)

    def fill(c):
        surface(c, fn, 0, 1, 0, 1, 'red', 0)
        surface(c, fn, 0, 1, 0.38, 0.62, 'gold', 0)

    def shade(c):
        dark = (60, 0, 0, 90)
        bands = ((0.1, 0.22), (0.45, 0.6), (0.82, 1.0)) if up else ((0.5, 1.0),)
        for a, b in bands:
            surface(c, fn, a, b, 0, 1, dark, 0)
        surface(c, fn, 0.0, 0.08, 0, 1, (255, 230, 200, 70), 0)

    def ink(c):
        pts = [fn(i / 16, 0) for i in range(17)] + [fn(1 - i / 16, 1) for i in range(1, 17)]
        c.line(pts + [pts[0]], 1.8, INK, cap=False)

    clip_group(cv, W, H, fill, shade, ink)
    for y in (top + 1.5, top + Hc - 2):
        cv.poly([(px - 3.4, y - 1.5), (px + 3.4, y - 1.5), (px + 3.4, y + 1.7), (px - 3.4, y + 1.7)], 'goldDk', 1.2)
    return cv.finish(), (px, gy)


# ---------- levers ----------
def handle(cv, c, tip, knob='red', r=5.6):
    cv.line([c, tip], 6.6, INK)
    cv.line([c, tip], 3.8, 'wood')
    cv.line([(c[0] - 0.8, c[1] - 0.4), (tip[0] - 0.8, tip[1] - 0.4)], 1.1, 'woodHi')
    cv.ellipse(tip[0], tip[1], r, r, knob)
    cv.dot(tip[0] - r * 0.35, tip[1] - r * 0.35, r * 0.36, (255, 255, 255, 210))
    cv.ellipse(c[0], c[1], 3.4, 3.4, 'ironHi', 1.4)


def lever_a(on):
    W, H = 76, 84
    cv = Canvas(W, H)
    cx, gy = 38, 72
    b = iso_box(cv, cx, gy, 18, 9, 17, ('stoneHi', 'stone', 'stoneDk'))
    # brick joints
    cv.line([lerp(b['w'], b['W'], 0.5), lerp(b['s'], b['S'], 0.5)], 1.1, 'stoneDk2', cap=False)
    cv.line([lerp(b['s'], b['S'], 0.5), lerp(b['e'], b['E'], 0.5)], 1.1, 'stoneDk2', cap=False)
    m = lerp(lerp(b['w'], b['s'], 0.45), lerp(b['W'], b['S'], 0.45), 0.25)
    cv.line([m, lerp(lerp(b['w'], b['s'], 0.45), lerp(b['W'], b['S'], 0.45), 0.5)], 1.1, 'stoneDk2', cap=False)
    m = lerp(lerp(b['s'], b['e'], 0.55), lerp(b['S'], b['E'], 0.55), 0.5)
    cv.line([m, lerp(lerp(b['s'], b['e'], 0.55), lerp(b['S'], b['E'], 0.55), 0.95)], 1.1, 'stoneDk2', cap=False)
    # iron slot plate on top
    c = (cx, gy - 17)
    cv.poly([(c[0] - 10, c[1]), (c[0], c[1] - 5), (c[0] + 10, c[1]), (c[0], c[1] + 5)], 'iron', 1.4)
    cv.line([(c[0] - 6, c[1] + 0.6), (c[0] + 6, c[1] - 0.6)], 1.8, INK)
    for p in ((c[0] - 7.5, c[1]), (c[0] + 7.5, c[1])):
        rivet(cv, *p, 0.9)
    tip = (cx + 17, c[1] - 27) if on else (cx - 17, c[1] - 27)
    # red = shut, green = open
    handle(cv, c, tip, 'green' if on else 'red')
    return cv.finish(), (cx, gy)


def lever_b(on):
    W, H = 70, 92
    cv = Canvas(W, H)
    cx, gy = 35, 82
    stones(cv, cx, gy + 1, [(-11, 0, 6, 3.6), (11, -1, 5, 3.2)])
    b = iso_box(cv, cx, gy, 8, 4, 50, ('woodHi', 'wood', 'woodDk'))
    # grain
    for t in (0.35, 0.7):
        cv.line([lerp(b['w'], b['s'], t), lerp(b['W'], b['S'], t)], 0.9, 'woodDk', cap=False)
    cv.line([lerp(b['s'], b['e'], 0.5), lerp(b['S'], b['E'], 0.5)], 0.9, 'woodDk2', cap=False)
    # iron plate on the front-left face
    f = lambda t, hgt: (lerp(b['w'], b['s'], t)[0], lerp(b['w'], b['s'], t)[1] - hgt)
    cv.poly([f(-0.25, 12), f(1.2, 12), f(1.2, 40), f(-0.25, 40)], 'iron', 1.6)
    cv.poly([f(-0.15, 37), f(1.1, 37), f(1.1, 39), f(-0.15, 39)], 'ironHi', 0)
    for t, hgt in ((-0.1, 15), (1.05, 15), (-0.1, 37), (1.05, 37)):
        rivet(cv, *f(t, hgt), 1.0)
    # slot
    cv.line([f(0.5, 17), f(0.5, 35)], 2.2, INK)
    c = f(0.5, 26)
    tip = (c[0] - 16, c[1] + 18) if on else (c[0] - 16, c[1] - 18)
    # handle sticks out toward the viewer
    cv.line([c, tip], 6.0, INK)
    cv.line([c, tip], 3.4, 'ironHi')
    g0 = lerp(c, tip, 0.55)
    cv.line([g0, tip], 7.6, INK)
    cv.line([g0, tip], 5.0, 'red')
    cv.line([(g0[0] + 0.6, g0[1] - 1.0), (tip[0] + 0.6, tip[1] - 1.0)], 1.2, 'redHi', cap=False)
    cv.ellipse(c[0], c[1], 3.4, 3.4, 'greyHi', 1.4)
    # top cap
    cv.poly([b['W'], b['N'], b['E'], (b['E'][0], b['E'][1] - 2), (b['N'][0], b['N'][1] - 2), (b['W'][0], b['W'][1] - 2)], 'woodDk', 1.2)
    return cv.finish(), (cx, gy)


def gear(cv, cx, cy, rx, ry, teeth=8, rot=0.0):
    pts = []
    for i in range(teeth * 4):
        a = rot + i / (teeth * 4) * math.tau
        k = 1.0 if (i % 4) in (0, 1) else 0.78
        pts.append((cx + math.cos(a) * rx * k, cy + math.sin(a) * ry * k))
    cv.poly(pts, 'gold', 1.4)
    cv.ellipse(cx, cy, rx * 0.5, ry * 0.5, 'goldDk', 1.2)
    cv.ellipse(cx, cy, rx * 0.2, ry * 0.2, 'iron', 1.0)


def lever_c(on):
    W, H = 80, 86
    cv = Canvas(W, H)
    cx, gy = 40, 76
    iso_box(cv, cx, gy, 22, 11, 5, ('woodHi', 'wood', 'woodDk'))
    b = iso_box(cv, cx, gy - 5, 15, 7.5, 18, ('ironHi', 'iron', 'ironDk'))
    for p in (b['W'], b['S'], b['E']):
        rivet(cv, p[0] + (2 if p is b['W'] else -2 if p is b['E'] else 0), p[1] + 3, 1.0)
    # gear on the front-left face, turned with the lever
    g = lerp(lerp(b['w'], b['s'], 0.5), lerp(b['W'], b['S'], 0.5), 0.5)
    gear(cv, g[0], g[1], 8, 9.5, 8, 0.4 if on else 0.0)
    # warning stripe on the right face
    s0 = lerp(b['s'], b['e'], 0.25)
    s1 = lerp(b['s'], b['e'], 0.85)
    cv.poly([(s0[0], s0[1] - 6), (s1[0], s1[1] - 6), (s1[0], s1[1] - 11), (s0[0], s0[1] - 11)], 'gold', 1.2)
    c = (cx, gy - 23)
    cv.poly([(c[0] - 8, c[1]), (c[0], c[1] - 4), (c[0] + 8, c[1]), (c[0], c[1] + 4)], 'ironDk', 1.2)
    tip = (cx + 16, c[1] - 26) if on else (cx - 16, c[1] - 26)
    handle(cv, c, tip, 'red')
    return cv.finish(), (cx, gy)


# ---------- gold pile (dropped taler) ----------
def _oval(cv, x, y, rx, ry, fill, edge=None, w=0.8):
    """Filled oval with a thin coloured edge instead of black ink (inner detail)."""
    if edge:
        cv.d.ellipse(((x - rx) * S, (y - ry) * S, (x + rx) * S, (y + ry) * S), fill=C(edge))
        rx, ry = rx - w, ry - w
    cv.d.ellipse(((x - rx) * S, (y - ry) * S, (x + rx) * S, (y + ry) * S), fill=C(fill))


def coin(cv, x, y, rx=5.6, ry=2.7):
    """A coin lying on the pile: dark rim, bright face, stamped dot, glint."""
    _oval(cv, x + 0.3, y + 1.2, rx, ry, 'goldDk2')
    _oval(cv, x, y, rx, ry, 'gold', 'goldDk2', 0.7)
    _oval(cv, x + 0.4, y + 0.2, rx * 0.42, ry * 0.42, 'goldDk')
    _oval(cv, x + 0.2, y, rx * 0.3, ry * 0.3, 'goldMd')
    cv.line([(x - rx * 0.55, y - ry * 0.1), (x - rx * 0.2, y - ry * 0.55)], 0.8, 'goldHi')


def coin_edge(cv, x, y, r=5.0):
    """A coin standing on its rim, leaning into the pile."""
    _oval(cv, x + 1.1, y + 0.3, r * 0.5, r, 'goldDk2')
    _oval(cv, x, y, r * 0.5, r, 'gold', 'goldDk2', 0.7)
    _oval(cv, x + 0.2, y, r * 0.22, r * 0.5, 'goldDk')
    cv.line([(x - r * 0.25, y - r * 0.55), (x - r * 0.25, y - r * 0.1)], 0.8, 'goldHi')


def sparkle(img, x, y, k):
    """Four-point twinkle painted after the ink pass so it stays bright."""
    d = ImageDraw.Draw(img)
    w = (255, 255, 236, 255)
    d.line([(x - k, y), (x + k, y)], fill=w, width=1)
    d.line([(x, y - k), (x, y + k)], fill=w, width=1)
    d.point([(x - 1, y - 1), (x + 1, y - 1), (x - 1, y + 1), (x + 1, y + 1)], fill=(255, 236, 130, 255))


def gold_pile(_=None):
    W, H = 60, 40
    cv = Canvas(W, H)
    cx, gy = 30, 33
    # the mound itself: a shaded heap the coins sit on (mostly hidden by them)
    cv.d.ellipse(((cx - 19) * S, (gy - 7) * S, (cx + 19) * S, (gy + 3) * S), fill=C('goldDk2'))
    cv.d.polygon(cv._p([(cx - 18, gy - 1), (cx - 4, gy - 19), (cx + 4, gy - 19), (cx + 18, gy - 1)]), fill=C('goldDk'))
    # coins in rows from the top of the heap to its foot, back to front;
    # the top row pokes above the heap so the outline reads as coins
    rows = (
        (gy - 21, ((0, 0),)),
        (gy - 17, ((-5, 0.3), (5, 0))),
        (gy - 13, ((-10, 0), (0, 0.5), (10, 0.2))),
        (gy - 9, ((-14, 0.3), (-5, 0), (5, 0.4), (14, 0))),
        (gy - 5, ((-18, 0), (-9, 0.5), (0, 0), (9, 0.4), (18, 0.2))),
        (gy - 1, ((-13, 0), (-4, 0.4), (5, 0), (14, 0.5))),
    )
    for ry, xs in rows:
        for dx, jit in xs:
            coin(cv, cx + dx, ry + jit)
    coin_edge(cv, cx + 12, gy - 17)
    # a red gem tucked into the gold
    g = (cx - 8, gy - 16)
    cv.poly([(g[0] - 2.6, g[1]), (g[0], g[1] - 3), (g[0] + 2.6, g[1]), (g[0], g[1] + 2.6)], 'red', 1.0)
    cv.poly([(g[0] - 1.6, g[1]), (g[0], g[1] - 1.8), (g[0] + 0.7, g[1] - 0.6)], 'redHi', 0)
    # two strays rolled off to the side
    coin(cv, cx - 23, gy + 3, 4.2, 2.0)
    coin(cv, cx + 23, gy + 2, 4.2, 2.0)
    img = cv.finish(1.3)
    sparkle(img, cx + 3, gy - 23, 3)
    sparkle(img, cx - 12, gy - 9, 2)
    return img, (cx, gy)


DESIGNS = {
    'flag': {'a': flag_a, 'b': flag_b, 'c': flag_c},
    'lever': {'a': lever_a, 'b': lever_b, 'c': lever_c},
}
STATES = {'flag': (('flag_down', False), ('flag_up', True)), 'lever': (('lever_off', False), ('lever_on', True))}
HERE = Path(__file__).resolve().parent


def save(name, img, anchor):
    img.save(HERE / f'{name}.png')
    man = json.loads((HERE / 'manifest.json').read_text())
    man[name] = {'w': img.width, 'h': img.height, 'ax': anchor[0], 'ay': anchor[1], 'left': False, 'ss': 2}
    (HERE / 'manifest.json').write_text(json.dumps(man, indent=2) + '\n')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--flag', default='b', choices='abc')
    ap.add_argument('--lever', default='a', choices='abc')
    ap.add_argument('--all')
    ap.add_argument('--gold', action='store_true', help='only (re)paint gold_pile')
    args = ap.parse_args()
    if args.gold:
        img, anchor = gold_pile()
        save('gold_pile', img, anchor)
        raise SystemExit
    if args.all:
        for kind, designs in DESIGNS.items():
            for k, fn in designs.items():
                for name, st in STATES[kind]:
                    fn(st)[0].save(Path(args.all) / f'{name}_{k}.png')
    else:
        for kind, pick in (('flag', args.flag), ('lever', args.lever)):
            for name, st in STATES[kind]:
                img, anchor = DESIGNS[kind][pick](st)
                save(name, img, anchor)
