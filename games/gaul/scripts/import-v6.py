#!/usr/bin/env python3
"""Takes the original HerpDerp v6 figures from Siege for Gaul-Klau (decision 13.11.2026: flat
top-down world, figures stand upright exactly as in v6, five view directions, mirrored to eight).

    python3 scripts/import-v6.py

For every figure in FIGS it copies the walk, idle, dead and attack frames of
games/siege/client/assets/herpderp unchanged (2x), adds the zoom 1 variant with Siege's own
scripts/lod.py rules, and packs them into assets/v6/<figure>.webp + .json (2x) and
<figure>@1.webp + .json (zoom 1), WebP (colour q92, exact alpha), one sheet per figure and zoom as in
HERPDERP-V6.md; the game loads the 2x sheets only at zoom 2 and up. JSON frames: key -> [x, y,
w, h, ax, ay], ax/ay = foot point in sheet pixels. Keys: <figure>_<dir>_<anim><n> with dir s,
se, e, ne, n. Painted figures that Siege does not have yet (the horse) come from
art/raw via scripts/cut-v6.py and use the same layout.
"""
import json
import os
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SIEGE = os.path.join(ROOT, '..', 'siege')
SRC = os.path.join(SIEGE, 'client/assets/herpderp')
DST = os.path.join(ROOT, 'assets/v6')
sys.path.insert(0, os.path.join(SIEGE, 'scripts'))
import lod  # noqa: E402  Siege's zoom 1 rules, so the figures look the same as there

# game role -> v6 figure, and which animations the game uses
FIGS = {
    'robin': ('walk', 'idle', 'dead', 'attack'),  # the horse thief (13.11.)
    'landsknecht': ('walk', 'idle', 'dead', 'attack'),  # town watch
    'peasant': ('walk', 'idle', 'dead', 'attack'),  # angry farmer with pitchfork
    'vill1': ('walk', 'idle'), 'vill2': ('walk', 'idle'), 'vill3': ('walk', 'idle'),
    'vill4': ('walk', 'idle'), 'vill5': ('walk', 'idle'), 'vill6': ('walk', 'idle'),
    'goose': ('walk', 'idle', 'dead'), 'chicken': ('walk', 'idle', 'dead'),
    'pig': ('walk', 'idle', 'dead'),
}
# Land II (Sultanat, 13.11.2026 "Land II/III"): the HerpDerp figures of the Lords sultanate
# (games/lords/client/assets/factions, same manifest format and size as Siege's v6 figures).
# game role -> (Lords figure, animations, recolour of the teal coat or None)
LORDS = os.path.join(ROOT, '..', 'lords', 'client/assets/factions')
TEAL = (140, 195)
LAND2 = {
    'wesir': ('or_footman', ('walk', 'idle', 'dead', 'attack'), None),  # palace guard
    'dattel': ('or_worker', ('walk', 'idle', 'dead', 'attack'), None),  # angry date farmer
    'basar1': ('or_healer', ('walk', 'idle'), None),  # lamp seller
    'basar2': ('or_worker', ('walk', 'idle'), None),  # carpet porter
    'basar3': ('or_healer', ('walk', 'idle'), (350, 0.5, 0.95, 0.0)),  # in a maroon coat
}
# the three gangs of Land II wear the Lords sultanate archer, coat recoloured like the poachers
GANGS2 = {
    'gang_carpet': (335, 0.55, 1.0, 0.0),  # Teppichhändler: crimson
    'gang_spice': (45, 0.7, 1.05, 0.05),   # Gewürzschmuggler: saffron
    'gang_camel': (228, 0.5, 0.95, 0.0),   # Kameltreiber: indigo
    'gang_own2': (135, 0.55, 0.95, 0.0),   # the thief's own band: emerald
}
# Land III (Shogunat): the Lords shogunate figures; their faction colour is blue, so the gangs
# and the second townsman shift that band instead of the teal of the sultanate
BLUE = (185, 218)
LAND3 = {
    'samurai': ('jp_footman', ('walk', 'idle', 'dead', 'attack'), None),  # the shogun's watch
    'reisbauer': ('jp_worker', ('walk', 'idle', 'dead', 'attack'), None),  # angry rice farmer
    'machi1': ('jp_healer', ('walk', 'idle'), None),  # tea seller, the crier
    'machi2': ('jp_worker', ('walk', 'idle'), (110, 0.4, 0.95, 0.0)),  # porter in green
    'machi3': ('jp_worker', ('walk', 'idle'), (20, 0.45, 0.85, 0.0)),  # porter in brown
}
GANGS3 = {
    'gang_rice': (48, 0.65, 1.05, 0.05),   # Reisschieber: straw gold
    'gang_fish': (165, 0.5, 0.95, 0.0),    # Fischergilde: sea green
    'gang_ronin': (285, 0.35, 0.85, 0.0),  # Herrenlose: plum
    'gang_own3': (2, 0.72, 1.0, 0.0),      # the thief's own band (15.11.2026): scarlet
}

# The three gangs of Land I (Banden, 13.11.2026) wear the v6 poacher in their own colour:
# only the brown of hood, cloak and bow is shifted (hue, saturation, lightness scale and lift),
# face, beard, quiver and outline stay as painted.
GANGS = {
    'gang_mill': (40, 0.08, 1.5, 0.12),   # Müllerzunft: flour grey
    'gang_mud': (75, 0.45, 1.0, 0.0),     # Schlammbauern: moss green
    'gang_raft': (212, 0.55, 1.05, 0.02),  # Flößer: river blue
    'gang_own': (2, 0.72, 1.0, 0.0),       # the thief's own band (15.11.2026): scarlet
}

# party mode Goldene Gans (15.11.2026): the v6 goose with its white plumage turned to gold;
# beak, feet, eyes and outline stay as painted
GOLD = {'goose_gold': ('goose', ('walk', 'idle'))}


def gild(im):
    import colorsys
    im = im.copy()
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a < 10:
                continue
            h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
            if l > 0.42 and (s < 0.5 or 0.45 <= h <= 0.8):
                r2, g2, b2 = colorsys.hls_to_rgb(44 / 360, 0.1 + l * 0.56, 0.92)
                px[x, y] = (round(r2 * 255), round(g2 * 255), round(b2 * 255), a)
    return im


def recolour(im, hue, sat, scale, lift, band=(8, 32), light=(0.215, 0.45), smin=0.45):
    import colorsys
    im = im.copy()
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a < 10:
                continue
            h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
            if band[0] / 360 <= h <= band[1] / 360 and light[0] <= l <= light[1] and s > smin:
                r2, g2, b2 = colorsys.hls_to_rgb(hue / 360, min(0.9, l * scale + lift), sat)
                px[x, y] = (round(r2 * 255), round(g2 * 255), round(b2 * 255), a)
    return im


DIRS = {'s': 's_', 'se': 'se_', 'e': '', 'ne': 'ne_', 'n': 'n_'}
SIDE_ONLY = ('dead', 'attack')  # v6: only the side view has these


def frames_of(man, fig, anim):
    """[(key in the game, siege key)] for one animation, all directions."""
    out = []
    for d, pre in DIRS.items():
        if anim in SIDE_ONLY and d != 'e':
            continue
        i = 1
        while f'{fig}_{pre}{anim}{i}' in man:
            out.append((f'{fig}_{d}_{anim}{i}', f'{fig}_{pre}{anim}{i}'))
            i += 1
        if i == 1 and f'{fig}_{pre}{anim}' in man:  # single idle frame
            out.append((f'{fig}_{d}_{anim}1', f'{fig}_{pre}{anim}'))
    return out


def one_x(im, m):
    exact = lod.doubled(im)
    if exact is not None:
        return exact
    return lod.hq_shrink(im, 2) if m.get('hq') else lod.shrink(im, 2, 1)


def pack(items, width=2048, pad=2):
    """Shelf packing of [(key, image, ax, ay)] -> sheet, frames."""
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
    frames = {}
    for key, im, x, y, ax, ay in pos:
        sheet.paste(im, (x, y))
        frames[key] = [x, y, im.width, im.height, ax, ay]
    used = max(f[0] + f[2] for f in frames.values())
    return sheet.crop((0, 0, used, sheet.height)), frames


def save(fig, two, one):
    """<fig>.webp/.json with the 2x frames, <fig>@1.webp/.json with the zoom 1 frames."""
    for name, items in ((fig, two), (fig + '@1', one)):
        sheet, frames = pack(items)
        sheet.save(os.path.join(DST, name + '.webp'), quality=92, alpha_quality=100, method=6)  # lossy colour, exact alpha: a third of the bytes, no visible change
        json.dump({'frames': frames}, open(os.path.join(DST, name + '.json'), 'w'), separators=(',', ':'))


def load(src, man, sk):
    m = man[sk]
    im = Image.open(os.path.join(src, m.get('file') or sk + '.png')).convert('RGBA')
    if im.size != (m['w'], m['h']):
        im = im.resize((m['w'], m['h']), Image.NEAREST)
    return m, im, m.get('ax', m['w'] / 2), m.get('ay', m['h'])


def lords():
    man = json.load(open(os.path.join(LORDS, 'manifest.json'), encoding='utf-8-sig'))
    jobs = [(fig, src, anims, col, TEAL) for fig, (src, anims, col) in LAND2.items()]
    jobs += [(fig, 'or_archer', ('walk', 'idle', 'dead', 'attack'), col, TEAL) for fig, col in GANGS2.items()]
    jobs += [(fig, src, anims, col, BLUE) for fig, (src, anims, col) in LAND3.items()]
    jobs += [(fig, 'jp_archer', ('walk', 'idle', 'dead', 'attack'), col, BLUE) for fig, col in GANGS3.items()]
    for fig, src, anims, col, band in jobs:
        if ONLY and fig not in ONLY:
            continue
        two, one = [], []
        for anim in anims:
            for key, sk in frames_of(man, src, anim):
                m, im, ax, ay = load(LORDS, man, sk)
                if col:
                    im = recolour(im, *col, band=band, light=(0.12, 0.62), smin=0.25)
                key = key.replace(src + '_', fig + '_', 1)
                two.append((key, im, round(ax), round(ay)))
                one.append((key, one_x(im, m), round(ax / 2), round(ay / 2)))
        save(fig, two, one)
        print(f'{fig}: {len(two)} frames (Lords {src})')


ONLY = set(filter(None, os.environ.get('ONLY', '').split(',')))


def main():
    os.makedirs(DST, exist_ok=True)
    lords()
    if ONLY and not ONLY & (set(FIGS) | set(GANGS) | set(GOLD)):
        return
    man = json.load(open(os.path.join(SRC, 'manifest.json')))
    total = 0
    for fig, anims in FIGS.items():
        if ONLY and fig not in ONLY:
            continue
        two, one = [], []
        for anim in anims:
            for key, sk in frames_of(man, fig, anim):
                m = man[sk]
                im = Image.open(os.path.join(SRC, m.get('file') or sk + '.png')).convert('RGBA')
                if im.size != (m['w'], m['h']):
                    im = im.resize((m['w'], m['h']), Image.NEAREST)
                ax, ay = m.get('ax', m['w'] / 2), m.get('ay', m['h'])
                two.append((key, im, round(ax), round(ay)))
                one.append((key, one_x(im, m), round(ax / 2), round(ay / 2)))
        save(fig, two, one)
        total += len(two)
        print(f'{fig}: {len(two)} frames')
    for fig, (src, anims) in GOLD.items():
        if ONLY and fig not in ONLY:
            continue
        two, one = [], []
        for anim in anims:
            for key, sk in frames_of(man, src, anim):
                m, im, ax, ay = load(SRC, man, sk)
                im = gild(im)
                key = key.replace(src + '_', fig + '_', 1)
                two.append((key, im, round(ax), round(ay)))
                one.append((key, one_x(im, m), round(ax / 2), round(ay / 2)))
        save(fig, two, one)
        print(f'{fig}: {len(two)} frames (gilded {src})')
    for fig, col in GANGS.items():
        if ONLY and fig not in ONLY:
            continue
        two, one = [], []
        for anim in ('walk', 'idle', 'dead', 'attack'):
            for key, sk in frames_of(man, 'poacher', anim):
                m = man[sk]
                im = Image.open(os.path.join(SRC, m.get('file') or sk + '.png')).convert('RGBA')
                if im.size != (m['w'], m['h']):
                    im = im.resize((m['w'], m['h']), Image.NEAREST)
                im = recolour(im, *col)
                ax, ay = m.get('ax', m['w'] / 2), m.get('ay', m['h'])
                key = key.replace('poacher_', fig + '_', 1)
                two.append((key, im, round(ax), round(ay)))
                one.append((key, one_x(im, m), round(ax / 2), round(ay / 2)))
        save(fig, two, one)
        print(f'{fig}: {len(two)} frames')
    print(f'{total} frames per zoom')


if __name__ == '__main__':
    main()
