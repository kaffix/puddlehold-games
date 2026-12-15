#!/usr/bin/env python3
"""Cuts the raw top-down sheets in art/raw (ChatGPT, magenta #FF00FF background) into the
sprite atlas assets/sprites/<sheet>.png + .json.

    python3 scripts/cut-sheets.py              # every sheet in SHEETS
    python3 scripts/cut-sheets.py yard_top     # one sheet
    python3 scripts/cut-sheets.py --preview /tmp/p.png yard_top

Each painted object is found as a blob on the key colour, rows by vertical gaps, objects left
to right. Every object is scaled with one factor per sheet (keeps the proportions the sheet
was painted with), reduced to a small palette, doubled with nearest neighbour (one art pixel =
two screen pixels at zoom 1, like the v6 sheets) and packed. Figures that turn (`turn: True`)
get 16 headings, made here once (nearest-neighbour rotation of a 4x copy), so the game never
rotates pixel art at run time.
"""
import json, os, sys, argparse, math
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'art/raw')
OUT = os.path.join(ROOT, 'assets/sprites')
DIRS = 16

# Sheet layout: rows of (name, frames) groups, left to right. `ref` names the object whose
# longer side gets `ref_px` screen pixels at zoom 1; all others in the sheet use the same factor.
SHEETS = {
    # The figures and horses are no top-down sheets any more: the game draws the upright v6
    # figures (scripts/import-v6.py, scripts/cut-v6.py).
    # Oblique objects of the first props sheet (fronts visible, 12.11. 22:49) are skipped;
    # their names now come from yard_top, painted strictly from above.
    'props_top': dict(
        rows=[[('roof_red', 1), ('roof_straw', 1), ('roof_slate', 1), ('_skip', 1)],
              [('long_red', 1), ('long_straw', 1), ('tower', 1)],
              [('_skip', 1), ('_skip', 1), ('_skip', 1), ('_skip', 1), ('_skip', 1)],
              [('oak', 1), ('pine', 1), ('bush', 1), ('_skip', 1)],
              [('_skip', 1), ('_skip', 1), ('_skip', 1), ('_skip', 1), ('_skip', 1), ('_skip', 1)],
              [('haywagon', 1), ('cart', 1), ('coach', 1)]],
        ref='roof_red', ref_px=288, turn=False, turn_only=('haywagon', 'cart', 'coach')),
    'yard_top': dict(
        rows=[[('stall_red', 1), ('stall_blue', 1), ('stall_green', 1), ('stall_yellow', 1)],
              [('well', 1), ('trough', 1), ('barrel', 1), ('crates', 1), ('haybale', 1)],
              [('fence', 1), ('lantern', 1), ('board', 1), ('flowers', 1), ('cabbage', 1)],
              [('wall', 1), ('woodpile', 1), ('dungheap', 1), ('haystack', 1), ('wheel', 1)]],
        ref='stall_red', ref_px=176, turn=False, join=10,
        mult={'well': 0.62, 'trough': 0.62, 'barrel': 0.42, 'crates': 0.62, 'haybale': 0.5, 'fence': 0.62,
              'lantern': 0.42, 'board': 0.55, 'flowers': 0.6, 'cabbage': 0.72, 'wall': 0.72, 'woodpile': 0.6,
              'dungheap': 0.45, 'haystack': 0.62, 'wheel': 0.4}),
    # More house shapes, strictly from above: square and long roofs in four materials, an L-shaped
    # house, a dormer, a barn, a round tower, a courtyard house, a shed, a stable, a windmill.
    'houses_top': dict(
        rows=[[('sq_red', 1), ('sq_shingle', 1), ('sq_slate', 1), ('sq_thatch', 1)],
              [('long_red2', 1), ('long_moss', 1), ('long_slate', 1)],
              [('ell_red', 1), ('dormer_red', 1), ('barn', 1), ('round_tower', 1)],
              [('court_red', 1), ('shed', 1), ('stable', 1), ('mill', 1)]],
        ref='sq_red', ref_px=288, turn=False, join=10,
        mult={'court_red': 1.5, 'mill': 1.25}),
    # The faded fork came out pink (too close to the key): it is skipped, ico_fork_off is the
    # iron fork made grey and lighter.
    'hud_top': dict(
        rows=[[('ico_fork', 1), ('_skip', 1), ('ico_coin', 1), ('ico_horse', 1), ('ico_heart', 1)],
              [('puddle', 1), ('puddle_small', 1), ('track', 1), ('dung', 1)]],
        ref='ico_fork', ref_px=40, turn=False, join=40, derive={'ico_fork_off': ('ico_fork', 'faded')},
        # ground decals are painted as small as the icons but lie on the map at tile size.
        # The top bar icons are pixel art from scripts/make-icons.py, not these.
        mult={'puddle': 3.2, 'puddle_small': 3.2, 'track': 3.2, 'dung': 2.0}),
}


def key_mask(rgb):
    r, g, b = [rgb[..., i].astype(int) for i in range(3)]
    # magenta at any brightness: red and blue high and close, green clearly lower
    return (r > 120) & (b > 120) & (abs(r - b) < 70) & (g < np.minimum(r, b) - 60)


def blobs(fg, join=6):
    # join loose bits of one object (tail, pitchfork tines, mud spots) before labelling
    lab, n = ndimage.label(ndimage.binary_dilation(fg, iterations=join))
    out = []
    for i, sl in enumerate(ndimage.find_objects(lab), 1):
        if sl is None:
            continue
        ys, xs = sl
        if (ys.stop - ys.start) * (xs.stop - xs.start) < 400:
            continue  # specks
        out.append((ys.start, ys.stop, xs.start, xs.stop, i))
    return lab, out


def rows_of(items, want):
    """Split blobs into `want` rows at the largest vertical gaps between blob centres."""
    items = sorted(items, key=lambda b: (b[0] + b[1]) / 2)
    cy = [(b[0] + b[1]) / 2 for b in items]
    gaps = sorted(range(1, len(items)), key=lambda i: cy[i] - cy[i - 1], reverse=True)[:want - 1]
    cuts = sorted(gaps)
    rows, last = [], 0
    for c in cuts + [len(items)]:
        rows.append(sorted(items[last:c], key=lambda b: b[2]))
        last = c
    return rows


def defringe(rgba):
    """Pink-tinted edge pixels (anti-aliasing against the key) become transparent."""
    a = rgba[..., 3] > 0
    r, g, b = [rgba[..., i].astype(int) for i in range(3)]
    pink = (r > 150) & (b > 110) & (g < np.minimum(r, b) - 40)
    edge = a & ~ndimage.binary_erosion(a, iterations=2)
    rgba[pink & edge, 3] = 0
    return rgba


def to_art(rgba, f):
    """Scale by f (screen px per source px) to half size (art pixels), clean alpha, small palette."""
    h, w = rgba.shape[:2]
    aw, ah = max(1, round(w * f / 2)), max(1, round(h * f / 2))
    im = Image.fromarray(rgba, 'RGBA')
    # premultiplied box filter so transparent pixels do not darken the edges
    a = np.array(im.getchannel('A').resize((aw, ah), Image.BOX)).astype(float) / 255
    rgb = np.array(Image.fromarray(rgba[..., :3]).resize((aw, ah), Image.BOX)).astype(float)
    premul = np.array(Image.fromarray((rgba[..., :3] * (rgba[..., 3:4] / 255)).astype(np.uint8)).resize((aw, ah), Image.BOX)).astype(float)
    with np.errstate(divide='ignore', invalid='ignore'):
        col = np.where(a[..., None] > 0, premul / np.maximum(a[..., None], 1e-6), rgb)
    alpha = (a > 0.45).astype(np.uint8) * 255
    art = np.dstack([np.clip(col, 0, 255).astype(np.uint8), alpha])
    q = Image.fromarray(art[..., :3]).quantize(colors=40, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    return np.dstack([np.array(q), alpha])


def rotate(art, deg):
    """Nearest-neighbour turn of a 4x copy, back to art pixels by the centre sample."""
    im = Image.fromarray(art, 'RGBA')
    big = im.resize((im.width * 4, im.height * 4), Image.NEAREST)
    big = big.rotate(-deg, resample=Image.NEAREST, expand=True)
    bw, bh = big.size
    small = big.resize((math.ceil(bw / 4), math.ceil(bh / 4)), Image.NEAREST)
    arr = np.array(small)
    ys, xs = np.nonzero(arr[..., 3])
    if len(ys) == 0:
        return arr
    return arr  # keep the full square so the centre stays the pivot


def pack(images, pad=2, width=2048):
    """Shelf packing; returns sheet and {name: [x, y, w, h]}."""
    order = sorted(images.items(), key=lambda kv: -kv[1].shape[0])
    x = y = shelf = 0
    pos = {}
    for name, im in order:
        h, w = im.shape[:2]
        if x + w > width:
            x, y, shelf = 0, y + shelf + pad, 0
        pos[name] = (x, y, w, h)
        x += w + pad
        shelf = max(shelf, h)
    sheet = np.zeros((y + shelf, width, 4), np.uint8)
    for name, im in images.items():
        px, py, w, h = pos[name]
        sheet[py:py + h, px:px + w] = im
    used = max(p[0] + p[2] for p in pos.values())
    return sheet[:, :used], {k: list(map(int, v)) for k, v in pos.items()}


def cut(name, preview=None):
    spec = SHEETS[name]
    src = np.array(Image.open(os.path.join(RAW, name + '.png')).convert('RGB'))
    fg = ~key_mask(src)
    fg = ndimage.binary_opening(fg, iterations=1)
    lab, found = blobs(fg, spec.get('join', 6))
    rows = rows_of(found, len(spec['rows']))
    objs = {}
    for r, (row, groups) in enumerate(zip(rows, spec['rows'])):
        want = sum(n for _, n in groups)
        if len(row) != want:
            raise SystemExit(f'{name}: row {r + 1} has {len(row)} objects, expected {want}')
        i = 0
        for key, n in groups:
            for k in range(n):
                y0, y1, x0, x1, li = row[i]
                i += 1
                m = (lab[y0:y1, x0:x1] == li) & fg[y0:y1, x0:x1]
                rgba = np.dstack([src[y0:y1, x0:x1], m.astype(np.uint8) * 255])
                if key != '_skip':
                    objs[key if n == 1 else f'{key}_{k + 1}'] = defringe(rgba)
    for key, (base, how) in spec.get('derive', {}).items():
        d = objs[base].copy()
        if how == 'faded':
            g = d[..., :3].astype(float).mean(axis=2, keepdims=True)
            d[..., :3] = np.clip(g * 0.5 + 110, 0, 255).astype(np.uint8)
        objs[key] = d
    ref = objs.get(spec['ref']) if spec['ref'] in objs else objs[spec['ref'] + '_1']
    f = spec['ref_px'] / max(ref.shape[:2])
    out, meta = {}, {}
    turn_only = spec.get('turn_only', ())
    for key, rgba in objs.items():
        art = to_art(rgba, f * spec.get('mult', {}).get(key, 1))
        base = key.rsplit('_', 1)[0] if key[-1].isdigit() else key
        turns = spec['turn'] or base in turn_only
        if turns:
            for d in range(DIRS):
                a = rotate(art, d * 360 / DIRS)
                out[f'{key}@{d}'] = np.array(Image.fromarray(a, 'RGBA').resize((a.shape[1] * 2, a.shape[0] * 2), Image.NEAREST))
        else:
            out[key] = np.array(Image.fromarray(art, 'RGBA').resize((art.shape[1] * 2, art.shape[0] * 2), Image.NEAREST))
    for key in spec.get('loose', ()):  # HUD icons as single files for <img> in the page
        Image.fromarray(out[key], 'RGBA').save(os.path.join(ROOT, 'assets/ui', key + '.png'), optimize=True)
    os.makedirs(OUT, exist_ok=True)
    sheet, pos = pack(out, width=4096 if len(out) > 100 else 2048)  # stays under 4096 x 4096 (phone GPUs)
    Image.fromarray(sheet, 'RGBA').save(os.path.join(OUT, name + '.png'), optimize=True)
    with open(os.path.join(OUT, name + '.json'), 'w') as fh:
        json.dump({'dirs': DIRS, 'frames': pos}, fh, separators=(',', ':'), sort_keys=True)
    print(f'{name}: {len(objs)} objects, {len(out)} images, sheet {sheet.shape[1]}x{sheet.shape[0]}, scale {f:.3f}')
    if preview:
        bg = Image.new('RGBA', (sheet.shape[1], sheet.shape[0]), (90, 140, 70, 255))
        bg.alpha_composite(Image.fromarray(sheet, 'RGBA'))
        bg.save(preview)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('names', nargs='*')
    ap.add_argument('--preview')
    a = ap.parse_args()
    for n in a.names or [k for k in SHEETS if os.path.exists(os.path.join(RAW, k + '.png'))]:
        cut(n, a.preview)
