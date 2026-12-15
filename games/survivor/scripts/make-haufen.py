"""Own HerpDerp-style sprites for Bauernhaufen (06.11.2026: nothing drawn in code,
every game gets its own sprites in the HerpDerp style).

Usage: python3 scripts/make-haufen.py
Writes client/haufen/sprites/*.png and client/haufen/sprites.js (anchor per sprite, plus the
HerpDerp sprites the game borrows from client/assets/herpderp/manifest.json).
Same rules as scripts/make-hops.py: art pixels drawn at 2x, dark 1 px outline, three-tone
shading, no smooth gradients.
"""
import json
import math
import os
import shutil
import subprocess

from PIL import Image, ImageDraw

DST = 'client/haufen/sprites'
HD = 'client/assets/herpderp'
SS = 2
OUTLINE = (40, 24, 16, 255)

WOOD = [(70, 40, 18, 255), (112, 70, 34, 255), (150, 100, 52, 255), (186, 136, 78, 255)]
STONE = [(78, 74, 70, 255), (122, 116, 108, 255), (162, 156, 146, 255), (198, 192, 180, 255)]
GOLD = [(122, 78, 16, 255), (196, 140, 32, 255), (246, 200, 70, 255), (255, 240, 160, 255)]
BLUE = [(26, 50, 120, 255), (44, 88, 176, 255), (76, 130, 222, 255), (150, 192, 250, 255)]
RED = [(110, 22, 18, 255), (168, 40, 30, 255), (214, 72, 50, 255), (246, 140, 110, 255)]
GREEN = [(30, 72, 26, 255), (52, 116, 40, 255), (92, 160, 60, 255), (160, 210, 110, 255)]
HAY = [(120, 82, 22, 255), (178, 130, 40, 255), (222, 180, 70, 255), (246, 224, 140, 255)]

meta = {}


def outline(img, col=OUTLINE):
    src, out = img.load(), img.copy()
    dst = out.load()
    for y in range(img.height):
        for x in range(img.width):
            if src[x, y][3]:
                continue
            if any(0 <= x + dx < img.width and 0 <= y + dy < img.height and src[x + dx, y + dy][3] > 160
                   for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                dst[x, y] = col
    return out


def save(key, img, ax, ay):
    """img and anchors in art pixels; the file is 2x, so 1 art px = 1 world unit at scale 1."""
    big = img.resize((img.width * SS, img.height * SS), Image.NEAREST)
    big.save(os.path.join(DST, f'{key}.png'), optimize=True)
    meta[key] = [f'sprites/{key}.png', ax * SS, ay * SS, SS]


def post(d, x, top, bottom):
    """Wooden gate post on a stone foot, 8 art px wide."""
    d.rectangle([x, top, x + 7, bottom - 6], fill=WOOD[1])
    d.rectangle([x, top, x + 1, bottom - 6], fill=WOOD[2])
    d.rectangle([x + 6, top, x + 7, bottom - 6], fill=WOOD[0])
    for yy in range(top + 6, bottom - 8, 9):  # wood grain
        d.line([x + 3, yy, x + 3, yy + 3], fill=WOOD[0])
    d.rectangle([x - 2, bottom - 7, x + 9, bottom], fill=STONE[1])
    d.rectangle([x - 2, bottom - 7, x + 9, bottom - 6], fill=STONE[3])
    d.line([x + 7, bottom - 5, x + 9, bottom - 5], fill=STONE[0])
    d.line([x + 3, bottom - 4, x + 3, bottom], fill=STONE[0])
    # gold knob on top
    d.rectangle([x + 1, top - 4, x + 6, top], fill=GOLD[1])
    d.rectangle([x + 2, top - 5, x + 5, top - 4], fill=GOLD[2])
    d.point([x + 2, top - 3], fill=GOLD[3])


def gate(key, C):
    """Gate the mob runs through: two posts, a beam, a banner for the number and a coloured light
    sheet below. 140 x 74 art px, anchor bottom centre. The number is text drawn by the game."""
    W, H = 140, 76
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    top, bottom = 10, H - 1
    # light sheet: vertical bands, see-through
    sheet = Image.new('RGBA', (W, H))
    sd = ImageDraw.Draw(sheet)
    for x in range(10, W - 10):
        c = C[2] if (x // 3) % 4 == 0 else C[1]
        a = 92 if (x // 3) % 4 == 0 else 64
        sd.line([x, top + 22, x, bottom - 3], fill=c[:3] + (a,))
    for y in range(top + 30, bottom - 3, 7):  # rising glints
        for x in range(14 + (y * 7) % 11, W - 14, 23):
            sd.point([x, y], fill=C[3][:3] + (140,))
    img.alpha_composite(sheet)
    # beam
    d.rectangle([4, top, W - 5, top + 5], fill=WOOD[1])
    d.line([4, top, W - 5, top], fill=WOOD[3])
    d.line([4, top + 5, W - 5, top + 5], fill=WOOD[0])
    post(d, 2, top - 1, bottom)
    post(d, W - 10, top - 1, bottom)
    # banner: cloth with a darker hem and three swallow tails
    bx0, bx1, by0, by1 = 16, W - 17, top + 4, top + 26
    d.rectangle([bx0, by0, bx1, by1], fill=C[1])
    d.rectangle([bx0, by0, bx1, by0 + 2], fill=C[0])
    d.rectangle([bx0 + 2, by0 + 4, bx1 - 2, by0 + 5], fill=C[2])
    d.rectangle([bx0, by0, bx0 + 1, by1], fill=C[2])
    d.rectangle([bx1 - 1, by0, bx1, by1], fill=C[0])
    for i in range(3):
        cx = bx0 + (bx1 - bx0) * (i + 0.5) / 3
        d.polygon([(cx - 8, by1), (cx + 8, by1), (cx, by1 + 6)], fill=C[1])
        d.line([cx - 7, by1 + 1, cx, by1 + 6], fill=C[0])
    # gold trim along the banner bottom
    for x in range(bx0 + 2, bx1 - 1, 4):
        d.point([x, by1 - 2], fill=GOLD[2])
    # banner rings on the beam
    for x in range(bx0 + 4, bx1, 18):
        d.rectangle([x, top + 2, x + 2, top + 5], fill=GOLD[1])
    save(key, outline(img), W // 2, bottom)
    meta[key].append({'label': [W // 2 * SS, (by0 + by1) // 2 * SS]})


def shadow():
    img = Image.new('RGBA', (20, 8))
    d = ImageDraw.Draw(img)
    d.ellipse([0, 0, 19, 7], fill=(20, 12, 4, 90))
    d.ellipse([3, 1, 16, 6], fill=(20, 12, 4, 120))
    save('shadow', img, 10, 4)


def star(key, full, n=18):
    img = Image.new('RGBA', (n, n))
    d = ImageDraw.Draw(img)
    f = n / 18
    pts = []
    for i in range(10):
        a = -math.pi / 2 + i * math.pi / 5
        r = (8.4 if i % 2 == 0 else 3.6) * f
        pts.append((n / 2 + math.cos(a) * r, n / 2 + 0.5 + math.sin(a) * r))
    q = lambda pts: [(x * f, y * f) for x, y in pts]
    if full:
        d.polygon(pts, fill=GOLD[1])
        d.polygon(q([(9, 3), (11, 8), (9, 11), (6, 8)]), fill=GOLD[2])
        d.point(q([(8, 5)]), fill=GOLD[3])
        d.point(q([(12, 13)]), fill=GOLD[0])
    else:
        d.polygon(pts, fill=(84, 58, 36, 255))
        d.polygon(q([(9, 5), (10, 8), (9, 10), (8, 8)]), fill=(110, 78, 50, 255))
    save(key, outline(img), n // 2, n // 2)


def icon_mob():
    """HUD icon: the HerpDerp peasant shrunk to the 32 px icon box of icon_star (premultiplied
    Lanczos, hard alpha: no light fringe when the browser shows it on the wood tab)."""
    im = Image.open(os.path.join(HD, 'peasant_s_idle1.png')).convert('RGBA')
    im = im.crop(im.getbbox())
    side = max(im.size)
    sq = Image.new('RGBA', (side, side))
    sq.paste(im, ((side - im.width) // 2, side - im.height))
    v = outline(lod_hq(sq, (30, 30)).crop((-1, -1, 31, 31)))
    v.save(os.path.join(DST, 'icon_mob.png'), optimize=True)
    meta['icon_mob'] = ['sprites/icon_mob.png', 16, 16, 1]


def flag(i):
    """The peasants' banner planted on the taken castle: pitchfork on green, two wave frames."""
    W, H = 34, 46
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    d.rectangle([2, 2, 3, H - 1], fill=WOOD[1])
    d.point([2, 2], fill=WOOD[3])
    d.rectangle([1, 0, 4, 2], fill=GOLD[1])
    pts = []
    for x in range(4, W - 1):
        w = math.sin((x - 4) / 7 + i * math.pi) * 1.6 * (x - 4) / (W - 5)
        pts.append((x, 4 + w))
    bot = [(x, y + 17) for x, y in pts[::-1]]
    d.polygon(pts + bot, fill=GREEN[1])
    for x, y in pts[::2]:
        d.point([x, y + 1], fill=GREEN[2])
    for x, y in bot[::2]:
        d.point([x, y - 1], fill=GREEN[0])
    # pitchfork mark
    m = len(pts) // 2
    cx, cy = pts[m][0], pts[m][1] + 8
    d.line([cx, cy - 3, cx, cy + 6], fill=HAY[3])
    for dx in (-3, 0, 3):
        d.line([cx + dx, cy - 5, cx + dx, cy - 2], fill=HAY[3])
    d.line([cx - 3, cy - 2, cx + 3, cy - 2], fill=HAY[3])
    save(f'flag_{i}', outline(img), 3, H - 1)


def bale(i):
    """Round hay bale rolling across the road, face on: straw spiral in three tones, frayed rim,
    four roll frames (the spiral and the stray straws turn)."""
    S = 34
    img = Image.new('RGBA', (S, S))
    d = ImageDraw.Draw(img)
    c = (S - 1) / 2
    R = 14
    rot = i * math.pi / 8
    # frayed rim: straws poking out all round
    for k in range(28):
        a = rot + k * 2 * math.pi / 28 + (k % 3) * 0.05
        r0, r1 = R - 1, R + 1.5 + (k * 7 % 3)
        d.line([c + math.cos(a) * r0, c + math.sin(a) * r0, c + math.cos(a) * r1, c + math.sin(a) * r1],
               fill=HAY[2] if k % 2 else HAY[1])
    d.ellipse([c - R, c - R, c + R, c + R], fill=HAY[1])
    d.ellipse([c - R + 1, c - R + 1, c + R - 2, c + R - 2], fill=HAY[2])
    # spiral of darker straw from the core outwards
    pts = []
    for t in range(0, 220):
        u = t / 220
        a = rot + u * 2 * math.pi * 3.2
        r = 1.5 + u * (R - 3)
        pts.append((c + math.cos(a) * r, c + math.sin(a) * r))
    d.line(pts, fill=HAY[0], width=1)
    # sun on the upper left, shade lower right
    d.arc([c - R + 1, c - R + 1, c + R - 1, c + R - 1], 190, 280, fill=HAY[3], width=2)
    d.arc([c - R, c - R, c + R, c + R], 10, 120, fill=HAY[0], width=2)
    # stray straw strokes on the face
    for k in range(5):
        a = rot * 1.5 + k * 1.3
        r = 4 + (k * 5) % 8
        x, y = c + math.cos(a) * r, c + math.sin(a) * r
        d.line([x, y, x + math.cos(a + 1.4) * 3, y + math.sin(a + 1.4) * 3], fill=HAY[3])
    d.point([c, c], fill=HAY[0])
    save(f'bale_{i}', outline(img), S // 2, S - 1)


MUD = [(58, 36, 18, 255), (86, 56, 28, 255), (112, 76, 40, 255), (140, 100, 58, 255)]


def mud():
    """Mud hole lying flat on one half of the road: lumpy rim, wet dark middle, two puddle glints.
    Ground decal, so the outline is dark mud, not ink."""
    W, H = 132, 50
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    cx, cy = (W - 1) / 2, (H - 1) / 2
    # lumpy rim: a ring of overlapping blobs
    for k in range(26):
        a = k * 2 * math.pi / 26
        r = 6 + (k * 7 % 5)
        x, y = cx + math.cos(a) * (cx - 10), cy + math.sin(a) * (cy - 8)
        d.ellipse([x - r, y - r * 0.7, x + r, y + r * 0.7], fill=MUD[2])
    d.ellipse([8, 6, W - 9, H - 7], fill=MUD[2])
    d.ellipse([16, 10, W - 17, H - 11], fill=MUD[1])
    d.ellipse([30, 15, W - 31, H - 16], fill=MUD[0])
    # light lip on the upper rim, clods on the lower one
    d.arc([8, 6, W - 9, H - 7], 200, 340, fill=MUD[3], width=2)
    for x, y in ((22, 38), (46, 42), (90, 41), (112, 34), (18, 14), (104, 10)):
        d.rectangle([x, y, x + 3, y + 2], fill=MUD[3])
        d.point([x + 3, y + 2], fill=MUD[0])
    # wet glints
    d.line([46, 20, 58, 20], fill=(150, 132, 104, 255))
    d.line([50, 21, 54, 21], fill=(196, 180, 150, 255))
    d.line([76, 30, 84, 30], fill=(150, 132, 104, 255))
    # straw bits
    for x, y, dx in ((36, 26, 4), (88, 22, -4), (66, 34, 3)):
        d.line([x, y, x + dx, y - 1], fill=HAY[2])
    save('mud', outline(img, (44, 26, 12, 255)), W // 2, H // 2)


# --- pixel digits: numbers on gates, above the mob and the squads are sprites, not font text ---
GLYPHS = {
    '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
    '1': ['..#..', '.##..', '#.#..', '..#..', '..#..', '..#..', '#####'],
    '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
    '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
    '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
    '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
    '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
    '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
    '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
    '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
    '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
    '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
    'x': ['.....', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '.....'],
    '/': ['.....', '..#..', '.....', '#####', '.....', '..#..', '.....'],
}
FONT_COLORS = {
    'cream': [(170, 140, 96, 255), (255, 246, 220, 255), (255, 255, 255, 255)],
    'gold': [(168, 96, 16, 255), (255, 204, 60, 255), (255, 240, 150, 255)],
    'red': [(150, 30, 20, 255), (255, 110, 80, 255), (255, 190, 160, 255)],
    'green': [(40, 110, 30, 255), (140, 220, 90, 255), (210, 255, 170, 255)],
}


def font(name, C):
    """One sheet per colour: glyphs 2 art px per bitmap pixel, bevel light on top, dark bottom,
    thick dark outline. meta extra: glyph order and cell width in file px."""
    order = list(GLYPHS)
    cw, ch = 5 * 2 + 4, 7 * 2 + 5  # art px per cell incl. outline and drop shadow
    sheet = Image.new('RGBA', (cw * len(order), ch))
    for gi, g in enumerate(order):
        cell = Image.new('RGBA', (cw, ch))
        d = ImageDraw.Draw(cell)
        for y, row in enumerate(GLYPHS[g]):
            for x, c in enumerate(row):
                if c != '#':
                    continue
                X, Y = 2 + x * 2, 2 + y * 2
                d.rectangle([X, Y, X + 1, Y + 1], fill=C[1])
                if y <= 1:
                    d.rectangle([X, Y, X + 1, Y], fill=C[2])
                if y >= 5:
                    d.rectangle([X, Y + 1, X + 1, Y + 1], fill=C[0])
        cell = outline(cell)
        cell = outline(cell)  # 2 px outline reads on grass and on the crowd
        shadow_ = Image.new('RGBA', (cw, ch))
        a = cell.split()[3]
        shadow_.paste((20, 12, 4, 150), (0, 1), a.crop((0, 0, cw, ch - 1)))
        shadow_.alpha_composite(cell)
        sheet.alpha_composite(shadow_, (gi * cw, 0))
    big = sheet.resize((sheet.width * SS, sheet.height * SS), Image.NEAREST)
    big.save(os.path.join(DST, f'font_{name}.png'), optimize=True)
    meta[f'font_{name}'] = [f'sprites/font_{name}.png', 0, 0, SS, {'order': ''.join(order), 'cw': cw * SS, 'ch': ch * SS}]


GRASS = [(40, 120, 4, 255), (85, 183, 2, 255), (130, 212, 40, 255)]
DIRT_EDGE = (124, 72, 28, 255)


def edge():
    """Grass fringe over the dirt so the road and the castle square do not end in a hard line.
    edge_v: 14 x 32 art px, grass on the left, tufts reaching right; tiles vertically.
    edge_h: 32 x 14, grass on top, tufts reaching down; tiles horizontally."""
    import random
    rnd = random.Random(3)
    W, H = 22, 32
    img = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(img)
    # trodden rim on the dirt, a shade darker, wavy
    for y in range(H):
        x = 9 + round(3 * math.sin(y / 32 * 2 * math.pi * 2))
        d.line([x, y, x + 2, y], fill=DIRT_EDGE)
    # leafy clumps hanging over the rim: uneven reach so the edge is bumpy, dark rim on the dirt side
    clumps = [(y + rnd.uniform(-1, 1), rnd.choice([3, 5, 8, 10, 12]), rnd.uniform(2.6, 4.6)) for y in range(0, H, 6)]
    for dy in (0, H, -H):  # wrap so the strip tiles
        for cy, reach, r in clumps:
            cx = reach - r
            d.ellipse([cx - r, cy + dy - r, cx + r + 1, cy + dy + r + 1], fill=GRASS[0])
    for dy in (0, H, -H):
        for cy, reach, r in clumps:
            cx = reach - r
            d.ellipse([cx - r, cy + dy - r, cx + r, cy + dy + r - 0.5], fill=GRASS[1])
            d.point([cx - 1, cy + dy - r * 0.5], fill=GRASS[2])
            d.point([cx + r * 0.4, cy + dy - r * 0.6], fill=GRASS[2])
    for y in range(2, H, 8):  # single blades on the dirt
        x = rnd.randint(12, 17)
        d.line([x, y, x, y + 2], fill=GRASS[1])
        d.point([x - 1, y + 1], fill=GRASS[0])
        d.point([x + 1, y], fill=GRASS[2])
    d.rectangle([0, 0, 4, H - 1], fill=GRASS[1])
    save('edge_v', img, 0, 0)
    imgh = img.rotate(90, expand=True)  # grass on the bottom: flip to put it on top
    imgh = imgh.transpose(Image.FLIP_TOP_BOTTOM)
    save('edge_h', imgh, 0, 0)


# HerpDerp sprites the game borrows (frames listed by prefix and count).
BORROW = {
    'peasant_n_walk': range(1, 9), 'peasant_s_idle': range(1, 5), 'peasant_dead': range(1, 6),
    'peasant_attack': range(1, 7),
    'landsknecht_s_idle': range(1, 5), 'landsknecht_attack': range(1, 7), 'landsknecht_dead': range(1, 5),
    'raubritter_s_idle': range(1, 5), 'raubritter_attack': range(1, 7), 'raubritter_dead': range(1, 6),
    'blackKnight_s_idle': range(1, 5), 'blackKnight_attack': range(1, 7), 'blackKnight_dead': range(1, 5),
    'pig_walk': range(1, 10),
    'wolf_walk': range(1, 9), 'wolf_dead': range(1, 5),
    'robin_attack': range(1, 7), 'robin_dead': range(1, 6),
    'proj_arrow_': range(0, 4), 'fx_hit_': range(0, 5), 'fx_smash_': range(0, 5), 'drop_dust_': range(0, 5),
    'fx_levelup_': range(0, 5), 'proj_coin_': range(0, 4),
}
SINGLE = ['fence', 'hay', 'oak', 'oak2', 'pine', 'bush', 'bush2', 'rock', 'boulder', 'cart_hay', 'woodpile',
          'sacks', 'barrels', 'tex_grass', 'tex_lush', 'tex_dirt', 'tex_cobble', 'tex_hay',
          'chest', 'house_a', 'house_b', 'house_c', 'well', 'stall', 'hedge', 'sheep_eat1', 'sheep_idle1',
          'camp_tent']


def borrow():
    man = json.load(open(os.path.join(HD, 'manifest.json')))
    keys = [f'{p}{i}' for p, r in BORROW.items() for i in r] + SINGLE
    for k in keys:
        m = man.get(k)
        if not os.path.exists(os.path.join(HD, f'{k}.png')):
            raise SystemExit(f'missing HerpDerp sprite {k}')
        if m is None or 'ax' not in m:  # textures
            meta[k] = [f'../assets/herpderp/{k}.png', 0, 0, 1]
        else:
            meta[k] = [f'../assets/herpderp/{k}.png', m['ax'], m['ay'], m.get('ss', 2)]


# Regions (file pixels) of keep.png that hold the banner on the main spire. The game clears them
# in the browser for the taken castle (keep_bare), so only one castle image is shipped.
BANNER_CLEAR = [[495, 0, 612, 70], [545, 70, 612, 76]]  # [x0, y0, x1, y1): pole and banner; outline specks right of the roof


def keep():
    """Castle from Siege (assets/herpderp/keep.png, iso, 2x) as one lossless WebP next to the game
    (35% smaller than the PNG). Taken castle: the same image without the banner on the main spire,
    the game plants the peasants' flag there (SPIRE in haufen.js) and clears BANNER_CLEAR itself."""
    src = os.path.join(HD, 'keep.png')
    im = Image.open(src).convert('RGBA')
    im.save(os.path.join(DST, 'keep.webp'), 'WEBP', lossless=True, quality=100, method=6)
    meta['keep'] = ['sprites/keep.webp', 522, 656, 2]
    meta['keep_bare'] = ['sprites/keep.webp', 522, 656, 2, {'of': 'keep', 'clear': BANNER_CLEAR}]


def lod_hq(im, size=None):
    """Premultiplied Lanczos halving with hard alpha (used for the mob icon; the in-game 1x images
    use the same rule in client/haufen/lod.js)."""
    import numpy as np
    a = np.array(im.convert('RGBA')).astype(np.float32)
    W, H = size or (max(1, round(im.width / 2)), max(1, round(im.height / 2)))
    al = a[..., 3] / 255
    chans = [a[..., i] * al for i in range(3)] + [a[..., 3]]
    r = [np.array(Image.fromarray(c, 'F').resize((W, H), Image.LANCZOS)) for c in chans]
    A = np.clip(r[3], 0, 255) / 255
    rgb = np.stack(r[:3], -1) / np.maximum(A, 1e-3)[..., None]
    keep = A > 0.5
    out = np.zeros((H, W, 4), np.uint8)
    out[..., :3] = np.where(keep[..., None], np.clip(rgb, 0, 255), 0).astype(np.uint8)
    out[..., 3] = keep * 255
    return Image.fromarray(out, 'RGBA')


# --- zoom-step variants (HerpDerp v6, siege/scripts/lod.py): every sprite drawn in the world gets
# a 1x image so the game blits it at whole device pixels instead of letting the browser shrink
# the 2x image. The game builds the 1x images itself while loading (client/haufen/lod.js: doubled
# pixel art -> every second pixel, everything else -> premultiplied Lanczos with hard alpha, the
# same result lod.py gave) instead of loading 162 more files. Here we only mark the sprites and
# give the 1x anchor (Python rounding, as the files had it).
LOD_SKIP = ('tex_', 'font_', 'edge_', 'star', 'icon_')  # textures, HUD-like digits and screen images stay as they are


def lod():
    for key, m in meta.items():
        if key.startswith(LOD_SKIP) or m[3] != 2:
            continue
        if len(m) == 4:
            m.append({})
        m[4]['lod'] = [round(m[1] / 2), round(m[2] / 2)]


def main():
    os.makedirs(DST, exist_ok=True)
    gate('gate_good', BLUE)
    gate('gate_bad', RED)
    shadow()
    star('star', True)
    star('star_empty', False)
    star('icon_star', True, 16)
    icon_mob()
    for i in range(2):
        flag(i)
    for i in range(4):
        bale(i)
    for k, c in FONT_COLORS.items():
        font(k, c)
    mud()
    edge()
    keep()
    borrow()
    lod()
    with open('client/haufen/sprites.js', 'w') as f:
        f.write('// Generated by scripts/make-haufen.py: key -> [file, anchorX, anchorY, supersampling, extra].\n')
        f.write('export const SPR = {' + ',\n'.join(f'{json.dumps(k)}:{json.dumps(v, separators=(",", ":"))}' for k, v in meta.items()) + '};\n')
    print(f'{len(meta)} sprites')


if __name__ == '__main__':
    main()
