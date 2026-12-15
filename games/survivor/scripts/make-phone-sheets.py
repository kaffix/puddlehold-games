#!/usr/bin/env python3
"""Packs the sprites of Idle-Dorf and Pfützenschlucker into a few lossless WebP sheets.

    python3 scripts/make-phone-sheets.py [village|gulp ...]

Both games drew every sprite from its own PNG (75 and 160 requests, 1.8 MB). The sheets come in
groups so the page loads what the first picture needs and the rest later:
  a     everything the first picture can show (ground, props, small animals, the first buildings,
        the puddle faces and arrows of Pfützenschlucker)
  b     the other buildings and figures, fetched in the background
  keep  the castle alone (656 KB as PNG), fetched when it is shown or built
Reads assets/herpderp/<key>.png (the shared stock, never touched) and client/gulp/sprites/*.png;
writes client/<game>/img/<group>-<hash>.webp and client/<game>/img/sheets.js (group files plus
a rectangle per sprite, also its size, so game rules do not wait for the pixels). Pixels stay
exactly as they were; only fully transparent pixels lose their colour.
"""
import hashlib
import os
import re
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CLIENT = os.path.join(HERE, '..', 'client')
STOCK = os.path.join(CLIENT, 'assets', 'herpderp')
SHEET_W = 2048  # safe texture size on old phones
PAD = 1         # transparent gap, so a sprite never bleeds into its neighbour


def keys_of(src, name):
    body = re.search(r'const ' + name + r' = \{(.*?)\n\};', src, re.S).group(1)
    return re.findall(r'\b(\w+): \[', body)


# first-picture sprites of the village (fresh village: field, hut and stall as ghosts, the forest
# edge, the animals and the first villager, the coin fly-out; the well is the next ghost after the hut)
VILLAGE_A = (
    'tex_grass tex_lush tex_cobble tex_dirt tex_water pine oak oak2 bush bush2 rock boulder hedge fence '
    'pad_farm house_a stall well coins hen proj_coin_0 proj_coin_1 proj_coin_2 proj_coin_3 sheep_idle1 '
    'sheep_walk1 sheep_walk2 sheep_walk3 sheep_walk4 goose_walk1 goose_walk2 goose_walk3 goose_walk4 '
    'goose_walk5 goose_walk6 goose_walk7 goose_walk8 peasant_walk1 peasant_walk2 peasant_walk3 peasant_walk4 '
    'peasant_walk5 peasant_walk6 peasant_walk7 peasant_walk8'
).split()
# Pfützenschlucker: everything small (what a puddle swallows first); the buildings come later
GULP_LATER = 'stall pad_farm house_a house_b house_c shop cave barracks stonecircle well'.split()


def game_village():
    keys = keys_of(open(os.path.join(CLIENT, 'village', 'village.js'), encoding='utf-8').read(), 'SPR')
    src = {k: os.path.join(STOCK, k + '.png') for k in keys}
    groups = {'a': [k for k in keys if k in VILLAGE_A], 'keep': ['keep']}
    groups['b'] = [k for k in keys if k not in groups['a'] and k != 'keep']
    return src, groups


def game_gulp():
    keys = keys_of(open(os.path.join(CLIENT, 'gulp', 'gulp.js'), encoding='utf-8').read(), 'HD')
    own_dir = os.path.join(CLIENT, 'gulp', 'sprites')
    own = sorted(f[:-4] for f in os.listdir(own_dir) if f.endswith('.png'))
    src = {k: os.path.join(STOCK, k + '.png') for k in keys}
    src.update({k: os.path.join(own_dir, k + '.png') for k in own})
    groups = {'a': [k for k in src if k not in GULP_LATER and k != 'keep'],
              'b': [k for k in GULP_LATER if k in src], 'keep': ['keep']}
    return src, groups


def pack(names, images):
    """Shelf packing, tallest first, into sheets of at most SHEET_W x SHEET_W.
    Returns [(names, {name: (x, y)}, width, height)]."""
    order = sorted(names, key=lambda k: (-images[k].height, -images[k].width, k))
    sheets, place, x, y, shelf, width = [], {}, 0, 0, 0, 0
    for k in order:
        w, h = images[k].size
        if w > SHEET_W or h > SHEET_W:
            raise SystemExit(f'{k} is {w}x{h} px, the sheet {SHEET_W}')
        if x + w > SHEET_W:
            x, y, shelf = 0, y + shelf + PAD, 0
        if y + h > SHEET_W:  # a new sheet
            sheets.append((list(place), place, width, y + shelf))
            place, x, y, shelf, width = {}, 0, 0, 0, 0
        place[k] = (x, y)
        x += w + PAD
        width = max(width, x - PAD)
        shelf = max(shelf, h)
    sheets.append((list(place), place, width, y + shelf))
    return sheets


def build(game, src, groups):
    out = os.path.join(CLIENT, game, 'img')
    os.makedirs(out, exist_ok=True)
    for f in os.listdir(out):
        if f.endswith('.webp'):
            os.remove(os.path.join(out, f))
    images = {k: Image.open(p).convert('RGBA') for k, p in src.items()}
    sheets, sprites, total = {}, {}, 0
    for g, names in groups.items():
        for n, (members, place, width, height) in enumerate(pack(names, images)):
            sid = f'{g}{n}'
            sheet = Image.new('RGBA', (width, height), (0, 0, 0, 0))
            for k in members:
                sheet.paste(images[k], place[k])
            path = os.path.join(out, f'{sid}.webp')
            sheet.save(path, 'WEBP', lossless=True, quality=100, method=6, exact=False)
            digest = hashlib.sha1(open(path, 'rb').read()).hexdigest()[:10]
            file = f'{sid}-{digest}.webp'
            os.replace(path, os.path.join(out, file))
            size = os.path.getsize(os.path.join(out, file))
            total += size
            sheets[sid] = {'group': g, 'file': file, 'w': width, 'h': height}
            for k in members:
                sprites[k] = [sid, *place[k], *images[k].size]
            print(f'{game}/{sid}: {len(members)} sprites, {width}x{height}, {size // 1024} KB')
    # a test recomputes this from the source PNGs, so a redrawn sprite cannot hide behind old sheets
    source = hashlib.sha1(b''.join(k.encode() + open(src[k], 'rb').read() for k in sorted(src))).hexdigest()[:16]
    lines = ['// Generated by scripts/make-phone-sheets.py, do not edit by hand.',
             '// sheets: files by group; sprites: [sheet, x, y, w, h] of every sprite in its sheet;',
             '// SOURCE: hash of the source PNGs (key + bytes, sorted by key), checked by the tests.',
             f"export const SOURCE = '{source}';",
             'export const SHEETS = {']
    lines += [f"  {sid}: {{ group: '{s['group']}', file: '{s['file']}' }}," for sid, s in sheets.items()]
    lines += ['};', 'export const SPRITES = {']
    lines += [f"  {k}: ['{v[0]}', {v[1]}, {v[2]}, {v[3]}, {v[4]}]," for k, v in sorted(sprites.items())]
    lines += ['};', '']
    with open(os.path.join(out, 'sheets.js'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines))
    print(f'{game}: {len(sprites)} sprites, {total // 1024} KB in {len(sheets)} sheets')


if __name__ == '__main__':
    todo = sys.argv[1:] or ['village', 'gulp']
    for g in todo:
        src, groups = {'village': game_village, 'gulp': game_gulp}[g]()
        build(g, src, groups)
