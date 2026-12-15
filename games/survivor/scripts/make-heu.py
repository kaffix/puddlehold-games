"""Heuballen sprites in the HerpDerp style: drawn on a 1x art grid with an ink outline, light from
the top left, banded shading, then doubled with nearest neighbour (SS = 2, like every HerpDerp sprite).

Usage: python3 scripts/make-heu.py   (writes client/heu/sprites/)
"""
import os, random
from PIL import Image

SS = 2
OUT = (43, 26, 14, 255)
T = (0, 0, 0, 0)
HERE = os.path.dirname(os.path.abspath(__file__))
DEST = os.path.join(HERE, '..', 'client', 'heu', 'sprites')

# One palette per bale: shadow, dark, mid, light, highlight, and a fleck colour (blossoms, chaff)
BALES = [
    ('hay', dict(sh=(150, 98, 24), dk=(196, 140, 40), md=(228, 182, 62), lt=(246, 214, 100), hi=(255, 240, 170), fl=(255, 250, 214))),
    ('straw', dict(sh=(158, 128, 76), dk=(196, 166, 106), md=(224, 202, 144), lt=(240, 226, 178), hi=(252, 246, 214), fl=(255, 255, 236))),
    ('clover', dict(sh=(54, 92, 34), dk=(82, 128, 46), md=(116, 164, 62), lt=(152, 194, 88), hi=(198, 224, 138), fl=(246, 246, 230))),
    ('lavender', dict(sh=(84, 58, 118), dk=(116, 86, 158), md=(150, 120, 192), lt=(182, 156, 216), hi=(218, 200, 236), fl=(110, 70, 170))),
    ('flax', dict(sh=(40, 78, 128), dk=(60, 108, 168), md=(88, 142, 202), lt=(128, 178, 228), hi=(184, 214, 244), fl=(236, 244, 255))),
    ('redclover', dict(sh=(116, 34, 30), dk=(160, 54, 42), md=(198, 82, 60), lt=(226, 122, 94), hi=(246, 174, 148), fl=(255, 214, 226))),
]
TWINE = dict(dk=(84, 52, 26), md=(128, 88, 48), hi=(176, 132, 82))
WOOD = dict(sh=(58, 32, 14), dk=(88, 52, 24), md=(118, 72, 34), lt=(150, 96, 48), hi=(186, 128, 70))
GOLD = dict(dk=(196, 132, 20), md=(255, 212, 58), hi=(255, 244, 170))


class Art:
    def __init__(self, w, h):
        self.im = Image.new('RGBA', (w, h), T)
        self.px = self.im.load()
        self.w, self.h = w, h

    def set(self, x, y, col):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[x, y] = (*col[:3], 255) if len(col) == 3 else col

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

    def save(self, name):
        self.im.resize((self.w * SS, self.h * SS), Image.NEAREST).save(os.path.join(DEST, name + '.png'))


def bale(size, p, seed):
    """A square bale seen from above: straw strands in bands, two twine cords, lit top-left edge.
    The outline sits inside the tile so neighbouring bales stay apart."""
    a = Art(size, size)
    rnd = random.Random(seed)
    x0, y0, x1, y1 = 1, 1, size - 2, size - 2
    cut = 2 if size >= 30 else 1
    inside = lambda x, y: x0 <= x <= x1 and y0 <= y <= y1 and not (
        min(x - x0, x1 - x) + min(y - y0, y1 - y) < cut)
    band = max(2, size // 12)
    face = y1 - max(2, size // 6)  # below this row the bale's front side shows, in shade
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            if not inside(x, y):
                continue
            # banded light: top rows bright, the front side dark
            if y - y0 < band:
                tone = 'lt'
            elif y > face:
                tone = 'dk'
            else:
                tone = 'md'
            a.set(x, y, p[tone])
    # straw strands: short horizontal streaks in the neighbouring tones
    strands = size * size // 9
    for _ in range(strands):
        y = rnd.randint(y0 + 1, face - 1)
        x = rnd.randint(x0 + 1, x1 - 2)
        ln = rnd.randint(2, max(3, size // 7))
        tone = rnd.choice(['dk', 'lt', 'lt', 'dk', 'hi' if y - y0 < size // 2 else 'dk'])
        for i in range(ln):
            if inside(x + i, y) and x + i <= x1 - 1:
                a.set(x + i, y, p[tone])
    # blossoms or chaff flecks
    for _ in range(size // 6):
        x, y = rnd.randint(x0 + 2, x1 - 2), rnd.randint(y0 + 2, y1 - 2)
        a.set(x, y, p['fl'])
    # front side: cut straw ends as short vertical streaks, a dark crease where it meets the top
    for x in range(x0, x1 + 1):
        if inside(x, face):
            a.set(x, face, p['sh'])
        if inside(x, face + 1) and size >= 30:
            a.set(x, face + 1, p['md'] if x % 2 else p['dk'])
        if x % 3 == rnd.randint(0, 2):
            for y in range(face + 2, y1):
                if inside(x, y):
                    a.set(x, y, p['sh'])
    # rim light top and left, shade bottom and right
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            if not inside(x, y):
                continue
            if not inside(x, y - 1):
                a.set(x, y, p['hi'])
            elif not inside(x - 1, y):
                a.set(x, y, p['lt'])
            elif not inside(x, y + 1):
                a.set(x, y, p['sh'])
            elif not inside(x + 1, y):
                a.set(x, y, p['sh'])
    # two twine cords across the bale, with the straw pinched beside them
    for cx in (round(size * 0.3), round(size * 0.7) - 1):
        for y in range(y0, y1 + 1):
            if not inside(cx, y):
                continue
            a.set(cx, y, TWINE['md'])
            if size >= 30:
                a.set(cx + 1, y, TWINE['dk'])
                if inside(cx - 1, y):
                    a.set(cx - 1, y, p['dk'] if y % 3 else p['sh'])
                if inside(cx + 2, y):
                    a.set(cx + 2, y, p['dk'])
            if y % 4 == 1:
                a.set(cx, y, TWINE['hi'])
        a.set(cx, y0, TWINE['hi'])
    a.outline()
    return a


def cell(size=36):
    """An empty spot in the loft: planks set a little lower, shade on the upper and left inner edge."""
    a = Art(size, size)
    rnd = random.Random(7)
    a.rect(0, 0, size - 1, size - 1, WOOD['md'])
    for y in range(0, size, 9):  # plank joints
        a.rect(0, y, size - 1, y, WOOD['sh'])
        a.rect(0, y + 1, size - 1, y + 1, WOOD['lt'])
    for _ in range(size // 2):  # grain
        y = rnd.randint(2, size - 2)
        if y % 9 in (0, 1):
            continue
        x = rnd.randint(0, size - 6)
        for i in range(rnd.randint(3, 7)):
            a.set(x + i, y, WOOD['dk'])
    for y in (rnd.randint(3, 7), rnd.randint(21, 25)):  # nail heads at the plank ends
        a.set(2, y, WOOD['sh']); a.set(size - 4, y, WOOD['sh'])
    # sunken look: dark inner rim top/left, light lip bottom/right, ink seam on the cell edge
    a.rect(0, 0, size - 1, 0, OUT)
    a.rect(0, 0, 0, size - 1, OUT)
    a.rect(1, 1, size - 1, 2, WOOD['sh'])
    a.rect(1, 1, 2, size - 1, WOOD['sh'])
    a.rect(3, size - 1, size - 1, size - 1, WOOD['hi'])
    a.rect(size - 1, 3, size - 1, size - 1, WOOD['hi'])
    return a


def glow(size=36):
    """Marks a row or column that the bale in hand would complete: a gold frame over the cell."""
    a = Art(size, size)
    a.rect(0, 0, size - 1, size - 1, (*GOLD['hi'], 70))
    for i, col in enumerate((GOLD['dk'], GOLD['md'], GOLD['hi'])):
        a.rect(i, i, size - 1 - i, i, col)
        a.rect(i, size - 1 - i, size - 1 - i, size - 1 - i, col)
        a.rect(i, i, i, size - 1 - i, col)
        a.rect(size - 1 - i, i, size - 1 - i, size - 1 - i, col)
    return a


def beam(w, h, vertical=False):
    """Wooden beam for the loft frame; tiles along its length."""
    L, D = (h, w) if vertical else (w, h)
    a = Art(L, D)
    rnd = random.Random(11 + L)
    a.rect(0, 0, L - 1, D - 1, WOOD['md'])
    a.rect(0, 1, L - 1, 2, WOOD['lt'])
    a.rect(0, 1, L - 1, 1, WOOD['hi'])
    a.rect(0, D - 3, L - 1, D - 2, WOOD['dk'])
    for _ in range(L // 3):
        y = rnd.randint(3, D - 4)
        x = rnd.randint(0, L - 4)
        for i in range(rnd.randint(2, 5)):
            a.set((x + i) % L, y, WOOD['dk'])
    a.rect(0, 0, L - 1, 0, OUT)
    a.rect(0, D - 1, L - 1, D - 1, OUT)
    if vertical:
        a.im = a.im.transpose(Image.Transpose.ROTATE_270)
        a.px = a.im.load(); a.w, a.h = a.im.size
    return a


def corner(size=16):
    """Post top where two beams meet, with a wooden peg."""
    a = Art(size, size)
    a.rect(1, 1, size - 2, size - 2, WOOD['md'])
    a.rect(1, 1, size - 2, 2, WOOD['lt'])
    a.rect(1, 1, 2, size - 2, WOOD['lt'])
    a.rect(1, 1, size - 2, 1, WOOD['hi'])
    a.rect(1, size - 3, size - 2, size - 2, WOOD['dk'])
    a.rect(size - 3, 1, size - 2, size - 2, WOOD['dk'])
    c = size // 2
    a.rect(c - 2, c - 2, c + 1, c + 1, WOOD['sh'])
    a.rect(c - 1, c - 1, c, c, WOOD['lt'])
    a.set(c - 1, c - 1, WOOD['hi'])
    a.outline()
    return a


def main():
    os.makedirs(DEST, exist_ok=True)
    for i, (name, p) in enumerate(BALES):
        bale(36, p, 100 + i).save(f'bale_{i}')
        bale(18, p, 200 + i).save(f'mini_{i}')
    cell().save('cell')
    glow().save('glow')
    beam(32, 12).save('beam_h')
    beam(12, 32, vertical=True).save('beam_v')
    corner().save('corner')
    print('heu sprites written to', os.path.relpath(DEST))


if __name__ == '__main__':
    main()
