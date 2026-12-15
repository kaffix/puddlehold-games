"""Sprites for Rucksack-Rumpel (client/rumpel/).

Item art: the HerpDerp relic cards with frame and parchment cut away, so items can lie in
the backpack grid, with the light rim of the card cut off. HUD icons (hearts, coin, trophy, star,
shield, poison) are own 12x12 pixel art, all the same size. Also writes sprites.json with the anchors of the hero and effect frames the page uses.

    python3 scripts/make-rumpel.py
"""
import json, os
from collections import deque
from PIL import Image

SRC = 'client/assets/herpderp'
OUT = 'client/rumpel/sprites'
HEROES = ['peasant', 'landsknecht', 'poacher', 'monk', 'hildegard', 'barde', 'karl', 'johann',
          'jeanne', 'nostradamus', 'papst', 'kaveh', 'lancelot']
FX = ['fx_hit', 'fx_heal', 'fx_smash', 'fx_corrosiveFog', 'fx_slam']


def is_parch(p):
    r, g, b, a = p
    return a > 0 and r > 185 and 150 < g < 225 and 95 < b < 175 and r - b > 55


def cut_relic(path):
    im = Image.open(path).convert('RGBA')
    w, h = im.size
    xs = []
    for y in (20, h - 20):
        for x in range(4, 30):
            if is_parch(im.getpixel((x, y))):
                xs.append(x)
                break
    # +2 drops the frame's inner shadow line
    x0 = (min(xs) if xs else 14) + 2
    im = im.crop((x0, x0, w - x0, h - x0))
    w, h = im.size
    px = im.load()
    seen, q = set(), deque()
    for x in range(w):
        q.extend([(x, 0), (x, h - 1)])
    for y in range(h):
        q.extend([(0, y), (w - 1, y)])
    # flood the parchment from the edges; the ink outline of the art stops it
    while q:
        x, y = q.popleft()
        if (x, y) in seen or not (0 <= x < w and 0 <= y < h):
            continue
        seen.add((x, y))
        if not is_parch(px[x, y]):
            continue
        px[x, y] = (0, 0, 0, 0)
        q.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)])
    peel_fringe(im)
    drop_specks(im)
    return im.crop(im.getbbox())


PARCH = (234, 214, 164)
INK3 = (43, 26, 14)


def is_fringe(p):
    """Anti-aliased rim between parchment and the ink outline, or the pale glow (candle)."""
    r, g, b, a = p
    if not a:
        return False
    if r > 150 and g > 130 and b > 120 and max(r, g, b) - min(r, g, b) < 70:
        return True  # pale, washed-out pixel
    d = [PARCH[i] - INK3[i] for i in range(3)]
    v = [(r, g, b)[i] - INK3[i] for i in range(3)]
    t = sum(v[i] * d[i] for i in range(3)) / sum(x * x for x in d)
    off = sum((v[i] - t * d[i]) ** 2 for i in range(3)) ** 0.5
    return 0.22 < t <= 1.1 and off < 30


def peel_fringe(im, passes=6):
    # strip the outer rim layer by layer; the dark ink outline of the art stops it
    w, h = im.size
    px = im.load()
    for _ in range(passes):
        hit = []
        for y in range(h):
            for x in range(w):
                if not px[x, y][3] or not is_fringe(px[x, y]):
                    continue
                if any(not (0 <= x + dx < w and 0 <= y + dy < h) or not px[x + dx, y + dy][3]
                       for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                    hit.append((x, y))
        if not hit:
            break
        for x, y in hit:
            px[x, y] = (0, 0, 0, 0)


def drop_specks(im, size=4):
    # single stray pixels left from the card frame
    w, h = im.size
    px = im.load()
    seen = set()
    for y in range(h):
        for x in range(w):
            if not px[x, y][3] or (x, y) in seen:
                continue
            comp, st = [], [(x, y)]
            seen.add((x, y))
            while st:
                a, b = st.pop()
                comp.append((a, b))
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        n = (a + dx, b + dy)
                        if 0 <= n[0] < w and 0 <= n[1] < h and n not in seen and px[n][3]:
                            seen.add(n)
                            st.append(n)
            if len(comp) < size:
                for p in comp:
                    px[p] = (0, 0, 0, 0)


# ---------- own pixel sprites (1x art grid, ink outline, light from top left, doubled) ----------
SS = 2
INK = (43, 26, 14, 255)
T = (0, 0, 0, 0)
GOLD = dict(sh=(150, 92, 14), dk=(196, 132, 20), md=(255, 200, 48), lt=(255, 226, 110), hi=(255, 246, 190))
LEATHER = dict(sh=(58, 30, 14), dk=(84, 46, 22), md=(112, 64, 32), lt=(140, 86, 44), hi=(166, 108, 58))
IRON = dict(dk=(70, 74, 86), md=(122, 127, 141), lt=(171, 174, 178), hi=(214, 216, 218))
WOOD = dict(sh=(74, 42, 18), dk=(110, 63, 28), md=(143, 90, 44), lt=(170, 112, 58))
FLOOR = (52, 30, 16, 255)


class Art:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.im = Image.new('RGBA', (w, h), T)
        self.px = self.im.load()

    def set(self, x, y, col):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[x, y] = col if len(col) == 4 else (*col, 255)

    def rect(self, x0, y0, x1, y1, col):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.set(x, y, col)

    def save(self, name, ss=SS):
        self.im.resize((self.w * ss, self.h * ss), Image.NEAREST).save(os.path.join(OUT, name + '.png'))


# ---------- HUD icons: all 12x12 art, saved 1:1 so the page scales them in whole steps ----------
RED = dict(hi=(255, 196, 170), lt=(240, 92, 70), md=(212, 42, 28), dk=(140, 20, 14))
EMPTY = dict(hi=(122, 82, 50), lt=(108, 70, 40), md=(88, 56, 32), dk=(62, 38, 20))
GREEN = dict(hi=(224, 255, 176), lt=(150, 228, 80), md=(88, 186, 40), dk=(40, 118, 30))
ICONS = {
    'heart': ([' oooo  oooo ', 'oHHLRooRRRDo', 'oHLRRRRRRRDo', 'oLRRRRRRRRDo', 'oRRRRRRRRRDo',
               'oRRRRRRRRDDo', ' oRRRRRRDDo ', '  oRRRRDDo  ', '   oRRDDo   ', '    oDDo    ', '     oo     '],
              {'H': RED['hi'], 'L': RED['lt'], 'R': RED['md'], 'D': RED['dk']}),
    'heart_empty': None,  # same shape, dark fill
    'coin': (['   oooooo   ', ' ooHHLLLMoo ', ' oHLLMMMMDo ', 'oHLMMddMMMDo', 'oLMMdMMMMMDo', 'oLMMdMMMMMDo',
              'oMMMdMMMMDDo', 'oMMMMddMMDDo', ' oMMMMMMDDo ', ' ooDDDDDDoo ', '   oooooo   '],
             {'H': GOLD['hi'], 'L': GOLD['lt'], 'M': GOLD['md'], 'D': GOLD['dk'], 'd': GOLD['dk']}),
    'trophy': (['oooooooooooo', 'oMoHLMMMDoMo', 'oMoHLMMMDoDo', 'oooHLMMMDooo', '  oLMMMMDo  ', '   oLMMDo   ',
                '    oMDo    ', '    oMDo    ', '   oLMMDo   ', '  oHLMMMDo  ', '  oooooooo  '],
               {'H': GOLD['hi'], 'L': GOLD['lt'], 'M': GOLD['md'], 'D': GOLD['dk']}),
    'star': (['     oo     ', '    oHLo    ', '    oLMo    ', 'ooooLMMDoooo', 'oHLLMMMMMDDo', ' oLMMMMMMDo ',
              '  oMMMMMDo  ', '  oMMMMMDo  ', ' oMMDooMMDo ', ' oMDo  oDDo ', ' ooo    ooo '],
             {'H': GOLD['hi'], 'L': GOLD['lt'], 'M': GOLD['md'], 'D': GOLD['dk']}),
    'shield': ([' oooooooooo ', 'oHLLLMMMMMDo', 'oLMMMggMMMDo', 'oLMMggggMMDo', 'oLMMMggMMDDo', 'oMMMMMMMMDDo',
                ' oMMMMMMDDo ', ' oMMMMMMDDo ', '  oMMMMDDo  ', '   oMMDDo   ', '    oooo    '],
               {'H': IRON['hi'], 'L': IRON['lt'], 'M': IRON['md'], 'D': IRON['dk'], 'g': GOLD['md']}),
    'poison': (['     oo     ', '    oGGo    ', '    oGGo    ', '   oHGGDo   ', '  oHLGGGDo  ', ' oHLGGGGGDo ',
                ' oLGGGGGGDo ', ' oLGGGGGGDo ', ' oGGGGGGDDo ', '  oGGGDDDo  ', '   oooooo   '],
               {'H': GREEN['hi'], 'L': GREEN['lt'], 'G': GREEN['md'], 'D': GREEN['dk']}),
}


def icons():
    ICONS['heart_empty'] = (ICONS['heart'][0], {'H': EMPTY['hi'], 'L': EMPTY['lt'], 'R': EMPTY['md'], 'D': EMPTY['dk']})
    for name, (rows, pal) in ICONS.items():
        assert len(rows) <= 12 and all(len(r) == 12 for r in rows), name
        a = Art(12, 12)
        top = (12 - len(rows)) // 2
        for y, r in enumerate(rows):
            for x, ch in enumerate(r):
                if ch == 'o':
                    a.set(x, y + top, INK)
                elif ch in pal:
                    a.set(x, y + top, pal[ch])
        a.save(name, 1)


def slot_small():
    # 10x10 cell for the small backpacks in the fight: iron rim, dark floor
    a = Art(10, 10)
    a.rect(0, 0, 9, 9, INK)
    a.rect(1, 1, 8, 8, IRON['md'])
    a.rect(1, 1, 8, 1, IRON['lt'])
    a.rect(1, 1, 1, 8, IRON['lt'])
    a.rect(2, 2, 7, 7, INK)
    a.rect(3, 3, 6, 6, FLOOR)
    for x, y in ((1, 1), (8, 1), (1, 8), (8, 8)):
        a.set(x, y, IRON['hi'])
    a.save('slot_s')


def tinted_slots():
    # highlight variants of the shared slot sprite: only the dark floor changes colour
    base = Image.open('client/assets/herpderp/ui/slot.png').convert('RGBA')
    small = Image.open(os.path.join(OUT, 'slot_s.png')).convert('RGBA')
    tints = {'ok': (92, 150, 62), 'bad': (168, 52, 34), 'merge': (214, 160, 30), 'syn': (120, 92, 30)}
    for name, col in tints.items():
        for src, suffix in ((base, ''), (small, '_s')):
            im = src.copy()
            px = im.load()
            for y in range(im.height):
                for x in range(im.width):
                    r, g, b, al = px[x, y]
                    # the floor is the dark brown interior; rim and rivets stay
                    if al and r < 80 and g < 50 and b < 30 and (r, g, b) != INK[:3] and r > 30:
                        f = (r + g + b) / (52 + 30 + 16)
                        px[x, y] = (min(255, int(col[0] * f)), min(255, int(col[1] * f)), min(255, int(col[2] * f)), al)
            im.save(os.path.join(OUT, f'slot_{name}{suffix}.png'))


def pack():
    # 9-slice leather backpack frame, art 24x24 (corners 8): stitched seam, brass rivets
    a = Art(24, 24)
    a.rect(0, 0, 23, 23, INK)
    a.rect(1, 1, 22, 22, LEATHER['md'])
    a.rect(1, 1, 22, 2, LEATHER['lt'])
    a.rect(1, 1, 2, 22, LEATHER['lt'])
    a.rect(1, 21, 22, 22, LEATHER['dk'])
    a.rect(21, 1, 22, 22, LEATHER['dk'])
    a.set(1, 1, LEATHER['hi'])
    # stitches along the seam, 2 px inside the edge
    for i in range(4, 20, 2):
        for x, y in ((i, 4), (i, 19), (4, i), (19, i)):
            a.set(x, y, (232, 210, 160))
    # inner lip
    a.rect(6, 6, 17, 17, INK)
    a.rect(7, 7, 16, 16, FLOOR)
    a.rect(7, 7, 16, 7, LEATHER['sh'])
    for x, y in ((2, 2), (21, 2), (2, 21), (21, 21)):
        a.set(x, y, GOLD['md'])
        a.set(x + (1 if x < 12 else -1), y, GOLD['dk'])
    a.save('pack')


def buckle():
    # strap with brass buckle sitting on the top edge of the backpack
    a = Art(14, 12)
    a.rect(4, 0, 9, 11, INK)
    a.rect(5, 0, 8, 11, LEATHER['md'])
    a.rect(5, 0, 5, 11, LEATHER['lt'])
    a.rect(1, 3, 12, 9, INK)
    a.rect(2, 4, 11, 8, GOLD['md'])
    a.rect(2, 4, 11, 4, GOLD['hi'])
    a.rect(2, 4, 2, 8, GOLD['lt'])
    a.rect(4, 5, 9, 7, INK)
    a.rect(5, 5, 8, 7, LEATHER['md'])
    a.rect(6, 5, 6, 7, GOLD['dk'])
    a.save('buckle')


def card():
    # shop card frame, 9-slice art 12x12 (corners 4): wood with gold studs
    a = Art(12, 12)
    a.rect(0, 0, 11, 11, INK)
    a.rect(1, 1, 10, 10, WOOD['md'])
    a.rect(1, 1, 10, 1, WOOD['lt'])
    a.rect(1, 1, 1, 10, WOOD['lt'])
    a.rect(1, 10, 10, 10, WOOD['sh'])
    a.rect(10, 1, 10, 10, WOOD['sh'])
    a.rect(3, 3, 8, 8, WOOD['dk'])
    for x, y in ((2, 2), (9, 2), (2, 9), (9, 9)):
        a.set(x, y, GOLD['md'])
    a.save('card')


def own_sprites():
    icons()
    slot_small()
    tinted_slots()
    pack()
    buckle()
    card()


def main():
    os.makedirs(OUT, exist_ok=True)
    for f in sorted(os.listdir(SRC)):
        if f.startswith('relic_') and f.endswith('.png'):
            cut_relic(os.path.join(SRC, f)).save(os.path.join(OUT, f.replace('relic_', 'item_')))
    own_sprites()
    man = json.load(open(os.path.join(SRC, 'manifest.json')))
    files = set(os.listdir(SRC))
    out = {'heroes': {}, 'fx': {}}
    for h in HEROES:
        anims = {}
        for a in ['idle', 'attack', 'hit', 'dead']:
            frames = []
            i = 1
            while f'{h}_{a}{i}.png' in files:
                k = f'{h}_{a}{i}'
                m = man.get(k) or man.get(f'{h}_{a}')
                frames.append([k, m['ax'], m['ay']] if m else [k, 0, 0])
                i += 1
            if not frames and f'{h}_{a}.png' in files:
                m = man[f'{h}_{a}']
                frames.append([f'{h}_{a}', m['ax'], m['ay']])
            anims[a] = frames
        out['heroes'][h] = anims
    for fx in FX:
        frames = []
        i = 0
        while f'{fx}_{i}.png' in files:
            m = man[f'{fx}_{i}']
            frames.append([f'{fx}_{i}', m['ax'], m['ay']])
            i += 1
        out['fx'][fx] = frames
    json.dump(out, open(os.path.join(OUT, 'sprites.json'), 'w'), separators=(',', ':'))
    print('rumpel sprites written to', OUT)


if __name__ == '__main__':
    main()
