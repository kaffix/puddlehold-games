#!/usr/bin/env python3
"""Hand-built HerpDerp-style sprites that have no Siege source: gold mine (full and collapsed),
tree stump, construction stages per faction and building, command cursors, and the Latin cross on
the Kingdom banners. The faction emblems and camp banners (lion, palm, wave) come from
scripts/pixel-sprites.py (groups emblems, campbanners); build() keeps those files and entries.

    python3 scripts/lords-sprites.py          # writes client/assets/lords/*.png + manifest.json

Everything is painted on the half-resolution art grid (flat 3-tone cel shading, light from the
top left, 1 px ink outline around every part, a little per-pixel grain) and scaled 2x with
nearest neighbour, like the rest of the HerpDerp set.
"""
import json, os, math
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'client/assets/lords')
HD = os.path.join(ROOT, 'client/assets/herpderp')
UI = os.path.join(ROOT, 'client/assets/ui')
INK = (24, 14, 16)
RNG = np.random.RandomState(11)


def hexc(c):
    return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) if isinstance(c, str) else tuple(c)


def ramp(stops):
    return [hexc(c) for c in stops]


# Palettes: dark, mid, light (the HerpDerp look: three flat tones per material).
STONE = ramp(['#5c5e6a', '#9a9ca8', '#d6d8e0'])
STONE_W = ramp(['#6a5e52', '#a89a88', '#ddd2bc'])
ROCK = ramp(['#4e4438', '#86786a', '#bcae98'])
MOSS = ramp(['#2e5a1c', '#4f8a2a', '#8cc84a'])
DIRT = ramp(['#5a3c20', '#8a6038', '#b48a58'])
TIMBER = ramp(['#3a2010', '#7a4826', '#b07444'])
GOLD = ramp(['#9a6210', '#eab024', '#fff07a'])
IRON = ramp(['#2c2e36', '#5a5e6a', '#9aa0b0'])
SANDSTONE = ramp(['#8a6a46', '#d8bc8a', '#fff2d0'])
PLASTER = ramp(['#a8a296', '#e6e0d0', '#fffdf4'])
CEDAR = ramp(['#3a2010', '#6a3c20', '#9a6038'])
ROOF = {
    'red': ramp(['#7a1c10', '#d0402a', '#f2784a']), 'blue': ramp(['#14307a', '#2f62d0', '#6a9cf2']),
    'terra': ramp(['#6a2a14', '#b9552c', '#e58a52']), 'teal': ramp(['#06404a', '#14a898', '#7fe6d6']),
    'kawara': ramp(['#2a3444', '#4c5c74', '#8496b0']),
}
ROPE = (236, 214, 150)


class Art:
    """Art-grid canvas: rgb HxWx3 uint8, a HxW bool, anchor (ax, ay) in art pixels."""

    @classmethod
    def from_spr(cls, sp):
        o = cls(sp.w, sp.h, sp.ax, sp.ay)
        o.rgb, o.a = sp.rgb.copy(), sp.a.copy()
        return o

    def __init__(self, w, h, ax, ay):
        self.rgb = np.zeros((h, w, 3), np.uint8)
        self.a = np.zeros((h, w), bool)
        self.ax, self.ay = ax, ay
        self.yy, self.xx = np.mgrid[:h, :w]

    @property
    def h(self): return self.a.shape[0]

    @property
    def w(self): return self.a.shape[1]

    def put(self, m, col, grain=5):
        if not m.any(): return
        c = np.array(col, np.int16)
        g = RNG.randint(-grain, grain + 1, size=(int(m.sum()), 1)) if grain else 0
        self.rgb[m] = np.clip(c + g, 0, 255).astype(np.uint8)
        self.a |= m

    def ink(self, m, width=1):
        """Outline ring around m (drawn over whatever is below, so parts separate)."""
        ring = dilate(m, width) & ~m
        self.rgb[ring] = INK
        self.a |= ring

    def shade(self, m, stops, hx, hy, r, cuts=(0.42, 0.86), grain=5):
        """Cel shading by distance from a highlight point (hx, hy)."""
        d = np.hypot(self.xx - hx, self.yy - hy) / max(r, 1)
        self.put(m & (d >= cuts[1]), stops[0], grain)
        self.put(m & (d >= cuts[0]) & (d < cuts[1]), stops[1], grain)
        self.put(m & (d < cuts[0]), stops[2], grain)

    def lit(self, m, stops, grain=5):
        """Three bands along the top-left -> bottom-right diagonal of m's bounding box."""
        if not m.any(): return
        ys, xs = np.nonzero(m)
        t = ((self.xx - xs.min()) / max(1, np.ptp(xs)) + (self.yy - ys.min()) / max(1, np.ptp(ys))) / 2
        self.put(m & (t >= 0.66), stops[0], grain)
        self.put(m & (t >= 0.28) & (t < 0.66), stops[1], grain)
        self.put(m & (t < 0.28), stops[2], grain)


def shift(m, dx, dy):
    o = np.zeros_like(m)
    H, W = m.shape
    ys, yd = (slice(max(-dy, 0), H - max(dy, 0)), slice(max(dy, 0), H - max(-dy, 0)))
    xs, xd = (slice(max(-dx, 0), W - max(dx, 0)), slice(max(dx, 0), W - max(-dx, 0)))
    o[yd, xd] = m[ys, xs]
    return o


def dilate(m, n=1):
    for _ in range(n):
        o = m.copy()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)): o |= shift(m, dx, dy)
        m = o
    return m


def poly(s, pts):
    im = Image.new('L', (s.w, s.h), 0)
    ImageDraw.Draw(im).polygon([(float(x), float(y)) for x, y in pts], fill=255)
    return np.array(im) > 0


def line(s, pts, width=1):
    im = Image.new('L', (s.w, s.h), 0)
    ImageDraw.Draw(im).line([(float(x), float(y)) for x, y in pts], fill=255, width=width)
    return np.array(im) > 0


def ell(s, cx, cy, rx, ry):
    return ((s.xx - cx) / rx) ** 2 + ((s.yy - cy) / ry) ** 2 <= 1.0


# ------------------------------------------------------------------ props
def boulder(s, cx, cy, rx, ry, stops=ROCK, gold=0, moss=False, seed=0):
    """Faceted HerpDerp rock: light top facet, mid left facets, dark right facets, ink rim."""
    rnd = np.random.RandomState(seed + int(cx * 7 + cy * 13))
    n = 9
    pts = []
    for k in range(n):
        a = -math.pi / 2 + 2 * math.pi * k / n
        j = 0.86 + rnd.rand() * 0.2
        pts.append((cx + math.cos(a) * rx * j, cy + math.sin(a) * ry * j * (0.9 if math.sin(a) < 0 else 1.0)))
    m = poly(s, pts)
    tc = (cx - rx * 0.12, cy - ry * 0.32)
    top_pts = [(tc[0] + (x - cx) * 0.62, tc[1] + (y - cy) * 0.5) for x, y in pts]
    top = poly(s, top_pts) & m
    ang = np.arctan2(s.yy - cy, s.xx - cx)
    left = m & ~top & ((ang > 1.6) | (ang < -1.2))
    right = m & ~top & ~left
    s.put(right, stops[0], 4)
    s.put(left, stops[1], 4)
    s.put(top, stops[2], 4)
    for k in range(n):
        if k % 2 == 0:
            s.put(line(s, [top_pts[k], pts[k]], 1) & m & ~top, stops[0], 0)
    s.put(dilate(top, 1) & ~top & m, stops[0], 0)
    if moss:
        wave = cy - ry * 0.42 + 2.2 * np.sin(s.xx * 0.55 + cx) + np.where(s.xx < cx - rx * 0.2, ry * 0.25, 0)
        cap = m & (s.yy < wave) & (s.xx < cx + rx * 0.45)
        s.put(cap, MOSS[1], 4)
        s.put(cap & (s.yy < wave - 4), MOSS[2], 3)
        edge = cap & ~shift(cap, 0, 1)
        s.put(edge & m & ~dilate(~m, 1), MOSS[0], 0)
    for k in range(gold):
        a = (k * 2.39 + cx * 0.13) % (2 * math.pi)
        gx, gy = cx + math.cos(a) * rx * 0.4, cy + ry * 0.2 + math.sin(a) * ry * 0.25
        nug = np.zeros_like(m)
        for dx, dy, r in ((0, 0, 2.8), (3.6, 1.2, 2.2), (-2.8, 1.6, 2.0)):
            nug |= ell(s, gx + dx, gy + dy, r, r * 0.8)
        nug &= m & ~dilate(~m, 2)
        s.put(nug, GOLD[1], 2)
        s.put(nug & (s.xx + s.yy <= gx + gy - 1), GOLD[2], 0)
        s.put(nug & (s.xx + s.yy >= gx + gy + 4), GOLD[0], 0)
        s.ink(nug)
    s.ink(m)
    return m


def nugget_pile(s, cx, cy, w, h):
    """Heap of gold nuggets and coins, outlined as one shape."""
    heap = ell(s, cx, cy, w / 2, h) & (s.yy <= cy + 1)
    s.shade(heap, GOLD, cx - w * 0.2, cy - h * 0.8, w * 0.55, cuts=(0.4, 0.85))
    rnd = np.random.RandomState(int(cx * 3 + cy))
    for i in range(int(w * h / 14)):
        x, y = cx + (rnd.rand() - 0.5) * w * 0.85, cy - rnd.rand() * h * 0.85
        g = ell(s, x, y, 1.6, 1.2) & heap
        s.put(g, GOLD[2], 0)
        s.put(g & (s.yy > y + 0.4), GOLD[0], 0)
    s.ink(heap)
    for x, y in ((cx - w * 0.15, cy - h * 0.6), (cx + w * 0.22, cy - h * 0.3)):
        sp = ((np.abs(s.xx - x) <= 0.5) & (np.abs(s.yy - y) <= 2)) | ((np.abs(s.yy - y) <= 0.5) & (np.abs(s.xx - x) <= 2))
        s.put(sp, (255, 255, 236), 0)


def plank(s, p0, p1, width, stops=TIMBER):
    m = line(s, [p0, p1], width)
    s.lit(m, stops)
    s.ink(m)
    return m


def mine_cart(s, cx, by, full=True, tipped=False):
    w, h = 26, 12
    if tipped:
        body = poly(s, [(cx - w / 2, by - 4), (cx + w / 2 - 4, by - h - 2), (cx + w / 2 + 2, by - h + 6), (cx - w / 2 + 6, by + 2)])
    else:
        body = poly(s, [(cx - w / 2, by - h - 4), (cx + w / 2, by - h - 4), (cx + w / 2 - 3, by - 4), (cx - w / 2 + 3, by - 4)])
    if full and not tipped:
        nugget_pile(s, cx, by - h - 3, w - 2, 8)
    s.lit(body, IRON)
    band = body & ((s.yy == by - h) | (s.yy == by - 8))
    s.put(band, IRON[0], 0)
    s.ink(body)
    if not tipped:
        for wx in (cx - w / 2 + 6, cx + w / 2 - 6):
            wh = ell(s, wx, by - 2, 3.4, 3.4)
            s.shade(wh, IRON, wx - 1, by - 3, 4)
            s.put(ell(s, wx, by - 2, 1, 1), IRON[2], 0)
            s.ink(wh)


def rails(s, x0, y0, x1, y1):
    for off in (-3, 3):
        m = line(s, [(x0 + off, y0 + off * 0.5), (x1 + off, y1 + off * 0.5)], 1)
        s.put(m, IRON[1], 0)
    n = int(math.hypot(x1 - x0, y1 - y0) // 6)
    for i in range(n + 1):
        t = i / max(1, n)
        x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        tie = line(s, [(x - 5, y - 2.5), (x + 5, y + 2.5)], 2)
        s.put(tie, TIMBER[1], 3)


def grass_tufts(s, pts):
    for x, y in pts:
        for dx, hgt in ((-2, 3), (0, 5), (2, 3)):
            m = line(s, [(x + dx, y), (x + dx * 1.4, y - hgt)], 1)
            s.put(m, MOSS[2] if dx == 0 else MOSS[1], 0)


def goldmine(collapsed=False):
    """Rocky hill with a timbered adit, rails, a cart and gold; collapsed: caved-in, grey, empty."""
    W, H = 230, 150
    s = Art(W, H, W // 2, H - 8)
    gnd = ell(s, W / 2, H - 22, 104, 20)
    s.shade(gnd, DIRT, W / 2 - 40, H - 32, 110, cuts=(0.5, 0.9))
    stops = ROCK if not collapsed else ramp(['#4a4644', '#7a7470', '#a8a29c'])
    if not collapsed:
        hill = [(112, 40, 34, 26, 2, True), (78, 56, 30, 24, 2, True), (148, 54, 32, 25, 2, True),
                (112, 70, 30, 22, 2, False), (48, 80, 28, 22, 1, True), (182, 80, 28, 22, 1, True),
                (78, 94, 26, 20, 2, False), (150, 96, 26, 20, 2, False), (30, 106, 18, 14, 0, True), (200, 106, 18, 14, 1, False)]
    else:
        hill = [(112, 82, 30, 17, 0, False), (78, 88, 28, 16, 0, False), (148, 88, 28, 16, 0, False),
                (48, 102, 24, 15, 0, False), (182, 102, 24, 15, 0, False), (100, 100, 22, 13, 0, False), (132, 102, 22, 13, 0, False)]
    for cx, cy, rx, ry, g, moss in hill:
        boulder(s, cx, cy, rx, ry, stops, gold=0 if collapsed else g, moss=moss)
    ex, ey = 115, 120              # adit: centre of the entrance floor
    if not collapsed:
        hole = poly(s, [(ex - 17, ey), (ex - 17, ey - 26), (ex - 12, ey - 34), (ex + 12, ey - 34), (ex + 17, ey - 26), (ex + 17, ey)])
        s.put(hole, (20, 12, 10), 2)
        s.put(hole & (s.yy > ey - 12), (36, 24, 16), 2)
        s.ink(hole)
        plank(s, (ex - 19, ey + 1), (ex - 19, ey - 33), 5)
        plank(s, (ex + 19, ey + 1), (ex + 19, ey - 33), 5)
        plank(s, (ex - 25, ey - 36), (ex + 25, ey - 36), 6)
        lamp = ell(s, ex + 26, ey - 26, 3, 4)
        s.put(lamp, (255, 214, 90), 0)
        s.put(lamp & (s.yy < ey - 27), (255, 248, 200), 0)
        s.ink(lamp)
        rails(s, ex, ey - 2, ex + 44, ey + 20)
        mine_cart(s, ex + 34, ey + 18)
        nugget_pile(s, ex - 44, ey + 12, 32, 13)
        nugget_pile(s, ex - 62, ey + 16, 16, 7)
        pick = plank(s, (ex - 26, ey + 14), (ex - 16, ey - 8), 2)
        head = line(s, [(ex - 23, ey - 9), (ex - 18, ey - 10), (ex - 11, ey - 5)], 2)
        s.put(head, IRON[1], 0); s.ink(head)
        void = pick
    else:
        for i, (rx, ry, r) in enumerate([(-14, -6, 9), (8, -4, 10), (-2, -14, 9), (18, 4, 7), (-20, 6, 7), (4, 8, 8)]):
            boulder(s, ex + rx, ey + ry, r, r * 0.75, stops)
        plank(s, (ex - 28, ey - 4), (ex + 10, ey - 24), 5, ramp(['#2e2218', '#5a4632', '#86705a']))
        plank(s, (ex - 6, ey - 22), (ex + 30, ey + 2), 5, ramp(['#2e2218', '#5a4632', '#86705a']))
        rails(s, ex + 14, ey + 6, ex + 44, ey + 20)
        mine_cart(s, ex + 38, ey + 20, full=False, tipped=True)
        dust = ell(s, ex, ey - 30, 40, 9) & ~s.a
        void = dust
    grass_tufts(s, [(28, H - 24), (52, H - 14), (200, H - 22), (176, H - 12), (100, H - 10)])
    return s


def stump():
    s = Art(40, 34, 20, 26)
    roots = poly(s, [(6, 25), (12, 18), (28, 18), (34, 25), (26, 22), (20, 27), (14, 22)])
    s.lit(roots, TIMBER)
    s.ink(roots)
    body = (s.xx >= 11) & (s.xx <= 29) & (s.yy >= 11) & (s.yy <= 22)
    body |= ell(s, 20, 22, 9.5, 4)
    s.lit(body & ~ell(s, 20, 11, 9.5, 4), TIMBER)
    top = ell(s, 20, 11, 9.5, 4)
    s.put(top, (222, 184, 120), 4)
    for r in (6.5, 3.5):
        ring = ell(s, 20, 11, r, r * 0.42) & ~ell(s, 20, 11, r - 1, max(0.5, r * 0.42 - 1))
        s.put(ring, (176, 128, 74), 0)
    s.ink(body | top)
    chip = ell(s, 33, 27, 2.5, 1.2)
    s.put(chip, (222, 184, 120), 0); s.ink(chip)
    return s


# ------------------------------------------------------------------ construction sites
TILE_W, TILE_H = 112, 56          # art pixels per footprint tile (matches the HerpDerp buildings)
# Footprint inset (tiles), wall height, roof height (art px), roof kind.
SHAPE = {
    'hall': (0.35, 120, 70), 'barracks': (0.22, 74, 58), 'workshop': (0.25, 66, 52),
    'farm': (0.22, 46, 40), 'tower': (0.55, 200, 64),
}
SIZE = {'hall': 4, 'barracks': 3, 'workshop': 3, 'farm': 2, 'tower': 2}
FAC = {
    'kingdom': dict(wall=STONE, base=STONE, post=TIMBER, roof={'hall': 'blue', 'tower': 'blue'}, roof_def='red'),
    'sultanate': dict(wall=SANDSTONE, base=SANDSTONE, post=TIMBER, roof={'hall': 'teal', 'tower': 'teal'}, roof_def='terra'),
    'shogunate': dict(wall=PLASTER, base=STONE, post=CEDAR, roof={}, roof_def='kawara'),
}


class Iso:
    def __init__(self, s, n, x0, y0):
        self.s, self.n, self.x0, self.y0 = s, n, x0, y0
        self.hw, self.hh = TILE_W / 2, TILE_H / 2

    def p(self, u, v, h=0):
        return (self.x0 + (u - v) * self.hw, self.y0 + (u + v) * self.hh - h)

    def top(self, i, j, h):
        return poly(self.s, [self.p(i, i, h), self.p(j, i, h), self.p(j, j, h), self.p(i, j, h)])

    def face_left(self, i, j, h0, h1):      # v = j, u from i to j (front-left wall)
        return poly(self.s, [self.p(i, j, h0), self.p(j, j, h0), self.p(j, j, h1), self.p(i, j, h1)])

    def face_right(self, i, j, h0, h1):     # u = j, v from i to j (front-right wall)
        return poly(self.s, [self.p(j, i, h0), self.p(j, j, h0), self.p(j, j, h1), self.p(j, i, h1)])

    def back_left(self, i, j, h0, h1):      # u = i, v from i to j (inner side of the back-left wall)
        return poly(self.s, [self.p(i, i, h0), self.p(i, j, h0), self.p(i, j, h1), self.p(i, i, h1)])

    def back_right(self, i, j, h0, h1):     # v = i, u from i to j
        return poly(self.s, [self.p(i, i, h0), self.p(j, i, h0), self.p(j, i, h1), self.p(i, i, h1)])


def courses(s, m, stops, rows=7, step=12, slope=0.5, shog=False):
    """Masonry joints on a wall face: horizontal courses following the iso slope, staggered joints."""
    if not m.any(): return
    ys, xs = np.nonzero(m)
    x0 = xs.min()
    k = (s.yy - (s.xx - x0) * slope)
    joint = m & (np.mod(np.floor(k), rows) == 0)
    band = np.floor(k / rows).astype(int)
    vj = m & (np.mod(s.xx - x0 + (band % 2) * (step // 2), step) == 0)
    s.put(joint | vj, stops[0], 2) if not shog else None


def wall_faces(s, iso, i, j, h0, h1, mat, post, shog=False, ragged=0.0):
    """Front walls with masonry (or plaster between dark posts for the Shogunate)."""
    L = iso.face_left(i, j, h0, h1)
    R = iso.face_right(i, j, h0, h1)
    if ragged:
        # Unfinished top: a stepped edge along the wall.
        cut = np.zeros_like(L)
        for u in np.arange(i, j, 0.25):
            hh = h1 - ragged * (0.5 + 0.5 * math.sin(u * 5.1))
            a, b = iso.p(u, j, hh), iso.p(u + 0.25, j, hh)
            cut |= (s.xx >= a[0]) & (s.xx < b[0]) & (s.yy < min(a[1], b[1]))
            a, b = iso.p(j, u, hh), iso.p(j, u + 0.25, hh)
            cut |= (s.xx <= a[0]) & (s.xx > b[0]) & (s.yy < min(a[1], b[1]))
        L &= ~cut; R &= ~cut
    s.put(L, mat[2] if not shog else mat[1], 4)
    s.put(R, mat[1] if not shog else mat[0], 4)
    if shog:
        for f, (u0, u1, side) in ((L, (i, j, 'L')), (R, (i, j, 'R'))):
            n = max(2, int((j - i) * 3))
            for q in range(n + 1):
                u = i + (j - i) * q / n
                a = iso.p(u, j, h0) if side == 'L' else iso.p(j, u, h0)
                b = iso.p(u, j, h1) if side == 'L' else iso.p(j, u, h1)
                pm = line(s, [a, b], 3) & f
                s.put(pm, post[1], 3)
            for hh in (h0 + (h1 - h0) * 0.35,):
                a = iso.p(i, j, hh) if side == 'L' else iso.p(j, i, hh)
                b = iso.p(j, j, hh)
                s.put(line(s, [a, b], 3) & f, post[0], 2)
    else:
        courses(s, L, mat, slope=0.5)
        courses(s, R, mat, slope=-0.5)
    s.ink(L | R)
    edge = line(s, [iso.p(j, j, h0), iso.p(j, j, h1)], 1) & (L | R)
    s.rgb[edge] = INK
    return L | R


def scaffold(s, iso, i, j, h1, post):
    """Poles in front of both front walls with two plank levels."""
    o = 0.12
    pts_l = [(u, j + o) for u in np.linspace(i + 0.1, j - 0.05, max(2, int((j - i) * 1.6) + 1))]
    pts_r = [(j + o, v) for v in np.linspace(i + 0.1, j - 0.05, max(2, int((j - i) * 1.6) + 1))]
    levels = [h1 * 0.42, h1 * 0.84]
    for pts in (pts_l, pts_r):
        for lv in levels:
            a, b = iso.p(*pts[0], lv), iso.p(*pts[-1], lv)
            pl = line(s, [a, b], 3)
            s.put(pl, post[2], 3); s.ink(pl)
        for (u, v) in pts:
            a, b = iso.p(u, v, 0), iso.p(u, v, h1 + 10)
            pm = line(s, [a, b], 2)
            s.put(pm, post[1], 3); s.ink(pm)
        for k in range(len(pts) - 1):
            a, b = iso.p(*pts[k], levels[0] - 2), iso.p(*pts[k + 1], levels[1] - 2)
            br = line(s, [a, b], 1)
            s.put(br, post[0], 0)


def stakes(s, iso, i, j):
    corners = [(i, i), (j, i), (j, j), (i, j)]
    for k in range(4):
        a, b = iso.p(*corners[k], 7), iso.p(*corners[(k + 1) % 4], 7)
        s.put(line(s, [a, b], 1), ROPE, 0)
    for u, v in corners:
        a, b = iso.p(u, v, 0), iso.p(u, v, 12)
        m = line(s, [a, b], 3)
        s.put(m, TIMBER[2], 3); s.ink(m)


def block_pile(s, cx, by, mat, n=3):
    for k in range(n):
        x = cx + (k - n / 2) * 9 + (k % 2) * 2
        y = by - (k % 2) * 6
        m = poly(s, [(x - 5, y - 6), (x + 2, y - 9), (x + 8, y - 6), (x + 8, y), (x + 1, y + 3), (x - 5, y)])
        s.put(m & (s.yy < y - 5 + (s.xx - x) * 0.1), mat[2], 3)
        s.put(m & ~(s.yy < y - 5 + (s.xx - x) * 0.1), mat[1], 3)
        s.ink(m)


def roof(s, iso, i, j, h, rh, stops, frac=1.0, post=TIMBER):
    """Hip roof whose four faces are tiled from the eaves up to `frac` of the slope; rafters and
    battens span the open part over the dark interior."""
    c = (i + j) / 2
    A = iso.p(c, c, h + rh)
    C = [iso.p(i, i, h), iso.p(j, i, h), iso.p(j, j, h), iso.p(i, j, h)]
    lerp = lambda p, t: (p[0] + (A[0] - p[0]) * t, p[1] + (A[1] - p[1]) * t)
    # faces: back-left (C3,C0), back-right (C0,C1), front-right (C1,C2), front-left (C2,C3)
    faces = [(C[3], C[0], stops[1]), (C[0], C[1], stops[1]), (C[1], C[2], stops[1]), (C[2], C[3], stops[2])]
    hole = poly(s, [lerp(p, frac) for p in C])
    if frac < 1:
        s.put(hole, (40, 26, 18), 3)
    for k, (e0, e1, col) in enumerate(faces):
        m = poly(s, [e0, e1, lerp(e1, frac), lerp(e0, frac)])
        if k < 2: m &= ~hole
        s.put(m, col if k >= 2 else stops[0], 4)
        kk = s.yy + (s.xx - A[0]) * (0.5 if k in (0, 3) else -0.5)
        s.put(m & (np.mod(np.floor(kk), 7) == 0), stops[0] if k >= 2 else INK, 2)
        s.ink(m)
        if k == 1 and frac < 1:
            for cn in C:
                r = line(s, [lerp(cn, frac * 0.9), A], 3)
                s.put(r, post[1], 3); s.ink(r)
            for t in (0.62, 0.8):
                q = [lerp(p, t) for p in C]
                bt = line(s, q + [q[0]], 2)
                s.put(bt, post[2], 2)


def site(fac, typ, stage):
    n = SIZE[typ]
    ins, wall_h, roof_h = SHAPE[typ]
    F = FAC[fac]
    shog = fac == 'shogunate'
    W = n * TILE_W + 4
    top_room = wall_h + roof_h + 30
    H = n * TILE_H + top_room + 4
    s = Art(W, H, W // 2, H - 2)
    iso = Iso(s, n, W / 2, top_room)
    i, j = ins, n - ins
    # 0: cleared, staked-out ground
    g = iso.top(0.05, n - 0.05, 0)
    s.lit(g, DIRT)
    for k in range(int(n * n * 10)):
        u, v = 0.2 + RNG.rand() * (n - 0.4), 0.2 + RNG.rand() * (n - 0.4)
        x, y = iso.p(u, v)
        s.put(ell(s, x, y, 1.5, 1) & g, DIRT[0] if k % 3 else DIRT[2], 0)
    s.ink(g)
    if stage == 0:
        stakes(s, iso, i, j)
        block_pile(s, *iso.p(n * 0.2, n * 0.85), F['base'], 2)
        return s
    # 1: foundation slab
    fh = 10
    base_top = iso.top(i - 0.06, j + 0.06, fh)
    bl, br = iso.face_left(i - 0.06, j + 0.06, 0, fh), iso.face_right(i - 0.06, j + 0.06, 0, fh)
    s.put(bl, F['base'][1], 4); s.put(br, F['base'][0], 4)
    s.put(base_top, F['base'][2], 4)
    # flagstones on the slab: joints along both iso axes
    au = (s.xx - iso.x0) / iso.hw
    bv = (s.yy + fh - iso.y0) / iso.hh
    uu, vv = (au + bv) / 2, (bv - au) / 2
    flag = base_top & ((np.abs(np.mod(uu * 3, 1)) < 0.04) | (np.abs(np.mod(vv * 3 + 0.5 * (np.floor(uu * 3) % 2), 1)) < 0.04))
    s.put(flag, F['base'][1], 2)
    courses(s, bl, F['base'], rows=5, step=10, slope=0.5)
    courses(s, br, F['base'], rows=5, step=10, slope=-0.5)
    s.ink(bl | br | base_top)
    if stage == 1:
        stakes(s, iso, i - 0.15, j + 0.15)
        block_pile(s, *iso.p(n * 0.15, n * 0.9), F['base'], 3)
        block_pile(s, *iso.p(n * 0.9, n * 0.12), F['base'], 2)
        return s
    # 2: walls going up (inner side of the back walls shows over the open top)
    hw = wall_h * (0.5 if stage == 2 else 1.0)
    floor = iso.top(i, j, fh)
    s.put(floor, DIRT[1] if stage == 2 else (40, 26, 18), 3)
    bl_ = iso.back_left(i, j, fh, fh + hw)
    br_ = iso.back_right(i, j, fh, fh + hw)
    if stage == 2:
        s.put(bl_, F['wall'][1], 3); s.put(br_, F['wall'][0], 3)
        courses(s, bl_, F['wall'], slope=-0.5); courses(s, br_, F['wall'], slope=0.5)
        s.ink(bl_ | br_)
    wall_faces(s, iso, i, j, fh, fh + hw, F['wall'], F['post'], shog, ragged=8 if stage == 2 else 0)
    if stage == 2:
        scaffold(s, iso, i, j, fh + hw, TIMBER)
        block_pile(s, *iso.p(n * 0.12, n * 0.92), F['wall'], 3)
        return s
    # 3: roof frame, partly tiled, scaffold still standing
    stops = ROOF[F['roof'].get(typ, F['roof_def'])]
    eave = 0.12 if typ != 'tower' else 0.08
    roof(s, iso, i - eave, j + eave, fh + hw, roof_h, stops, frac=0.5, post=F['post'])
    scaffold(s, iso, i, j, fh + hw * 0.7, TIMBER)
    return s


# ------------------------------------------------------------------ cursors
def saw(s, x0, y0, x1, y1, hw0, hw1, grip, period=4.0, depth=1.5):
    """Hand saw from the grip centre (x0, y0) to the blade tip (x1, y1): wooden grip, tapering
    steel blade (half width hw0 -> hw1) with teeth cut into its right-hand edge (seen from the grip)."""
    L = math.hypot(x1 - x0, y1 - y0)
    ux, uy = (x1 - x0) / L, (y1 - y0) / L
    u = (s.xx - x0) * ux + (s.yy - y0) * uy
    v = (s.xx - x0) * -uy + (s.yy - y0) * ux
    t = np.clip((u - grip) / max(L - grip, 1), 0, 1)
    hw = hw0 + (hw1 - hw0) * t
    # Square notches: the ink ring fills them, so the edge reads as dark teeth at pixel scale.
    teeth = np.where(((u - grip + period / 2) % period) < period / 2, depth, 0.0)
    blade = (u >= grip) & (u <= L) & (v <= hw) & (v >= -hw + teeth)
    g = ell(s, x0, y0, grip, grip)
    s.put(blade, (196, 204, 214), 0)
    s.put(blade & (v > 0.3), (132, 140, 156), 0)
    s.put(g, TIMBER[1], 0)
    s.put(g & (v < -0.5), TIMBER[2], 0)
    s.ink(blade | g)
    if grip >= 3: s.put(ell(s, x0, y0, grip * 0.36, grip * 0.36), INK, 0)


def cursor(kind):
    """32x32 command cursors (hotspot top left): axe for wood, pickaxe for gold, hammer for build,
    saw for repair."""
    s = Art(16, 16, 0, 0)
    handle = line(s, [(3, 14), (11, 4)], 2)
    s.put(handle, TIMBER[2], 0)
    s.ink(handle)
    if kind == 'axe':
        blade = poly(s, [(8, 2), (13, 1), (15, 6), (12, 8)])
        s.put(blade, IRON[2], 0); s.put(blade & (s.xx > 12), IRON[1], 0); s.ink(blade)
    elif kind == 'pick':
        head = line(s, [(5, 2), (10, 3), (14, 8)], 2)
        s.put(head, IRON[2], 0); s.ink(head)
        nug = ell(s, 12.5, 12.5, 2.2, 1.8)
        s.put(nug, GOLD[2], 0); s.ink(nug)
    elif kind == 'build':
        head = poly(s, [(5.5, 3.5), (10, 0), (15.5, 5.5), (11, 9)])
        s.put(head, IRON[1], 0)
        s.put(head & (s.xx + s.yy < 14), IRON[2], 0)
        s.ink(head)
    elif kind == 'repair':
        # hand saw (no long handle): repair, not new construction
        s.a[:] = False
        saw(s, 3.5, 12.5, 13.5, 2.5, 2.4, 1.1, 2.4, period=3.0, depth=1.6)
    return s


def sword(s, x0, y0, x1, y1):
    """Straight sword from hilt (x0, y0) to tip (x1, y1)."""
    L = math.hypot(x1 - x0, y1 - y0)
    ux, uy = (x1 - x0) / L, (y1 - y0) / L
    bx, by = x0 + ux * 5, y0 + uy * 5
    blade = line(s, [(bx, by), (x1, y1)], 3)
    grip = line(s, [(x0, y0), (bx, by)], 2)
    guard = line(s, [(bx - uy * 4, by + ux * 4), (bx + uy * 4, by - ux * 4)], 2)
    s.put(blade, IRON[2], 0)
    s.put(blade & line(s, [(bx + uy, by - ux), (x1 + uy, y1 - ux)], 1), IRON[1], 0)
    s.put(grip, TIMBER[1], 0)
    s.put(guard, GOLD[1], 0)
    pommel = ell(s, x0, y0, 1.6, 1.6)
    s.put(pommel, GOLD[2], 0)
    s.ink(blade | grip | guard | pommel)


def icon(kind):
    """24x24 command icons for the HUD card."""
    s = Art(26, 26, 13, 26)
    if kind == 'move':
        m = poly(s, [(3, 10), (13, 10), (13, 4), (23, 13), (13, 22), (13, 16), (3, 16)])
        s.put(m, (120, 214, 90), 0); s.put(m & (s.yy < 13), (170, 240, 130), 0); s.ink(m)
    elif kind == 'stop':
        r = 10
        m = poly(s, [(13 + r * math.cos(a), 13 + r * math.sin(a)) for a in [math.pi / 8 + k * math.pi / 4 for k in range(8)]])
        s.put(m, (200, 40, 30), 0); s.put(m & (s.yy < 10), (236, 84, 60), 0)
        bar = (np.abs(s.yy - 13) <= 1.5) & (np.abs(s.xx - 13) <= 6)
        s.put(bar, (255, 246, 220), 0); s.ink(m)
    elif kind == 'hold':
        shield = poly(s, [(5, 4), (21, 4), (21, 13), (13, 23), (5, 13)])
        s.put(shield, (40, 84, 196), 0); s.put(shield & (s.xx < 13), (64, 116, 230), 0)
        band = shield & (np.abs(s.yy - 10) <= 1.5)
        s.put(band, GOLD[2], 0); s.ink(shield)
        stake = line(s, [(13, 18), (13, 25)], 2); s.put(stake, TIMBER[1], 0); s.ink(stake)
    elif kind == 'attack':
        sword(s, 5, 21, 21, 5)
        sword(s, 21, 21, 5, 5)
    elif kind == 'weapons':
        sword(s, 6, 20, 21, 5)
    elif kind == 'armor':
        shield = poly(s, [(4, 4), (22, 4), (22, 13), (13, 23), (4, 13)])
        s.shade(shield, IRON, 8, 7, 18)
        boss = ell(s, 13, 11, 3, 3); s.put(boss, GOLD[1], 0); s.put(boss & (s.xx + s.yy < 23), GOLD[2], 0)
        s.ink(shield); s.ink(boss)
    elif kind == 'back':
        arc = (np.hypot(s.xx - 13, s.yy - 14) <= 8) & (np.hypot(s.xx - 13, s.yy - 14) >= 4.5) & (s.yy <= 14) | \
              ((s.xx >= 17.5) & (s.xx <= 21) & (s.yy >= 14) & (s.yy <= 21))
        head = poly(s, [(1, 14), (11, 14), (6, 21)])
        m = arc | head
        s.put(m, (255, 214, 90), 0); s.ink(m)
    elif kind == 'gather':
        # pickaxe over a gold nugget: "mine / chop" at a glance
        nug = ell(s, 9, 19, 6.5, 4.5) | ell(s, 6, 17, 3.5, 3)
        s.shade(nug, GOLD, 6, 15, 8, grain=0)
        s.put(ell(s, 7, 16, 1.2, 1) & nug, (255, 255, 236), 0)
        s.ink(nug)
        handle = line(s, [(8, 23), (20, 5)], 3)
        s.put(handle, TIMBER[1], 0); s.put(handle & line(s, [(7, 22), (19, 4)], 1), TIMBER[2], 0)
        head = line(s, [(10, 4), (16, 5), (22, 9), (25, 15)], 3)
        s.put(head, IRON[2], 0); s.put(head & (s.yy > 7), IRON[1], 0)
        s.ink(handle | head)
    elif kind == 'build':
        # hammer over a small brick wall
        wall = (s.xx >= 2) & (s.xx <= 17) & (s.yy >= 13) & (s.yy <= 23)
        s.put(wall, (176, 84, 52), 0)
        mortar = wall & (((s.yy - 13) % 4 == 0) | ((((s.yy - 13) // 4) % 2 == 0) & ((s.xx - 2) % 6 == 0)) | ((((s.yy - 13) // 4) % 2 == 1) & ((s.xx + 1) % 6 == 0)))
        s.put(mortar, (230, 206, 160), 0)
        s.put(wall & (s.yy == 14) & ~mortar, (214, 116, 78), 0)
        s.ink(wall)
        handle = line(s, [(10, 21), (21, 7)], 3)
        s.put(handle, TIMBER[1], 0); s.put(handle & line(s, [(9, 20), (20, 6)], 1), TIMBER[2], 0)
        head = poly(s, [(15, 4), (20, 0.5), (25.5, 7), (20.5, 10.5)])
        s.put(head, IRON[2], 0); s.put(head & (s.xx + s.yy > 27), IRON[1], 0)
        s.ink(handle | head)
    elif kind == 'repair':
        # crossed hammer and hand saw; also the badge over repairing workers
        handle = line(s, [(4, 23), (17, 8)], 3)
        s.put(handle, TIMBER[1], 0); s.put(handle & line(s, [(3, 22), (16, 7)], 1), TIMBER[2], 0)
        head = poly(s, [(12, 6), (17, 1.5), (24, 8.5), (19, 12)])
        s.put(head, IRON[2], 0); s.put(head & (s.xx + s.yy > 25), IRON[1], 0)
        s.ink(handle | head)
        saw(s, 5.5, 5.5, 22.5, 22.5, 3.6, 1.6, 3.6, period=4.0, depth=2.2)
    elif kind == 'cancel':
        m = line(s, [(5, 5), (21, 21)], 4) | line(s, [(21, 5), (5, 21)], 4)
        s.put(m, (220, 50, 36), 0); s.ink(m)
    return s


PARCH = (255, 240, 200)


def tb_icon(kind):
    """18x18 top bar icons (music, sound, mouse lock, help, menu, quest), light parchment fill on ink so
    they read on the orange round buttons of every game."""
    s = Art(18, 18, 9, 18)
    if kind == 'music':
        heads = ell(s, 5, 14, 2.6, 2) | ell(s, 13, 12, 2.6, 2)
        stems = line(s, [(7, 14), (7, 3)], 2) | line(s, [(15, 12), (15, 1.5)], 2)
        beam = poly(s, [(6, 2.5), (16, 0.5), (16, 3.5), (6, 5.5)])
        m = heads | stems | beam
        s.put(m, PARCH, 0); s.ink(m)
    elif kind == 'sound':
        # a bell with its clapper: the game's sound effects
        bell = poly(s, [(5, 12), (5.5, 6), (7, 3), (9, 2), (11, 3), (12.5, 6), (13, 12), (15, 14), (3, 14)])
        clap = ell(s, 9, 15.5, 1.8, 1.6)
        s.put(bell, PARCH, 0); s.put(bell & (s.xx < 8) & (s.yy < 12), (255, 255, 236), 0)
        s.put(clap, GOLD[1], 0); s.ink(bell); s.ink(clap)
    elif kind == 'lock':
        # crosshair: keep the mouse inside the window
        r = np.hypot(s.xx - 9, s.yy - 9)
        ring = (r <= 6.6) & (r >= 4.4)
        ticks = line(s, [(9, 0.5), (9, 4)], 2) | line(s, [(9, 14), (9, 17.5)], 2) | line(s, [(0.5, 9), (4, 9)], 2) | line(s, [(14, 9), (17.5, 9)], 2)
        dot = ell(s, 9, 9, 1.4, 1.4)
        m = ring | ticks | dot
        s.put(m, PARCH, 0); s.ink(m)
    elif kind == 'help':
        r = np.hypot(s.xx - 9, s.yy - 6.5)
        hook = (r <= 5.2) & (r >= 2.6) & ~((s.xx < 9) & (s.yy > 6.5))
        stem = line(s, [(10, 11), (9, 12.5)], 3) | line(s, [(12.5, 9), (10, 11)], 3)
        dot = ell(s, 9, 16, 1.6, 1.5)
        m = hook | stem | dot
        s.put(m, PARCH, 0); s.ink(m)
    elif kind == 'menu':
        # three planks
        m = np.zeros_like(s.a)
        for y in (3, 9, 15):
            m |= (np.abs(s.yy - y) <= 1.6) & (s.xx >= 2) & (s.xx <= 16)
        s.put(m, PARCH, 0)
        s.put(m & ((s.xx.astype(int) % 5) == 0), (226, 200, 150), 0)
        s.ink(m)
    elif kind == 'quest':
        # rolled parchment scroll: quest log (Siege)
        sheet = (s.xx >= 4) & (s.xx <= 14) & (s.yy >= 3) & (s.yy <= 15)
        rolls = ell(s, 9, 3, 6.5, 2) | ell(s, 9, 15, 6.5, 2)
        lines = sheet & ((s.yy.astype(int) % 3) == 0) & (s.xx >= 6) & (s.xx <= 12) & (s.yy > 5) & (s.yy < 13)
        m = sheet | rolls
        s.put(m, PARCH, 0); s.put(rolls, (226, 200, 150), 0)
        s.put(lines, (150, 110, 70), 0); s.ink(m)
    return s


TB_ICONS = ('music', 'sound', 'lock', 'help', 'menu', 'quest')


def tb_icons():
    for k in TB_ICONS:
        to_image(tb_icon(k)).save(os.path.join(UI, 'tb_%s.png' % k), optimize=True)


# ------------------------------------------------------------------ Latin cross on Kingdom banners
def latin_cross_banners():
    """The Kingdom banners carry a gold Greek cross; repaint it as a Latin cross (long foot,
    crossbar high up). Works on the 2x sheets in place and is idempotent."""
    for key in ('keep', 'barracks'):
        path = os.path.join(HD, key + '.png')
        im = np.array(Image.open(path).convert('RGBA'))
        rgb = im[..., :3].astype(int)
        r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
        gold = (r > 200) & (g > 170) & (b < 120) & (im[..., 3] > 0)
        banner = ((b > 150) & (r < 120)) | ((r > 170) & (g < 90) & (b < 80))
        near = dilate(banner, 6)
        cand = gold & near
        lab = label(cand)
        for k in range(1, lab.max() + 1):
            m = lab == k
            ys, xs = np.nonzero(m)
            if len(ys) < 20 or len(ys) > 2000: continue
            x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
            if (y1 - y0 + 1) > 1.6 * (x1 - x0 + 1): continue      # already a Latin cross
            # banner colour under the cross: most common banner pixel around it
            ring = dilate(m, 2) & ~m & banner
            if not ring.any(): continue
            col = np.median(rgb[ring], axis=0).astype(np.uint8)
            dark = (col * 0.75).astype(np.uint8)
            light = np.array(GOLD[2], np.uint8)
            shade = np.array(GOLD[1], np.uint8)
            im[m, :3] = col
            cx = (x0 + x1) / 2
            w = x1 - x0 + 1
            bw = max(4, int(round(w * 0.26)))          # bar thickness (sheet pixels, even)
            bw += bw % 2
            top, foot = y0 - 2, y1 + int(round((y1 - y0) * 0.55))
            arm_y = top + int(round((foot - top) * 0.3))
            arm = int(round(w * 0.42))
            yy, xx = np.mgrid[:im.shape[0], :im.shape[1]]
            vert = (np.abs(xx - cx) <= bw / 2) & (yy >= top) & (yy <= foot)
            hor = (np.abs(yy - arm_y) <= bw / 2) & (np.abs(xx - cx) <= arm)
            cross = (vert | hor) & dilate(banner | m, 1)
            im[cross, :3] = light
            im[cross & ((xx > cx + bw / 2 - 2) | (yy > arm_y + bw / 2 - 2) & ~vert), :3] = shade
            im[cross & (xx > cx) & vert & (yy > arm_y + bw / 2), :3] = shade
            ring = dilate(cross, 1) & ~cross & (banner | m)
            im[ring, :3] = dark
        Image.fromarray(im).save(path, optimize=True)
        print('crossed', key)


def label(m):
    from collections import deque
    lab = np.zeros(m.shape, np.int32)
    n = 0
    H, W = m.shape
    for y, x in zip(*np.nonzero(m)):
        if lab[y, x]: continue
        n += 1
        lab[y, x] = n
        q = deque([(y, x)])
        while q:
            cy, cx = q.popleft()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < H and 0 <= nx < W and m[ny, nx] and not lab[ny, nx]:
                        lab[ny, nx] = n
                        q.append((ny, nx))
    return lab


# ------------------------------------------------------------------ cannon shot
def cannonball(k):
    """Iron ball with a spinning highlight (4 frames)."""
    s = Art(14, 14, 7, 7)
    m = ell(s, 6.5, 6.5, 4.6, 4.6)
    a = k * math.pi / 2
    s.shade(m, IRON, 6.5 - 2.2 * math.cos(a + 2.4), 6.5 - 2.2 * math.sin(a + 2.4), 6, grain=0)
    s.ink(m)
    return s


def smoke(k):
    """Muzzle smoke puff, 4 frames growing and thinning."""
    s = Art(40, 30, 20, 26)
    grey = ramp(['#6c6a66', '#a8a49c', '#e6e2d8'])
    for i, (dx, dy, r) in enumerate(((0, 0, 6), (-7, 3, 5), (7, 2, 5), (-2, -6, 5), (5, -5, 4))):
        rr = r * (0.7 + 0.25 * k)
        c = ell(s, 20 + dx * (1 + 0.25 * k), 18 + dy * (1 + 0.2 * k) - 2 * k, rr, rr * 0.85)
        if k == 3 and i % 2: continue
        s.shade(c, grey, 20 + dx - rr * 0.5, 18 + dy - rr * 0.6, rr * 1.4, grain=2)
        s.ink(c)
    return s


# ------------------------------------------------------------------ output
def to_image(s, scale=2):
    x = np.zeros((s.h, s.w, 4), np.uint8)
    x[..., :3] = s.rgb
    x[..., 3] = np.where(s.a, 255, 0)
    x[~s.a, :3] = 0
    im = Image.fromarray(x, 'RGBA')
    return im.resize((s.w * scale, s.h * scale), Image.NEAREST)


def save(s, key, man, crop=True):
    if crop:
        ys, xs = np.nonzero(s.a)
        x0, y0, x1, y1 = max(xs.min() - 1, 0), max(ys.min() - 1, 0), min(xs.max() + 1, s.w - 1), min(ys.max() + 1, s.h - 1)
    else:
        x0, y0, x1, y1 = 0, 0, s.w - 1, s.h - 1
    c = Art(x1 - x0 + 1, y1 - y0 + 1, s.ax - x0, s.ay - y0)
    c.rgb, c.a = s.rgb[y0:y1 + 1, x0:x1 + 1].copy(), s.a[y0:y1 + 1, x0:x1 + 1].copy()
    im = to_image(c)
    path = os.path.join(OUT, key + '.png')
    px = np.array(im).reshape(-1, 4)
    if len(np.unique(px[px[:, 3] > 0], axis=0)) < 255:
        # Few colours (unit frames): exact palette, no colour drift against the source frames.
        im.save(path, optimize=True)
    else:
        # Indexed PNG (the grain is subtle enough for 255 colours): about half the bytes.
        im.quantize(255, method=Image.Quantize.FASTOCTREE).save(path, optimize=True)
    man[key] = {'w': im.width, 'h': im.height, 'ax': int(c.ax * 2), 'ay': int(c.ay * 2), 'left': False, 'ss': 2.0, 'ss0': 2}


def extras(man):
    for k in range(4):
        save(cannonball(k), 'proj_cannonball_%d' % k, man)
        save(smoke(k), 'fx_smoke_%d' % k, man)


def build():
    os.makedirs(OUT, exist_ok=True)
    mp = os.path.join(OUT, 'manifest.json')
    old = json.load(open(mp)) if os.path.exists(mp) else {}
    # sprites written by scripts/pixel-sprites.py stay (emblems, camp banners)
    man = {k: v for k, v in old.items() if v.get('own') == 'pixel'}
    for f in os.listdir(OUT):
        if f.endswith('.png') and f[:-4] not in man: os.remove(os.path.join(OUT, f))
    # The shipped gold mine comes from the ChatGPT sheet (scripts/sheet-import.py --all); the painted
    # one below is still available with --mine.
    save(stump(), 'stump', man)
    # Construction stages and ruins come from scripts/site-stages.py (derived from the faction
    # sprites); the procedural ones are still available with --site.
    for kind in ('move', 'stop', 'hold', 'attack', 'weapons', 'armor', 'back', 'cancel', 'gather', 'build', 'repair'):
        save(icon(kind), 'icon_%s' % kind, man)
    extras(man)
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
        json.dump(man, f, indent=1)
    for kind in ('axe', 'pick', 'build', 'repair'):
        to_image(cursor(kind)).save(os.path.join(UI, 'cursor_%s.png' % kind), optimize=True)
    tb_icons()
    print('wrote', len(man), 'sprites to', OUT)


if __name__ == '__main__':
    import sys
    if '--crosses' in sys.argv: latin_cross_banners()
    elif '--mine' in sys.argv:
        os.makedirs(OUT, exist_ok=True); m = {}
        save(goldmine(), 'goldmine', m); save(goldmine(True), 'goldmine_empty', m); save(stump(), 'stump', m)
    elif '--tb' in sys.argv: tb_icons()
    elif '--cursors' in sys.argv:
        for k in ('axe', 'pick', 'build', 'repair'): to_image(cursor(k)).save(os.path.join(UI, 'cursor_%s.png' % k), optimize=True)
    elif '--icons' in sys.argv:
        m = {}
        for k in ('move', 'stop', 'hold', 'attack', 'weapons', 'armor', 'back', 'cancel', 'gather', 'build', 'repair'): save(icon(k), 'icon_' + k, m)
        mp = os.path.join(OUT, 'manifest.json')
        full = json.load(open(mp)); full.update(m)
        with open(mp, 'w') as f: json.dump(full, f, indent=1)
    elif '--site' in sys.argv:
        m = {}
        for f in FAC:
            for t in SIZE:
                for k in range(4): save(site(f, t, k), 'site_%s_%s_%d' % (f, t, k), m)
    elif '--extras' in sys.argv:
        p = os.path.join(OUT, 'manifest.json'); m = json.load(open(p)); extras(m); json.dump(m, open(p, 'w'), indent=1)
    else: build()
