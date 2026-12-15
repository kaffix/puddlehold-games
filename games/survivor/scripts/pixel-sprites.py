"""Small HerpDerp-style sprites drawn on a 1x art grid: ink outline, light from the top left,
doubled with nearest neighbour (SS = 2 like every HerpDerp sprite).

They replace graphics the games used to draw with canvas paths (06.11.2026: "alles was
gezeichnet ist muss ersetzt werden"). The same file lives in every Puddlehold game repo; keep the
copies identical so a sprite looks the same everywhere.

Usage: python3 scripts/pixel-sprites.py <assets dir> [group ...]
Writes <key>.png and manifest entries marked "own": "pixel" (scripts that rebuild the manifest
keep them). Without groups every group is written.
"""
import json
import math
import os
import random
import sys

from PIL import Image

SS = 2
INK = (43, 26, 14, 255)
T = (0, 0, 0, 0)


def rgba(c, a=255):
    return c if len(c) == 4 else (*c, a)


def mix(a, b, k):
    return tuple(round(a[i] + (b[i] - a[i]) * k) for i in range(3))


def ramp(base):
    """shadow, dark, mid, light, highlight from one mid colour."""
    return dict(sh=mix(base, (20, 12, 30), 0.55), dk=mix(base, (20, 12, 30), 0.3), md=base,
                lt=mix(base, (255, 250, 230), 0.3), hi=mix(base, (255, 255, 240), 0.62))


class Art:
    def __init__(self, w, h):
        self.im = Image.new('RGBA', (w, h), T)
        self.px = self.im.load()
        self.w, self.h = w, h

    def set(self, x, y, col):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[x, y] = rgba(col)

    def get(self, x, y):
        return self.px[x, y] if 0 <= x < self.w and 0 <= y < self.h else T

    def opaque(self, x, y):
        return self.get(x, y)[3] > 0

    def rect(self, x0, y0, x1, y1, col):  # inclusive
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.set(x, y, col)

    def ellipse(self, cx, cy, rx, ry, col, shade=None):
        """Filled ellipse; with shade (a ramp) lit from the top left."""
        for y in range(int(cy - ry) - 1, int(cy + ry) + 2):
            for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
                dx, dy = (x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry
                d = dx * dx + dy * dy
                if d > 1:
                    continue
                if shade:
                    lit = -dx * 0.6 - dy * 0.8
                    c = shade['hi'] if lit > 0.75 and d < 0.5 else shade['lt'] if lit > 0.25 else shade['md'] if lit > -0.35 else shade['dk']
                    if d > 0.8 and lit < -0.2:
                        c = shade['sh']
                    self.set(x, y, c)
                else:
                    self.set(x, y, col)

    def poly(self, pts, col):
        ys = [p[1] for p in pts]
        for y in range(int(min(ys)), int(math.ceil(max(ys))) + 1):
            yc = y + 0.5
            xs = []
            for i in range(len(pts)):
                (x0, y0), (x1, y1) = pts[i], pts[(i + 1) % len(pts)]
                if (y0 <= yc < y1) or (y1 <= yc < y0):
                    xs.append(x0 + (yc - y0) * (x1 - x0) / (y1 - y0))
            xs.sort()
            for a, b in zip(xs[::2], xs[1::2]):
                for x in range(int(math.floor(a + 0.5)), int(math.floor(b + 0.5))):
                    self.set(x, y, col)

    def line(self, x0, y0, x1, y1, col):
        n = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
        for i in range(n + 1):
            k = i / n
            self.set(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, col)

    def outline(self, col=INK, diag=False):
        """1 px ink around every opaque pixel, outside the shape."""
        src = [[self.px[x, y][3] > 0 for x in range(self.w)] for y in range(self.h)]
        nb = ((1, 0), (-1, 0), (0, 1), (0, -1)) + (((1, 1), (-1, -1), (1, -1), (-1, 1)) if diag else ())
        for y in range(self.h):
            for x in range(self.w):
                if not src[y][x] and any(0 <= x + dx < self.w and 0 <= y + dy < self.h and src[y + dy][x + dx] for dx, dy in nb):
                    self.px[x, y] = rgba(col)
        return self

    def fade(self, a):
        for y in range(self.h):
            for x in range(self.w):
                p = self.px[x, y]
                if p[3]:
                    self.px[x, y] = (*p[:3], round(p[3] * a))
        return self


# ---------------------------------------------------------------- output

OUT = []  # (key, Art, ax, ay) in art pixels


def emit(key, art, ax=None, ay=None):
    OUT.append((key, art, art.w / 2 if ax is None else ax, art.h / 2 if ay is None else ay))


GROUPS = {}


def group(name):
    def deco(fn):
        GROUPS[name] = fn
        return fn
    return deco


# ---------------------------------------------------------------- pickups and marks (Survivor)

GEMS = {1: (70, 170, 240), 2: (96, 200, 70), 3: (230, 80, 64), 4: (255, 196, 40)}


@group('gems')
def gems():
    """XP gems, one per value tier: a cut crystal with a facet highlight."""
    for tier, base in GEMS.items():
        p = ramp(base)
        h = 11 + tier  # bigger tiers are taller
        w = 7 + (tier >= 3) * 2
        a = Art(w + 2, h + 2)
        cx, top, mid, bot = (w + 2) / 2, 1, 1 + h * 0.42, h
        a.poly([(cx, top), (w + 1, mid), (cx, bot + 1), (1, mid)], p['md'])
        a.poly([(cx, top), (cx, bot + 1), (1, mid)], p['lt'])           # left face lit
        a.poly([(cx, mid), (w + 1, mid), (cx, bot + 1)], p['dk'])        # lower right in shade
        a.line(cx - 1, top + 2, 2.5, mid - 0.5, p['hi'])                 # edge glint
        a.set(cx - 1, top + 2, (255, 255, 255))
        a.outline()
        emit(f'gem_{tier}', a)


@group('grave')
def grave():
    """Tombstone of a fallen hero: rounded stone with a carved cross and a grass tuft."""
    st = ramp((150, 146, 134))
    a = Art(18, 20)
    a.rect(3, 6, 14, 17, st['md'])
    a.ellipse(9, 6.5, 6, 5, None, st)
    a.rect(3, 6, 4, 17, st['lt'])
    a.rect(13, 7, 14, 17, st['dk'])
    a.rect(5, 17, 12, 17, st['dk'])
    a.rect(8, 5, 9, 13, st['sh'])        # cross
    a.rect(6, 7, 11, 8, st['sh'])
    a.set(8, 5, st['dk'])
    g = ramp((96, 160, 60))
    for x, hgt in ((2, 2), (3, 3), (4, 1), (13, 2), (14, 3), (15, 1)):
        for y in range(18 - hgt, 18):
            a.set(x, y, g['md'] if y > 18 - hgt else g['lt'])
    a.rect(1, 18, 16, 18, g['dk'])
    a.outline()
    emit('grave', a, 9, 18.5)


@group('pool')
def pool():
    """Poison puddle, flat on the ground (iso 2:1), drawn larger than the zone and scaled down."""
    p = ramp((120, 190, 50))
    a = Art(48, 24)
    rng = random.Random(7)
    a.ellipse(24, 12, 22, 10.5, p['dk'])
    a.ellipse(23, 11.5, 19, 8.5, p['md'])
    a.ellipse(20, 10, 12, 5, p['lt'])
    for _ in range(9):  # bubbles
        x, y = rng.uniform(10, 38), rng.uniform(7, 16)
        a.set(x, y, p['hi'])
        a.set(x + 1, y, p['hi'])
        a.set(x, y + 1, p['dk'])
    for x in range(8, 40, 6):  # rim highlights
        a.set(x, 2 + abs(24 - x) * 0.18, p['hi'])
    a.outline(rgba(mix((120, 190, 50), (20, 30, 10), 0.7)))
    emit('pool_poison', a)


@group('hostile')
def hostile():
    """Enemy shot glow: a pulsing red halo with an ink rim, and the streak behind the shot."""
    r = ramp((235, 60, 40))
    for f in range(4):
        rad = 8 + (1 if f in (1, 2) else 0) + (f == 2)
        n = rad * 2 + 3
        a = Art(n, n)
        c = n / 2
        a.ellipse(c, c, rad, rad, rgba((255, 70, 40), 235))
        a.ellipse(c, c, rad - 1, rad - 1, rgba((255, 110, 60), 235))
        a.ellipse(c, c, rad - 2.4, rad - 2.4, rgba((255, 150, 70), 110))
        a.ellipse(c, c, rad - 3.5, rad - 3.5, rgba((255, 200, 120), 60))
        for i in range(8):  # sparks on the rim
            ang = i * math.pi / 4 + f * 0.4
            a.set(c + math.cos(ang) * (rad - 0.5), c + math.sin(ang) * (rad - 0.5), r['hi'])
        a.outline(rgba((110, 0, 0), 230))
        emit(f'fx_hostile_{f}', a)
    # streak, pointing right (the shot is at the right end)
    a = Art(30, 9)
    for x in range(30):
        k = x / 29
        half = 0.5 + k * 3
        for y in range(9):
            d = abs(y + 0.5 - 4.5)
            if d <= half:
                col = r['hi'] if d < half * 0.35 and k > 0.5 else r['lt'] if d < half * 0.7 else r['md']
                a.set(x, y, rgba(col, int(60 + 180 * k)))
    emit('fx_hostileTrail', a, 29, 4.5)


@group('marks')
def marks():
    """Small marks for names and slots: star (evolved weapon), crown (host), lock (closed room), cross (fallen)."""
    gold = ramp((250, 196, 50))
    a = Art(13, 13)
    pts = []
    for i in range(10):
        ang = -math.pi / 2 + i * math.pi / 5
        rr = 6 if i % 2 == 0 else 2.6
        pts.append((6.5 + math.cos(ang) * rr, 6.8 + math.sin(ang) * rr))
    a.poly(pts, gold['md'])
    a.poly([pts[9], pts[0], pts[1], (6.5, 6.8)], gold['hi'])
    a.poly([(6.5, 6.8), pts[3], pts[4], pts[5]], gold['dk'])
    a.outline()
    emit('mark_star', a)

    a = Art(15, 11)
    a.poly([(1, 3), (4, 6), (7.5, 1), (11, 6), (14, 3), (13, 9), (2, 9)], gold['md'])
    a.rect(2, 8, 12, 9, gold['dk'])
    a.rect(2, 5, 3, 7, gold['lt'])
    for x, y, c in ((1, 2, (230, 60, 50)), (7, 0, (80, 150, 240)), (13, 2, (230, 60, 50))):
        a.rect(x, y, x + 1, y + 1, c)
    a.set(7, 7, (80, 150, 240))
    a.outline()
    emit('mark_crown', a)

    iron = ramp((150, 150, 160))
    a = Art(11, 14)
    for y in range(1, 7):
        for x in range(2, 9):
            d = math.hypot(x + 0.5 - 5.5, y + 0.5 - 6)
            if 3 <= d <= 4.6 and y < 7:
                a.set(x, y, iron['lt'] if x < 5 else iron['md'])
    a.rect(1, 6, 9, 12, gold['md'])
    a.rect(1, 6, 2, 12, gold['lt'])
    a.rect(8, 7, 9, 12, gold['dk'])
    a.rect(5, 8, 5, 10, INK)
    a.outline()
    emit('mark_lock', a)

    st = ramp((150, 146, 134))
    a = Art(9, 12)
    a.rect(3, 0, 5, 11, st['md'])
    a.rect(0, 3, 8, 5, st['md'])
    a.rect(3, 0, 3, 11, st['lt'])
    a.rect(0, 3, 8, 3, st['lt'])
    a.outline()
    emit('mark_cross', a)


PLAYER_COLORS = ['#ffd43a', '#4fc3f7', '#ef5350', '#9ccc65', '#ba68c8', '#ffa726', '#f06292', '#e0e0e0']


@group('pointers')
def pointers():
    """Edge-of-screen pointers pointing right (the game rotates them): one per player colour
    (same order as PLAYER_COLORS in shared/data.js) and a red one for off-screen bosses."""
    cols = [tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) for c in PLAYER_COLORS]
    for key, base in [(f'pointer_{i}', c) for i, c in enumerate(cols)] + [('pointer_boss', (226, 69, 47))]:
        p = ramp(base)
        a = Art(16, 15)
        pts = [(14.5, 7.5), (1.5, 1.5), (5.5, 7.5), (1.5, 13.5)]
        a.poly(pts, p['md'])
        a.poly([(14.5, 7.5), (1.5, 1.5), (5.5, 7.5)], p['lt'])   # upper half lit
        a.poly([(14.5, 7.5), (5.5, 7.5), (1.5, 13.5)], p['dk'])   # lower half in shade
        a.line(3, 3, 11, 6.5, p['hi'])
        a.outline()
        emit(key, a)


# ---------------------------------------------------------------- flags, signs, glints (Lords, Siege)

GREY = dict(sh=(120, 116, 122), dk=(160, 156, 160), md=(208, 204, 202), lt=(234, 232, 228), hi=(255, 255, 255))
WOOD = ramp((140, 90, 46))


def cloth_wave(f, x, length):
    """Vertical offset of a streaming cloth at x (0 at the pole), frame f of 3."""
    return round(math.sin(x / length * math.pi * 1.4 - f * 2.1) * (x / length) * 1.6)


@group('pennant')
def pennant():
    """Owner pennant: pole (`pennant_<f>`) and a white cloth tinted by the game (`pennantCloth_<f>`),
    same frame and anchor (pole foot). The cloth streams right; mirror for the left."""
    W, H, L, CH = 22, 30, 17, 10
    for f in range(3):
        pole, cloth = Art(W, H), Art(W, H)
        pole.rect(2, 2, 3, H - 2, WOOD['md'])
        pole.rect(2, 2, 2, H - 2, WOOD['lt'])
        pole.rect(1, 1, 4, 2, (232, 190, 70))  # gilt knob
        for x in range(L):
            top = 3 + x * (CH / 2) / L + cloth_wave(f, x, L)
            bot = 3 + CH - x * (CH / 2) / L + cloth_wave(f, x, L)
            for y in range(int(top), int(round(bot))):
                shade = 'lt' if y < (top + bot) / 2 - 1 else 'md' if y < bot - 2 else 'dk'
                if x < 2:
                    shade = 'dk'
                cloth.set(4 + x, y, GREY[shade])
        cloth.outline()
        pole.outline()
        emit(f'pennant_{f}', pole, 2.5, H - 1.5)
        emit(f'pennantCloth_{f}', cloth, 2.5, H - 1.5)


# Faction arms (Lords): lion, palm and wave instead of cross, crescent and sun disc, so no faction
# carries a religious sign (11.11.2026, E-06). One drawing per size: pennant sign, camp
# banner, emblem.
LION = ('....mmmm.......', '..mmmmmmmm.....', '.mm##mmmmmm....', '.#o###mmmmm....', '##.###mmmmm....',
        '.####mmmmm.....', '..##.######...#', '##.########..##', '.#..########.#.', '##...#######.#.',
        '......#######..', '......#######..', '.....###..###..', '....###...###..', '...###.....##..',
        '..###.....###..', '..##......##...')
LION_S = ('..mmmm...', '.m##mmm..', '#o##mmm..', '.##mmm..#', '#.######.', '...######', '....####.',
          '...##.##.', '..##..##.', '..#...##.', '.##..##..')
LION_T = ('.##....', '####...', '.###..#', '..####.', '..####.', '.##.##.', '.#..#..', '##.##..')
PALM = ('...###....###...', '.#####.##.#####.', '##...######...##', '#...###..###...#', '...##..##..##...',
        '..##...oo...##..', '..#....##....#..', '.......##.......', '......##........', '......##........',
        '......##........', '.......##.......', '.......##.......', '.......##.......', '....########....')
PALM_S = ('.##...##.', '#..#.#..#', '...###...', '..#.#.#..', '.#..#..#.', '....#....', '...#.....',
          '...#.....', '...##....', '.#####...')
PALM_T = ('##...##', '..#.#..', '.#####.', '#..#..#', '...#...', '..#....', '..#....', '.###...')
WAVE_T = ('.##..##.', '#..##..#', '........', '.##..##.', '#..##..#')
ARMS = {'kingdom': (ramp((47, 98, 208)), ramp((234, 176, 36))),
        'sultanate': (ramp((30, 132, 76)), ramp((234, 176, 36))),
        'shogunate': (ramp((246, 240, 226)), ramp((214, 40, 32)))}
MANE = ramp((196, 124, 24))


def waves(w, bands, gap, amp, per, th=2):
    """Rows of a bitmap with `bands` parallel sine waves."""
    rows = [['.'] * w for _ in range((bands - 1) * gap + th + 2 * math.ceil(amp) + 1)]
    for b in range(bands):
        for x in range(w):
            y = math.ceil(amp) + b * gap + round(amp * math.sin(x * 2 * math.pi / per))
            for t in range(th):
                rows[y + t][x] = '#'
    return tuple(''.join(r) for r in rows)


WAVE = waves(14, 3, 5, 1.4, 8)
WAVE_S = waves(9, 2, 5, 1.0, 6)


def bitmap(a, rows, x0, y0, ramps, edge=None):
    """ASCII drawing: '#' and other letters pick a ramp, 'o' is a dark detail, '.' stays empty.
    Lit from the top left; edge draws a 1 px rim around the shape (a darker field colour)."""
    def on(x, y):
        return 0 <= y < len(rows) and 0 <= x < len(rows[y]) and rows[y][x] != '.'
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch == '.':
                continue
            if ch == 'o':
                a.set(x0 + x, y0 + y, ramps['#']['sh'])
                continue
            rp = ramps[ch]
            c = rp['md']
            if not on(x, y - 1) or not on(x - 1, y):
                c = rp['lt']
            if not on(x, y + 1) or not on(x + 1, y):
                c = rp['dk']
            a.set(x0 + x, y0 + y, c)
    if edge:
        for y in range(-1, len(rows) + 1):
            for x in range(-1, max(map(len, rows)) + 1):
                if not on(x, y) and any(on(x + dx, y + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                    a.set(x0 + x, y0 + y, edge)


def charge(a, fac, size, x0, y0, field):
    """The faction's charge in `size` 'l' (emblem) or 's' (banner) on a field ramp."""
    metal = ARMS[fac][1]
    if fac == 'kingdom':
        bitmap(a, LION if size == 'l' else LION_S, x0, y0, {'#': metal, 'm': MANE}, field['sh'])
    elif fac == 'sultanate':
        bitmap(a, PALM if size == 'l' else PALM_S, x0, y0, {'#': metal}, field['sh'])
    else:
        bitmap(a, WAVE if size == 'l' else WAVE_S, x0, y0, {'#': metal})


@group('signs')
def signs():
    """Tiny faction signs for pennants: lion (Kingdom), palm (Sultanate), wave (Shogunate)."""
    cream = (255, 246, 220)
    for fac, rows in (('kingdom', LION_T), ('sultanate', PALM_T), ('shogunate', WAVE_T)):
        a = Art(max(map(len, rows)), len(rows))
        for y, row in enumerate(rows):
            for x, ch in enumerate(row):
                if ch != '.':
                    a.set(x, y, cream)
        emit(f'sign_{fac}', a)


@group('emblems')
def emblems():
    """Faction emblems for menu, lobby and score lists: blue shield with a gold lion, green disc
    with a gold palm, white square with red waves. Anchor: bottom centre."""
    for fac, (field, _) in ARMS.items():
        a = Art(24, 24)
        if fac == 'kingdom':
            a.poly([(2, 2), (22, 2), (22, 13.5), (12, 23), (2, 13.5)], field['md'])
            a.rect(2, 2, 21, 2, field['lt'])
            a.rect(2, 2, 2, 13, field['lt'])
            charge(a, fac, 'l', 4, 3, field)
        elif fac == 'sultanate':
            a.ellipse(12, 12, 10.5, 10.5, None, field)
            charge(a, fac, 'l', 4, 5, field)
        else:
            a.rect(2, 2, 21, 21, field['md'])
            a.rect(2, 2, 21, 2, field['hi'])
            a.rect(2, 2, 2, 21, field['hi'])
            a.rect(3, 21, 21, 21, field['dk'])
            a.rect(21, 3, 21, 21, field['dk'])
            charge(a, fac, 'l', 5, 5, field)
        a.outline()
        emit(f'emblem_{fac}', a, 12, 24)


@group('campbanners')
def campbanners():
    """Banner at a captured camp: timber pole, faction cloth with its charge, swallowtail hem.
    Anchor: pole foot (the game hangs a player pennant 4 art px below the sprite top)."""
    W, H = 18, 34
    x0, x1, y0, y1 = 5, 16, 5, 22
    for fac, (field, _) in ARMS.items():
        a = Art(W, H)
        a.rect(2, 3, 3, H - 2, WOOD['md'])
        a.rect(2, 3, 2, H - 2, WOOD['lt'])
        a.rect(3, y0 - 1, x1 + 1, y0 - 1, WOOD['dk'])
        a.ellipse(2.5, 2.5, 1.8, 1.8, None, ramp((240, 194, 74)))
        a.poly([(x0, y0), (x1 + 1, y0), (x1 + 1, y1 + 1), ((x0 + x1 + 1) / 2, y1 - 3), (x0, y1 + 1)], field['md'])
        for y in range(y0, y1 + 1):
            if a.opaque(x1, y):
                a.set(x1, y, field['dk'])
        charge(a, fac, 's', 6, 7 if fac != 'shogunate' else 9, field)
        a.outline()
        emit(f'banner_{fac}', a, 3, H - 1.5)


@group('glint')
def glint():
    """Sparkle that blinks on loot: a four-point star growing and shrinking."""
    gold = ramp((255, 226, 120))
    for f, r in enumerate((2, 4, 5, 3)):
        a = Art(13, 13)
        c = 6
        for i in range(-r, r + 1):
            col = gold['hi'] if abs(i) <= 1 else gold['lt']
            a.set(c + i, c, col)
            a.set(c, c + i, col)
        a.rect(c - 1, c - 1, c + 1, c + 1, gold['hi'])
        a.set(c, c, (255, 255, 255))
        if r >= 4:
            for d in (-2, 2):
                a.set(c + d, c + d, gold['md'])
                a.set(c + d, c - d, gold['md'])
        a.outline(rgba((150, 96, 20), 200))
        emit(f'fx_glint_{f}', a)


@group('food')
def food():
    """Food resource icon: a bread loaf in front of a wheat sheaf."""
    a = Art(20, 18)
    wheat = ramp((232, 186, 70))
    for i, dx in enumerate((-6, -3, 0, 3, 6)):
        x0 = 10 + dx * 0.25
        a.line(x0, 14, 10 + dx, 2, wheat['dk'])
        for y in range(1, 6):  # ear: grains left and right of the stalk
            xs = 10 + dx + (y - 1) * (x0 - 10 - dx) / 12
            a.set(xs - 1, y + (y % 2), wheat['lt'])
            a.set(xs + 1, y + 1 - (y % 2), wheat['md'])
            a.set(xs, y, wheat['hi'] if y < 3 else wheat['md'])
    bread = ramp((200, 128, 56))
    a.ellipse(10, 12.5, 8.5, 4.2, None, bread)
    for x in (6, 10, 14):
        a.line(x - 1, 11, x + 1, 9.5, bread['sh'])
    a.outline()
    emit('ico_food', a, 10, 17)


# ---------------------------------------------------------------- effects (Siege, Schlammschlacht)

@group('banner')
def banner():
    """Jeanne's raised banner: blue swallowtail with gold trim on a pole, waving (4 frames).
    Anchor: pole foot."""
    blue, gold = ramp((48, 96, 216)), ramp((240, 194, 74))
    W, H, L, CH = 30, 44, 20, 16
    for f in range(4):
        a = Art(W, H)
        a.rect(2, 4, 3, H - 2, WOOD['md'])
        a.rect(2, 4, 2, H - 2, WOOD['lt'])
        a.ellipse(2.5, 3, 2.2, 2.2, None, gold)
        for x in range(L):
            wv = round(math.sin(x / L * math.pi * 1.5 - f * math.pi / 2) * (x / L) * 2.2)
            notch = max(0, x - (L - 6)) * 1.1   # swallowtail cut
            top, bot = 5 + wv, 5 + CH + wv
            for y in range(top, bot):
                if abs(y - (top + bot) / 2) < notch:
                    continue
                edge = y in (top, bot - 1) or x == L - 1 or abs(abs(y - (top + bot) / 2) - notch) < 1 and notch
                c = gold['md'] if edge else blue['lt'] if y < top + CH * 0.35 else blue['md'] if y < bot - 4 else blue['dk']
                a.set(4 + x, y, c)
        cx, cy = 4 + L * 0.42, 5 + CH / 2  # gold lily on the cloth
        wv = round(math.sin(0.42 * math.pi * 1.5 - f * math.pi / 2) * 0.42 * 2.2)
        for dx, dy in ((0, -3), (0, -2), (0, -1), (0, 0), (-1, -1), (1, -1), (-2, 0), (2, 0), (-2, -1), (2, -1), (-1, 1), (0, 1), (1, 1), (0, 2)):
            a.set(cx + dx, cy + dy + wv, gold['hi'] if dy < 0 else gold['md'])
        a.outline()
        emit(f'banner_{f}', a, 2.5, H - 1.5)


@group('flame')
def flame():
    """Fire over a brazier: a flickering flame, 4 frames. Anchor: flame foot."""
    for f in range(4):
        a = Art(16, 24)
        rng = random.Random(f * 7 + 1)
        h = (17, 19, 16, 20)[f]
        sway = (0, 1, -1, 0)[f]
        def shape(scale, col):
            for y in range(24):
                k = (22 - y) / (h * scale)
                if not 0 <= k <= 1:
                    continue
                half = math.sin(min(1, k * 1.25) * math.pi) * 5.5 * scale * (1 - k * 0.35)
                cx = 8 + sway * k * k * 2
                for x in range(16):
                    if abs(x + 0.5 - cx) <= half:
                        a.set(x, y, col)
        shape(1, (232, 84, 24))
        shape(0.72, (255, 160, 40))
        shape(0.42, (255, 226, 110))
        shape(0.18, (255, 252, 220))
        for _ in range(2):  # sparks
            a.set(rng.randint(4, 11), rng.randint(1, 5), (255, 214, 90))
        a.outline(rgba((120, 30, 10), 220))
        emit(f'fx_flame_{f}', a, 8, 22.5)


@group('portal')
def portal():
    """Open portal: purple swirl of arcs turning, 6 frames. Anchor: centre."""
    pur = ramp((176, 97, 255))
    for f in range(6):
        a = Art(52, 64)
        for i in range(5):
            rx, ry = 24 - i * 4, 30 - i * 5
            col = [pur['hi'], pur['lt'], pur['md'], pur['lt'], pur['dk']][i]
            start = f * math.pi / 3 + i * 1.0
            for t in range(160):
                ang = start + t / 160 * math.pi * 1.5
                for w in (0, 0.9):
                    a.set(26 + math.cos(ang) * (rx - w), 32 + math.sin(ang) * (ry - w), col)
        a.ellipse(26, 32, 4, 5, rgba(pur['hi'], 200))
        a.set(26, 31, (255, 255, 255))
        a.outline(rgba((60, 20, 100), 220))
        emit(f'fx_portal_{f}', a)


@group('padglow')
def padglow():
    """Glow under an open farm or duel pad (flat, iso 2:1). The game pulses its alpha."""
    for name, base in (('farm', (108, 208, 74)), ('duel', (232, 80, 58))):
        p = ramp(base)
        a = Art(56, 30)
        a.ellipse(28, 15, 26.5, 13.5, rgba(p['md'], 120))
        a.ellipse(28, 15, 20, 10, rgba(p['lt'], 110))
        a.ellipse(28, 15, 12, 6, rgba(p['hi'], 100))
        for t in range(120):  # dashed rim
            ang = t / 120 * math.pi * 2
            if (t // 6) % 2 == 0:
                a.set(28 + math.cos(ang) * 26, 15 + math.sin(ang) * 13.2, rgba(p['hi'], 230))
        emit(f'fx_padGlow_{name}', a)


@group('puff')
def puff():
    """Smoke puff rising from a ruin, growing and thinning over 4 frames. Anchor: centre."""
    g = ramp((120, 116, 112))
    for f in range(4):
        a = Art(24, 24)
        r = 5 + f * 2.2
        rng = random.Random(3)
        for _ in range(4):
            dx, dy = rng.uniform(-r * 0.4, r * 0.4), rng.uniform(-r * 0.3, r * 0.3)
            a.ellipse(12 + dx, 12 + dy, r * 0.6, r * 0.55, None, g)
        a.outline(rgba(mix((120, 116, 112), (20, 20, 20), 0.6)))
        a.fade(0.85 - f * 0.12)
        emit(f'fx_puff_{f}', a)


def bubble_sprite(base, key):
    """Protective bubble around a figure: tinted rim, faint fill, highlight arc."""
    p = ramp(base)
    a = Art(48, 64)
    a.ellipse(24, 32, 23, 31, rgba(p['md'], 235))
    a.ellipse(24, 32, 21.5, 29.5, rgba(p['lt'], 60))
    for t in range(60):
        ang = math.pi * (1.12 + 0.34 * t / 60)
        for w in (0, 1):
            a.set(24 + math.cos(ang) * (18 - w), 32 + math.sin(ang) * (25 - w), rgba(p['hi'], 230))
    emit(key, a)


@group('status')
def status():
    """Status signs over figures (Siege drawStatus)."""
    bubble_sprite((255, 214, 96), 'st_shield')
    bubble_sprite((90, 184, 255), 'st_absorb')

    def bang(key, col, n):
        a = Art(4 * n + (n - 1) + 2, 16)
        for i in range(n):
            x0 = 1 + i * 5
            a.rect(x0, 1, x0 + 3, 9, col)
            a.rect(x0, 1, x0, 9, mix(col, (255, 255, 255), 0.4))
            a.rect(x0, 12, x0 + 3, 14, col)
        a.outline()
        emit(key, a, a.w / 2, a.h)
    bang('st_bang', (255, 90, 58), 1)
    bang('st_bang2', (255, 224, 64), 2)

    def drop(key, base, w, h, up=False):
        p = ramp(base)
        a = Art(w + 2, h + 2)
        cx = (w + 2) / 2
        for y in range(h):
            k = y / (h - 1)
            half = (w / 2) * (math.sin(k * math.pi * 0.5) if not up else math.sin((1 - k) * math.pi * 0.5))
            for x in range(w + 2):
                if abs(x + 0.5 - cx) <= half + 0.2:
                    a.set(x, y + 1, p['lt'] if x + 0.5 < cx else p['md'])
        a.outline()
        emit(key, a)
    drop('st_drop', (108, 179, 255), 9, 12)
    drop('st_sweat', (138, 208, 255), 5, 8)

    a = Art(9, 9)
    p = ramp((90, 255, 58))
    a.ellipse(4.5, 4.5, 3.6, 3.6, None, p)
    a.set(3, 3, (255, 255, 255))
    a.outline()
    emit('st_bubble', a)

    bone = ramp((232, 220, 255))
    a = Art(13, 13)
    a.ellipse(6.5, 5.5, 5.2, 4.8, None, bone)
    a.rect(4, 9, 9, 11, bone['md'])
    a.rect(3, 4, 4, 6, (60, 20, 90))
    a.rect(8, 4, 9, 6, (60, 20, 90))
    a.set(6, 7, (60, 20, 90))
    for x in (5, 7):
        a.set(x, 11, (60, 20, 90))
    a.outline(rgba((80, 30, 120)))
    emit('st_skull', a)

    a = Art(5, 5)
    pur = ramp((176, 97, 255))
    a.rect(1, 1, 3, 3, pur['md'])
    a.set(1, 1, pur['hi'])
    a.outline()
    emit('st_spark', a)

    leaf = ramp((79, 166, 58))
    a = Art(16, 10)
    a.ellipse(8, 5, 7, 3.5, None, leaf)
    a.line(2, 5, 13, 5, leaf['dk'])
    a.outline()
    emit('st_leaf', a)

    gold = ramp((255, 210, 74))
    a = Art(13, 11)
    a.poly([(6.5, 0), (13, 7), (9, 7), (9, 11), (4, 11), (4, 7), (0, 7)], gold['md'])
    a.poly([(6.5, 0), (6.5, 11), (4, 11), (4, 7), (0, 7)], gold['lt'])
    a.outline()
    emit('st_up', a)

    red = ramp((255, 58, 42))
    a = Art(17, 17)
    for sx, sy in ((-1, -1), (1, -1), (-1, 1), (1, 1)):  # anger mark: four bent veins
        for t in range(2, 7):
            a.set(8 + sx * 2, 8 + sy * t, red['md'])
            a.set(8 + sx * t, 8 + sy * 2, red['md'])
        a.set(8 + sx * 2, 8 + sy * 2, red['lt'])
    a.outline()
    emit('st_anger', a)

    a = Art(10, 10)
    a.ellipse(5, 5, 4, 4, None, ramp((244, 241, 230)))
    a.outline(rgba((120, 116, 110)))
    emit('st_steam', a)

    steel = ramp((176, 176, 186))
    a = Art(19, 19)
    for d in (1, -1):
        for t in range(14):
            x = 3 + t if d == 1 else 15 - t
            a.set(x, 3 + t, steel['lt'])
            a.set(x + d, 3 + t, steel['md'])
        hx = 14 if d == 1 else 4
        a.rect(hx - 1, 13, hx + 1, 15, WOOD['md'])
    a.outline()
    for t in range(15):  # red strike-through, over the outline
        a.set(2 + t, 16 - t, (255, 58, 42))
        a.set(3 + t, 16 - t, (200, 30, 20))
    emit('st_disarm', a)


@group('particles')
def particles():
    """Neutral chunk and fall streak, tinted by the game per use."""
    a = Art(6, 6)
    a.rect(1, 1, 4, 4, GREY['md'])
    a.rect(1, 1, 2, 2, GREY['hi'])
    a.rect(3, 4, 4, 4, GREY['dk'])
    a.outline(rgba((40, 30, 24), 200))
    emit('pt_chunk', a)
    a = Art(6, 16)
    for y in range(16):
        w = 0 if y < 6 else 1
        a.rect(3 - w, y, 3 + w, y, GREY['lt'] if y < 12 else GREY['hi'])
    a.fade(1)
    emit('fx_fall', a, 3, 15)


# ---------------------------------------------------------------- Schlammschlacht

@group('scarecrow')
def scarecrow():
    """Ward: scarecrow on a wooden cross. `scarecrow` = post, straw head, hat; `scarecrowShirt` =
    white shirt tinted with the team colour. Same frame, anchor at the post foot."""
    W, H = 32, 54
    a, sh = Art(W, H), Art(W, H)
    a.rect(15, 8, 16, H - 2, WOOD['md'])
    a.rect(15, 8, 15, H - 2, WOOD['lt'])
    a.rect(2, 18, 29, 19, WOOD['md'])
    a.rect(2, 18, 29, 18, WOOD['lt'])
    straw = ramp((216, 184, 96))
    a.ellipse(15.5, 12, 5.5, 5.5, None, straw)
    a.set(13, 11, INK)
    a.set(18, 11, INK)
    a.line(13, 14, 18, 14, straw['sh'])
    for x in (3, 5, 27, 29):  # straw at the sleeve ends
        a.line(x, 20, x - 1 if x < 16 else x + 1, 24, straw['md'])
    hat = ramp((70, 52, 26))
    a.rect(8, 6, 23, 7, hat['md'])
    a.rect(11, 1, 20, 6, hat['md'])
    a.rect(11, 1, 13, 6, hat['lt'])
    a.rect(11, 5, 20, 5, (150, 40, 30))
    for y in range(17, 31):
        half = 9 if y < 21 else 7
        for x in range(16 - half, 16 + half):
            c = GREY['lt'] if x < 13 else GREY['md'] if x < 19 else GREY['dk']
            sh.set(x, y, c)
    for x in range(6, 27, 4):  # patches
        sh.set(x, 19, GREY['sh'])
    sh.rect(13, 24, 15, 26, GREY['sh'])
    a.outline()
    sh.outline()
    emit('scarecrow', a, 15.5, H - 1.5)
    emit('scarecrowShirt', sh, 15.5, H - 1.5)


RUNES = {'haste': (255, 90, 58), 'double': (74, 140, 255), 'invis': (200, 208, 255), 'regen': (90, 255, 106)}


@group('runes')
def runes():
    """Pfützenflaschen over the river: a round bottle with coloured brew, cork, glint; and a
    neutral ground glow tinted by the game."""
    glass = ramp((200, 220, 230))
    for name, base in RUNES.items():
        p = ramp(base)
        a = Art(22, 28)
        a.ellipse(11, 18, 9, 9, rgba(glass['lt'], 255))
        a.ellipse(11, 19.5, 7.6, 7, None, p)
        a.rect(8, 4, 13, 10, glass['md'])
        a.rect(8, 4, 9, 10, glass['hi'])
        a.rect(8, 1, 13, 4, (200, 176, 144))
        a.rect(8, 1, 9, 4, (232, 210, 176))
        a.rect(6, 13, 7, 15, (255, 255, 255))
        a.set(8, 12, (255, 255, 255))
        a.outline()
        emit(f'rune_{name}', a, 11, 18)
    a = Art(40, 20)
    a.ellipse(20, 10, 19, 9.5, rgba(GREY['md'], 110))
    a.ellipse(20, 10, 13, 6.5, rgba(GREY['lt'], 120))
    a.ellipse(20, 10, 7, 3.5, rgba(GREY['hi'], 130))
    emit('rune_glow', a)


# ---------------------------------------------------------------- Raid

@group('raid')
def raid():
    """Raid marks: enemy windup warning, cursed-chest marker, mission plaques (locked, open,
    selected, done; the number stays text) and the boss skull and lock for them."""
    a = Art(8, 18)
    y_ = ramp((255, 212, 58))
    a.rect(2, 1, 5, 11, y_['md'])
    a.rect(2, 1, 2, 11, y_['hi'])
    a.rect(5, 2, 5, 11, y_['dk'])
    a.rect(2, 14, 5, 16, y_['md'])
    a.outline()
    emit('st_warn', a, 4, 17)

    pur = ramp((196, 123, 255))
    a = Art(13, 17)
    a.poly([(6.5, 0.5), (12, 6), (6.5, 16.5), (1, 6)], pur['md'])
    a.poly([(6.5, 0.5), (6.5, 16.5), (1, 6)], pur['lt'])
    a.poly([(1, 6), (12, 6), (6.5, 8)], pur['hi'])
    a.set(5, 3, (255, 255, 255))
    a.outline()
    emit('mark_curse', a, 6.5, 16.5)

    for name, base in (('locked', (109, 101, 90)), ('open', (192, 96, 26)), ('sel', (242, 194, 48)), ('done', (47, 138, 54))):
        p = ramp(base)
        a = Art(26, 26)
        a.rect(1, 1, 24, 24, p['md'])
        a.rect(1, 1, 24, 2, p['lt'])
        a.rect(1, 1, 2, 24, p['lt'])
        a.rect(1, 23, 24, 24, p['dk'])
        a.rect(23, 1, 24, 24, p['dk'])
        for x, y in ((3, 3), (22, 3), (3, 22), (22, 22)):  # nail heads
            a.set(x, y, p['sh'])
        a.rect(0, 0, 25, 0, INK)
        a.rect(0, 25, 25, 25, INK)
        a.rect(0, 0, 0, 25, INK)
        a.rect(25, 0, 25, 25, INK)
        emit(f'plaque_{name}', a)


# ---------------------------------------------------------------- ground detail (Siege terrain)

@group('detail')
def detail():
    """Grass tufts, clumps, flower patches, pebbles, reeds and lily pads baked into the ground."""
    greens = [ramp(c) for c in ((70, 122, 42), (90, 142, 52), (58, 106, 34))]
    for i, g in enumerate(greens):
        a = Art(12, 9)
        rng = random.Random(i + 11)
        for k in range(5):
            x0 = 2 + k * 2 + rng.randint(-1, 0)
            hgt = rng.randint(4, 7)
            lean = (k - 2) * 0.5
            for t in range(hgt):
                a.set(x0 + lean * t / hgt, 8 - t, g['lt'] if t > hgt - 3 else g['md'])
        a.rect(1, 8, 10, 8, g['dk'])
        a.outline(rgba(mix(g['sh'], (0, 0, 0), 0.3), 160))
        emit(f'tuft_{i}', a, 6, 8.5)
    g = ramp((52, 96, 30))
    a = Art(20, 12)
    for k in range(-4, 5):
        for t in range(6 + (4 - abs(k))):
            a.set(10 + k * 1.6 + k * t * 0.08, 10 - t, g['lt'] if t > 3 else g['md'])
    a.rect(4, 10, 15, 10, g['dk'])
    a.outline(rgba(mix(g['sh'], (0, 0, 0), 0.3), 160))
    emit('tuft_big', a, 10, 10.5)
    for i, col in enumerate(((244, 228, 90), (242, 242, 234), (232, 112, 138), (185, 138, 224), (240, 160, 64))):
        a = Art(14, 9)
        rng = random.Random(i + 40)
        for _ in range(5):
            x, y = rng.randint(2, 11), rng.randint(3, 6)
            a.set(x, y + 1, (47, 90, 28))
            a.set(x, y + 2, (47, 90, 28))
            for dx, dy in ((0, -1), (-1, 0), (1, 0), (0, 0)):
                a.set(x + dx, y + dy, col if (dx or dy) else (255, 236, 120) if col != (244, 228, 90) else (200, 120, 30))
        a.outline(rgba((40, 50, 20), 140))
        emit(f'flowers_{i}', a, 7, 8)
    st = ramp((148, 141, 126))
    wet = ramp((106, 100, 88))
    for i, (r, p) in enumerate(((2.2, st), (3.2, st), (4.2, st), (2.6, wet), (3.6, wet))):
        n = int(r * 2.4) + 4
        a = Art(n, int(r * 1.5) + 4)
        a.ellipse(n / 2, a.h / 2, r * 1.2, r * 0.7, None, p)
        a.outline(rgba((40, 32, 22), 150))
        emit(f'pebble_{i}', a, n / 2, a.h - 1.5)
    reed = ramp((79, 122, 42))
    for i in range(2):
        a = Art(14, 24)
        rng = random.Random(i + 70)
        for k in range(-2, 3):
            hgt = 13 + rng.randint(0, 6)
            for t in range(hgt):
                a.set(7 + k * 1.5 + k * t * 0.06, 22 - t, reed['lt'] if t > hgt * 0.6 else reed['md'])
        if i == 0:
            a.rect(8, 3, 9, 7, (106, 68, 36))
            a.set(8, 3, (140, 96, 56))
        a.outline(rgba((30, 40, 14), 170))
        emit(f'reed_{i}', a, 7, 22.5)
    pad = ramp((79, 138, 58))
    for i in range(2):
        a = Art(12, 7)
        a.ellipse(6, 3.5, 5, 2.6, None, pad)
        a.set(6, 3, (40, 70, 26))
        a.set(7, 2, (40, 70, 26))
        if i == 1:
            a.rect(6, 1, 8, 2, (244, 240, 244))
            a.set(7, 1, (255, 220, 120))
        a.outline(rgba((30, 50, 20), 160))
        emit(f'lily_{i}', a)


# ---------------------------------------------------------------- write


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    dst = sys.argv[1]
    names = sys.argv[2:] or list(GROUPS)
    for n in names:
        GROUPS[n]()
    path = os.path.join(dst, 'manifest.json')
    manifest = json.load(open(path)) if os.path.exists(path) else {}
    for key, art, ax, ay in OUT:
        big = art.im.resize((art.w * SS, art.h * SS), Image.NEAREST)
        big.save(os.path.join(dst, f'{key}.png'))
        manifest[key] = {'w': big.width, 'h': big.height, 'ax': round(ax * SS), 'ay': round(ay * SS), 'left': False,
                         'ss': SS, 'ss0': SS, 'file': f'{key}.png', 'own': 'pixel', 'hq': True}
    with open(path, 'w') as f:
        json.dump(manifest, f, indent=1)
        f.write('\n')
    print(f'{len(OUT)} pixel sprites -> {dst}')


if __name__ == '__main__':
    main()
