#!/usr/bin/env python3
"""Cuts the generated HerpDerp sheets in art/sheets/raw (magenta background) into frames for
client/assets/herpderp. Ported from the Lords cutter (feudal-rts scripts/sheet-import.py).

    python3 scripts/sheet-import.py --all                     # every sheet in SHEETS (npm run sprites:sheets)
    python3 scripts/sheet-import.py <name> [--preview p.png]  # one entry of SHEETS, e.g. chicken

Unit sheets: 6 rows x 12 frames: side idle1-4 walk1-8; attack1-6 hit1-2 dead1-4; then the
s, se, ne, n views, each idle1-4 walk1-8. Each figure is scaled so its painted area (or height)
matches a reference sprite on screen, reduced to a small palette with a dark outline, then
doubled with nearest neighbour and stored at ss 2 (one art pixel = one screen pixel at zoom 1).
After a run, rebuild the atlas (npm run atlas) or delete atlas.json, or the client keeps the
old packed pixels.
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
SHEETS = {
    # attack1 and attack5 hold a pitchfork left over from the reference, drawn over the body:
    # their neighbours stand in.
    'chicken': dict(key='chicken', rows=UNIT_ROWS, ref='hen_idle1', factor=1.23, reuse={'attack1': 'attack2', 'attack5': 'attack6'}),
    'goose': dict(key='goose', rows=UNIT_ROWS, ref='hen_idle1', factor=1.67),
    'battlechicken': dict(key='battleChicken', rows=UNIT_ROWS, ref='karl_idle1', factor=1.59, special=True),
    'angrygoose': dict(key='angryGoose', rows=UNIT_ROWS, ref='karl_idle1', factor=1.56, special=True),
    'blackknight': dict(key='blackKnight', rows=UNIT_ROWS, ref='karl_idle1', factor=3.98, special=True),
    # Boss phases (_p1 armless, _p2 legless torso): same key set with a suffix. They take the
    # pixel scale of the base sheet (`scale_of`), not their own area, so the figure keeps its
    # height although it lost its arms or legs.
    'blackknight_p1': dict(key='blackKnight', suffix='_p1', rows=UNIT_ROWS, scale_of='blackknight', special=True),
    'blackknight_p2': dict(key='blackKnight', suffix='_p2', rows=UNIT_ROWS, scale_of='blackknight', special=True),
    'barbarossa': dict(key='barbarossa', rows=UNIT_ROWS, ref='karl_idle1', factor=1.80, special=True),
    'johann': dict(key='johann', rows=UNIT_ROWS, ref='karl_idle1', factor=1.70, special=True),
    # Only adds the diagonal views; side, s and n frames stay.
    'oxram_diag': dict(key='oxram', rows=DIAG_ROWS, ref='oxram_s_idle1', height=True, only=('se_', 'ne_')),
}
# Props sheet, left to right, with the on-screen width (2x pixels) of the sprite they replace.
PROPS = [('shop', 390), ('cave', 440), ('stonecircle', 400), ('oak', 196), ('pine', 164)]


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


def to_art(f, scale, palette_n=48):
    h, w = f['mask'].shape
    W, H = max(1, round(w * scale)), max(1, round(h * scale))
    rgba = np.dstack([f['rgb'], f['mask'] * 255]).astype(np.uint8)
    im = Image.fromarray(rgba, 'RGBA')
    # premultiplied box downscale, then hard alpha: no fringe, no soft edge
    pm = rgba.astype(np.float32); pm[..., :3] *= pm[..., 3:] / 255
    sm = np.array(Image.fromarray(pm.astype(np.uint8), 'RGBA').resize((W, H), Image.BOX)).astype(np.float32)
    al = np.array(im.getchannel('A').resize((W, H), Image.BOX)).astype(np.float32)
    keep = al > 110
    rgb = np.where(keep[..., None], sm[..., :3] * 255 / np.maximum(al[..., None], 1), 0).clip(0, 255).astype(np.uint8)
    q = Image.fromarray(rgb, 'RGB').quantize(palette_n, method=Image.Quantize.MEDIANCUT)
    rgb = np.array(q.convert('RGB'))
    # HerpDerp figures carry a closed dark outline: the silhouette edge becomes ink, which also
    # swallows the magenta halo the key leaves after downscaling
    edge = keep & ~ndimage.binary_erosion(keep, border_value=0)
    rgb[edge] = (24, 14, 16)
    r_, g_, b_ = [rgb[..., i].astype(int) for i in range(3)]
    halo = keep & (r_ > g_ + 50) & (b_ > g_ + 50) & ndimage.binary_dilation(edge, iterations=1)
    rgb[halo] = (24, 14, 16)
    return Image.fromarray(np.dstack([rgb, keep * 255]).astype(np.uint8), 'RGBA')


def foot_anchor(im):
    """(ax, ay): mean x of the lowest 30 % of opaque rows, lowest opaque row - 3."""
    al = np.array(im.getchannel('A')) > 127
    rows = np.where(al.any(1))[0]
    y0, y1 = rows[0], rows[-1]
    ys, xs = np.nonzero(al[y1 - int((y1 - y0 + 1) * 0.3):y1 + 1])
    return int(round(xs.mean())), int(y1 - 3)


def to_hq(f, scale):
    """The figure at ss 2 straight from the painted sheet: premultiplied Lanczos, hard alpha,
    all colours. Sharper than to_art, whose palette and box filter blur the painted detail."""
    h, w = f['mask'].shape
    W, H = max(1, round(w * scale * 2)), max(1, round(h * scale * 2))
    # edge pixels are blended with the magenta key: take the key share out of colour and alpha
    P = f['rgb'].astype(np.float32)
    t = np.clip((np.minimum(P[..., 0], P[..., 2]) - P[..., 1] - 20) / 235, 0, 1)
    rgb = np.clip((P - t[..., None] * np.array([255, 0, 255], np.float32)) / np.maximum(1 - t, 1e-3)[..., None], 0, 255)
    a = (1 - t) * ndimage.binary_dilation(f['mask'], iterations=1)
    ch = [Image.fromarray(rgb[..., i] * a, 'F').resize((W, H), Image.LANCZOS) for i in range(3)]
    A = np.clip(np.asarray(Image.fromarray(a * 255, 'F').resize((W, H), Image.LANCZOS)), 0, 255) / 255
    rgb = np.stack([np.asarray(c) for c in ch], -1) / np.maximum(A, 1e-3)[..., None]
    keep = A > 0.5
    out = np.zeros((H, W, 4), np.uint8)
    out[..., :3] = np.where(keep[..., None], np.clip(rgb, 0, 255), 0).astype(np.uint8)
    out[..., 3] = keep * 255
    return Image.fromarray(out, 'RGBA')


def load_manifest():
    return json.load(open(os.path.join(HD, 'manifest.json')))


def save_manifest(man):
    json.dump(man, open(os.path.join(HD, 'manifest.json'), 'w'), indent=1)


written = set()


HQ = False


def save(man, name, big, ax, ay, colours=64):
    if HQ:
        # 256 colours per figure look the same as all of them at a third of the download
        big.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(os.path.join(HD, name + '.png'), optimize=True)
    else:
        # indexed PNG with a transparent entry: a third of the bytes, same pixels
        big.quantize(colours, method=Image.Quantize.FASTOCTREE).save(os.path.join(HD, name + '.png'), optimize=True)
    written.add(name)
    man[name] = {'w': big.width, 'h': big.height, 'ax': ax, 'ay': ay, 'left': False, 'ss': 2.0, 'ss0': 2}
    if HQ: man[name]['hq'] = True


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
            if HQ:
                big = to_hq(f, scale)
            else:
                art = to_art(f, scale)
                big = art.resize((art.width * 2, art.height * 2), Image.NEAREST)
            n = '%s_%s%d%s' % (key, anim, i, sfx)
            # feet on the row's foot line, so a bob or a fall keeps its offset
            if HQ:
                # the raw cut is padded and resampled, so the cell offset no longer holds:
                # anchor on the drawn feet and the lower body like every other figure
                save(man, n, big, *foot_anchor(big))
            else:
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


def props(preview=None):
    im = Image.open(os.path.join(RAW, 'siege_props.png'))
    a, fg = foreground(im)
    # split at wide empty column runs: the stone circle is many loose stones
    cols = ndimage.binary_closing(fg.any(0), structure=np.ones(15))
    lab, n = ndimage.label(cols)
    if n != len(PROPS): sys.exit('siege_props: %d objects found, expected %d' % (n, len(PROPS)))
    man = load_manifest()
    out = []
    for i, (key, width) in enumerate(PROPS):
        xs = np.nonzero(lab == i + 1)[0]
        f = crop({'y0': 0, 'x0': 0, 'mask': fg, 'rgb': a[..., :3]}, xs[0], xs[-1] + 1)
        if HQ:
            big = to_hq(f, width / 2 / f['mask'].shape[1])
        else:
            art = to_art(f, width / 2 / f['mask'].shape[1], palette_n=96)
            big = art.resize((art.width * 2, art.height * 2), Image.NEAREST)
        # same ground point as the old sprites: bottom centre, two pixels up
        save(man, key, big, big.width // 2, big.height - 2, colours=128)
        out.append(big)
        print('prop', key, big.size)
    save_manifest(man)
    if preview: sheet_preview(out, preview)


def sheet_preview(frames, path):
    cw = max(b.width for b in frames) + 8; ch = max(b.height for b in frames) + 8
    cols = 12
    P = Image.new('RGBA', (cw * cols, ch * ((len(frames) + cols - 1) // cols)), (70, 90, 60, 255))
    for j, b in enumerate(frames): P.alpha_composite(b, ((j % cols) * cw + 4, (j // cols) * ch + ch - 4 - b.height))
    P.save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('sheet', nargs='?'); ap.add_argument('--all', action='store_true'); ap.add_argument('--preview')
    ap.add_argument('--hq', action='store_true', help='keep all painted colours (Lanczos) instead of palette art')
    o = ap.parse_args()
    global HQ
    HQ = o.hq
    if o.all:
        props()
        for name in SHEETS: unit(name)
    elif o.sheet == 'siege_props':
        props(o.preview)
    elif o.sheet in SHEETS:
        unit(o.sheet, o.preview)
    else:
        sys.exit('unknown sheet %r; one of siege_props, %s' % (o.sheet, ', '.join(SHEETS)))


if __name__ == '__main__':
    main()
