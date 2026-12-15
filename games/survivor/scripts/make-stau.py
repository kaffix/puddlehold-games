"""Sprites for Marktstau (client/stau/). house rule: nothing drawn in code, own pieces in the
HerpDerp style, HerpDerp figures where they exist.

- Own pieces (paving slabs, curb, arrows, hint frame, HUD icons) are drawn on a 1x art grid with
  the ink outline and light from the top left, then doubled with nearest neighbour (SS = 2), so
  one art pixel is one HerpDerp file pixel pair, like scripts/make-stack.py.
- The HerpDerp figures, effects and props are packed into one sheet per group (HerpDerp v6:
  atlas per figure, one decoded image per sheet) with their foot anchors from the manifest.

Usage: python3 scripts/make-stau.py
Writes client/stau/sprites/<sheet>.webp (lossless), the HUD icons as PNG, plus sheets.json:
  {"sheets": [...], "frames": {key: [sheet, x, y, w, h, ax, ay]}}
"""
import json
import os
import random

from PIL import Image

SRC = 'client/assets/herpderp'
DST = 'client/stau/sprites'
SS = 2
INK = (43, 26, 14, 255)
T = (0, 0, 0, 0)
STONE = dict(sh=(104, 92, 78), dk=(138, 124, 104), md=(170, 156, 130), lt=(196, 182, 152), hi=(222, 210, 180))
CURB = dict(sh=(70, 62, 58), dk=(98, 92, 88), md=(128, 122, 116), lt=(158, 152, 144), hi=(186, 180, 170))
GOLD = dict(dk=(196, 132, 20), md=(255, 212, 58), hi=(255, 244, 170))
CREAM = dict(dk=(206, 176, 120), md=(250, 232, 190), hi=(255, 250, 230))


class Art:
    def __init__(self, w, h):
        self.im = Image.new('RGBA', (w, h), T)
        self.px = self.im.load()
        self.w, self.h = w, h

    def set(self, x, y, col):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[x, y] = (*col[:3], col[3] if len(col) > 3 else 255)

    def rect(self, x0, y0, x1, y1, col):  # inclusive
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.set(x, y, col)

    def outline(self, col=INK):
        """1 px outline outside every opaque pixel (4-neighbour)."""
        src = [[self.px[x, y][3] > 0 for x in range(self.w)] for y in range(self.h)]
        for y in range(self.h):
            for x in range(self.w):
                if not src[y][x] and any(0 <= x + dx < self.w and 0 <= y + dy < self.h and src[y + dy][x + dx]
                                         for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                    self.px[x, y] = col

    def big(self):
        return self.im.resize((self.w * SS, self.h * SS), Image.NEAREST)


def pixmap(rows, colors):
    a = Art(len(rows[0]), len(rows))
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch in colors:
                a.set(x, y, colors[ch])
    return a


# ---------- board ----------
CELL = 70  # art px; the game draws a cell at 140 file px, the width of two HerpDerp pigs' worth of wagon


def slab(seed):
    """One market flagstone: bevelled edges so every cell reads on its own, a few worn spots."""
    rnd = random.Random(seed)
    a = Art(CELL, CELL)
    p = STONE
    base = rnd.choice(['md', 'md', 'lt'])
    a.rect(0, 0, CELL - 1, CELL - 1, p[base])
    # joint: dark line right and bottom, light bevel top and left
    a.rect(0, CELL - 1, CELL - 1, CELL - 1, p['sh'])
    a.rect(CELL - 1, 0, CELL - 1, CELL - 1, p['sh'])
    a.rect(0, CELL - 2, CELL - 2, CELL - 2, p['dk'])
    a.rect(CELL - 2, 0, CELL - 2, CELL - 2, p['dk'])
    a.rect(0, 0, CELL - 2, 0, p['hi'])
    a.rect(0, 0, 0, CELL - 2, p['hi'])
    a.rect(1, 1, CELL - 3, 1, p['lt'])
    a.rect(1, 1, 1, CELL - 3, p['lt'])
    # worn patches: small banded blobs, two tones, never smooth
    for _ in range(5):
        cx, cy, r = rnd.randrange(8, CELL - 8), rnd.randrange(8, CELL - 8), rnd.randrange(2, 5)
        tone = 'dk' if base == 'md' else 'md'
        for y in range(cy - r, cy + r + 1):
            for x in range(cx - r - 1, cx + r + 2):
                if ((x - cx) / (r + 1)) ** 2 + ((y - cy) / r) ** 2 <= 1:
                    a.set(x, y, p[tone])
        a.set(cx - 1, cy - r, p['hi'])
    # one crack
    x, y = rnd.randrange(10, CELL - 20), rnd.randrange(10, CELL - 20)
    for _ in range(rnd.randrange(6, 12)):
        a.set(x, y, p['sh'])
        x += rnd.choice([1, 1, 0]); y += rnd.choice([1, 0, 1])
    # grass in the joint at a corner sometimes
    if rnd.random() < 0.4:
        gx = rnd.choice([3, CELL - 6])
        for i, (dx, dy) in enumerate([(0, 0), (1, -1), (2, 0), (1, 0)]):
            a.set(gx + dx, CELL - 2 + dy, (94, 140, 62) if i % 2 else (118, 164, 78))
    return a


def curb(horizontal):
    """Kerb stones round the square, 6 art px thick, joint every 14 px."""
    w, h = (CELL, 6) if horizontal else (6, CELL)
    a = Art(w, h)
    p = CURB
    a.rect(0, 0, w - 1, h - 1, p['md'])
    if horizontal:
        a.rect(0, 0, w - 1, 0, p['hi']); a.rect(0, 1, w - 1, 1, p['lt'])
        a.rect(0, h - 1, w - 1, h - 1, p['sh']); a.rect(0, h - 2, w - 1, h - 2, p['dk'])
        for x in range(13, w, 14):
            a.rect(x, 0, x, h - 1, p['sh'])
            a.rect(x + 1, 1, x + 1, h - 2, p['lt'])
    else:
        a.rect(0, 0, 0, h - 1, p['hi']); a.rect(1, 0, 1, h - 1, p['lt'])
        a.rect(w - 1, 0, w - 1, h - 1, p['sh']); a.rect(w - 2, 0, w - 2, h - 1, p['dk'])
        for y in range(13, h, 14):
            a.rect(0, y, w - 1, y, p['sh'])
            a.rect(1, y + 1, w - 2, y + 1, p['lt'])
    return a


def corner():
    a = Art(6, 6)
    p = CURB
    a.rect(0, 0, 5, 5, p['md'])
    a.rect(0, 0, 5, 0, p['hi']); a.rect(0, 0, 0, 5, p['hi'])
    a.rect(0, 5, 5, 5, p['sh']); a.rect(5, 0, 5, 5, p['sh'])
    return a


ARROW = [
    '.....#.....',
    '....#h#....',
    '...#hmm#...',
    '..#hmmmd#..',
    '.#hmmmmmd#.',
    '#hmmmmmmmd#',
    '###hmmd####',
    '..#hmmd#...',
    '..#hmmd#...',
    '..#hmmd#...',
    '..#hddd#...',
    '..######...',
]


def arrow(direction, col):
    """Heading marker in four drawn directions (v6: no sprite rotation in the game)."""
    rows = ARROW
    if direction == 's':
        rows = rows[::-1]
    if direction in ('e', 'w'):
        rows = [''.join(r[y] for r in ARROW[::-1]) for y in range(len(ARROW[0]))]
        if direction == 'w':
            rows = [r[::-1] for r in rows]
    a = pixmap(rows, {'#': INK, 'h': col['hi'], 'm': col['md'], 'd': col['dk']})
    # light always from the top left: re-shade after turning
    for y in range(a.h):
        for x in range(a.w):
            r, g, b, al = a.px[x, y]
            if al and (r, g, b) != INK[:3]:
                up = a.px[x, y - 1] if y else T
                left = a.px[x - 1, y] if x else T
                down = a.px[x, y + 1] if y + 1 < a.h else T
                right = a.px[x + 1, y] if x + 1 < a.w else T
                tone = 'md'
                if up[:3] == INK[:3] or left[:3] == INK[:3]:
                    tone = 'hi'
                elif down[:3] == INK[:3] or right[:3] == INK[:3]:
                    tone = 'dk'
                a.set(x, y, col[tone])
    return a


def hint_frame():
    """Gold corner brackets round one cell, for the hint."""
    a = Art(CELL, CELL)
    L = 14
    for (x0, y0, sx, sy) in [(2, 2, 1, 1), (CELL - 3, 2, -1, 1), (2, CELL - 3, 1, -1), (CELL - 3, CELL - 3, -1, -1)]:
        for i in range(L):
            for t in range(3):
                a.set(x0 + sx * i, y0 + sy * t, GOLD['md' if t else 'hi'])
                a.set(x0 + sx * t, y0 + sy * i, GOLD['md' if t else 'hi'])
    a.outline()
    return a


# ---------- hud ----------
HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...']


def heart(full):
    a = Art(9, 8)
    body = (216, 50, 42) if full else (90, 58, 40)
    for y, row in enumerate(HEART):
        for x, ch in enumerate(row):
            if ch == '#':
                a.set(x + 1, y + 1, body)
    if full:
        a.set(2, 2, (255, 160, 140)); a.set(3, 2, (255, 120, 104)); a.set(2, 3, (255, 120, 104))
        for x, y in [(6, 3), (7, 3), (6, 4), (5, 5)]:
            a.set(x, y, (160, 28, 26))
    else:
        a.set(2, 2, (120, 84, 60))
    a.outline()
    return a


STAR = ['....#....', '...#h#...', '###hgg###', '#hhggggd#', '.#ggggd#.', '.#ggdgd#.', '#gd#.#dg#', '###...###']


def star(full):
    if full:
        return pixmap(STAR, {'#': INK, 'h': GOLD['hi'], 'g': GOLD['md'], 'd': GOLD['dk']})
    return pixmap(STAR, {'#': INK, 'h': (120, 96, 70), 'g': (90, 66, 46), 'd': (70, 50, 34)})


def icon_level():
    """Market awning on the heart grid (9 x 8): the level counter."""
    R, W_ = (196, 58, 34), (250, 236, 210)
    wood = (150, 100, 52)
    return pixmap([
        '#########',
        '#rrwwrrw#',
        '#rrwwrrw#',
        '#########',
        '.#.....#.',
        '.#.#k#.#.',
        '.#.#k#.#.',
        '#########',
    ], {'#': INK, 'r': R, 'w': W_, 'k': wood})


def icon_hint():
    """Lantern (12 x 12) for the hint button."""
    iron, glow, hi = (98, 98, 110), (255, 200, 96), (255, 244, 170)
    return pixmap([
        '....####....',
        '....#..#....',
        '..########..',
        '..#iiiiii#..',
        '..#gghhgg#..',
        '..#ghhhhg#..',
        '..#ghhhhg#..',
        '..#gghhgg#..',
        '..#gggggg#..',
        '..#iiiiii#..',
        '..########..',
        '............',
    ], {'#': INK, 'i': iron, 'g': glow, 'h': hi})


def icon_restart():
    """Round arrow (16 x 16) for the restart button: a thick ring open at the top right, the arrow
    head at the top end of the gap points right (clockwise), light from the top left."""
    import math
    a = Art(16, 16)
    cx, cy = 7.5, 8.5
    for y in range(16):
        for x in range(16):
            d = math.hypot(x - cx, y - cy)
            ang = math.degrees(math.atan2(cy - y, x - cx)) % 360  # 0 = right, 90 = up
            if 3.4 <= d <= 6.0 and not (ang <= 75 or ang >= 345):
                a.set(x, y, CREAM['hi'] if d < 4.0 and ang > 110 else CREAM['dk'] if 200 < ang < 340 and d > 4.6 else CREAM['md'])
    # head: triangle pointing right, its base across the ring's left end
    for i, w in enumerate([1, 2, 3, 4, 5, 4, 3, 2, 1]):
        for x in range(8, 8 + w):
            a.set(x, i - 1, CREAM['hi'] if i < 4 else CREAM['md'])
    a.outline()
    return a


def shadow(w, h):
    """Flat banded ground shadow under a piece, w x h cells (v6: no smooth blur)."""
    aw, ah = CELL * w - 12, 22 if w >= h else CELL * h - 30
    a = Art(aw, ah)
    for y in range(ah):
        for x in range(aw):
            d = ((x - (aw - 1) / 2) / (aw / 2)) ** 2 + ((y - (ah - 1) / 2) / (ah / 2)) ** 2
            if d <= 1:
                a.set(x, y, (40, 24, 16, 60 if d > 0.6 else 95))
    return a


# ---------- packing ----------
FIGURES = {
    'goose': 'goose', 'sheep': 'sheep', 'pig': 'pig', 'peasant': 'peasant', 'oxram': 'oxram',
}
FX = [f'drop_dust_{i}' for i in range(5)] + [f'fx_levelup_{i}' for i in range(4)]
PROPS = ['stall', 'barrels', 'crate', 'sacks', 'well', 'cart_hay', 'cart_empty', 'bush', 'bush2', 'hay']
TEXTURES = ['tex_grass', 'tex_dirt']


def figure_keys(manifest, fig):
    keys = []
    for pre in (f'{fig}_', f'{fig}_n_', f'{fig}_s_'):
        for pose in ('idle', 'walk'):
            i = 1
            while f'{pre}{pose}{i}' in manifest:
                # pieces walk fast (7 cells a second), every second walk frame is enough
                if pose == 'idle' or i % 2:
                    keys.append(f'{pre}{pose}{i}')
                i += 1
    return keys


def save_webp(im, name):
    # lossless WebP: same pixels as PNG at well under half the bytes
    im.save(os.path.join(DST, f'{name}.webp'), 'WEBP', lossless=True, quality=100, method=6)


def pack(name, items, frames, sheets, maxw=1024):
    """Shelf packing, 2 px gap; items: [(key, image, ax, ay)]."""
    items = sorted(items, key=lambda t: -t[1].height)
    x = y = shelf = 0
    pos = []
    for key, im, ax, ay in items:
        if x + im.width > maxw:
            x, y, shelf = 0, y + shelf + 2, 0
        pos.append((key, im, x, y, ax, ay))
        x += im.width + 2
        shelf = max(shelf, im.height)
    sheet = Image.new('RGBA', (maxw, y + shelf), T)
    used = 0
    for key, im, px, py, ax, ay in pos:
        sheet.alpha_composite(im, (px, py))
        frames[key] = [len(sheets), px, py, im.width, im.height, ax, ay]
        used = max(used, px + im.width)
    sheet = sheet.crop((0, 0, used, sheet.height))
    save_webp(sheet, name)
    sheets.append(f'{name}.webp')


def main():
    os.makedirs(DST, exist_ok=True)
    for f in os.listdir(DST):
        os.remove(os.path.join(DST, f))
    manifest = json.load(open(os.path.join(SRC, 'manifest.json')))
    frames, sheets = {}, []

    def herp(k):
        im = Image.open(os.path.join(SRC, f'{k}.png')).convert('RGBA')
        m = manifest.get(k, {})
        return (k, im, m.get('ax', im.width // 2), m.get('ay', im.height))

    for name, fig in FIGURES.items():
        pack(name, [herp(k) for k in figure_keys(manifest, fig)], frames, sheets)
    pack('props', [herp(k) for k in FX + PROPS], frames, sheets)
    for k in TEXTURES:  # textures stay single images so they tile from (0, 0)
        frames[k] = [len(sheets), 0, 0, *Image.open(os.path.join(SRC, f'{k}.png')).size, 0, 0]
        save_webp(Image.open(os.path.join(SRC, f'{k}.png')).convert('RGBA'), k)
        sheets.append(f'{k}.webp')

    own = []

    def add(k, art):
        im = art.big()
        own.append((k, im, im.width // 2, im.height // 2))

    for i in range(4):
        add(f'slab_{i}', slab(11 + i * 7))
    add('curb_h', curb(True))
    add('curb_v', curb(False))
    add('curb_c', corner())
    for d in 'nesw':
        add(f'arrow_{d}', arrow(d, CREAM))
        add(f'arrowhot_{d}', arrow(d, GOLD))
    add('hint', hint_frame())
    add('shadow_1', shadow(1, 1))
    add('shadow_h', shadow(2, 1))
    add('shadow_v', shadow(1, 2))
    add('heart', heart(True))
    add('heart_empty', heart(False))
    add('star', star(True))
    add('star_empty', star(False))
    add('icon_level', icon_level())
    add('icon_hint', icon_hint())
    add('icon_restart', icon_restart())
    pack('own', own, frames, sheets)
    # HUD icons as single files too, for <img> in the DOM
    for k in ('heart', 'heart_empty', 'star', 'star_empty', 'icon_level', 'icon_hint', 'icon_restart'):
        _, im, _, _ = next(t for t in own if t[0] == k)
        im.save(os.path.join(DST, f'{k}.png'), optimize=True)

    with open(os.path.join(DST, 'sheets.json'), 'w') as f:
        json.dump({'sheets': sheets, 'frames': frames}, f, separators=(',', ':'))
    print(f'{len(frames)} frames on {len(sheets)} sheets -> {DST}')


if __name__ == '__main__':
    main()
