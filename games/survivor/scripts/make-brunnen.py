"""Brunnengräber sprites in the HerpDerp style: drawn on a 1x art grid (ink outline, light from the
top left, banded shading, no smooth gradients), then doubled with nearest neighbour (SS = 2, like
every HerpDerp sprite). Soil tiles are 64 x 64 art px and tile seamlessly.

Usage: python3 scripts/make-brunnen.py   (writes client/brunnen/sprites/)
"""
import math
import os
import random

from PIL import Image

SS = 2
TILE = 64
INK = (43, 26, 14, 255)
CLEAR = (0, 0, 0, 0)
DST = os.path.join(os.path.dirname(__file__), '..', 'client', 'brunnen', 'sprites')

# Four tones per soil layer, dark to light, plus a pebble tone set.
LAYERS = {
    'erde': dict(t=[(58, 36, 20), (84, 54, 30), (110, 74, 42), (138, 98, 58)],
                 peb=[(92, 84, 76), (128, 118, 104), (162, 152, 134)], strata=0.0, pebbles=10, root=True),
    'lehm': dict(t=[(108, 58, 28), (140, 82, 40), (170, 108, 56), (198, 138, 78)],
                 peb=[(120, 96, 76), (156, 132, 106), (190, 168, 138)], strata=0.25, pebbles=6),
    'sand': dict(t=[(132, 98, 56), (166, 130, 80), (196, 162, 106), (224, 196, 140)],
                 peb=[(140, 116, 84), (176, 150, 112), (210, 188, 150)], strata=0.6, pebbles=5),
    'schiefer': dict(t=[(40, 44, 58), (60, 66, 84), (84, 92, 112), (114, 124, 146)],
                     peb=[(70, 74, 88), (104, 110, 126), (140, 148, 164)], strata=0.9, pebbles=4),
    'granit': dict(t=[(78, 64, 70), (110, 94, 98), (144, 128, 128), (180, 168, 164)],
                   peb=[(60, 52, 58), (196, 184, 178), (228, 220, 212)], strata=0.0, pebbles=14, speckle=True),
    # deeper wells: dripstone cave, buried ruins, glowing basalt
    'hoehle': dict(t=[(62, 66, 76), (92, 96, 104), (128, 130, 134), (170, 168, 160)],
                   peb=[(150, 146, 136), (196, 190, 176), (232, 226, 210)], strata=0.45, pebbles=4, drips=True),
    'ruine': dict(t=[(70, 44, 36), (104, 66, 50), (138, 92, 66), (172, 124, 88)],
                  peb=[(110, 104, 96), (150, 142, 128), (190, 182, 166)], strata=0.0, pebbles=2, bricks=True),
    'glut': dict(t=[(30, 20, 22), (48, 30, 30), (70, 42, 36), (96, 58, 44)],
                 peb=[(60, 40, 36), (90, 60, 50), (120, 84, 66)], strata=0.2, pebbles=5, embers=True),
}


def rgba(c, a=255):
    return (*c[:3], a)


class Art:
    def __init__(self, w, h, fill=CLEAR):
        self.w, self.h = w, h
        self.im = Image.new('RGBA', (w, h), fill)
        self.px = self.im.load()

    def set(self, x, y, col, wrap=False):
        if wrap:
            x %= self.w
            y %= self.h
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[x, y] = rgba(col) if len(col) == 3 else col

    def get(self, x, y):
        return self.px[x, y] if 0 <= x < self.w and 0 <= y < self.h else CLEAR

    def rect(self, x0, y0, x1, y1, col):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.set(x, y, col)

    def outline(self, col=INK):
        src = [[self.px[x, y][3] > 0 for x in range(self.w)] for y in range(self.h)]
        for y in range(self.h):
            for x in range(self.w):
                if not src[y][x] and any(0 <= x + dx < self.w and 0 <= y + dy < self.h and src[y + dy][x + dx]
                                         for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                    self.px[x, y] = col

    def save(self, name):
        self.im.resize((self.w * SS, self.h * SS), Image.NEAREST).save(os.path.join(DST, f'{name}.png'), optimize=True)


def value_noise(seed, cells, size=TILE):
    """Tileable smooth noise in 0..1 from a cells x cells lattice."""
    r = random.Random(seed)
    lat = [[r.random() for _ in range(cells)] for _ in range(cells)]
    out = [[0.0] * size for _ in range(size)]
    for y in range(size):
        for x in range(size):
            fx, fy = x / size * cells, y / size * cells
            x0, y0 = int(fx), int(fy)
            tx, ty = fx - x0, fy - y0
            tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
            a = lat[y0 % cells][x0 % cells]
            b = lat[y0 % cells][(x0 + 1) % cells]
            c = lat[(y0 + 1) % cells][x0 % cells]
            d = lat[(y0 + 1) % cells][(x0 + 1) % cells]
            out[y][x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty
    return out


def pebble(a, r, cx, cy, rx, ry, tones, outline):
    """Small stone with an outline, a light top left and a dark bottom right (wraps at the edges)."""
    pts = []
    for y in range(-ry - 1, ry + 2):
        for x in range(-rx - 1, rx + 2):
            if (x / (rx + 0.5)) ** 2 + (y / (ry + 0.5)) ** 2 <= 1:
                pts.append((x, y))
    inside = set(pts)
    for x, y in pts:
        a.set(cx + x, cy + y, outline, wrap=True)
    for x, y in pts:
        if all((x + dx, y + dy) in inside for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
            lit = -x * 0.7 - y
            col = tones[2] if lit > ry * 0.5 else tones[0] if lit < -ry * 0.4 else tones[1]
            a.set(cx + x, cy + y, col, wrap=True)
    if rx >= 2 and ry >= 2:
        a.set(cx - rx // 2, cy - ry // 2, tuple(min(255, v + 30) for v in tones[2]), wrap=True)


def soil(name, variant, dark=False):
    L = LAYERS[name]
    tones = L['t']
    if dark:  # dug-out wall behind the tunnel: darker and duller
        tones = [tuple(int(v * 0.42 + 8) for v in t) for t in tones]
    a = Art(TILE, TILE)
    seed = hash((name, variant)) & 0xffff
    seed = sum(ord(ch) for ch in name) * 101 + variant * 7
    n1 = value_noise(seed, 4)
    n2 = value_noise(seed + 1, 8)
    for y in range(TILE):
        for x in range(TILE):
            v = n1[y][x] * 0.6 + n2[y][x] * 0.4
            if L['strata']:
                v = v * (1 - L['strata'] * 0.5) + L['strata'] * 0.5 * (0.5 + 0.5 * math.sin((y + n1[y][x] * 10) / TILE * math.pi * 2 * 3))
            # banded: three tones, the lightest only in small patches
            i = 0 if v < 0.36 else 1 if v < 0.6 else 2 if v < 0.8 else 3
            i = min(i, 3)
            a.set(x, y, tones[max(0, i - (1 if dark and i == 3 else 0))])
    r = random.Random(seed + 2)
    if not dark:
        if L.get('speckle'):
            for _ in range(160):
                a.set(r.randrange(TILE), r.randrange(TILE), r.choice([tones[0], tones[3], L['peb'][2]]))
        peb = L['peb']
        for _ in range(L['pebbles']):
            rx, ry = r.randint(1, 4), r.randint(1, 3)
            pebble(a, r, r.randrange(TILE), r.randrange(TILE), rx, ry, peb, rgba(tones[0]))
        if L.get('bricks'):  # old masonry: rows of bricks with mortar, some missing
            rows, bh = 4, TILE // 4
            for row in range(rows):
                off = (row % 2) * 8
                for bx in range(4):
                    if r.random() < 0.18:
                        continue
                    x0, y0 = bx * 16 + off, row * bh
                    shade = r.choice([1, 2, 2, 3])
                    for yy in range(y0 + 1, y0 + bh - 1):
                        for xx in range(x0 + 1, x0 + 15):
                            n = n1[yy % TILE][xx % TILE]
                            col = tones[min(3, shade + (1 if n > 0.7 else 0))] if yy > y0 + 1 else tones[3]
                            a.set(xx, yy, col if yy < y0 + bh - 2 else tones[0], wrap=True)
                    for yy in range(y0, y0 + bh):
                        a.set(x0, yy, (150, 140, 120), wrap=True)
                    for xx in range(x0, x0 + 16):
                        a.set(xx, y0, (150, 140, 120), wrap=True)
        if L.get('drips'):  # small stalactites hanging from darker bands
            for _ in range(5):
                x, y = r.randrange(TILE), r.randrange(TILE)
                ln = r.randint(4, 9)
                for i in range(ln):
                    w = 2 if i < ln // 2 else 1
                    for dx in range(w):
                        a.set(x + dx, y + i, L['peb'][2 if dx == 0 else 1], wrap=True)
                    a.set(x - 1, y + i, tones[0], wrap=True)
                    a.set(x + w, y + i, tones[0], wrap=True)
        if L.get('embers'):  # glowing veins
            for _ in range(3):
                x, y = r.randrange(TILE), r.randrange(TILE)
                for _ in range(r.randint(10, 22)):
                    a.set(x, y, (255, 150, 40), wrap=True)
                    a.set(x, y + 1, (190, 70, 24), wrap=True)
                    if r.random() < 0.3:
                        a.set(x, y - 1, (255, 222, 120), wrap=True)
                    x += 1
                    y += r.choice([-1, 0, 0, 1])
        if L.get('root'):  # thin roots in the topsoil
            for _ in range(2):
                x, y = r.randrange(TILE), r.randrange(TILE)
                for _ in range(r.randint(8, 16)):
                    a.set(x, y, (64, 40, 24), wrap=True)
                    a.set(x + 1, y, (124, 92, 56), wrap=True)
                    y += 1
                    x += r.choice([-1, 0, 0, 1])
    else:
        # a few pick marks on the dug wall
        for _ in range(6):
            x, y = r.randrange(TILE), r.randrange(TILE)
            for i in range(r.randint(3, 6)):
                a.set(x + i, y + i // 2, tones[0], wrap=True)
                a.set(x + i, y + i // 2 - 1, tones[2], wrap=True)
    return a


def edge(side):
    """Rim drawn on a solid tile where it meets the tunnel: ink line and a lit or shaded lip."""
    a = Art(TILE, TILE)
    r = random.Random({'n': 1, 's': 2, 'w': 3, 'e': 4}[side])
    depth = [2 + (r.random() < 0.35) + (r.random() < 0.15) for _ in range(TILE)]
    for i in range(1, TILE - 1):  # smooth the bumps so the rim reads as one line
        depth[i] = round((depth[i - 1] + depth[i] * 2 + depth[i + 1]) / 4)
    lip = (255, 236, 196, 70) if side in ('n', 'w') else (0, 0, 0, 90)
    for i in range(TILE):
        for d in range(depth[i] + 2):
            col = INK if d < depth[i] else lip
            x, y = {'n': (i, d), 's': (i, TILE - 1 - d), 'w': (d, i), 'e': (TILE - 1 - d, i)}[side]
            a.set(x, y, col)
    return a


def shade_top():
    """Shadow under the ceiling of a tunnel tile: two dark bands."""
    a = Art(TILE, TILE)
    for y in range(10):
        alpha = 110 if y < 4 else 60
        for x in range(TILE):
            a.set(x, y, (12, 6, 2, alpha))
    return a


def cracks(level):
    a = Art(TILE, TILE)
    r = random.Random(40)
    starts = [(32, 30), (20, 40), (44, 22)][:level]
    for sx, sy in starts:
        for _ in range(3 + level):
            x, y = sx, sy
            ang = r.random() * math.pi * 2
            for _ in range(6 + level * 5):
                a.set(int(x), int(y), INK)
                a.set(int(x) + 1, int(y) + 1, (255, 236, 196, 60))
                ang += r.uniform(-0.6, 0.6)
                x += math.cos(ang) * 1.2
                y += math.sin(ang) * 1.2
    return a


def ore(name, tones):
    """Nuggets in the soil: five to seven outlined lumps."""
    a = Art(TILE, TILE)
    r = random.Random(sum(map(ord, name)))
    spots = [(20, 20), (42, 16), (30, 36), (48, 40), (16, 46), (36, 52)]
    for cx, cy in spots:
        rx, ry = r.randint(5, 7), r.randint(4, 5)
        pebble(a, r, cx + r.randint(-3, 3), cy + r.randint(-3, 3), rx, ry, tones, INK)
        a.set(cx - 2, cy - 2, (255, 255, 240))
        a.set(cx - 1, cy - 2, (255, 255, 240))
    return a


def rock():
    """Hard rock: a big outlined stone in front of the soil."""
    a = Art(TILE, TILE)
    st = [(70, 72, 84), (104, 106, 118), (138, 140, 150), (172, 174, 182)]
    pts = set()
    r = random.Random(5)
    for y in range(4, 61):
        for x in range(3, 62):
            nx, ny = (x - 32) / 29, (y - 34) / 27
            wob = 0.06 * math.sin(x * 0.7) + 0.05 * math.cos(y * 0.9)
            if nx * nx + ny * ny <= 1 + wob:
                pts.add((x, y))
    for x, y in pts:
        lit = -(x - 32) * 0.6 - (y - 34)
        i = 3 if lit > 18 else 2 if lit > 0 else 1 if lit > -16 else 0
        a.set(x, y, st[i])
    # facets and cracks
    for _ in range(5):
        x, y = r.randint(16, 48), r.randint(16, 50)
        for i in range(r.randint(6, 12)):
            if (x, y) in pts:
                a.set(x, y, st[0])
            x += r.choice([-1, 0, 1])
            y += 1
    a.outline()
    return a


def boulder():
    """Loose boulder: a round brownish stone that falls when the soil below is dug away."""
    W, H = 52, 42
    a = Art(W, H)
    st = [(78, 66, 58), (114, 100, 88), (150, 136, 118), (186, 174, 154)]
    pts = set()
    for y in range(1, H - 1):
        for x in range(1, W - 1):
            nx, ny = (x - W / 2) / (W / 2 - 2), (y - H / 2 - 1) / (H / 2 - 2)
            if nx * nx + ny * ny <= 1 + 0.05 * math.sin(x * 0.9 + y * 0.4):
                pts.add((x, y))
    for x, y in pts:
        lit = -(x - W / 2) * 0.6 - (y - H / 2)
        i = 3 if lit > 12 else 2 if lit > 0 else 1 if lit > -10 else 0
        a.set(x, y, st[i])
    for x, y in ((14, 14), (30, 22), (22, 30)):  # chips and moss
        a.set(x, y, st[0]); a.set(x + 1, y, st[0]); a.set(x + 1, y - 1, st[3])
    for x in range(16, 30):
        if (x, 7) in pts:
            a.set(x, 7, (92, 140, 60))
            a.set(x, 8, (60, 104, 40))
    a.outline()
    return a


def water():
    """The water vein: wet blue-grey stone with water shining between the stones."""
    a = soil('schiefer', 9)
    blue = [(22, 54, 104), (40, 96, 168), (78, 148, 214), (170, 220, 250)]
    n = value_noise(77, 4)
    for y in range(TILE):
        for x in range(TILE):
            v = n[y][x]
            if v > 0.5:
                a.set(x, y, blue[0] if v < 0.56 else blue[1] if v < 0.7 else blue[2])
    r = random.Random(9)
    for _ in range(14):
        x, y = r.randrange(TILE), r.randrange(TILE)
        if n[y][x] > 0.6:
            a.set(x, y, blue[3])
            a.set(x + 1, y, blue[3])
    return a


def bedrock():
    a = Art(TILE, TILE)
    t = [(26, 22, 30), (40, 34, 44), (56, 50, 62), (74, 68, 80)]
    n = value_noise(321, 4)
    n2 = value_noise(322, 16)
    for y in range(TILE):
        for x in range(TILE):
            v = n[y][x] * 0.7 + n2[y][x] * 0.3
            a.set(x, y, t[0 if v < 0.4 else 1 if v < 0.62 else 2 if v < 0.8 else 3])
    return a


def darkness(alpha, seed):
    """Unlit soil: near-black brown with a faint texture (opaque) or a see-through dimmer."""
    a = Art(TILE, TILE)
    n = value_noise(seed, 8)
    for y in range(TILE):
        for x in range(TILE):
            v = n[y][x]
            col = (16, 10, 6) if v < 0.55 else (22, 14, 8)
            a.set(x, y, (*col, alpha))
    return a


def grass_top():
    """Grass lip on the first soil row, light green tufts hanging over the edge."""
    a = Art(TILE, 14)
    g = [(36, 80, 28), (58, 120, 40), (96, 164, 60), (150, 206, 96)]
    r = random.Random(3)
    h = [6 + r.randint(0, 3) for _ in range(TILE)]
    for x in range(TILE):
        for y in range(h[x]):
            a.set(x, y, g[2] if y < 2 else g[1] if y < h[x] - 2 else g[0])
        if r.random() < 0.3:
            a.set(x, 0, g[3])
    for x in range(0, TILE, 5):  # tufts
        tx = x + r.randint(0, 2)
        a.set(tx, h[min(tx, TILE - 1)], g[0])
        a.set(tx, h[min(tx, TILE - 1)] + 1, g[0])
    # ink line under the tufts
    for x in range(TILE):
        a.set(x, h[x] + (1 if x % 5 == 0 else 0) + 1, INK)
    return a


# ---------- icons (HUD 9 x 9, shop 16 x 16) ----------
def icon(rows, pal):
    a = Art(len(rows[0]), len(rows))
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch != '.':
                a.set(x, y, pal[ch])
    return a


# Finds of the deeper wells (18x18 art): a lost bath duck, a horseshoe, a church candle, a pot, the Grail
RELICS = {
    'find_ente': ['', '.......oooo', '......oGGGGo', '.....oGHGGGGo', '.....oGGoGGGoooo', '.....oGGGGGGoRRRo', '......oGGGGGoooo',
                  '..oo...oGGGo', '.oGGooooGGGGoo', '.oGHGGGGGGGGGGo', '.oGGGGGGGGGGGGGo', '.oGGGGGGGGGGGGGo', '..oGGGGGGGGGGGGo',
                  '..ogGGGGGGGGGGgo', '...oggGGGGGGggo', '....oogggggggo', '......ooooooo', ''],
    'find_hufeisen': ['', '...oooo....oooo', '..oSTSo....oSTSo', '..oSTSo....oSTSo', '..oSoSo....oSoSo', '..oSTSo....oSTSo',
                      '..oSTSo....oSTSo', '..oSoSo....oSoSo', '..oSTSo....oSTSo', '..oSTSso..osSTSo', '...oSTSSooSSTSo',
                      '...osSTTSSTTSso', '....ossSSSSsso', '.....oossssoo', '.......oooo', '', '', ''],
    'find_kerze': ['........o', '.......oyo', '......oyGyo', '......oyHyo', '.......oyo', '.......ooo', '......oYYYo',
                   '......oYHYo', '......oYHYo', '......oYYYo', '......oYYYo', '......oYYYo', '......oYYYo', '....ooooooooo',
                   '...oGGGGGGGGGo', '....ogggggggo', '.....ooooooo', ''],
    'find_kochtopf': ['', '', '', '..oooooooooooooo', '.oTTTTTTTTTTTTTTo', '.oossssssssssssoo', '..osSTSSSSSSSSso',
                      '..oSTTSSSSSSSSSo', '..oSTSSSSSSSSSso', '..oSSSSSSSSSSSso', '..osSSSSSSSSSsso', '...osSSSSSSSsso',
                      '....osssssssso', '....oooooooooo', '....oo......oo', '', '', ''],
    'find_gral': ['', '...oooooooooooo', '...oHHHHHHHHHGo', '...oGHGGGGGGGgo', '...oGGGrRGGGGgo', '....oGGrrGGGgo',
                  '....oGGGGGGGgo', '.....ogGGGGgo', '......ogGGgo', '.......oGgo', '.......oGgo', '.......oGgo',
                  '......oGGGgo', '.....oGHGGGgo', '....oGGGGGGGgo', '....oooooooooo', '', ''],
}

P = {
    'o': INK, 'k': (40, 24, 16),
    'g': (196, 132, 20), 'G': (255, 212, 58), 'H': (255, 244, 170),
    'w': (110, 63, 28), 'W': (170, 112, 58), 'V': (210, 160, 100),
    's': (104, 106, 118), 'S': (160, 164, 176), 'T': (220, 224, 230),
    'b': (40, 96, 168), 'B': (120, 190, 240),
    'r': (168, 40, 30), 'R': (230, 90, 60),
    'y': (255, 200, 96), 'Y': (255, 240, 180),
    'e': (84, 54, 30), 'E': (138, 98, 58),
}

ICONS = {
    # coin
    'icon_coin': ['..ooooo..', '.oGGGGGo.', 'oGHHGGGgo', 'oGHGGGGgo', 'oGGGGGGgo', 'oGGGGGGgo', 'oGGGGGggo', '.ogggggo.', '..ooooo..'],
    # depth: arrow down into soil
    'icon_depth': ['...ooo...', '...oTo...', '...oTo...', '.ooo To o'.replace(' ', 'o'), 'oTTTTTTTo', '.oTTTTTo.', '..oTTTo..', '...oTo...', '....o....'],
    # Kiepe: woven back basket
    'icon_bag': ['.oooooooo'[:9], 'oVWVWVWVo', 'oWwWwWwWo', 'oVWVWVWVo', 'oWwWwWwWo', 'oVWVWVWVo', '.oWwWwWo.', '.oVWVWVo.', '..ooooo..'],
    # Puste: bread loaf
    'icon_puste': ['.........', '..ooooo..', '.oVVVVVo.', 'oVYVYVYVo', 'oWVVVVVWo', 'oWWWWWWWo', 'owwwwwwwo', '.ooooooo.', '.........'],
}
ICONS['icon_depth'] = ['...ooo...', '...oTo...', '...oTo...', 'ooooToooo', 'oTTTTTTTo', '.oTTTTTo.', '..oTTTo..', '...oTo...', '....o....']
ICONS['icon_bag'] = ['ooooooooo', 'oVWVWVWVo', 'oWwWwWwWo', 'oVWVWVWVo', 'oWwWwWwWo', 'oVWVWVWVo', '.oWwWwWo.', '.oVWVWVo.', '..ooooo..']

SHOP = {
    # pickaxe
    'up_tool': ['................', '..oooooooo......', '.oSTTTTTTSo.....', 'oSs.ooooo.sSo...', 'oSo...oWo..oSo..', '.o....oWo...oo..', '......oWo.......', '......oWo.......', '......oWo.......', '......oVo.......', '......oWo.......', '......oWo.......', '......oVo.......', '......oWo.......', '......owo.......', '.......o........'],
    # bread and mug
    'up_puste': ['................', '................', '..........oooo..', '.........oTTTTo.', '..ooooo..oTSSTo.', '.oVVVVVo.oTSSToo', 'oVYVYVYVooTSSToS', 'oWVVVVVWooTSSToS', 'oWWWWWWWooTSSToo', 'owwwwwwwooTSSTo.', '.ooooooo..oooo..', '................', '................', '................', '................', '................'],
    # basket with a strap
    'up_kiepe': ['................', '...oooooooooo...', '..oWWo....oWWo..', '..oWo......oWo..', 'oooooooooooooooo', 'oVWVWVWVWVWVWVWo', 'oWwWwWwWwWwWwWwo', 'oVWVWVWVWVWVWVWo', 'oWwWwWwWwWwWwWwo', '.oVWVWVWVWVWVWo.', '.oWwWwWwWwWwWwo.', '.oVWVWVWVWVWVWo.', '..oWwWwWwWwWwo..', '..oVWVWVWVWVWo..', '...oooooooooo...', '................'],
    # lantern
    'up_lamp': ['......oooo......', '.....o....o.....', '......oooo......', '....oooooooo....', '....oWWWWWWo....', '...oSoyyyyoSo...', '...oSyYYYYySo...', '...oSyYHHYySo...', '...oSyYHHYySo...', '...oSyYYYYySo...', '...oSoyyyyoSo...', '....oWWWWWWo....', '....oooooooo....', '................', '................', '................'],
    # rope with a bucket: the button that ends a shift
    'up_rope': ['.......oo.......', '.......oVo......', '......oVo.......', '.......oVo......', '......oVo.......', '.......oVo......', '....oooooooo....', '...oSo....oSo...', '...oooooooooo...', '...oWVWVWVWVo...', '...oVWVWVWVWo...', '...oWbBbBbWWo...', '....oVWVWVWo....', '....oWVWVWVo....', '.....oooooo.....', '................'],
}


def main():
    os.makedirs(DST, exist_ok=True)
    for name in LAYERS:
        for v in range(3):
            soil(name, v).save(f'{name}_{v}')
        soil(name, 0, dark=True).save(f'{name}_back')
    for side in 'nswe':
        edge(side).save(f'edge_{side}')
    shade_top().save('shade_top')
    for lv in (1, 2, 3):
        cracks(lv).save(f'crack_{lv}')
    ore('kupfer', [(150, 70, 30), (206, 112, 52), (240, 160, 96)]).save('ore_kupfer')
    ore('silber', [(120, 124, 136), (184, 190, 200), (236, 240, 246)]).save('ore_silber')
    ore('gold', [(176, 116, 18), (240, 196, 50), (255, 240, 150)]).save('ore_gold')
    ore('glut', [(170, 50, 20), (250, 130, 30), (255, 226, 120)]).save('ore_glut')
    rock().save('fels')
    boulder().save('findling')
    water().save('wasser')
    bedrock().save('grund')
    darkness(255, 11).save('dark')
    darkness(150, 12).save('dim')
    grass_top().save('gras')
    for k, rows in ICONS.items():
        icon(rows, P).save(k)
    for k, rows in SHOP.items():
        icon(rows, P).save(k)
    for k, rows in RELICS.items():
        icon([r.ljust(18, '.') for r in rows], P).save(k)
    print('sprites written to', os.path.normpath(DST))


if __name__ == '__main__':
    main()
