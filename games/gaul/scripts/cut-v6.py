#!/usr/bin/env python3
"""Cuts the painted v6 horse sheets into the same layout as scripts/import-v6.py: five view
directions s, se, e, ne, n (mirrored to eight in the game), four gallop frames each, every coat,
one sheet per figure and zoom (<fig>.webp 2x, <fig>@1.webp zoom 1).

    python3 scripts/cut-v6.py [preview.png]
    ONLY=pony,ponyr python3 scripts/cut-v6.py   # rebuild just these figures

Siege's v6 set has no horse, so it was painted after the v6 figures (reference uploaded, magenta
key): art/raw/horse_v6.png (saddled bay) and rider_v6.png (the same poses with Robin, the thief
from Siege's v6 set, in the saddle). The *_grey sheets are the very same pictures with the coat
painted plain grey; the other coats are mapped onto that grey by brightness, so saddle, mane and
Robin keep their colours. Keys: horse_<coat>_<dir>_gallop<n>, rider_<coat>_<dir>_gallop<n>; the
bay has no coat part (horse_<dir>_gallop<n>). Frame values as in import-v6.py: [x, y, w, h, ax, ay]
with ax/ay the foot point.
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
sys.path.insert(0, os.path.join(ROOT, '..', 'siege', 'scripts'))
import lod  # noqa: E402

DIRS = ['s', 'se', 'e', 'ne', 'n']
SCALE = 0.75  # raw px -> 2x px: the rider's head then matches the walking v6 Robin
# Coats as in js/sim.js COATS: '' is the painted bay, 'grey' the painted grey sheet as it is,
# the others are (dark, light) ramps laid over the grey by brightness.
COATS = {
    '': None,
    'grey': None,
    'chestnut': ((92, 28, 20), (200, 82, 52)),
    'dun': ((116, 86, 46), (236, 208, 146)),
    'black': ((24, 22, 28), (100, 96, 108)),
    'white': ((168, 166, 172), (255, 253, 247)),
}
SRC = {'': '{}_v6', 'grey': '{}_v6_grey'}
# Painted only in grey: the bay is laid over it like the other coats. The farmer (riders on the
# roads) has every coat; the coach keeps its grey horse.
BAY = ((84, 44, 22), (196, 116, 62))
GREY_ONLY = {'farmer': list(COATS), 'coach': ['grey'], 'coachr': ['grey']}
# The coach sheets (coachr: Robin on the bench) are painted smaller; drawn 1.6x so the driver's
# head comes close to the walking figures and the coach outsizes a ridden horse.
FIG_SCALE = {'coach': SCALE * 1.6, 'coachr': SCALE * 1.6,
             # The pony comes out nearly horse-sized; a little smaller so it reads as a pony while
             # Robin on it stays close to his size on the horse.
             'pony': SCALE * 0.88, 'ponyr': SCALE * 0.88, 'donkey': SCALE * 0.84, 'donkeyr': SCALE * 0.84,
             # the carts like the coach: the driver's head close to the walking figures
             **{k: SCALE * 1.35 for k in ('oxcart', 'oxcartr', 'hay', 'hayr', 'post', 'postr', 'vogt', 'vogtr', 'camcart', 'camcartr', 'gissha', 'gisshar', 'rickshaw', 'rickshawr')},
             # the elephant outsizes every cart
             **{k: SCALE * 1.5 for k in ('elephant', 'elephantr')}}
# More mounts and carts (Fahrzeuge, 13.11.2026), each painted in one look only, with and
# without Robin: art/raw/<fig>_v6.png. The carts with a driver are the road traffic, the ones
# with Robin are what the player drives.
PAINTED = ['pony', 'ponyr', 'donkey', 'donkeyr', 'draft', 'draftr', 'oxcart', 'oxcartr', 'hay', 'hayr',
           'post', 'postr', 'vogt', 'vogtr', 'raft', 'raftr',
           # Land II, the sultanate: camel (saddled, with a trader for the roads, with Robin),
           # camel cart, elephant with a howdah and the river dhow
           'camel', 'camelf', 'camelr', 'camcart', 'camcartr', 'elephant', 'elephantr', 'dhow', 'dhowr',
           # Land III, the shogunate: a travelling merchant on horseback, the rickshaw, the shogun's
           # ox carriage and the sampan
           'wanderer', 'rickshaw', 'rickshawr', 'gissha', 'gisshar', 'sampan', 'sampanr']


def key_mask(rgb):
    r, g, b = [rgb[..., i].astype(int) for i in range(3)]
    return (r > 120) & (b > 120) & (abs(r - b) < 70) & (g < np.minimum(r, b) - 60)


def frames(name, grow=8):
    """[[rgba crop, (x0, y0)] * 4] * 5 rows from one raw sheet."""
    rgb = np.array(Image.open(os.path.join(RAW, name + '.png')).convert('RGB'))
    fg = ~key_mask(rgb)
    fg = ndimage.binary_opening(fg, iterations=1)
    lab, n = ndimage.label(ndimage.binary_dilation(fg, iterations=grow))
    boxes = [s for s in ndimage.find_objects(lab) if s is not None and (s[0].stop - s[0].start) * (s[1].stop - s[1].start) > 4000]
    # long carts can touch their neighbour in the side view: split a twice-wide box at its
    # emptiest column and give each half its own label
    med = np.median([b[1].stop - b[1].start for b in boxes])
    for b in [b for b in boxes if b[1].stop - b[1].start > 1.7 * med]:
        ys, xs = b
        w = xs.stop - xs.start
        cols = fg[ys, xs].sum(0)[int(w * 0.3):int(w * 0.7)]
        cut = xs.start + int(w * 0.3) + int(cols.argmin())
        # every undilated piece goes to the side its centre lies on, so a nose crossing the cut
        # stays with its own horse
        n += 1
        parts, k = ndimage.label(fg[ys, xs])
        sub = lab[ys, xs]
        for i, c in enumerate(ndimage.center_of_mass(parts > 0, parts, range(1, k + 1)), 1):
            if xs.start + c[1] >= cut:
                sub[parts == i] = n
        mine = parts > 0
        right = xs.start + np.nonzero((mine & (sub == n)).any(0))[0]
        left = xs.start + np.nonzero((mine & (sub != n)).any(0))[0]
        boxes.remove(b)
        boxes += [(ys, slice(left[0], left[-1] + 1)), (ys, slice(right[0], right[-1] + 1))]
    boxes.sort(key=lambda s: (s[0].start + s[0].stop) / 2)
    assert len(boxes) == 20, f'{name}: {len(boxes)} figures, want 20'
    rows = [sorted(boxes[i * 4:i * 4 + 4], key=lambda s: s[1].start) for i in range(5)]
    out = []
    for row in rows:
        r = []
        for ys, xs in row:
            ids, cnt = np.unique(lab[ys, xs][lab[ys, xs] > 0], return_counts=True)
            m = fg[ys, xs] & (lab[ys, xs] == ids[cnt.argmax()])
            rgba = np.dstack([rgb[ys, xs], (m * 255).astype(np.uint8)])
            r.append((defringe(rgba), (xs.start, ys.start)))
        out.append(r)
    return out


def defringe(rgba):
    a = rgba[..., 3] > 0
    r, g, b = [rgba[..., i].astype(int) for i in range(3)]
    pink = (r > 140) & (b > 100) & (g < np.minimum(r, b) - 30)
    edge = a & ~ndimage.binary_erosion(a, iterations=3)
    rgba[pink & edge, 3] = 0
    return rgba


def hsv(img):
    a = img[..., :3].astype(float) / 255
    mx, mn = a.max(-1), a.min(-1)
    return np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0), mx


def coat_mask(img):
    """The grey coat: unsaturated mid to light grey in pieces of some size (the rabbit and the
    eye whites are lighter, the mane and the outline darker)."""
    s, v = hsv(img)
    m = (img[..., 3] > 0) & (s < 0.26) & (v >= 0.40) & (v <= 0.93)
    lab, n = ndimage.label(m)
    if not n:
        return m
    size = ndimage.sum(m, lab, range(1, n + 1))
    return np.isin(lab, np.nonzero(size >= 300)[0] + 1)


def recolour(img, coat, bay=False):
    ramp = BAY if bay and coat == '' else COATS[coat]
    if not ramp:
        return img
    m = coat_mask(img)
    _, v = hsv(img)
    t = np.clip((v - 0.45) / 0.47, 0, 1)[..., None]
    lo, hi = (np.array(c, float) for c in ramp)
    out = img.copy()
    out[..., :3] = np.where(m[..., None], (lo + (hi - lo) * t).astype(np.uint8), img[..., :3])
    return out


def anchor(im, broad=False):
    """Foot point: centre of the body (lower half of the opaque pixels) and the hoof line. broad:
    the lowest row that is at least a quarter as wide as the widest (a raft's waterline, not the
    tip of Robin's punting pole)."""
    a = np.array(im)[..., 3] > 0
    ys, xs = np.nonzero(a)
    low = ys >= (ys.min() + ys.max()) / 2
    bottom = int(ys.max())
    if broad:
        w = a.sum(1)
        bottom = int(np.nonzero(w >= w.max() / 4)[0].max())
    return round(float(xs[low].mean())), bottom + 1


def pack(items, width=2048, pad=2):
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


def build(fig, src, coats=COATS):
    sc = FIG_SCALE.get(fig, SCALE)
    two, one = [], []
    for coat in coats:
        pre = f'{fig}_{coat}_' if coat else f'{fig}_'
        rows = src[''] if coat == '' and '' in src else src['grey']
        for d, row in zip(DIRS, rows):
            for n, (rgba, _) in enumerate(row, 1):
                img = Image.fromarray(recolour(rgba, coat, '' not in src), 'RGBA')
                im2 = lod.hq_shrink(img, 1 / sc)
                ax, ay = anchor(im2, fig.startswith(('raft', 'dhow', 'sampan')))
                key = f'{pre}{d}_gallop{n}'
                two.append((key, im2, ax, ay))
                one.append((key, lod.hq_shrink(img, 2 / sc), round(ax / 2), round(ay / 2)))
    out = None
    for name, items in ((fig, two), (fig + '@1', one)):
        sheet, fr = pack(items)
        sheet.save(os.path.join(DST, name + '.webp'), quality=92, alpha_quality=100, method=6)  # lossy colour, exact alpha: a third of the bytes, no visible change
        json.dump({'frames': fr}, open(os.path.join(DST, name + '.json'), 'w'), separators=(',', ':'))
        out = out or (sheet, fr)
    print(f'{fig}: {len(two)} frames')
    return out


def preview(path, figs):
    """Every coat of the side view and all directions of the bay, on the v6 ground colour."""
    tiles = []
    for fig, (sheet, fr) in figs.items():
        for coat in COATS:
            if f'{fig}_{coat}_s_gallop1' not in fr and coat:
                continue
            pre = f'{fig}_{coat}_' if coat else f'{fig}_'
            for d in DIRS if not coat else ['e', 's']:
                for n in (1, 2, 3, 4) if not coat else (1,):
                    x, y, w, h, *_ = fr[f'{pre}{d}_gallop{n}']
                    tiles.append(sheet.crop((x, y, x + w, y + h)))
    W, x, y, row = 1600, 0, 0, 0
    places = []
    for t in tiles:
        if x + t.width > W:
            x, y, row = 0, y + row + 8, 0
        places.append((t, x, y))
        x += t.width + 8
        row = max(row, t.height)
    out = Image.new('RGBA', (W, y + row), (236, 226, 200, 255))
    for t, x, y in places:
        out.alpha_composite(t, (x, y))
    out.save(path)


def main():
    os.makedirs(DST, exist_ok=True)
    only = set(filter(None, os.environ.get('ONLY', '').split(',')))
    want = lambda fig: not only or fig in only  # noqa: E731
    out = {}
    for fig in ('horse', 'rider'):
        if want(fig):
            out[fig] = build(fig, {k: frames(v.format(fig)) for k, v in SRC.items()})
    for fig, coats in GREY_ONLY.items():
        if want(fig):
            build(fig, {'grey': frames(f'{fig}_v6_grey', 3)}, coats)
    for fig in PAINTED:
        if want(fig) and os.path.exists(os.path.join(RAW, f'{fig}_v6.png')):
            build(fig, {'': frames(f'{fig}_v6', 3)}, [''])
    if len(sys.argv) > 1 and out:
        preview(sys.argv[1], out)


if __name__ == '__main__':
    main()
