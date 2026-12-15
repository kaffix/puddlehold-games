#!/usr/bin/env python3
"""Cuts the funnyderpy sheets in art/sheets/raw/funnyderpy (magenta background) into the
client/assets/funnyderpy set, rasterised once per zoom step instead of once at 2x.

    python3 scripts/funnyderpy-import.py --all                  # every sheet in art/sheets/funnyderpy.json
    python3 scripts/funnyderpy-import.py karl_views [--preview p.png]

The HerpDerp set stores one 2x image per frame and lets the browser shrink it at zoom 1 and
0.5, which smears the outline and drops pixel rows. Here every frame is rendered from the raw
sheet straight to each zoom step's device grid (Lanczos, hard alpha, small palette, 1 px ink
outline) and the client blits the matching variant 1:1 (render/assets.js):

    <key>.png       ss 2    zoom 2 (or zoom 1 on a 2x display)
    <key>@1.png     ss 1    zoom 1
    <key>@0.5.png   ss 0.5  zoom 0.5

Sheets are listed in art/sheets/funnyderpy.json (layout, keys, size reference); an unlisted
sheet is cut as a 6 x 12 unit sheet named after its file. A hero side set (layout `sideset`)
comes as three files `<key>-idle-walk.png` (idle 4, walk 8+), `<key>-attack-cast.png`
(attack 6, cast 6) and `<key>-hit-dead.png` (hit 2 + stumble, dead 4); a creep set (`creepset`)
as `<key>-idle-walk.png` and `<key>-attack-dead.png` (attack 6; hit 2 + stumble, dead 2-3).
Loose pieces (sparkles, a dropped crown) are attached to the nearest figure of their row, a
missile beside the attack frames is dropped. Figures are scaled so their painted
height (units) or width (props, buildings) matches the HerpDerp sprite of the same key, so the
style switch keeps every gameplay size. After a run, rebuild the atlas (npm run atlas).
"""
import argparse
import importlib.util
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'art/sheets/raw/funnyderpy')
OUT = os.path.join(ROOT, 'client/assets/funnyderpy')
HD = os.path.join(ROOT, 'client/assets/herpderp')
REGISTRY = os.path.join(ROOT, 'art/sheets/funnyderpy.json')
TIERS = (2, 1, 0.5)       # ss of each variant: art px per screen px at zoom 1
PALETTE = {2: 64, 1: 48, 0.5: 32}

# The HerpDerp cutter supplies the sheet analysis (key colour, blobs, rows, merged figures).
_spec = importlib.util.spec_from_file_location('sheet_import', os.path.join(ROOT, 'scripts/sheet-import.py'))
si = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(si)

LAYOUTS = {
    'unit': si.UNIT_ROWS,                                   # 6 rows x 12: side, combat, s, se, ne, n
    'diag': si.DIAG_ROWS,                                   # 2 rows x 12: se, ne
    'views': [[('idle', 1), ('s_idle', 1), ('n_idle', 1)]],  # one row: side, front, back idle
}


def variant_name(key, tier):
    return key if tier == 2 else '%s@%g' % (key, tier)


def luminance(rgb):
    return rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114


def rasterise(f, scale, tier):
    """One figure at `scale` screen px per sheet px, on the grid of zoom step `tier`."""
    h, w = f['mask'].shape
    k = scale * tier
    W, H = max(1, round(w * k)), max(1, round(h * k))
    rgba = np.dstack([f['rgb'], f['mask'] * 255]).astype(np.uint8)
    # premultiplied Lanczos: no key-colour fringe, sharp interior edges
    pm = rgba.astype(np.float32)
    pm[..., :3] *= pm[..., 3:] / 255
    sm = np.array(Image.fromarray(pm.astype(np.uint8), 'RGBA').resize((W, H), Image.LANCZOS)).astype(np.float32)
    al = np.array(Image.fromarray(rgba, 'RGBA').getchannel('A').resize((W, H), Image.LANCZOS)).astype(np.float32)
    keep = al > 127
    if not keep.any():
        keep[H // 2, W // 2] = True
    rgb = (sm[..., :3] * 255 / np.maximum(al[..., None], 1)).clip(0, 255).astype(np.uint8)
    # the palette is fitted to the figure only: the transparent area takes its mean colour
    mean = rgb[keep].mean(0).astype(np.uint8)
    rgb = np.where(keep[..., None], rgb, mean)
    q = Image.fromarray(rgb, "RGB").quantize(PALETTE[tier], method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    rgb = np.array(q.convert('RGB'))
    # closed 1 px outline in the figure's own ink (its darkest tone), which also swallows the
    # magenta halo the key leaves at the edge
    lum = luminance(rgb.astype(float))
    ink = rgb[keep][np.argmin(lum[keep])]
    if luminance(ink.astype(float)) > 70:
        ink = np.array((24, 14, 16), np.uint8)
    edge = keep & ~ndimage.binary_erosion(keep, border_value=0)
    rgb[edge] = ink
    r_, g_, b_ = [rgb[..., i].astype(int) for i in range(3)]
    halo = keep & (r_ > g_ + 50) & (b_ > g_ + 50) & ndimage.binary_dilation(edge, iterations=1)
    rgb[halo] = ink
    return Image.fromarray(np.dstack([rgb, keep * 255]).astype(np.uint8), 'RGBA')


def hd_measure(key, height):
    """Painted height or width of the HerpDerp sprite `key` in screen px at zoom 1."""
    man = json.load(open(os.path.join(HD, 'manifest.json')))
    if key not in man:
        return None
    e = man[key]
    a = np.array(Image.open(os.path.join(HD, e.get('file') or key + '.png')).convert('RGBA'))[..., 3] > 127
    idx = np.nonzero(a.any(1) if height else a.any(0))[0]
    return (idx[-1] - idx[0] + 1) / e['ss']


def load_manifest():
    p = os.path.join(OUT, 'manifest.json')
    return json.load(open(p)) if os.path.exists(p) else {}


def save_manifest(man):
    os.makedirs(OUT, exist_ok=True)
    json.dump(dict(sorted(man.items())), open(os.path.join(OUT, 'manifest.json'), 'w'), indent=1)


def write(man, key, f, scale, foot=None, anchor=None):
    """All zoom variants of one figure. `foot` is the sheet row's foot line (y); `anchor` the
    ground point as fractions of the image size (a building's footprint centre); without both
    the figure stands on its own bottom edge."""
    for tier in TIERS:
        im = rasterise(f, scale, tier)
        name = variant_name(key, tier)
        im.quantize(PALETTE[tier] + 1, method=Image.Quantize.FASTOCTREE).save(os.path.join(OUT, name + '.png'), optimize=True)
        ax, ay = im.width // 2, im.height
        if foot is not None:
            ay = round((foot - f['y0']) * scale * tier)
        elif anchor:
            ax, ay = round(anchor[0] * im.width), round(anchor[1] * im.height)
        man[name] = {'w': im.width, 'h': im.height, 'ax': ax, 'ay': min(ay, im.height + 20 * tier), 'left': False, 'ss': tier, 'ss0': tier}
    return Image.open(os.path.join(OUT, key + '.png')).convert('RGBA')


def prune(man, key):
    for k in [k for k in man if k == key or k.startswith(key + '@')]:
        p = os.path.join(OUT, k + '.png')
        if os.path.exists(p):
            os.remove(p)
        del man[k]


def figures_of(name):
    return si.figures(Image.open(os.path.join(RAW, name + '.png')))


def blobs(name):
    """Connected blobs of a sheet: the figures (at least 15 % of the biggest blob) and the
    loose pieces, each with its bounding box, mask and painted pixels."""
    a, fg = si.foreground(Image.open(os.path.join(RAW, name + '.png')))
    lab, n = ndimage.label(ndimage.binary_dilation(fg, iterations=3))
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    big = sizes.max() if n else 0
    out = []
    for i, (sl, sz) in enumerate(zip(ndimage.find_objects(lab), sizes)):
        if sz < big * 0.004:
            continue
        out.append({'y0': sl[0].start, 'y1': sl[0].stop, 'x0': sl[1].start, 'x1': sl[1].stop,
                    'mask': (lab[sl] == i + 1) & fg[sl], 'rgb': a[sl][..., :3], 'size': sz, 'main': sz >= big * 0.15})
    return a, out


def merge(host, f, a):
    y0, y1, x0, x1 = min(host['y0'], f['y0']), max(host['y1'], f['y1']), min(host['x0'], f['x0']), max(host['x1'], f['x1'])
    m = np.zeros((y1 - y0, x1 - x0), bool)
    for g in (host, f):
        m[g['y0'] - y0:g['y1'] - y0, g['x0'] - x0:g['x1'] - x0] |= g['mask']
    host.update(y0=y0, y1=y1, x0=x0, x1=x1, mask=m, rgb=a[y0:y1, x0:x1][..., :3], size=host['size'] + f['size'])


def gap(f, g):
    """Distance between two boxes (0 when they overlap)."""
    dx = max(0, g['x0'] - f['x1'], f['x0'] - g['x1'])
    dy = max(0, g['y0'] - f['y1'], f['y0'] - g['y1'])
    return (dx * dx + dy * dy) ** 0.5


def sheet_rows_loose(name, counts, drop_row=None):
    """Rows of a sheet whose figures may shed loose pieces: the figures are split into rows at
    the largest gaps, every loose piece joins the nearest figure, and a row with more figures
    than wanted folds its smallest ones into their neighbours (a crown lying next to a corpse).
    Each figure keeps `core` = the height of its body alone, for sizing."""
    a, bl = blobs(name)
    mains = [f for f in bl if f['main']]
    for f in mains:
        f['core'] = f['y1'] - f['y0']
    rows = si.rows_of(mains, len(counts))
    for f in [f for f in bl if not f['main']]:
        host = min(mains, key=lambda h: gap(f, h))
        # a missile in flight (an arrow, a bottle) beside the attack frames is dropped: the
        # renderer draws the projectile itself
        if drop_row is not None and host in rows[drop_row] and not any(h['x0'] < (f['x0'] + f['x1']) / 2 < h['x1'] for h in rows[drop_row]):
            continue
        merge(host, f, a)
    for r, want in zip(rows, counts):
        # an open row still folds a stray piece (a rabbit fleeing a corpse) that is far
        # smaller than the row's figures
        med = float(np.median([f['size'] for f in r]))
        while (want and len(r) > want) or (not want and len(r) > 1 and min(f['size'] for f in r) < med * 0.3):
            f = min(r, key=lambda q: q['size'])
            r.remove(f)
            host = min(r, key=lambda h: gap(f, h))
            merge(host, f, a)
            host['core'] = max(host['core'], f['core'])
        r.sort(key=lambda q: q['x0'])
    return rows


# Side sets: sheet part -> rows, each row a list of (pose, frames); 0 frames = as many as the
# sheet has. A row with several poses (hit 3 + dead N) is cut in that order.
SIDESET = [('idle-walk', [[('idle', 4)], [('walk', 0)]]), ('attack-cast', [[('attack', 6)], [('cast', 6)]]), ('hit-dead', [[('hit', 3)], [('dead', 4)]])]
CREEPSET = [('idle-walk', [[('idle', 4)], [('walk', 0)]]), ('attack-dead', [[('attack', 6)], [('hit', 3), ('dead', 0)]])]
SETS = {'sideset': SIDESET, 'creepset': CREEPSET}


def sideset(key, spec, preview=None):
    """Hero or creep side set: two or three sheets, two rows each. Every row is scaled by its
    own body height against the HerpDerp idle of the same key (the sheets differ in figure
    size, idle and walk rows sometimes too); a cast or death row takes the scale of the row
    above it, since raised arms or a lying body say nothing about the figure's size."""
    ref = spec.get('ref', key + '_idle1')
    target = hd_measure(ref, True)
    if target is None:
        sys.exit('%s: no HerpDerp reference %s; give "ref" or "height" in the registry' % (key, ref))
    target = spec.get('height', target) * spec.get('factor', 1)
    man = load_manifest()
    for k in [k for k in man if k == key or k.startswith(key + '_')]:
        prune(man, k)
    frames = []
    for part, rowspec in SETS[spec['layout']]:
        name = '%s-%s' % (key, part)
        if not os.path.exists(os.path.join(RAW, name + '.png')):
            print('missing', name)
            continue
        # a row of fixed poses is folded to its frame count; a row with an open pose grows
        counts = [sum(n for _, n in row) if all(n for _, n in row) else 0 for row in rowspec]
        rows = sheet_rows_loose(name, counts, drop_row=0 if part.startswith('attack') else None)
        print(name, 'rows found:', [len(r) for r in rows], 'expected:', [c or 'open' for c in counts])
        scale = None
        for r, row in zip(rows, rowspec):
            fixed = sum(n for _, n in row if n)
            if len(r) < fixed or (counts[rowspec.index(row)] and len(r) != fixed):
                sys.exit('%s: row %s has %d frames, expected %d' % (name, '+'.join(a for a, _ in row), len(r), fixed))
            if row[0][0] not in ('cast', 'dead'):
                scale = target / np.median([f['core'] for f in r]) * spec.get('rowfactor', {}).get(row[0][0], 1)
            foot = float(np.median([f['y1'] for f in r]))
            at = 0
            for anim, n in row:
                n = n or len(r) - at
                for i, f in enumerate(r[at:at + n], 1):
                    frames.append(write(man, '%s_%s%d' % (key, anim, i), f, scale, foot))
                at += n
    for tier in TIERS:
        src, dst = variant_name(key + '_idle1', tier), variant_name(key + '_idle', tier)
        Image.open(os.path.join(OUT, src + '.png')).save(os.path.join(OUT, dst + '.png'), optimize=True)
        man[dst] = dict(man[src])
    save_manifest(man)
    print('wrote', len(frames), 'frames for', key)
    if preview:
        si.sheet_preview(frames, preview)


def unit(name, spec, preview=None):
    key = spec.get('key', name.split('_')[0])
    layout = LAYOUTS[spec.get('layout', 'unit')]
    rows = si.rows_of(figures_of(name), len(layout))
    print(name, 'rows found:', [len(r) for r in rows], 'expected:', [len(r) for r in layout])
    # size: painted height of the first idle figures against the HerpDerp idle of the same key
    ref = spec.get('ref', key + '_idle1')
    target = hd_measure(ref, True)
    if target is None:
        sys.exit('%s: no HerpDerp reference %s; give "ref" or "height" in the registry' % (name, ref))
    target = spec.get('height', target) * spec.get('factor', 1)
    idle = [f for f in rows[0][:4]]
    scale = target / np.median([f['y1'] - f['y0'] for f in idle])
    man = load_manifest()
    full = [r for r, names in zip(rows, layout) if len(r) == len(names) == 12]
    centres = [float(np.median([(r[i]['x0'] + r[i]['x1']) / 2 for r in full])) for i in range(12)] if full else None
    frames = []
    for r, names in zip(rows, layout):
        r = si.split_merged(r, len(names), centres)
        if len(r) != len(names):
            sys.exit('%s: row has %d frames, expected %d' % (name, len(r), len(names)))
        foot = float(np.median([f['y1'] for f in r]))
        for f, (anim, i) in zip(r, names):
            k = '%s_%s%d' % (key, anim, i)
            prune(man, k)
            frames.append(write(man, k, f, scale, foot))
    if spec.get('layout', 'unit') != 'diag':
        for tier in TIERS:
            # bare key: health bar height (spriteTop) and the "has a sheet" test
            src, dst = variant_name(key + '_idle1', tier), variant_name(key + '_idle', tier)
            Image.open(os.path.join(OUT, src + '.png')).save(os.path.join(OUT, dst + '.png'), optimize=True)
            man[dst] = dict(man[src])
    save_manifest(man)
    print('wrote', len(frames), 'frames for', key, 'scale %.3f' % scale)
    if preview:
        si.sheet_preview(frames, preview)


def props(name, spec, preview=None):
    """Objects side by side, left to right, each keyed and sized by the HerpDerp sprite of the
    same key (painted width), or by an explicit "width" in screen px."""
    figs = sorted(figures_of(name), key=lambda f: f['x0'])
    keys = spec['keys']
    if len(figs) != len(keys):
        sys.exit('%s: %d objects found, expected %d (%s)' % (name, len(figs), len(keys), ', '.join(keys)))
    man = load_manifest()
    out = []
    for f, key in zip(figs, keys):
        width = spec.get('width', {}).get(key) or hd_measure(key, False)
        if width is None:
            sys.exit('%s: no HerpDerp reference for %s; give "width" in the registry' % (name, key))
        scale = width / f['mask'].shape[1]
        # ground point as in the HerpDerp sprite (a keep is anchored at its footprint centre)
        hd = json.load(open(os.path.join(HD, 'manifest.json'))).get(key)
        anchor = (hd['ax'] / hd['w'], hd['ay'] / hd['h']) if hd else None
        prune(man, key)
        out.append(write(man, key, f, scale, anchor=anchor))
        print('prop', key, out[-1].size)
    save_manifest(man)
    if preview:
        si.sheet_preview(out, preview)


def registry():
    return json.load(open(REGISTRY)) if os.path.exists(REGISTRY) else {}


def run(name, preview=None):
    reg = registry()
    spec = reg.get(name, {})
    if '-' in name and name.split('-', 1)[0] in reg and reg[name.split('-', 1)[0]].get('layout') in SETS:
        name = name.split('-', 1)[0]
        spec = reg[name]
    if spec.get('layout') in SETS:
        sideset(name, spec, preview)
    elif spec.get('layout') == 'props':
        props(name, spec, preview)
    else:
        unit(name, spec, preview)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('sheet', nargs='?')
    ap.add_argument('--all', action='store_true')
    ap.add_argument('--preview')
    o = ap.parse_args()
    if o.all:
        names = sorted(n[:-4] for n in os.listdir(RAW) if n.endswith('.png')) if os.path.isdir(RAW) else []
        reg = registry()
        # a side set's three files are one import
        names = sorted({n.split('-', 1)[0] if '-' in n and reg.get(n.split('-', 1)[0], {}).get('layout') in SETS else n for n in names})
        for n in names:
            run(n)
        if not names:
            save_manifest(load_manifest())
            print('no sheets in', RAW)
    elif o.sheet:
        run(o.sheet, o.preview)
    else:
        ap.error('sheet name or --all')


if __name__ == '__main__':
    main()
