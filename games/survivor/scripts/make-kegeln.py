"""Matschkegeln sprites in the HerpDerp style: drawn on a 1x art grid, ink outline, light from the
top left, then tripled with nearest neighbour (SS = 3: one art pixel is 3 world px, so the
five-column lane reads well on a phone; HerpDerp figures stay at their own SS = 2).
Hearts come from the Turmstapler set (client/stack/sprites), the ground from HerpDerp textures.

Usage: python3 scripts/make-kegeln.py   (writes client/kegeln/sprites/)
"""
import math, os, random, sys
from PIL import Image

SS = 3
OUT = (43, 26, 14, 255)
T = (0, 0, 0, 0)
WOODS = {
    'birch': dict(sh=(150, 116, 70), dk=(190, 152, 96), md=(226, 196, 140), lt=(242, 222, 176), hi=(255, 244, 214)),
    'oak': dict(sh=(74, 42, 18), dk=(110, 63, 28), md=(143, 90, 44), lt=(176, 118, 62), hi=(206, 152, 92)),
    'iron': dict(sh=(54, 58, 72), dk=(84, 90, 106), md=(120, 126, 140), lt=(156, 162, 172), hi=(204, 208, 212)),
}
MUD = dict(sh=(52, 34, 18), dk=(78, 52, 28), md=(108, 74, 40), lt=(140, 102, 60), hi=(176, 138, 88))
GOLD = dict(dk=(196, 132, 20), md=(255, 212, 58), hi=(255, 244, 170))
RED = dict(sh=(98, 16, 14), dk=(140, 26, 20), md=(186, 40, 30), lt=(222, 70, 52))
BLUE = dict(dk=(40, 70, 130), md=(70, 120, 190), lt=(110, 160, 220), hi=(150, 200, 240))
GREEN = dict(dk=(52, 92, 30), md=(92, 140, 46), hi=(150, 196, 90))


def c(rgb, a=255):
    return (*rgb[:3], a)


class Art:
    def __init__(self, w, h):
        self.im = Image.new('RGBA', (w, h), T)
        self.px = self.im.load()
        self.w, self.h = w, h

    def set(self, x, y, col):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[x, y] = c(col) if len(col) == 3 else col

    def get(self, x, y):
        return self.px[x, y] if 0 <= x < self.w and 0 <= y < self.h else T

    def rect(self, x0, y0, x1, y1, col):  # inclusive
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.set(x, y, col)

    def outline(self, col=OUT):
        """1-px outline around every opaque pixel (4-neighbour), drawn outside the shape."""
        src = [[self.px[x, y][3] > 0 for x in range(self.w)] for y in range(self.h)]
        for y in range(self.h):
            for x in range(self.w):
                if src[y][x]:
                    continue
                if any(0 <= x + dx < self.w and 0 <= y + dy < self.h and src[y + dy][x + dx]
                       for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                    self.px[x, y] = col

    def save(self, path):
        self.im.resize((self.w * SS, self.h * SS), Image.NEAREST).save(path)


def pixmap(rows, pal):
    a = Art(len(rows[0]), len(rows))
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch in pal:
                a.set(x, y, pal[ch])
    return a


def shade(p, nx, ny):
    """Tone for a surface normal (light from the top left)."""
    l = -0.6 * nx - 0.8 * ny
    return p['hi'] if l > 0.55 else p['lt'] if l > 0.2 else p['md'] if l > -0.25 else p['dk'] if l > -0.65 else p['sh']


# ---------- pins ----------
# half width of the pin per art row (top to bottom), a classic skittle: head, neck, belly, foot
PIN = [2, 3, 4, 4, 4, 3, 2, 1, 2, 3, 4, 5, 6, 6, 7, 7, 7, 6, 6, 5, 4]


def pin(p, stripe=RED, crown=False):
    prof = PIN if not crown else [w + 1 for w in PIN] + [5]
    top = 6 if crown else 0
    w = max(prof) * 2 + 3
    a = Art(w, len(prof) + top + 2)
    cx = w / 2 - 0.5
    for i, hw in enumerate(prof):
        y = i + top + 1
        for x in range(w):
            dx = (x - cx) / (hw + 0.01)
            if abs(dx) <= 1:
                ny = -0.5 if i < 4 else 0.25 if i > len(prof) - 4 else 0
                a.set(x, y, shade(p, dx, ny))
    # neck stripes
    for i in (6, 7):
        y = i + top + 1
        hw = prof[i]
        for x in range(w):
            dx = (x - cx) / (hw + 0.01)
            if abs(dx) <= 1:
                a.set(x, y, stripe['lt'] if dx < -0.3 else stripe['md'] if dx < 0.4 else stripe['dk'])
    # head shine
    a.set(int(cx) - 1, top + 2, p['hi'])
    if crown:
        y0 = 1
        for x in range(int(cx) - 4, int(cx) + 6):
            a.set(x, y0 + 4, GOLD['md']); a.set(x, y0 + 5, GOLD['dk'])
        for k, x in enumerate(range(int(cx) - 4, int(cx) + 6, 2)):
            for y in range(y0 + (0 if k % 2 == 0 else 2), y0 + 4):
                a.set(x, y, GOLD['md'])
        a.set(int(cx) - 3, y0 + 4, GOLD['hi']); a.set(int(cx), y0 + 2, RED['lt'])
    a.outline()
    return a


def pin_down(p, stripe=RED):
    """The same pin lying on its side, after it was knocked over."""
    prof = PIN
    h = max(prof) * 2 + 1
    a = Art(len(prof) + 2, h + 2)
    cy = h / 2
    for i, hw in enumerate(prof):
        x = i + 1
        for y in range(h + 2):
            dy = (y - cy) / (hw + 0.01)
            if abs(dy) <= 1:
                col = shade(p, 0, dy)
                if i in (6, 7):
                    col = stripe['lt'] if dy < -0.3 else stripe['md'] if dy < 0.4 else stripe['dk']
                a.set(x, y, col)
    a.outline()
    return a


# ---------- blocks (stumps) ----------
def stump(p, iron=False):
    """Chopping block seen from the front with the top ring showing; iron blocks get bands."""
    w, h = 19, 19
    a = Art(w + 2, h + 2)
    for y in range(h):
        for x in range(w):
            X, Y = x + 1, y + 1
            if y < 6:  # top face: rings
                d = math.hypot((x - 9) / 9.5, (y - 2.8) / 3.2)
                if d > 1:
                    continue
                ring = int(d * 4) % 2
                col = p['lt'] if ring else p['hi']
                if d > 0.86:
                    col = p['md']
            else:
                dx = (x - 9) / 9.5
                col = shade(p, dx, 0.1)
                if (x * 7 + y * 3) % 11 == 0:
                    col = p['dk']
            a.set(X, Y, col)
    # round the lower corners
    for X, Y in ((1, h), (w, h)):
        a.set(X, Y, T)
    if iron:
        band = WOODS['iron']
        for y in (9, 16):
            for x in range(1, w + 1):
                if a.get(x, y + 1)[3]:
                    a.set(x, y + 1, band['lt'] if x < 6 else band['md'] if x < 15 else band['dk'])
            a.set(3, y + 1, band['hi']); a.set(17, y + 1, band['hi'])
    a.outline()
    return a


# ---------- ball, splat, pickups ----------
def ball():
    a = Art(8, 8)
    for y in range(6):
        for x in range(6):
            dx, dy = (x - 2.5) / 2.9, (y - 2.5) / 2.9
            if dx * dx + dy * dy <= 1:
                a.set(x + 1, y + 1, shade(MUD, dx, dy))
    a.set(2, 2, MUD['hi'])
    a.outline()
    return a


def splat(frame):
    """Mud splash on a hit: a burst of drops that spreads and thins out over 4 frames."""
    rnd = random.Random(7)
    a = Art(20, 16)
    drops = [(i * 2 * math.pi / 7 + rnd.uniform(-0.3, 0.3), rnd.uniform(0.7, 1.0), rnd.choice([2, 2, 3])) for i in range(7)]
    r0 = [2.5, 4.5, 6.5, 8][frame]
    core = [4.2, 3.4, 2.2, 0][frame]
    for y in range(16):
        for x in range(20):
            if math.hypot(x - 9.5, (y - 8) * 1.3) <= core:
                a.set(x, y, MUD['md'] if y > 7 else MUD['lt'])
    for ang, k, s in drops:
        x = 9.5 + math.cos(ang) * r0 * k * 1.2
        y = 8 + math.sin(ang) * r0 * k * 0.8
        for ox in range(s):
            for oy in range(s):
                a.set(int(x) + ox, int(y) + oy, MUD['lt'] if oy == 0 and ox == 0 else MUD['md'])
    a.outline()
    return a


def bucket():
    """+1 ball pickup: a small wooden bucket brimming with mud."""
    p = WOODS['oak']
    rows = [
        '..mmmmmm..',
        '.mhlmmlmm.',
        'bbbbbbbbbb',
        '.wlwmwmwd.',
        '.wlwmwmwd.',
        '.iiiiiiii.',
        '.wlwmwmwd.',
        '..lwmwmd..',
        '..iiiiii..',
    ]
    a = pixmap(rows, {'m': MUD['md'], 'h': MUD['hi'], 'l': p['lt'], 'w': p['md'], 'd': p['dk'],
                      'b': p['sh'], 'i': WOODS['iron']['md']})
    a.set(1, 1, MUD['lt'])
    a.outline()
    return a


def chest():
    p = WOODS['oak']
    rows = [
        '.wwwwwwwww.',
        'wlllllllllw',
        'wlwwwwwwwdw',
        'iiiiigiiiii',
        'wlwwwgwwwdw',
        'wlwwwwwwwdw',
        'wlwwwwwwwdw',
        'iiiiiiiiiii',
    ]
    a = pixmap(rows, {'w': p['md'], 'l': p['lt'], 'd': p['dk'], 'i': GOLD['dk'], 'g': GOLD['hi']})
    a.outline()
    return a


def dot(col):
    a = pixmap(['.#.', '###', '.#.'], {'#': col})
    a.outline()
    return a


def warn():
    a = pixmap(['.rr.', '.rr.', '.rr.', '.rr.', '....', '.rr.'], {'r': RED['lt']})
    a.outline()
    return a


# ---------- lane ----------
LANE = dict(sh=(72, 62, 52), dk=(94, 82, 68), md=(116, 102, 84), lt=(136, 122, 102), hi=(158, 144, 122))  # weathered grey wood: brown and pale pins stand out
APPROACH = dict(sh=(92, 58, 28), dk=(112, 72, 36), md=(134, 90, 48), lt=(156, 108, 62), hi=(178, 130, 80))


def boards(p, w, h, board, seed, across=False):
    """Lane boards: planks of `board` art px with dark seams, a slight tone per plank, grain flecks,
    and staggered butt joints. Tiles seamlessly in both directions."""
    rnd = random.Random(seed)
    a = Art(w, h)
    n = (h if across else w) // board
    tones = [rnd.choice(['md', 'md', 'lt', 'dk']) for _ in range(n)]
    joints = [rnd.randrange(0, w if across else h) for _ in range(n)]
    for y in range(h):
        for x in range(w):
            u, v = (y, x) if across else (x, y)          # u across the planks, v along them
            i, k = u // board, u % board
            col = p[tones[i]]
            if k == board - 1:
                col = p['sh']                            # seam
            elif k == 0:
                col = p['hi'] if tones[i] == 'lt' else p['lt']  # light catches the plank edge
            elif (v * 7 + u * 13 + i * 5) % 17 == 0:
                col = p['dk']                            # grain
            if v == joints[i] and k != board - 1:
                col = p['sh']                            # butt joint
            a.set(x, y, col)
    return a


def lane_tile():
    return boards(LANE, 32, 32, 4, 11)


def approach_tile():
    return boards(APPROACH, 32, 32, 4, 23, across=True)


def gutter():
    """Dark channel along the inside of each rail (2 art px), tiles vertically."""
    a = Art(2, 8)
    for y in range(8):
        a.set(0, y, (58, 36, 18)); a.set(1, y, (86, 56, 28) if y % 4 else (70, 44, 22))
    return a


def rail(vertical):
    """Side rail (4 art px) or back board (5 art px) in dark oak; tiles along its length (32 art px)."""
    p = WOODS['oak']
    L, W = 32, 4 if vertical else 5
    a = Art(W if vertical else L, L if vertical else W)
    for i in range(L):
        for j in range(W):
            col = [p['hi'], p['lt'], p['md'], p['dk'], p['sh']][min(j, 4)] if not vertical else [p['lt'], p['md'], p['md'], p['sh']][j]
            if i % 16 == 15 and 0 < j < W - 1:
                col = p['sh']                            # plank joint
            if vertical:
                a.set(j, i, col)
            else:
                a.set(i, j, col)
    return a


def post():
    """Corner post where the back board meets a side rail: a square oak cap with an iron nail."""
    p = WOODS['oak']
    a = Art(6, 6)
    for y in range(6):
        for x in range(6):
            a.set(x, y, p['hi'] if (x == 0 or y == 0) else p['sh'] if (x == 5 or y == 5) else p['md'])
    a.set(2, 2, WOODS['iron']['lt']); a.set(3, 3, WOODS['iron']['dk']); a.set(3, 2, WOODS['iron']['md']); a.set(2, 3, WOODS['iron']['md'])
    out = Art(8, 8)
    out.im.paste(a.im, (1, 1)); out.px = out.im.load(); out.outline()
    return out


def pit_shadow():
    """Shadow the back board casts on the lane (2 art px), tiles horizontally."""
    a = Art(8, 2)
    for x in range(8):
        a.set(x, 0, (40, 24, 10, 150)); a.set(x, 1, (40, 24, 10, 70))
    return a


def arrow():
    """Painted aiming arrow on the boards, like on a real lane."""
    a = pixmap(['..#..', '.#r#.', '#rrr#', '.....'], {'#': (60, 30, 16), 'r': (196, 72, 44)})
    return a


def foul_line():
    """Throw line across the lane: a painted strip, tiles horizontally (32 art px)."""
    a = Art(32, 3)
    for x in range(32):
        a.set(x, 0, RED['lt']); a.set(x, 1, RED['md'] if x % 16 else RED['dk']); a.set(x, 2, RED['sh'])
    return a


def shadow(w):
    a = Art(w, 5)
    for y in range(5):
        for x in range(w):
            if ((x - w / 2 + 0.5) / (w / 2)) ** 2 + ((y - 2) / 2.5) ** 2 <= 1:
                a.set(x, y, (20, 12, 4, 90))
    return a


# ---------- hud icons (9 x 8, like the hearts) ----------
def icon_round():
    p = WOODS['birch']
    return pixmap([
        '...###...',
        '..#hl##..',
        '...#r#...',
        '..#hlm#..',
        '.#hlmmd#.',
        '.#llmmd#.',
        '..#lmd#..',
        '..#####..',
    ], {'#': OUT, 'h': p['hi'], 'l': p['lt'], 'm': p['md'], 'd': p['dk'], 'r': RED['md']})


def icon_points():
    return pixmap([
        '....#....',
        '...#h#...',
        '###hgg###',
        '#hhggggd#',
        '.#ggggd#.',
        '.#ggdgd#.',
        '#gd#.#dg#',
        '###...###',
    ], {'#': OUT, 'h': GOLD['hi'], 'g': GOLD['md'], 'd': GOLD['dk']})


# ---------- perk icons (12 x 12) ----------
PAL = {'#': OUT, 'h': MUD['hi'], 'l': MUD['lt'], 'm': MUD['md'], 'd': MUD['dk'],
       'g': GOLD['md'], 'G': GOLD['hi'], 'o': GOLD['dk'], 'r': RED['md'], 'R': RED['lt'], 'k': RED['dk'],
       'i': WOODS['iron']['lt'], 'I': WOODS['iron']['dk'], 'w': WOODS['oak']['md'], 'W': WOODS['oak']['lt'], 'x': WOODS['oak']['dk'],
       'b': BLUE['md'], 'B': BLUE['hi'], 'v': GREEN['md'], 'V': GREEN['hi'], 'n': GREEN['dk']}
PERK_ART = {
    'more': [
        '............',
        '..####......',
        '.#hlm#..##..',
        '.#lmd#..#g#.',
        '..####.##g##',
        '.......#ggg#',
        '..####.##g##',
        '.#hlm#..#g#.',
        '.#lmd#..##..',
        '..####......',
        '............',
        '............'],
    'heavy': [
        '....####....',
        '...#iiI#....',
        '..########..',
        '.#hllmmmd#..',
        '#hlmmmmmmd#.',
        '#lmmmmmmmd#.',
        '#mmmmmmmdd#.',
        '#mmmmmmddd#.',
        '.#mmmddddd#.',
        '..#dddddd#..',
        '...######...',
        '............'],
    'splash': [
        '..#......#..',
        '.#m#..#.#m#.',
        '..#..#m#.#..',
        '......#.....',
        '.#..####..#.',
        '#m##hlmm##m#',
        '.#.#lmmmd#.#',
        '...#mmmdd#..',
        '.#..####..#.',
        '#m#......#m#',
        '.#...#m#..#.',
        '......#.....'],
    'pierce': [
        '............',
        '.......##...',
        '......#WW#..',
        '..##..#Wxx#.',
        '.#hl#.#Wx#..',
        '#lmmd###x#..',
        '#mmmd#.##...',
        '.#dd#..##...',
        '..##..#Wx#..',
        '......#Wxx#.',
        '.......##...',
        '............'],
    'bank': [
        '##..........',
        'wx#.........',
        'wx#.....##..',
        'wx#....#hm#.',
        'wx#..#.#md#.',
        'wx#.#g#.##..',
        'wx##g#......',
        'wx#.#g#.....',
        'wx#..#g#....',
        'wx#...#g#...',
        'wx#....#....',
        '##..........'],
    'crit': [
        '.....##.....',
        '....#GG#....',
        '.#..#gg#..#.',
        '#G#.#gg#.#G#',
        '.#g#.##.#g#.',
        '..#..##..#..',
        '##..#rR#..##',
        '#gg#rRRr#gg#',
        '##..#rr#..##',
        '..#..##..#..',
        '.#g#....#g#.',
        '..#......#..'],
    'heart': [
        '............',
        '..###..###..',
        '.#RRr##rrr#.',
        '#RRrrrrrrrk#',
        '#Rrrrrrrrrk#',
        '#rrrrrrrrkk#',
        '.#rrrrrrkk#.',
        '..#rrrrkk#..',
        '...#rrkk#...',
        '....#kk#....',
        '.....##.....',
        '............'],
    'shovel': [
        '.........##.',
        '........#Wx#',
        '.......#Wx#.',
        '......#Wx#..',
        '.....#Wx#...',
        '..##.#x#....',
        '.#ii##I#....',
        '#iiiiI#.....',
        '#iiiII#.....',
        '#iiII#......',
        '.#II#.......',
        '..##........'],
    'mire': [
        '............',
        '...######...',
        '..#vVvvvn#..',
        '.#vVvvvvnn#.',
        '..#vvvvnn#..',
        '...######...',
        '.##.##.##.##',
        '#hm#ml#hm#ml',
        '#mmddmmmddmm',
        '#dmmmmddmmmd',
        '.#ddddddddd#',
        '..#########.'],
}


def perk_icon(name):
    return pixmap(PERK_ART[name], PAL)


def main(out):
    os.makedirs(out, exist_ok=True)
    for name, p in WOODS.items():
        stripe = BLUE if name == 'iron' else RED
        pin(p, stripe).save(f'{out}/pin_{name}.png')
        pin_down(p, stripe).save(f'{out}/pin_{name}_down.png')
    pin(WOODS['oak'], RED, crown=True).save(f'{out}/king.png')
    pin_down(WOODS['oak'], RED).save(f'{out}/king_down.png')
    stump(WOODS['oak']).save(f'{out}/block_wood.png')
    stump(WOODS['oak'], iron=True).save(f'{out}/block_iron.png')
    ball().save(f'{out}/ball.png')
    for f in range(4):
        splat(f).save(f'{out}/splat_{f}.png')
    bucket().save(f'{out}/bucket.png')
    chest().save(f'{out}/chest.png')
    dot((255, 246, 220)).save(f'{out}/dot.png')
    warn().save(f'{out}/warn.png')
    lane_tile().save(f'{out}/lane.png')
    approach_tile().save(f'{out}/approach.png')
    gutter().save(f'{out}/gutter.png')
    post().save(f'{out}/post.png')
    pit_shadow().save(f'{out}/pit.png')
    arrow().save(f'{out}/arrow.png')
    rail(True).save(f'{out}/rail_v.png')
    rail(False).save(f'{out}/rail_h.png')
    foul_line().save(f'{out}/foul.png')
    shadow(14).save(f'{out}/shadow.png')
    shadow(22).save(f'{out}/shadow_wide.png')
    icon_round().save(f'{out}/icon_round.png')
    icon_points().save(f'{out}/icon_points.png')
    for k in PERK_ART:
        perk_icon(k).save(f'{out}/perk_{k}.png')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'client/kegeln/sprites')
