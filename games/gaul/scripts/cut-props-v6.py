#!/usr/bin/env python3
"""Buildings and props for the oblique view (13.11.2026: houses and objects seen at a
slant from the front like the v6 figures). Packs one sheet in the v6 layout:
assets/v6/props.webp + .json (2x) and props@1.webp + .json (zoom 1), frames [x, y, w, h, ax, ay]
with ax/ay the middle of the front edge on the ground.

    python3 scripts/cut-props-v6.py [preview.png]

Two sources:
- painted sheets in art/raw (ChatGPT after the v6 originals, magenta #FF00FF key): every object
  is found as a blob, rows top to bottom, objects left to right, and scaled so its width is the
  number of tiles given in SHEETS (one tile = 64 px at 2x);
- Siege's v6 props (trees, rocks, barrels ...), copied unchanged at 2x like the figures in
  scripts/import-v6.py, so they keep their size next to Robin.
"""
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'art/raw')
DST = os.path.join(ROOT, 'assets/v6')
SIEGE = os.path.join(ROOT, '..', 'siege')
HERP = os.path.join(SIEGE, 'client/assets/herpderp')
sys.path.insert(0, os.path.join(SIEGE, 'scripts'))
import lod  # noqa: E402

TILE2 = 64  # px per tile in the 2x sheet
# sheet -> rows of (key, width in tiles)
SHEETS = {
    'houses_v6': [
        [('cottage_red', 5), ('cottage_straw', 5), ('cottage_slate', 5), ('cottage_shingle', 5)],
        [('long_red', 9), ('long_straw', 9), ('long_slate', 9)],
        [('barn', 6), ('stable', 6.5), ('villa', 7), ('warehouse', 7)],
        [('stall_red', 3.4), ('stall_blue', 3.4), ('stall_green', 3.4), ('stall_yellow', 3.4), ('well', 2.6)],
    ],
    'walls_v6': [
        [('wall_h', 4), ('gatehouse', 13), ('tower_round', 4)],
        [('wall_v', 2), ('bridge_gate', 7), ('rocks', 6)],
        [('castle', 24)],
    ],
    'works_v6': [
        [('windmill', 5), ('watermill', 7.5), ('sawmill', 8)],
        [('logs', 3), ('planks', 3), ('crane', 4), ('rowboat', 4), ('ship', 8)],
        [('pier', 4), ('grandstand', 11), ('finish', 1.6), ('dye', 6)],
        [('fence_h', 3), ('fence_v', 1.1), ('trough', 2.4), ('board', 2.6), ('lantern', 1.6), ('haybales', 3)],
    ],
    # Land II, the sultanate (13.11.2026 "Land II/III"): its own sheet, loaded only there
    'houses_sultan_v6': [
        [('s_house_ochre', 5), ('s_house_white', 5), ('s_house_pink', 5), ('s_house_sand', 5)],
        [('s_long_ochre', 9), ('s_long_white', 9), ('s_long_pink', 9)],
        [('s_caravan', 8), ('s_shade', 5), ('s_villa', 7.5), ('s_warehouse', 7)],
        [('s_stall_carpet', 3.4), ('s_stall_spice', 3.4), ('s_stall_pots', 3.4), ('s_stall_fruit', 3.4), ('s_well', 2.6)],
    ],
    'walls_sultan_v6': [
        [('s_wall_h', 4), ('s_gatehouse', 13), ('s_tower', 4)],
        [('s_wall_v0', 2), ('s_gate', 7), ('s_rocks', 6)],
        [('s_palace', 40)],
    ],
    'works_sultan_v6': [
        [('palm', 3), ('palm2', 3.6), ('palm_date', 3), ('shrub_dry', 2.6), ('bush_flower', 3)],
        [('dhow_ship', 8), ('felucca', 4), ('s_pier', 4), ('s_grandstand', 11), ('s_finish', 1.6)],
        [('mudwall_h', 3), ('mudwall_v', 1.1), ('s_wall_v', 2), ('s_trough', 2.4), ('s_board', 2.6), ('s_lantern', 1.6)],
        [('pots', 2), ('carpets', 2), ('spices', 2.6), ('dates', 2), ('s_dye', 6)],
    ],
    # Land III, the shogunate: same grid, its own sheet
    'houses_shogun_v6': [
        [('j_house_curtain', 5), ('j_house_lantern', 5), ('j_house_white', 5), ('j_house_straw', 5)],
        [('j_long_shop', 9), ('j_long_farm', 9), ('j_long_store', 7.5)],
        [('j_stable', 6.5), ('j_teahouse', 5.5), ('j_villa', 7.5), ('j_warehouse', 7)],
        [('j_stall_rice', 3.4), ('j_stall_fish', 3.4), ('j_stall_sake', 3.4), ('j_stall_veg', 3.4), ('j_well', 2.6)],
    ],
    'walls_shogun_v6': [
        [('j_wall_h', 4), ('j_gatehouse', 13), ('j_tower', 4)],
        [('j_wall_v0', 2), ('j_gate', 7), ('j_rocks', 6)],
        [('j_castle', 40)],
    ],
    'works_shogun_v6': [
        [('pine_j', 3.6), ('sakura', 3.4), ('bamboo', 2.4), ('maple', 3), ('azalea', 3)],
        [('junk', 8), ('sampan_boat', 4), ('j_pier', 4), ('j_grandstand', 11), ('j_finish', 1.6)],
        [('bamboo_h', 3), ('bamboo_v', 1.1), ('j_wall_v', 2), ('j_trough', 2.4), ('j_board', 2.6), ('j_lantern', 1.6)],
        [('ricebales', 2.4), ('sake', 2.2), ('fish', 2), ('tea', 2), ('j_dye', 6)],
    ],
}
# the painted sheets of Land II stand closer together
DILATE = {'houses_sultan_v6': 2, 'walls_sultan_v6': 2, 'works_sultan_v6': 2, 'houses_shogun_v6': 2, 'walls_shogun_v6': 2, 'works_shogun_v6': 2}
# output sheet per painted sheet: Land I in props, every other land in its own
OUT = {'houses_sultan_v6': 'props_sultan', 'walls_sultan_v6': 'props_sultan', 'works_sultan_v6': 'props_sultan',
       'houses_shogun_v6': 'props_shogun', 'walls_shogun_v6': 'props_shogun', 'works_shogun_v6': 'props_shogun'}
SIEGE_PROPS = ['oak', 'pine', 'bush', 'hedge', 'rock', 'boulder', 'barrels', 'crate', 'sacks', 'woodpile',
               'hay', 'cart_hay', 'cart_empty', 'statue', 'chest', 'flowers_0', 'flowers_1', 'flowers_2',
               'reed_0', 'reed_1', 'tuft_0', 'tuft_1', 'tuft_big']


def key_mask(rgb):
    r, g, b = [rgb[..., i].astype(int) for i in range(3)]
    return (r > 120) & (b > 120) & (abs(r - b) < 80) & (g < np.minimum(r, b) - 60)


def blobs(name, rows):
    rgb = np.array(Image.open(os.path.join(RAW, name + '.png')).convert('RGB'))
    fg = ndimage.binary_opening(~key_mask(rgb), iterations=1)
    lab, _ = ndimage.label(ndimage.binary_dilation(fg, iterations=DILATE.get(name, 6)))
    boxes = [s for s in ndimage.find_objects(lab) if s is not None and (s[0].stop - s[0].start) * (s[1].stop - s[1].start) > 1500]
    want = sum(len(r) for r in rows)
    assert len(boxes) == want, f'{name}: {len(boxes)} objects, want {want}'
    boxes.sort(key=lambda s: (s[0].start + s[0].stop) / 2)
    out, i = {}, 0
    for row in rows:
        got = sorted(boxes[i:i + len(row)], key=lambda s: s[1].start)
        i += len(row)
        for (key, tiles), (ys, xs) in zip(row, got):
            ids, cnt = np.unique(lab[ys, xs][lab[ys, xs] > 0], return_counts=True)
            m = fg[ys, xs] & (lab[ys, xs] == ids[cnt.argmax()])
            m = ndimage.binary_fill_holes(m) & ~key_mask(rgb[ys, xs]) | (m & ~key_mask(rgb[ys, xs]))
            rgba = np.dstack([rgb[ys, xs], (m * 255).astype(np.uint8)])
            out[key] = (defringe(rgba), tiles)
    return out


def defringe(rgba):
    a = rgba[..., 3] > 0
    r, g, b = [rgba[..., i].astype(int) for i in range(3)]
    pink = (r > 140) & (b > 100) & (g < np.minimum(r, b) - 30)
    edge = a & ~ndimage.binary_erosion(a, iterations=3)
    rgba[pink & edge, 3] = 0
    return rgba


def trim(im):
    box = im.getbbox()
    return im.crop(box) if box else im


def pack(items, width=4096, pad=2):
    items = sorted(items, key=lambda t: -t[1].height)
    x = y = shelf = 0
    pos = []
    for key, im, ax, ay in items:
        if x + im.width > width:
            x, y, shelf = 0, y + shelf + pad, 0
        pos.append((key, im, x, y, ax, ay))
        x += im.width + pad
        shelf = max(shelf, im.height)
    sheet = Image.new('RGBA', (width, y + shelf), (0, 0, 0, 0))
    out = {}
    for key, im, x, y, ax, ay in pos:
        sheet.paste(im, (x, y))
        out[key] = [x, y, im.width, im.height, ax, ay]
    used = max(f[0] + f[2] for f in out.values())
    return sheet.crop((0, 0, used, sheet.height)), out


def main():
    sheets = {}
    for name, rows in SHEETS.items():
        if not os.path.exists(os.path.join(RAW, name + '.png')):
            print('skip', name)
            continue
        two, one = sheets.setdefault(OUT.get(name, 'props'), ([], []))
        for key, (rgba, tiles) in blobs(name, rows).items():
            img = trim(Image.fromarray(rgba, 'RGBA'))
            im2 = lod.hq_shrink(img, img.width / (tiles * TILE2))
            two.append((key, im2, im2.width // 2, im2.height))
            im1 = lod.hq_shrink(img, img.width / (tiles * TILE2 / 2))
            one.append((key, im1, im1.width // 2, im1.height))
    two, one = sheets.setdefault('props', ([], []))
    man = json.load(open(os.path.join(HERP, 'manifest.json')))
    for key in SIEGE_PROPS:
        im2 = Image.open(os.path.join(HERP, key + '.png')).convert('RGBA')
        m = man.get(key, {})
        ax, ay = m.get('ax', im2.width // 2), m.get('ay', im2.height)
        two.append((key, im2, ax, ay))
        one.append((key, lod.hq_shrink(im2, 2), round(ax / 2), round(ay / 2)))
    out = None
    only = os.environ.get('ONLY')
    for base, (two, one) in sheets.items():
        if only and base not in only.split(','):
            continue
        for nm, items in ((base, two), (base + '@1', one)):
            sheet, fr = pack(items)
            sheet.save(os.path.join(DST, nm + '.webp'), quality=92, alpha_quality=100, method=6)  # lossy colour, exact alpha: a third of the bytes, no visible change
            json.dump({'frames': fr}, open(os.path.join(DST, nm + '.json'), 'w'), separators=(',', ':'))
            out = out or (sheet, fr)
            print(nm, sheet.size, len(fr))
    if len(sys.argv) > 1:
        sheet, fr = out
        prev = Image.new('RGBA', sheet.size, (110, 150, 70, 255))
        prev.alpha_composite(sheet)
        prev.save(sys.argv[1])


if __name__ == '__main__':
    main()
