#!/usr/bin/env python3
"""Cuts the Sultanate hero sheets in art/sheets/raw (ChatGPT, magenta background, prompts in
art/sheets/PROMPTS.md) into frames for client/assets/herpderp. Based on the siege/lords cutter.

    python3 scripts/hero-sheets.py --all                      # every hero whose sheets exist
    python3 scripts/hero-sheets.py rostam [--preview p.png]   # one hero

Per hero two files:
- raw/<key>.png: 6 rows x 12 frames: side idle1-4 walk1-8; attack1-6 hit1-2 dead1-4; then the
  s, se, ne, n views, each idle1-4 walk1-8. Scaled so the painted idle area matches Karl.
- raw/<key>_extra.png: row 1 cast1-6 (same scale as the unit sheet), row 2 the portrait on its
  colour square (-> portrait_<key>, 128 px) followed by the effect objects named in HEROES.
After a run, rebuild the atlas (npm run atlas) or delete atlas.json.
"""
import json, os, sys, argparse
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HD = os.path.join(ROOT, 'client/assets/herpderp')
RAW = os.path.join(ROOT, 'art/sheets/raw')
VIEW_ROW = lambda v: [(v + 'idle', i) for i in range(1, 5)] + [(v + 'walk', i) for i in range(1, 9)]
UNIT_ROWS = [VIEW_ROW(''), [('attack', i) for i in range(1, 7)] + [('hit', i) for i in range(1, 3)] + [('dead', i) for i in range(1, 5)]] \
    + [VIEW_ROW(v + '_') for v in ('s', 'se', 'ne', 'n')]
DIAG_ROWS = [VIEW_ROW('se_'), VIEW_ROW('ne_')]

# Sheet -> key, layout and size reference. `area` scales by painted area against `ref`
# (times `factor`, in area), `height` by painted height (vehicles, whose area changes a lot
# with the view). Factors keep the on-screen size the previous sprites had.
# Effect objects on the extra sheet, left to right after the portrait (keys fx_<hero>_<name>).
HEROES = {
    'rostam': ['rakhsh', 'crack'],
    'kaveh': ['hammer', 'anvil', 'banner'],
    'sindbad': ['anchor', 'wave', 'roc', 'boulder'],
    'alibaba': ['jar', 'door'],
    'antara': ['arrow', 'camel'],
    'ibnsina': ['honey', 'book', 'leech'],
    'dschinn': ['goat', 'lamp', 'smoke'],
    'dschasari': ['servant', 'trap', 'clock', 'pump'],
    'harun': ['purse', 'chest'],
    'scheherazade': ['carpet', 'sleep', 'book'],
}
# Every hero is as big as Karl on screen (painted idle area).
SHEETS = {k: dict(key=k, rows=UNIT_ROWS, ref='karl_idle1', factor=1.0) for k in HEROES}
def key_mask(rgb):
    r, g, b = [rgb[..., i].astype(int) for i in range(3)]
    # magenta at any brightness: red and blue high and close, green clearly lower
    return (r > 120) & (b > 120) & (abs(r - b) < 70) & (g < np.minimum(r, b) - 60)


def foreground(im):
    a = np.array(im.convert('RGBA'))
    fg = ~key_mask(a[..., :3]) & (a[..., 3] > 0)
    return a, ndimage.binary_opening(fg, iterations=1)


def figures(im):
    a, fg = foreground(im)
    lab, n = ndimage.label(ndimage.binary_dilation(fg, iterations=3))
    boxes = ndimage.find_objects(lab)
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    big = max(sizes) if n else 0
    out = []
    for i, (sl, sz) in enumerate(zip(boxes, sizes)):
        if sz < big * 0.04: continue
        m = (lab[sl] == i + 1) & fg[sl]
        out.append({'y0': sl[0].start, 'y1': sl[0].stop, 'x0': sl[1].start, 'x1': sl[1].stop, 'mask': m, 'rgb': a[sl][..., :3], 'size': sz})
    return attach_specks(out, big, fg, a)


def attach_specks(figs, big, fg, a):
    """Small loose pieces (an anger mark, steam, a feather) over a figure belong to it: they
    would otherwise count as an extra frame."""
    main = [f for f in figs if f['size'] >= big * 0.15]
    for f in [f for f in figs if f['size'] < big * 0.15]:
        cx = (f['x0'] + f['x1']) / 2
        # the figure under or over the speck whose box is nearest, and only when it is close:
        # a puff hovering over a figure of the next row must not be pulled down to this one
        gap = lambda h: max(0, h['y0'] - f['y1'], f['y0'] - h['y1'])
        near = [h for h in main if h['x0'] <= cx <= h['x1']]
        host = min(near, key=gap) if near else None
        if host is None or gap(host) > 0.35 * (host['y1'] - host['y0']): main.append(f); continue
        y0, y1, x0, x1 = min(host['y0'], f['y0']), max(host['y1'], f['y1']), min(host['x0'], f['x0']), max(host['x1'], f['x1'])
        m = np.zeros((y1 - y0, x1 - x0), bool)
        for g in (host, f): m[g['y0'] - y0:g['y1'] - y0, g['x0'] - x0:g['x1'] - x0] |= g['mask']
        host.update(y0=y0, y1=y1, x0=x0, x1=x1, mask=m, rgb=a[y0:y1, x0:x1][..., :3], size=host['size'] + f['size'])
    return main


def rows_of(figs, n_rows):
    """Splits the figures into n_rows rows at the largest gaps between their centre lines."""
    figs = sorted(figs, key=lambda f: (f['y0'] + f['y1']) / 2)
    cy = [(f['y0'] + f['y1']) / 2 for f in figs]
    gaps = sorted(range(1, len(cy)), key=lambda i: cy[i] - cy[i - 1], reverse=True)[:n_rows - 1]
    rows, last = [], 0
    for i in sorted(gaps) + [len(figs)]:
        rows.append(sorted(figs[last:i], key=lambda f: f['x0'])); last = i
    return rows


def crop(f, x0, x1):
    m = f['mask'][:, x0:x1]
    ys = np.nonzero(m.any(1))[0]
    if not len(ys): return None
    y0, y1 = ys[0], ys[-1] + 1
    return {'y0': f['y0'] + y0, 'y1': f['y0'] + y1, 'x0': f['x0'] + x0, 'x1': f['x0'] + x1,
            'mask': m[y0:y1], 'rgb': f['rgb'][y0:y1, x0:x1]}


def cut(f, c):
    """Splits figure f at local column c (thinnest column within +-15 px)."""
    w = f['x1'] - f['x0']
    col = f['mask'].sum(0).astype(float)
    lo, hi = max(1, c - 15), min(w - 1, c + 15)
    c = lo + int(np.argmin(col[lo:hi]))
    parts = [crop(f, 0, c), crop(f, c, w)]
    return [f] if None in parts else parts


def separate(f, k):
    """Splits a blob of k touching figures: erode until it falls into k cores, then hand every
    pixel to the nearest core, so a sword tip or a wheel stays with its owner."""
    for it in range(1, 12):
        lab, n = ndimage.label(ndimage.binary_erosion(f['mask'], iterations=it), structure=np.ones((3, 3)))
        if n < k: continue
        sizes = ndimage.sum(lab > 0, lab, range(1, n + 1))
        cores = [i + 1 for i in np.argsort(sizes)[::-1][:k]]
        if sizes[cores[-1] - 1] < sizes[cores[0] - 1] * 0.15: continue
        seed = np.where(np.isin(lab, cores), lab, 0)
        _, (iy, ix) = ndimage.distance_transform_edt(seed == 0, return_indices=True)
        owner = seed[iy, ix] * f['mask']
        parts = []
        for c in cores:
            g = dict(f, mask=owner == c)
            xs = np.nonzero(g['mask'].any(0))[0]
            parts.append(crop(g, xs[0], xs[-1] + 1))
        return sorted(parts, key=lambda q: q['x0'])
    return None


def split_merged(row, want, centres):
    """Touching figures come out as one blob: split blobs that span several grid columns."""
    if len(row) >= want or centres is None: return row
    pitch = float(np.median(np.diff(centres)))
    out = []
    for f in row:
        k = sum(1 for c in centres if f['x0'] < c < f['x1'])
        parts = separate(f, k) if k >= 2 and f['x1'] - f['x0'] > 1.3 * pitch else None
        if parts is None and k >= 2 and f['x1'] - f['x0'] > 1.7 * pitch:
            inside = [c for c in centres if f['x0'] < c < f['x1']]
            parts = cut(f, int((inside[0] + inside[1]) / 2) - f['x0'])
        out += parts or [f]
    return out


def clean(fig):
    """Drops the magenta fringe the key leaves on the silhouette edge (pink anti-aliasing
    between outline and background, also around enclosed holes) and returns the figure as RGBA."""
    rgb, m = fig['rgb'].astype(int), fig['mask'].copy()
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    pink = (r - g > 35) & (b - g > 35) & (np.minimum(r, b) > 70)
    for _ in range(3):
        edge = m & ~ndimage.binary_erosion(m, border_value=0)
        m &= ~(edge & pink)
    # what stays next to the background loses its magenta cast
    band = m & ~ndimage.binary_erosion(m, iterations=2, border_value=0)
    spill = np.clip(np.minimum(r, b) - g, 0, None) * band
    rgb[..., 0] -= spill
    rgb[..., 2] -= spill
    return np.dstack([rgb.clip(0, 255), m * 255]).astype(np.uint8)


def resample(rgba, size, flt=Image.LANCZOS):
    """Premultiplied resize: colours never bleed in from transparent pixels."""
    a = rgba.astype(np.float32)
    pm = a.copy()
    pm[..., :3] *= a[..., 3:] / 255
    chans = [np.array(Image.fromarray(pm[..., i].astype(np.float32), 'F').resize(size, flt)) for i in range(4)]
    out = np.dstack(chans).clip(0, 255)
    al = out[..., 3:]
    out[..., :3] = np.where(al > 0, out[..., :3] * 255 / np.maximum(al, 1e-3), 0)
    return out.clip(0, 255).round().astype(np.uint8)


def to_soft(f, scale):
    """HerpDerp v6: the figure at 2x its art size, straight from the painting (premultiplied
    Lanczos, soft alpha, full colour) instead of the doubled 48-colour pixel grid."""
    h, w = f['mask'].shape
    return Image.fromarray(resample(clean(f), (max(1, round(w * scale * 2)), max(1, round(h * scale * 2)))), 'RGBA')


def load_manifest():
    return json.load(open(os.path.join(HD, 'manifest.json')))


def save_manifest(man):
    json.dump(man, open(os.path.join(HD, 'manifest.json'), 'w'), indent=1)


written = set()


def save(man, name, big, ax, ay):
    # full colour with soft alpha (HerpDerp v6); `soft` tells scripts/lod.py to keep it that way
    big.save(os.path.join(HD, name + '.png'), optimize=True)
    written.add(name)
    man[name] = {'w': big.width, 'h': big.height, 'ax': ax, 'ay': ay, 'left': False, 'ss': 2.0, 'ss0': 2, 'soft': True}


def stale(man, prefixes, suffix=''):
    """Keys of an earlier import that the new one replaces. A base import leaves the boss phase
    keys (_p1/_p2) alone, a phase import replaces exactly its own suffix."""
    def phase(k): return k[-3:-1] == '_p' and k[-1].isdigit()
    return {k for k in man if any(k.startswith(p) for p in prefixes) and (k.endswith(suffix) if suffix else not phase(k))}


def prune(man, keys):
    """Removes replaced keys the new import did not write again. Rewritten keys keep their
    place in the manifest, so a re-import shows up as a small diff."""
    for k in keys:
        f = os.path.join(HD, man[k].get('file') or k + '.png')
        del man[k]
        if os.path.exists(f) and not any((e.get('file') or n + '.png') == os.path.basename(f) for n, e in man.items()): os.remove(f)


def ref_measure(man, ref, height):
    """On-screen painted area (or height) of a reference sprite."""
    e = man[ref]
    a = np.array(Image.open(os.path.join(HD, e.get('file') or ref + '.png')).convert('RGBA'))[..., 3] > 127
    if height:
        ys = np.nonzero(a.any(1))[0]
        return (ys[-1] - ys[0] + 1) / e['ss']
    return a.sum() / e['ss'] ** 2


def sheet_rows(name):
    return rows_of(figures(Image.open(os.path.join(RAW, name + '.png'))), len(SHEETS[name]['rows']))


def sheet_scale(man, name, rows):
    """Art pixels per sheet pixel: by painted area (or height) against the reference sprite, or
    the scale of another sheet."""
    s = SHEETS[name]
    if 'scale_of' in s:
        other = s['scale_of']
        return sheet_scale(man, other, sheet_rows(other))
    idle = rows[0][:4]
    if s.get('height'):
        return s.get('factor', 1) * ref_measure(man, s['ref'], True) / np.median([f['y1'] - f['y0'] for f in idle])
    return (s.get('factor', 1) * ref_measure(man, s['ref'], False) / np.median([f['mask'].sum() for f in idle])) ** 0.5


def unit(name, preview=None):
    s = SHEETS[name]
    key, layout, sfx = s['key'], s['rows'], s.get('suffix', '')
    rows = sheet_rows(name)
    print(name, 'rows found:', [len(r) for r in rows], 'expected:', [len(r) for r in layout])
    man = load_manifest()
    scale = sheet_scale(man, name, rows)
    old = stale(man, ['%s_%s' % (key, p) for p in s['only']] if 'only' in s else [key + '_'], sfx)
    full = [r for r, names in zip(rows, layout) if len(r) == len(names) == 12]
    centres = [float(np.median([(r[i]['x0'] + r[i]['x1']) / 2 for r in full])) for i in range(12)] if full else None
    frames = []
    for r, names in zip(rows, layout):
        r = split_merged(r, len(names), centres)
        if len(r) != len(names): sys.exit('%s: row has %d frames, expected %d' % (name, len(r), len(names)))
        # one foot line per row: frames keep their vertical offset (bob, fall) against it
        base = np.median([f['y1'] for f in r])
        cells = {'%s%d' % n: f for f, n in zip(r, names)}
        for f, (anim, i) in zip(r, names):
            f = cells[s.get('reuse', {}).get('%s%d' % (anim, i), '%s%d' % (anim, i))]
            big = to_soft(f, scale)
            n = '%s_%s%d%s' % (key, anim, i, sfx)
            # feet on the row's foot line, so a bob or a fall keeps its offset
            ay = round((base - f['y0']) * scale) * 2
            save(man, n, big, big.width // 2, min(ay, big.height + 40))
            frames.append(big)
    if 'only' not in s:
        # bare key: health bar height (spriteTop) and the "has a sheet" test
        alias(man, key + '_idle1' + sfx, key + '_idle' + sfx)
        if s.get('special'):
            # no special row on the sheet: the special pose reuses the attack swing
            for i in range(1, 5): alias(man, '%s_attack%d%s' % (key, i, sfx), '%s_special%d%s' % (key, i, sfx))
    prune(man, old - written)
    save_manifest(man)
    print('wrote', len(frames), 'frames for', key, 'scale %.3f' % scale)
    if preview: sheet_preview(frames, preview)


def alias(man, src, dst):
    Image.open(os.path.join(HD, src + '.png')).save(os.path.join(HD, dst + '.png'), optimize=True)
    man[dst] = dict(man[src])
    written.add(dst)


def extra(name, preview=None):
    """Cast row at the unit sheet's scale; portrait to 128 px; effects at the unit scale."""
    path = os.path.join(RAW, name + '_extra.png')
    if not os.path.exists(path): print('no', path); return
    man = load_manifest()
    scale = sheet_scale(man, name, sheet_rows(name))
    rows = rows_of(figures(Image.open(path)), 2)
    fx = HEROES[name]
    print(name + '_extra', 'rows found:', [len(r) for r in rows], 'expected:', [6, 1 + len(fx)])
    if len(rows[0]) != 6: sys.exit('%s_extra: cast row has %d frames, expected 6' % (name, len(rows[0])))
    if len(rows[1]) != 1 + len(fx): sys.exit('%s_extra: row 2 has %d objects, expected %d' % (name, len(rows[1]), 1 + len(fx)))
    # ChatGPT draws the extra sheet at its own size: match the rest pose (cast frames 1 and 6)
    # to the unit sheet's idle height, and size the effects with the same factor.
    rest = min(rows[0][0]['y1'] - rows[0][0]['y0'], rows[0][5]['y1'] - rows[0][5]['y0'])
    scale = (man[name + '_idle1']['h'] / 2) / rest
    out = []
    base = np.median([f['y1'] for f in rows[0]])
    for i, f in enumerate(rows[0]):
        big = to_soft(f, scale)
        save(man, '%s_cast%d' % (name, i + 1), big, big.width // 2, round((base - f['y0']) * scale) * 2)
        out.append(big)
    # portrait: the solid square, cropped to its box and scaled to 64 art px (128 on screen)
    p = rows[1][0]
    sq = Image.fromarray(p['rgb']).convert('RGB')
    big = sq.resize((128, 128), Image.LANCZOS).convert('RGBA')
    save(man, 'portrait_' + name, big, 64, 126)
    out.append(big)
    for f, n in zip(rows[1][1:], fx):
        big = to_soft(f, scale)
        save(man, 'fx_%s_%s' % (name, n), big, big.width // 2, big.height // 2)
        out.append(big)
    save_manifest(man)
    print('wrote cast, portrait and', len(fx), 'effects for', name)
    if preview: sheet_preview(out, preview.replace('.png', '_extra.png'))


def sheet_preview(frames, path):
    cw = max(b.width for b in frames) + 8; ch = max(b.height for b in frames) + 8
    cols = 12
    P = Image.new('RGBA', (cw * cols, ch * ((len(frames) + cols - 1) // cols)), (70, 90, 60, 255))
    for j, b in enumerate(frames): P.alpha_composite(b, ((j % cols) * cw + 4, (j // cols) * ch + ch - 4 - b.height))
    P.save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('sheet', nargs='?'); ap.add_argument('--all', action='store_true'); ap.add_argument('--preview')
    o = ap.parse_args()
    names = [n for n in HEROES if os.path.exists(os.path.join(RAW, n + '.png'))] if o.all else [o.sheet]
    for n in names:
        if n not in HEROES: sys.exit('unknown hero %r; one of %s' % (n, ', '.join(HEROES)))
        unit(n, o.preview); extra(n, o.preview)


if __name__ == '__main__':
    main()
