"""Packs Brunnengräber's many small sprites into a few lossless WebP sheets (BG-05, X-15), so the
game loads what it needs first and the rest later, in a handful of requests instead of ~250.

The PNG files stay the source (make-brunnen*.py write them, tests check them); this script only
reads them and the HerpDerp props the game draws, and writes client/brunnen/sheets/<name>.webp plus
sheets.json: {name: {key: [x, y, w, h]}}. Pixels are copied one to one, the game slices the sheets
back into single images when they arrive.

Sheets:
  world      tiles, rims, cracks, ores, relics, gear: everything the shaft needs
  surface    sky, hills, clouds and the props round the well at the start
  village    what the finished wells add to the village (buildings, people, animals)
  extras     finds that are painted props, dust and sparkle
  dig_<tool> the digger's frames for one tool tier (gabel, eisen, stahl, gold)

Usage: python3 scripts/pack-brunnen.py   (from games/survivor)
"""
import json
import os

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'client')
OWN = os.path.join(ROOT, 'brunnen', 'sprites')
HD = os.path.join(ROOT, 'assets', 'herpderp')
STACK = os.path.join(ROOT, 'stack', 'sprites')
DST = os.path.join(ROOT, 'brunnen', 'sheets')

LAYER_KEYS = ['erde', 'lehm', 'sand', 'schiefer', 'granit', 'hoehle', 'ruine', 'glut']
TOOLS = ['gabel', 'eisen', 'stahl', 'gold']
# same lists as brunnen.js
WORLD = [f'{l}_{v}' for l in LAYER_KEYS for v in ('0', '1', '2', 'back')] + [
    'edge_n', 'edge_s', 'edge_w', 'edge_e', 'shade_top', 'crack_1', 'crack_2', 'crack_3',
    'ore_kupfer', 'ore_silber', 'ore_gold', 'ore_glut', 'find_ente', 'find_hufeisen', 'find_kerze', 'find_kochtopf', 'find_gral',
    'fels', 'findling', 'wasser', 'grund', 'dark', 'dim', 'gras',
    'kiepe_1', 'kiepe_2', 'kiepe_3', 'laterne_1', 'laterne_2', 'laterne_3',
]
SURFACE_HD = ['well', 'oak', 'pine', 'hay', 'crate', 'house_a', 'sacks', 'woodpile']
STACK_KEYS = ['sky_day', 'cloud1', 'cloud2', 'cloud3', 'hills_far', 'hills_near']
VILLAGE_HD = ['stall', 'house_b', 'house_c', 'shop', 'statue', 'cart_hay'] + [
    f'{k}_idle{i + 1}' for k, n in {'hen': 2, 'sheep': 4, 'monk': 4, 'pig': 4, 'barde': 4, 'goose': 4, 'hildegard': 4}.items() for i in range(n)]
EXTRAS_HD = ['chest', 'coins2', 'drop_hammer', 'gem_1', 'gem_2', 'gem_3', 'gem_4'] + [f'drop_dust_{i}' for i in range(5)] + [f'fx_levelup_{i}' for i in range(4)]


def load(path):
    return Image.open(path).convert('RGBA')


def pack(items, maxw=1024):
    """Shelf packing with a 1 px gap; items: [(key, image)] -> (sheet, {key: [x, y, w, h]})."""
    items = sorted(items, key=lambda t: (-t[1].height, t[0]))
    x = y = shelf = used = 0
    pos = []
    for key, im in items:
        if x + im.width > maxw:
            x, y, shelf = 0, y + shelf + 1, 0
        pos.append((key, im, x, y))
        x += im.width + 1
        shelf = max(shelf, im.height)
        used = max(used, x - 1)
    sheet = Image.new('RGBA', (used, y + shelf), (0, 0, 0, 0))
    rects = {}
    for key, im, px, py in pos:
        sheet.alpha_composite(im, (px, py))
        rects[key] = [px, py, im.width, im.height]
    return sheet, rects


def main():
    os.makedirs(DST, exist_ok=True)
    for f in os.listdir(DST):
        os.remove(os.path.join(DST, f))
    groups = {
        'world': [(k, load(os.path.join(OWN, f'{k}.png'))) for k in WORLD],
        'surface': [(k, load(os.path.join(HD, f'{k}.png'))) for k in SURFACE_HD] + [(k, load(os.path.join(STACK, f'{k}.png'))) for k in STACK_KEYS],
        'village': [(k, load(os.path.join(HD, f'{k}.png'))) for k in VILLAGE_HD],
        'extras': [(k, load(os.path.join(HD, f'{k}.png'))) for k in EXTRAS_HD],
    }
    frames = sorted(f[len('dig_gabel_'):-4] for f in os.listdir(OWN) if f.startswith('dig_gabel_') and f.endswith('.png'))
    for t in TOOLS:
        groups[f'dig_{t}'] = [(f'dig_{t}_{f}', load(os.path.join(OWN, f'dig_{t}_{f}.png'))) for f in frames]
    meta = {}
    for name, items in groups.items():
        sheet, rects = pack(items)
        # exact: keep the colour under fully transparent pixels too, so scaling blends exactly like the PNGs
        sheet.save(os.path.join(DST, f'{name}.webp'), 'WEBP', lossless=True, quality=100, method=6, exact=True)
        meta[name] = rects
        print(f'{name}: {len(items)} images, {sheet.width}x{sheet.height}, {os.path.getsize(os.path.join(DST, f"{name}.webp")) // 1024} KB')
    with open(os.path.join(DST, 'sheets.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'), sort_keys=True)


if __name__ == '__main__':
    main()
