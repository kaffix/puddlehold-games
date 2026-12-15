"""Own HerpDerp-style sprites for Sortierstall (06.11.2026: nothing drawn in code,
every game gets its own sprites in the HerpDerp style). The animals are HerpDerp figures
(chick and cow come from Stall-Merge's own set); this script makes the pens, the markers and
the HUD icons, and writes client/sort/animals.js with each animal's idle frames and foot
anchors from the HerpDerp manifest.

Usage: python3 scripts/make-sort.py
Pen parts follow scripts/make-stall.py: art pixels drawn at 2x, dark 1 px outline, three-tone
shading, light from the top left, no smooth gradients. HUD icons are drawn at HerpDerp file
resolution with the figures' 2 px ink outline.
"""
import json
import os
import random

from PIL import Image, ImageDraw

SRC = 'client/assets/herpderp'
DST = 'client/sort/sprites'
SS = 2
INK = (43, 26, 14, 255)

WOOD = [(70, 40, 18, 255), (112, 70, 34, 255), (150, 100, 52, 255), (186, 136, 78, 255)]
BARN = [(52, 30, 16, 255), (78, 46, 24, 255), (98, 60, 30, 255), (118, 76, 40, 255)]
IRON = [(52, 52, 60, 255), (98, 98, 110, 255), (160, 160, 172, 255)]
GOLD = [(150, 96, 16, 255), (222, 160, 30, 255), (255, 212, 58, 255), (255, 244, 170, 255)]
BLUE = [(26, 50, 110, 255), (46, 92, 180, 255), (90, 146, 230, 255), (170, 206, 255, 255)]
RED = [(122, 32, 18, 255), (196, 58, 34, 255), (240, 110, 70, 255)]
GREEN = [(30, 82, 30, 255), (58, 140, 46, 255), (120, 200, 80, 255)]
PALE = (255, 240, 200, 255)

meta = {}


def save(key, img):
    """Pen parts: one art pixel = one world unit, stored at 2x."""
    big = img.resize((img.width * SS, img.height * SS), Image.NEAREST)
    big.save(os.path.join(DST, f'{key}.png'), optimize=True)
    meta[key] = [big.width, big.height]


def save_hq(key, img):
    img = img.crop(img.getbbox())
    img.save(os.path.join(DST, f'{key}.png'), optimize=True)
    meta[key] = [img.width, img.height]


def outline(img, col=INK):
    src, out = img.load(), img.copy()
    dst = out.load()
    for y in range(img.height):
        for x in range(img.width):
            if src[x, y][3]:
                continue
            if any(0 <= x + dx < img.width and 0 <= y + dy < img.height and src[x + dx, y + dy][3]
                   for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                dst[x, y] = col
    return out


def pad(img, n):
    out = Image.new('RGBA', (img.width + 2 * n, img.height + 2 * n))
    out.alpha_composite(img, (n, n))
    return out


# ---------- pen parts (world units) ----------
def board():
    """Back wall inside a pen: vertical boards with dark gaps, tiles in both directions."""
    rnd = random.Random(11)
    img = Image.new('RGBA', (16, 24))
    d = ImageDraw.Draw(img)
    for i, x0 in enumerate((0, 8)):
        d.rectangle([x0, 0, x0 + 7, 23], fill=BARN[1 + i])
        d.line([x0, 0, x0, 23], fill=BARN[0])
        d.line([x0 + 1, 0, x0 + 1, 23], fill=BARN[3] if i == 0 else BARN[2])
        for _ in range(2):
            gx, gy = x0 + rnd.randint(3, 6), rnd.randint(0, 18)
            d.line([gx, gy, gx, gy + rnd.randint(3, 5)], fill=BARN[0])
    img.putpixel((4, 11), IRON[1])
    img.putpixel((12, 11), IRON[1])
    save('board', img)


def post():
    """Side post of a pen, tiles vertically."""
    img = Image.new('RGBA', (6, 16))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 5, 15], fill=WOOD[2])
    d.line([0, 0, 0, 15], fill=INK)
    d.line([5, 0, 5, 15], fill=INK)
    d.line([1, 0, 1, 15], fill=WOOD[3])
    d.line([4, 0, 4, 15], fill=WOOD[1])
    d.line([3, 3, 3, 7], fill=WOOD[1])
    img.putpixel((2, 11), IRON[2])
    save('post', img)


def cap():
    img = Image.new('RGBA', (10, 6))
    d = ImageDraw.Draw(img)
    d.rectangle([1, 1, 8, 4], fill=WOOD[2])
    d.line([2, 1, 7, 1], fill=WOOD[3])
    d.line([2, 4, 7, 4], fill=WOOD[1])
    d.rectangle([0, 0, 9, 5], outline=INK)
    save('cap', img)


def floor():
    """Bottom beam of a pen, tiles horizontally."""
    img = Image.new('RGBA', (16, 6))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 15, 5], fill=WOOD[1])
    d.line([0, 0, 15, 0], fill=INK)
    d.line([0, 1, 15, 1], fill=WOOD[3])
    d.line([0, 5, 15, 5], fill=INK)
    d.line([0, 4, 15, 4], fill=WOOD[0])
    d.line([3, 3, 8, 3], fill=WOOD[0])
    img.putpixel((12, 2), IRON[2])
    save('floor', img)


def rung():
    """Thin crossbar between two slots, tiles horizontally."""
    img = Image.new('RGBA', (16, 3))
    d = ImageDraw.Draw(img)
    d.line([0, 0, 15, 0], fill=WOOD[3])
    d.line([0, 1, 15, 1], fill=WOOD[2])
    d.line([0, 2, 15, 2], fill=INK)
    img.putpixel((6, 1), WOOD[1])
    save('rung', img)


def gate(key, pal):
    """Top bar of a pen: wood when open, painted (gold) when the pen is sorted."""
    img = Image.new('RGBA', (16, 5))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 15, 4], fill=pal[2])
    d.line([0, 0, 15, 0], fill=INK)
    d.line([0, 4, 15, 4], fill=INK)
    d.line([0, 1, 15, 1], fill=pal[3])
    d.line([0, 3, 15, 3], fill=pal[1])
    d.line([5, 2, 9, 2], fill=pal[1])
    save(key, img)


def arrow(key, pal):
    """Bouncing marker above the picked pen (gold) or the keyboard cursor (green)."""
    img = Image.new('RGBA', (17, 14))
    d = ImageDraw.Draw(img)
    d.rectangle([5, 0, 11, 5], fill=pal[1])
    d.polygon([(0, 5), (16, 5), (8, 13)], fill=pal[1])
    d.line([6, 0, 6, 5], fill=pal[2])
    d.line([2, 6, 7, 11], fill=pal[2])
    d.line([10, 9, 14, 6], fill=pal[0])
    img = outline(pad(img, 1))
    save(key, img)


def rosette():
    """Blue prize ribbon hung on a sorted pen."""
    img = Image.new('RGBA', (14, 20))
    d = ImageDraw.Draw(img)
    d.polygon([(3, 9), (7, 10), (5, 19), (3, 16), (1, 18)], fill=BLUE[1])
    d.polygon([(10, 9), (6, 10), (8, 19), (10, 16), (12, 18)], fill=BLUE[2])
    d.ellipse([1, 0, 12, 11], fill=BLUE[2])
    d.ellipse([3, 2, 10, 9], fill=GOLD[2])
    d.ellipse([4, 3, 8, 7], fill=GOLD[3])
    d.point((9, 8), fill=GOLD[1])
    d.arc([1, 0, 12, 11], 20, 160, fill=BLUE[0])
    img = outline(pad(img, 1))
    save('rosette', img)


# ---------- HUD icons (HerpDerp file resolution, 2 px ink outline) ----------
def icon_undo():
    im = Image.new('RGBA', (56, 56))
    d = ImageDraw.Draw(im)
    d.arc([10, 10, 50, 48], 200, 450, fill=WOOD[2], width=8)
    d.arc([12, 12, 48, 46], 210, 300, fill=WOOD[3], width=3)
    d.polygon([(2, 22), (24, 8), (24, 36)], fill=GOLD[1])
    d.polygon([(6, 22), (22, 12), (22, 22)], fill=GOLD[2])
    d.line([8, 24, 22, 33], fill=GOLD[0], width=2)
    save_hq('icon_undo', outline(outline(pad(im, 2))))


def icon_restart():
    im = Image.new('RGBA', (56, 56))
    d = ImageDraw.Draw(im)
    d.arc([8, 8, 48, 48], 40, 330, fill=WOOD[2], width=8)
    d.arc([10, 10, 46, 46], 150, 240, fill=WOOD[3], width=3)
    d.polygon([(30, 0), (52, 12), (34, 26)], fill=GOLD[1])
    d.polygon([(34, 6), (46, 12), (36, 20)], fill=GOLD[2])
    save_hq('icon_restart', outline(outline(pad(im, 2))))


def icon_pen():
    """An empty little pen with a green plus: the extra pen helper."""
    im = Image.new('RGBA', (60, 56))
    d = ImageDraw.Draw(im)
    for x in (4, 22, 40):
        d.rectangle([x, 14, x + 6, 54], fill=WOOD[2])
        d.line([x, 14, x, 54], fill=WOOD[3])
        d.line([x + 6, 14, x + 6, 54], fill=WOOD[1])
        d.rectangle([x - 1, 10, x + 7, 14], fill=WOOD[3])
    for y in (22, 40):
        d.rectangle([2, y, 48, y + 5], fill=WOOD[1])
        d.line([2, y, 48, y], fill=WOOD[3])
    d.rectangle([40, 2, 48, 26], fill=GREEN[1])
    d.rectangle([32, 10, 56, 18], fill=GREEN[1])
    d.line([41, 3, 41, 25], fill=GREEN[2])
    d.line([33, 11, 55, 11], fill=GREEN[2])
    save_hq('icon_pen', outline(outline(pad(im, 2))))


def icon_moves():
    """Hoof print for the move counter."""
    im = Image.new('RGBA', (48, 52))
    d = ImageDraw.Draw(im)
    d.ellipse([2, 6, 22, 48], fill=BARN[3])
    d.ellipse([26, 6, 46, 48], fill=BARN[3])
    d.ellipse([5, 9, 15, 26], fill=WOOD[3])
    d.ellipse([29, 9, 39, 26], fill=WOOD[3])
    d.rectangle([10, 0, 14, 8], fill=BARN[2])
    d.rectangle([34, 0, 38, 8], fill=BARN[2])
    save_hq('icon_moves', outline(outline(pad(im, 2))))


# ---------- animals: idle frames and foot anchors ----------
# Order is the order levels bring them in; distinct colours first so small levels read well.
ANIMALS = [
    ('chick', ['stall:chick_1', 'stall:chick_2'], 2.5),
    ('pig', ['pig_idle1', 'pig_idle2', 'pig_idle3', 'pig_idle4'], 5),
    ('sheep', ['sheep_idle1', 'sheep_idle2', 'sheep_idle3', 'sheep_idle4'], 4),
    ('hen', ['hen_idle1', 'hen_idle2'], 3),
    # cow and goat have one picture only: a second one is derived from it (blink and a small nod, see blink())
    ('cow', ['stall:cow', 'stall:cow', 'stall:cow', 'own:cow_2'], 3),
    ('goose', ['goose_idle1', 'goose_idle2', 'goose_idle3', 'goose_idle4'], 5),
    ('rat', ['rat_idle1', 'rat_idle2', 'rat_idle3', 'rat_idle4'], 5),
    ('goat', ['drop_goat', 'drop_goat', 'drop_goat', 'own:goat_2'], 3),
    ('rooster', ['battleChicken_idle1', 'battleChicken_idle2', 'battleChicken_idle3', 'battleChicken_idle4'], 5),
    ('wolf', ['wolf_idle1', 'wolf_idle2', 'wolf_idle3', 'wolf_idle4'], 4),
]


def blink(src, key, eye, lid, skin, split, drop=2):
    """Second picture for an animal that has only one: eye closed (the eye ellipse is painted
    over with the fur colour, a dark lid line goes across) and the body above row `split` nods
    down by `drop` px. Same size and anchor as the original, so it swaps in place."""
    im = Image.open(src).convert('RGBA')
    px = im.load()
    (cx, cy, rx, ry), (ly0, ly1), dark = eye, lid[:2], lid[2]
    for y in range(int(cy - ry) - 1, int(cy + ry) + 2):
        for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
            if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1 and px[x, y][3]:
                px[x, y] = skin
    for y in range(ly0, ly1 + 1):
        for x in range(int(cx - rx) + 1, int(cx + rx)):
            if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.2:
                px[x, y] = dark
    out = Image.new('RGBA', im.size, (0, 0, 0, 0))
    out.paste(im.crop((0, 0, im.width, split)), (0, drop))
    out.paste(im.crop((0, split + drop, im.width, im.height)), (0, split + drop))
    out.save(os.path.join(DST, f'{key}.png'), optimize=True)


def blinks():
    blink('client/stall/sprites/cow.png', 'cow_2', (102.5, 45.5, 5.0, 5.0), (45, 46, (12, 3, 5, 255)), (178, 170, 170, 255), 70)
    blink(os.path.join(SRC, 'drop_goat.png'), 'goat_2', (50.5, 25.5, 6.5, 4.6), (26, 26, (32, 27, 30, 255)), (253, 250, 236, 255), 52)


def animals_js():
    man = json.load(open(os.path.join(SRC, 'manifest.json')))
    out = []
    for name, frames, fps in ANIMALS:
        fr = []
        for f in frames:
            if f.startswith('own:'):
                k = f[4:]
                m = man['drop_goat'] if k.startswith('goat') else None
                im = Image.open(f'{DST}/{k}.png')
                ax, ay = (m['ax'], m['ay']) if m else (im.width // 2, im.height)
                fr.append([f'sprites/{k}.png', im.width, im.height, ax, ay])
            elif f.startswith('stall:'):
                k = f[6:]
                im = Image.open(f'client/stall/sprites/{k}.png')
                fr.append([f'../stall/sprites/{k}.png', im.width, im.height, im.width // 2, im.height])
            else:
                m = man[f]
                fr.append([f'../assets/herpderp/{f}.png', m['w'], m['h'], m['ax'], m['ay']])
        out.append({'name': name, 'fps': fps, 'frames': fr})
    body = ',\n'.join('  ' + json.dumps(a, separators=(',', ':')) for a in out)
    with open('client/sort/animals.js', 'w') as f:
        f.write('// Generated by scripts/make-sort.py: idle frames per animal as [src, w, h, footX, footY].\n')
        f.write(f'export const ANIMALS = [\n{body},\n];\n')


def main():
    os.makedirs(DST, exist_ok=True)
    board()
    post()
    cap()
    floor()
    rung()
    gate('gate', WOOD)
    gate('gate_done', GOLD)
    arrow('arrow', GOLD)
    arrow('arrow_hint', GREEN + [GREEN[2]])
    rosette()
    icon_undo()
    icon_restart()
    icon_pen()
    icon_moves()
    with open(os.path.join(DST, 'sprites.json'), 'w') as f:
        json.dump(meta, f, indent=0, sort_keys=True)
    blinks()
    animals_js()
    print(f'{len(meta)} sort sprites written')


if __name__ == '__main__':
    main()
