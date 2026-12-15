"""Turmstapler sprites in the HerpDerp style: drawn on a 1x art grid, ink outline, light from the
top left, then doubled with nearest neighbour (SS = 2, like every HerpDerp sprite).

Usage: python3 scripts/make-stack.py   (writes client/stack/sprites/)
"""
import math, os, random, sys
from PIL import Image

SS = 2
OUT = (43, 26, 14, 255)
T = (0, 0, 0, 0)
STONES = {
    'grey': dict(sh=(92, 96, 112), dk=(122, 127, 141), md=(148, 151, 159), lt=(171, 174, 178), hi=(199, 201, 202), mo=(74, 76, 90)),
    'sand': dict(sh=(118, 92, 66), dk=(150, 122, 88), md=(182, 158, 116), lt=(205, 185, 143), hi=(231, 214, 172), mo=(94, 72, 50)),
}
WOOD = dict(sh=(74, 42, 18), dk=(110, 63, 28), md=(143, 90, 44), lt=(170, 112, 58), hi=(196, 140, 78))
GOLD = dict(dk=(196, 132, 20), md=(255, 212, 58), hi=(255, 244, 170))
RED = dict(sh=(98, 16, 14), dk=(140, 26, 20), md=(186, 40, 30), lt=(222, 70, 52))
GLASS = dict(dk=(214, 136, 44), md=(255, 200, 96), hi=(255, 236, 170))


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


# ---------- castle blocks ----------
BW, BH = 56, 20  # art px; the game draws them at 112 x 40


def brick_body(a, p, ox, oy, w, h, seed):
    """Stone courses: three rows of shaded bricks, 1-px mortar joints, running bond.
    Joints are fixed per row so no row ends in a sliver narrower than half a brick."""
    rnd = random.Random(seed)
    a.rect(ox, oy, ox + w - 1, oy + h - 1, p['mo'])
    # (top, bottom) of each course inside the body; last course keeps one row for the shadow line
    rows = [(0, 4), (6, 10), (12, h - 2)]
    joints = [[14, 28, 41], [7, 21, 34, 47]]  # x of the vertical joints, relative to ox (w = 54)
    for ri, (y0, y1) in enumerate(rows):
        edges = [-1] + joints[ri % 2] + [w]
        for i in range(len(edges) - 1):
            b0, b1 = ox + edges[i] + 1, ox + edges[i + 1] - 1
            t0, t1 = oy + y0, oy + y1
            tone = rnd.choice(['md', 'md', 'lt', 'md'])
            a.rect(b0, t0, b1, t1, p[tone])
            a.rect(b0, t0, b1, t0, p['hi' if tone == 'lt' else 'lt'])  # top edge catches light
            a.rect(b0, t0, b0, t1, p['lt'])
            a.set(b0, t0, p['hi'])
            a.rect(b0 + 1, t1, b1, t1, p['dk'])  # bottom and right in shade
            a.rect(b1, t0 + 1, b1, t1, p['dk'])
            if b1 - b0 > 4:
                for _ in range(rnd.randint(0, 2)):  # weathering specks
                    a.set(rnd.randint(b0 + 2, b1 - 2), rnd.randint(t0 + 1, t1 - 1), p['dk'])
    a.rect(ox, oy + h - 1, ox + w - 1, oy + h - 1, p['sh'])


def arch_window(a, cx, top, p):
    # stone frame, dark reveal, warm glass with a cross mullion
    for y in range(top, top + 11):
        for x in range(cx - 4, cx + 4):
            dy = y - top
            if dy < 3 and abs(x - cx + 0.5) > 1.5 + dy:
                continue
            a.set(x, y, OUT)
    for y in range(top + 1, top + 10):
        for x in range(cx - 3, cx + 3):
            dy = y - top - 1
            if dy < 2 and abs(x - cx + 0.5) > 1 + dy:
                continue
            a.set(x, y, GLASS['md'])
    a.rect(cx - 3, top + 4, cx + 2, top + 4, GLASS['dk'])
    a.rect(cx - 1, top + 1, cx - 1, top + 9, GLASS['dk'])
    a.set(cx - 2, top + 2, GLASS['hi']); a.set(cx - 3, top + 3, GLASS['hi'])
    a.rect(cx - 5, top + 11, cx + 4, top + 11, p['hi'])  # sill
    a.rect(cx - 5, top + 12, cx + 4, top + 12, p['sh'])


def arrow_slit(a, cx, top):
    a.rect(cx - 1, top, cx, top + 10, OUT)
    a.rect(cx - 3, top + 4, cx + 2, top + 5, OUT)
    a.set(cx - 1, top + 1, (60, 40, 26)); a.set(cx - 1, top + 9, (60, 40, 26))


def banner(a, cx, top):
    """Hanging banner on a rod, drawn on its own layer so it gets a full ink outline."""
    b = Art(a.w, a.h)
    b.rect(cx - 9, top + 1, cx + 8, top + 2, WOOD['dk'])  # rod
    b.rect(cx - 9, top + 1, cx + 8, top + 1, WOOD['lt'])
    b.set(cx - 10, top + 1, GOLD['md']); b.set(cx + 9, top + 1, GOLD['md'])
    for y in range(top + 3, top + 16):
        dy = y - top - 3
        for x in range(cx - 7, cx + 7):
            rx = x - cx + 0.5
            if dy > 9 and abs(rx) < (dy - 9) * 1.6:  # swallowtail notch
                continue
            col = RED['md']
            if x == cx - 7:
                col = RED['lt']
            elif x >= cx + 5:
                col = RED['dk']
            b.set(x, y, col)
    b.rect(cx - 1, top + 5, cx, top + 12, GOLD['md'])  # cross
    b.rect(cx - 4, top + 7, cx + 3, top + 8, GOLD['md'])
    b.set(cx - 1, top + 5, GOLD['hi']); b.set(cx - 4, top + 7, GOLD['hi'])
    b.rect(cx, top + 6, cx, top + 12, GOLD['dk'])
    b.outline()
    a.im.alpha_composite(b.im)


def outline_box(a, x0, y0, x1, y1):
    """Ink frame with clipped corners, like the HerpDerp crates."""
    for x in range(x0 + 1, x1):
        a.set(x, y0, OUT); a.set(x, y1, OUT)
    for y in range(y0 + 1, y1):
        a.set(x0, y, OUT); a.set(x1, y, OUT)


def block(kind, pal, seed):
    p = STONES[pal]
    top = 6 if kind in ('battlement', 'tower') else 0
    a = Art(BW, BH + top)
    brick_body(a, p, 1, top + 1, BW - 2, BH - 2, seed)
    if kind == 'window':
        arch_window(a, 15, top + 3, p); arch_window(a, 42, top + 3, p)
    elif kind == 'arrowslit':
        for cx in (11, 28, 45):
            arrow_slit(a, cx, top + 4)
    elif kind == 'banner':
        banner(a, 28, top)
    elif kind == 'gate':
        # voussoir arch around a plank door
        for y in range(top + 3, top + BH - 1):
            for x in range(18, 38):
                dy = y - top - 3
                if dy < 6 and abs(x - 27.5) > 4 + dy * 1.2:
                    continue
                a.set(x, y, p['lt'] if (x + dy // 2) % 4 else p['mo'])
        for y in range(top + 5, top + BH - 1):
            for x in range(20, 36):
                dy = y - top - 5
                if dy < 5 and abs(x - 27.5) > 3 + dy * 1.3:
                    continue
                a.set(x, y, OUT)
        for y in range(top + 6, top + BH - 1):
            for x in range(21, 35):
                dy = y - top - 6
                if dy < 4 and abs(x - 27.5) > 2 + dy * 1.4:
                    continue
                col = WOOD['md'] if (x - 21) % 4 else WOOD['sh']
                if (x - 21) % 4 == 1:
                    col = WOOD['lt']
                a.set(x, y, col)
        a.rect(21, top + 10, 34, top + 10, (70, 70, 80)); a.rect(21, top + 15, 34, top + 15, (70, 70, 80))
        a.set(31, top + 13, GOLD['md']); a.set(31, top + 12, GOLD['hi'])
    outline_box(a, 0, top, BW - 1, top + BH - 1)
    if top:
        for i in range(4):
            mx = 2 + i * 15
            a.rect(mx, 1, mx + 7, top, p['md'])
            a.rect(mx, 1, mx + 7, 1, p['hi'])
            a.rect(mx, 1, mx, top, p['lt'])
            a.rect(mx + 7, 2, mx + 7, top, p['dk'])
            a.rect(mx + 1, 4, mx + 6, 4, p['mo'])
            for x in range(mx - 1, mx + 9):
                if a.get(x, 0)[3] == 0:
                    a.set(x, 0, OUT)
            a.rect(mx - 1, 1, mx - 1, top - 1, OUT); a.rect(mx + 8, 1, mx + 8, top - 1, OUT)
        # walkway between the merlons: keep the ink line on top, light the row below it
        for x in range(1, BW - 1):
            if a.get(x, top - 1)[3] == 0:
                a.set(x, top, OUT)
                a.set(x, top + 1, p['hi'])
    return a


def flag(frame):
    a = Art(16, 20)
    a.rect(1, 1, 1, 19, WOOD['dk']); a.set(1, 1, GOLD['md']); a.set(1, 0, GOLD['md'])
    for y in range(2, 9):
        dy = y - 2
        length = 12 - abs(dy - 3)
        for x in range(2, 2 + length):
            wave = int(round(math.sin((x * 0.9) + frame * 2.2) * 0.8))
            yy = y + wave
            col = (224, 120, 42) if x < 4 + length // 2 else (190, 92, 26)
            if dy == 0:
                col = (246, 164, 86)
            a.set(x, yy, col)
    a.outline()
    return a


# ---------- crane ----------
def beam():
    a = Art(32, 9)
    a.rect(0, 1, 31, 7, WOOD['md'])
    a.rect(0, 1, 31, 1, WOOD['hi']); a.rect(0, 2, 31, 2, WOOD['lt'])
    a.rect(0, 6, 31, 6, WOOD['dk']); a.rect(0, 7, 31, 7, WOOD['sh'])
    for x in (0, 16):
        a.rect(x, 2, x, 6, WOOD['sh'])
    for x in (4, 20):
        a.set(x, 4, (90, 90, 100)); a.set(x, 3, (170, 170, 180))
    for x in (9, 26):
        a.rect(x, 3, x + 2, 3, WOOD['dk'])  # grain
    a.rect(0, 0, 31, 0, OUT); a.rect(0, 8, 31, 8, OUT)
    return a


def pulley():
    a = Art(13, 13)
    for y in range(13):
        for x in range(13):
            d = math.hypot(x - 6, y - 6)
            if d <= 5.2:
                col = WOOD['md']
                if d > 4.2:
                    col = WOOD['dk'] if x + y > 12 else WOOD['lt']
                if d < 2.2:
                    col = GOLD['md'] if x + y >= 12 else GOLD['hi']
                if d < 1:
                    col = GOLD['dk']
                a.set(x, y, col)
    for ang in range(0, 360, 60):
        r = math.radians(ang)
        for k in range(3, 5):
            a.set(int(round(6 + math.cos(r) * k)), int(round(6 + math.sin(r) * k)), WOOD['sh'])
    a.outline()
    return a


def hook():
    a = Art(9, 12)
    I = dict(dk=(80, 82, 94), md=(140, 144, 156), hi=(210, 212, 220))
    a.rect(3, 0, 5, 3, I['md']); a.set(3, 0, I['hi']); a.rect(5, 0, 5, 3, I['dk'])  # shackle
    pts = [(4, 4), (4, 5), (4, 6), (4, 7), (4, 8), (5, 9), (6, 9), (7, 8), (7, 7), (2, 9), (3, 9), (1, 8), (1, 7)]
    for x, y in pts:
        a.set(x, y, I['md'])
    for x, y in [(4, 4), (4, 5), (1, 7)]:
        a.set(x, y, I['hi'])
    for x, y in [(5, 9), (6, 9), (3, 9)]:
        a.set(x, y, I['dk'])
    a.outline()
    return a


def rope():
    a = Art(3, 4)  # tiled along the rope; twisted strands
    a.rect(0, 0, 2, 3, (128, 86, 44))
    for y in range(4):
        a.set((y + 0) % 3, y, (176, 128, 70))
        a.set((y + 2) % 3, y, (84, 52, 24))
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


# ---------- sky ----------
BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]


def cloud(seed):
    rnd = random.Random(seed)
    w, h = 34 + seed * 4, 15 + seed
    a = Art(w, h)
    blobs = [(rnd.uniform(6, w - 7), rnd.uniform(h * 0.45, h - 6), rnd.uniform(4.5, 6.5)) for _ in range(5)]
    blobs.append((w / 2, h * 0.42, 6.5))
    for y in range(h):
        for x in range(w):
            inside = [b for b in blobs if math.hypot(x - b[0], (y - b[1]) * 1.15) <= b[2]]
            if not inside or y > h - 3:
                continue
            col = (255, 255, 255)
            # shade the lower part and the lower right of each puff
            if any(y - b[1] > b[2] * 0.25 for b in inside) and not any(y - b[1] < -b[2] * 0.2 for b in inside):
                col = (214, 230, 242)
            if y >= h - 5:
                col = (190, 210, 230)
            a.set(x, y, col)
    a.outline((150, 180, 210, 255))
    return a


def hills(far):
    w, h = 180, 36
    a = Art(w, h)
    base = (127, 168, 92) if far else (94, 140, 62)
    light = (152, 190, 110) if far else (118, 164, 78)
    dark = (104, 146, 74) if far else (74, 116, 48)
    line = (86, 124, 62) if far else (52, 86, 34)
    for x in range(w):
        t = x / w * 2 * math.pi
        top = (14 + math.sin(t * 2) * 7 + math.sin(t * 5 + 1) * 3) if far else (22 + math.sin(t * 3 + 2) * 5 + math.sin(t * 7) * 2)
        top = int(round(top))
        for y in range(top, h):
            col = base
            if y - top < 2:
                col = light
            elif ((x * 7 + y * 13) % 23 == 0 or (x * 7 + y * 13) % 23 == 8 and (x + 1) % 2) and y - top > 3:
                col = dark  # grass tufts
            a.set(x, y, col)
        a.set(x, top - 1, line)
    # small trees on the far hills
    if far:
        rnd = random.Random(7)
        for _ in range(9):
            tx = rnd.randrange(4, w - 4)
            ty = next(y for y in range(h) if a.get(tx, y)[3])
            for dy in range(-5, 0):
                for dx in range(-2, 3):
                    if abs(dx) <= (dy + 6) // 2:
                        a.set(tx + dx, ty + dy, (70, 112, 60) if dx < 1 else (56, 94, 50))
    return a


def sky(top, bottom, h=240):
    a = Art(4, h)  # banded gradient with ordered dithering; stretched over the screen
    steps = 24
    for y in range(h):
        t = y / (h - 1) * steps
        lo = int(t)
        frac = t - lo
        for x in range(4):
            k = lo + (1 if frac * 16 > BAYER[y % 4][x] else 0)
            k = min(k, steps)
            f = k / steps
            a.set(x, y, tuple(int(top[i] + (bottom[i] - top[i]) * f) for i in range(3)))
    return a


def star(big):
    a = Art(5, 5)
    if big:
        for x, y in [(2, 0), (2, 1), (0, 2), (1, 2), (2, 2), (3, 2), (4, 2), (2, 3), (2, 4)]:
            a.set(x, y, (255, 246, 210))
        a.set(2, 2, (255, 255, 255))
    else:
        a.set(2, 2, (255, 246, 210)); a.set(2, 1, (200, 196, 230)); a.set(1, 2, (200, 196, 230))
    return a


def sparkle():
    a = Art(7, 7)
    for x, y in [(3, 0), (3, 1), (3, 2), (0, 3), (1, 3), (2, 3), (4, 3), (5, 3), (6, 3), (3, 4), (3, 5), (3, 6), (2, 2), (4, 2), (2, 4), (4, 4)]:
        a.set(x, y, GOLD['md'])
    a.set(3, 3, GOLD['hi']); a.set(3, 1, GOLD['hi']); a.set(1, 3, GOLD['hi'])
    a.outline((150, 90, 10, 255))
    return a


def shadow(w):
    a = Art(w, 6)  # flat banded ground shadow under figures
    for y in range(6):
        for x in range(w):
            d = ((x - (w - 1) / 2) / (w / 2)) ** 2 + ((y - 2.5) / 3) ** 2
            if d <= 1:
                a.set(x, y, (40, 24, 16, 70 if d > 0.55 else 110))
    return a


def pixmap(rows, colors):
    a = Art(len(rows[0]), len(rows))
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch in colors:
                a.set(x, y, colors[ch])
    return a


def icon_floors():
    """Status bar icon on the heart grid (9 x 8): a small stone tower with merlons and a door."""
    p = STONES['grey']
    return pixmap([
        '.#.#.#.#.',
        '.#h#l#l#.',
        '.#hllll#.',
        '.#lmmmd#.',
        '.#ll#ld#.',
        '.#ll#ld#.',
        '.#ll#dd#.',
        '.#######.',
    ], {'#': OUT, 'h': p['hi'], 'l': p['lt'], 'm': p['mo'], 'd': p['dk']})


def icon_points():
    """Status bar icon on the heart grid (9 x 8): a gold star. Points are only a score, so no coin
    (players read a coin as gold to spend)."""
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


def main(out):
    os.makedirs(out, exist_ok=True)
    kinds = ['wall', 'window', 'arrowslit', 'banner', 'gate', 'battlement', 'tower']
    for pal in STONES:
        for i, k in enumerate(kinds):
            block(k, pal, i * 31 + (7 if pal == 'sand' else 0)).save(f'{out}/{k}_{pal}.png')
    for f in range(2):
        flag(f).save(f'{out}/flag{f + 1}.png')
    beam().save(f'{out}/beam.png')
    pulley().save(f'{out}/pulley.png')
    hook().save(f'{out}/hook.png')
    rope().save(f'{out}/rope.png')
    heart(True).save(f'{out}/heart.png')
    heart(False).save(f'{out}/heart_empty.png')
    for i in range(3):
        cloud(i).save(f'{out}/cloud{i + 1}.png')
    hills(True).save(f'{out}/hills_far.png')
    hills(False).save(f'{out}/hills_near.png')
    sky((118, 182, 226), (246, 228, 178)).save(f'{out}/sky_day.png')
    sky((26, 24, 58), (196, 108, 84)).save(f'{out}/sky_dusk.png')
    star(True).save(f'{out}/star.png')
    star(False).save(f'{out}/star_small.png')
    sparkle().save(f'{out}/sparkle.png')
    icon_floors().save(f'{out}/icon_floors.png')
    icon_points().save(f'{out}/icon_points.png')
    shadow(30).save(f'{out}/shadow.png')
    shadow(44).save(f'{out}/shadow_wide.png')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'client/stack/sprites')
