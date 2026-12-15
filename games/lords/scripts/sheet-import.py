#!/usr/bin/env python3
"""Cuts a generated faction sheet (magenta background, rows as in art/sheets/PROMPTS.md) into
HerpDerp frames for client/assets/factions.

    python3 scripts/sheet-import.py <sheet.png> <key> <ref-base> [--out client/assets/factions] [--preview p.png]
    python3 scripts/sheet-import.py --all          # every unit and building sheet in art/sheets/raw (npm run sprites:factions)
    python3 scripts/sheet-import.py <sheet.png> catapult catapult --diag   # two diagonal rows (se, ne), idle1-4 + walk1-8

Worker tool sheets (<sprite>_tools.png: chop, mine, build rows) are cut by --all after the units.

Rows: 1 idle1-4 + walk1-8 (side), 2 attack1-6 hit1-2 dead1-4, then s/se/ne/n idle1-4 + walk1-8
(siege sheets: side, side-2, s, n). Each figure is scaled so its idle height matches the Kingdom
reference unit `<ref-base>` (same on-screen size), snapped to the half-resolution art grid,
reduced to a small palette, outlined pixels kept dark, then doubled with nearest neighbour.
"""
import json, os, sys, argparse
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HD = os.path.join(ROOT, 'client/assets/herpderp')
UNIT_ROWS = [
    [('idle', i) for i in range(1, 5)] + [('walk', i) for i in range(1, 9)],
    [('attack', i) for i in range(1, 7)] + [('hit', i) for i in range(1, 3)] + [('dead', i) for i in range(1, 5)],
] + [[(v + '_idle', i) for i in range(1, 5)] + [(v + '_walk', i) for i in range(1, 9)] for v in ('s', 'se', 'ne', 'n')]
DIAG_ROWS = [UNIT_ROWS[3], UNIT_ROWS[4]]
SIEGE_ROWS = [UNIT_ROWS[0], [('attack', i) for i in range(1, 5)] + [('hit', i) for i in range(1, 3)] + [('dead', i) for i in range(1, 5)],
              UNIT_ROWS[2], UNIT_ROWS[5]]


def key_mask(rgb):
    r, g, b = [rgb[..., i].astype(int) for i in range(3)]
    # magenta at any brightness: red and blue high and close, green clearly lower
    return (r > 120) & (b > 120) & (abs(r - b) < 70) & (g < np.minimum(r, b) - 60)


def figures(im):
    a = np.array(im.convert('RGBA'))
    fg = ~key_mask(a[..., :3]) & (a[..., 3] > 0)
    fg = ndimage.binary_opening(fg, iterations=1)
    lab, n = ndimage.label(ndimage.binary_dilation(fg, iterations=3))
    boxes = ndimage.find_objects(lab)
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    big = max(sizes) if n else 0
    out = []
    for i, (sl, sz) in enumerate(zip(boxes, sizes)):
        if sz < big * 0.04: continue
        m = (lab[sl] == i + 1) & fg[sl]
        out.append({'y0': sl[0].start, 'y1': sl[0].stop, 'x0': sl[1].start, 'x1': sl[1].stop, 'mask': m, 'rgb': a[sl][..., :3]})
    return out


def rows_of(figs, n_rows):
    """Splits the figures into n_rows rows at the largest gaps between their centre lines."""
    figs = sorted(figs, key=lambda f: (f['y0'] + f['y1']) / 2)
    cy = [(f['y0'] + f['y1']) / 2 for f in figs]
    gaps = sorted(range(1, len(cy)), key=lambda i: cy[i] - cy[i - 1], reverse=True)[:n_rows - 1]
    rows, last = [], 0
    for i in sorted(gaps) + [len(figs)]:
        rows.append(sorted(figs[last:i], key=lambda f: f['x0'])); last = i
    return rows


def cut(f, c):
    """Splits figure f at local column c (thinnest column within +-15 px)."""
    w = f['x1'] - f['x0']
    col = f['mask'].sum(0).astype(float)
    lo, hi = max(1, c - 15), min(w - 1, c + 15)
    c = lo + int(np.argmin(col[lo:hi]))
    parts = []
    for x0, x1 in ((0, c), (c, w)):
        m = f['mask'][:, x0:x1]
        ys = np.nonzero(m.any(1))[0]
        if not len(ys): return [f]
        y0, y1 = ys[0], ys[-1] + 1
        parts.append({'y0': f['y0'] + y0, 'y1': f['y0'] + y1, 'x0': f['x0'] + x0, 'x1': f['x0'] + x1,
                      'mask': m[y0:y1], 'rgb': f['rgb'][y0:y1, x0:x1]})
    return parts


def split_merged(row, want, centres):
    """Two touching figures come out as one blob: split blobs that span two grid columns."""
    if len(row) >= want or centres is None: return row
    out = []
    med = np.median([f['x1'] - f['x0'] for f in row])
    for f in row:
        inside = [c for c in centres if f['x0'] < c < f['x1']]
        if len(inside) >= 2 and f['x1'] - f['x0'] > 1.7 * med:
            out += cut(f, int((inside[0] + inside[1]) / 2) - f['x0'])
        else:
            out.append(f)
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
    # ink: darkest palette tones on the silhouette edge become the HerpDerp outline colour
    # HerpDerp figures carry a closed dark outline: the silhouette edge becomes ink, which also
    # swallows the magenta halo the key leaves after downscaling
    edge = keep & ~ndimage.binary_erosion(keep, border_value=0)
    rgb[edge] = (24, 14, 16)
    r_, g_, b_ = [rgb[..., i].astype(int) for i in range(3)]
    halo = keep & (r_ > g_ + 50) & (b_ > g_ + 50) & ndimage.binary_dilation(edge, iterations=1)
    rgb[halo] = (24, 14, 16)
    out = np.dstack([rgb, keep * 255]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


# Kingdom building each faction building is sized after (same opaque width = same pixel size
# once render.js fits it to the footprint), in sheet order left to right.
BUILDINGS = [('hall', 'herpderp/keep'), ('farm', 'herpderp/house_c'), ('barracks', 'herpderp/barracks'),
             ('workshop', 'rts/eu_workshop'), ('tower', 'rts/eu_tower')]


def buildings(sheet, fac, out):
    figs = sorted(figures(Image.open(sheet)), key=lambda f: f['x0'])
    if len(figs) != len(BUILDINGS): sys.exit('%s: %d buildings found, expected %d' % (sheet, len(figs), len(BUILDINGS)))
    man_p = os.path.join(out, 'manifest.json')
    man = json.load(open(man_p)) if os.path.exists(man_p) else {}
    for f, (typ, ref) in zip(figs, BUILDINGS):
        a = np.array(Image.open(os.path.join(ROOT, 'client/assets', ref + '.png')).convert('RGBA'))[..., 3] > 40
        xs = np.nonzero(a.any(0))[0]
        art = to_art(f, (xs[-1] - xs[0] + 1) / 2 / f['mask'].shape[1], palette_n=96)
        big = art.resize((art.width * 2, art.height * 2), Image.NEAREST)
        key = '%s_%s' % (fac, typ)
        big.quantize(128, method=Image.Quantize.FASTOCTREE).save(os.path.join(out, key + '.png'), optimize=True)
        man[key] = {'w': big.width, 'h': big.height, 'ax': big.width // 2, 'ay': big.height, 'left': False, 'ss': 2, 'ss0': 2}
        print('built', key, big.size)
    json.dump(dict(sorted(man.items())), open(man_p, 'w'), indent=1)


def keep_states(sheet, out):
    """Kingdom keep sheet: intact, damaged and ruined castle side by side. They are scaled with the
    one factor that makes the intact castle as wide as kd_hall, so the damaged and ruined ones sit on
    the same footprint; the intact one only serves as the size reference. Sprites are tight crops
    anchored at bottom centre (assets.js fits them at kd_hall's scale)."""
    a = np.array(Image.open(sheet).convert('RGBA'))
    fg = ndimage.binary_opening(~key_mask(a[..., :3]) & (a[..., 3] > 0), iterations=1)
    cols = np.nonzero(fg.any(0))[0]
    # split at the two widest empty column runs
    runs = [(cols[i], cols[i + 1]) for i in range(len(cols) - 1) if cols[i + 1] - cols[i] > 1]
    runs = sorted(sorted(runs, key=lambda r: r[1] - r[0], reverse=True)[:2])
    edges = [cols[0]] + [x for r in runs for x in r] + [cols[-1] + 1]
    segs = [(edges[0], edges[1] + 1), (edges[2], edges[3] + 1), (edges[4], edges[5])]
    figs = []
    for x0, x1 in segs:
        m = fg[:, x0:x1]
        lab, n = ndimage.label(m)
        sz = ndimage.sum(m, lab, range(1, n + 1))
        m = np.isin(lab, [i + 1 for i, v in enumerate(sz) if v >= 40])
        ys = np.nonzero(m.any(1))[0]; xs = np.nonzero(m.any(0))[0]
        y0, y1, xa, xb = ys[0], ys[-1] + 1, xs[0], xs[-1] + 1
        # holes the key leaves inside the walls (magenta flecks) are filled from the nearest wall pixel
        mm = m[y0:y1, xa:xb]
        filled = ndimage.binary_fill_holes(mm)
        rgb = a[y0:y1, x0 + xa:x0 + xb, :3].copy()
        if (filled & ~mm).any():
            idx = ndimage.distance_transform_edt(~mm, return_distances=False, return_indices=True)
            rgb = rgb[idx[0], idx[1]]
        figs.append({'mask': filled, 'rgb': rgb})
    if len(figs) != 3: sys.exit('%s: %d castles found, expected 3' % (sheet, len(figs)))
    hall = np.array(Image.open(os.path.join(out, 'kd_hall.png')).convert('RGBA'))[..., 3] > 40
    xs = np.nonzero(hall.any(0))[0]
    scale = (xs[-1] - xs[0] + 1) / 2 / figs[0]['mask'].shape[1]
    man_p = os.path.join(out, 'manifest.json')
    man = json.load(open(man_p))
    for f, key in zip(figs[1:], ('dmg_kingdom_hall', 'ruin_kingdom_hall')):
        art = to_art(f, scale, palette_n=96)
        big = art.resize((art.width * 2, art.height * 2), Image.NEAREST)
        big.quantize(128, method=Image.Quantize.FASTOCTREE).save(os.path.join(out, key + '.png'), optimize=True)
        man[key] = {'w': big.width, 'h': big.height, 'ax': big.width // 2, 'ay': big.height, 'left': False, 'ss': 2, 'ss0': 2}
        print('built', key, big.size)
    json.dump(dict(sorted(man.items())), open(man_p, 'w'), indent=1)


# The ChatGPT Kingdom sheets gave the keep and its corner tower blue roofs while every other Kingdom
# building has red tiles. Blue is shifted to the farm's roof red, tone for tone, so the pixel art stays.
RED_HUE = 8 / 360


def kd_red_roofs(out, keys=('kd_hall', 'kd_tower', 'dmg_kingdom_hall', 'ruin_kingdom_hall')):
    import colorsys
    for key in keys:
        path = os.path.join(out, key + '.png')
        if not os.path.exists(path):
            continue
        a = np.array(Image.open(path).convert('RGBA'))
        rgb = a[..., :3].astype(np.float32) / 255
        mx, mn = rgb.max(-1), rgb.min(-1)
        sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
        # hue in [0,1) via PIL's HSV conversion on the whole image
        hsv = np.array(Image.fromarray(a[..., :3], 'RGB').convert('HSV')).astype(np.float32) / 255
        blue = (a[..., 3] > 0) & (sat > 0.25) & (hsv[..., 0] > 0.52) & (hsv[..., 0] < 0.72)
        if not blue.any():
            continue
        ys, xs = np.nonzero(blue)
        for y, x in zip(ys, xs):
            h, s_, v = colorsys.rgb_to_hsv(*rgb[y, x])
            r, g, b = colorsys.hsv_to_rgb(RED_HUE, max(s_, 0.8), v)
            a[y, x, :3] = (int(r * 255), int(g * 255), int(b * 255))
        Image.fromarray(a, 'RGBA').quantize(128, method=Image.Quantize.FASTOCTREE).save(path, optimize=True)
        print('red roofs', key, int(blue.sum()), 'px')


def mine(sheet, out, width=422):
    """Gold mine sheet: intact mine left, exhausted mine right, both `width` px wide (2x)."""
    figs = sorted(figures(Image.open(sheet)), key=lambda f: f['x0'])
    if len(figs) != 2: sys.exit('%s: %d sprites found, expected 2' % (sheet, len(figs)))
    man_p = os.path.join(out, 'manifest.json')
    man = json.load(open(man_p)) if os.path.exists(man_p) else {}
    # one scale for both, so the collapsed mine keeps its size against the intact one
    sc = width / 2 / figs[0]['mask'].shape[1]
    for f, key in zip(figs, ('goldmine', 'goldmine_empty')):
        art = to_art(f, sc, palette_n=96)
        big = art.resize((art.width * 2, art.height * 2), Image.NEAREST)
        big.quantize(128, method=Image.Quantize.FASTOCTREE).save(os.path.join(out, key + '.png'), optimize=True)
        man[key] = {'w': big.width, 'h': big.height, 'ax': big.width // 2, 'ay': big.height, 'left': False, 'ss': 2, 'ss0': 2}
        print('built', key, big.size)
    json.dump(dict(sorted(man.items())), open(man_p, 'w'), indent=1)


# Kingdom unit whose idle height and poses each faction role was drawn after.
REFS = {'worker': 'peasant', 'footman': 'landsknecht', 'archer': 'poacher', 'healer': 'monk', 'knight': 'raubritter', 'siege': 'catapult'}


# Worker tool sheets (art/sheets/raw/<sprite>_tools.png): 3 rows of 6 side-view frames facing
# right, chop (small axe), mine (pickaxe), build (hammer).
TOOL_SHEETS = ('peasant', 'or_worker', 'jp_worker')
TOOL_ROWS = [[(job, i) for i in range(1, 7)] for job in ('chop', 'mine', 'build')]


def load_any(key):
    for s in ('lords', 'factions', 'rts', 'herpderp'):
        d = os.path.join(ROOT, 'client/assets', s)
        m = json.load(open(os.path.join(d, 'manifest.json')))
        if key in m:
            return Image.open(os.path.join(d, m[key].get('file') or key + '.png')).convert('RGBA')
    return None


def tools(sheet, sp, out):
    """Cuts a worker tool sheet into <sp>_chop1-6, <sp>_mine1-6, <sp>_build1-6, sized so the
    figure's painted area matches the worker's own attack frames."""
    rows = rows_of(figures(Image.open(sheet)), len(TOOL_ROWS))
    print(sp, 'tool rows found:', [len(r) for r in rows])
    ref = [load_any('%s_attack%d' % (sp, i)) for i in range(1, 7)]
    ref_area = np.median([(np.array(im)[::2, ::2, 3] > 127).sum() for im in ref if im is not None])
    src_area = np.median([f['mask'].sum() for r in rows for f in r])
    scale = (ref_area / src_area) ** 0.5
    man_p = os.path.join(out, 'manifest.json')
    man = json.load(open(man_p))
    for k in [k for k in man if any(k.startswith('%s_%s' % (sp, j)) and k[len(sp) + 1 + len(j):].isdigit() for j in ('chop', 'mine', 'build'))]:
        if os.path.exists(os.path.join(out, k + '.png')): os.remove(os.path.join(out, k + '.png'))
        del man[k]
    for r, names in zip(rows, TOOL_ROWS):
        r = split_merged(r, len(names), None)
        base = np.median([f['y1'] for f in r])
        for f, (job, i) in zip(r, names):
            art = to_art(f, scale)
            big = art.resize((art.width * 2, art.height * 2), Image.NEAREST)
            name = '%s_%s%d' % (sp, job, i)
            big.quantize(64, method=Image.Quantize.FASTOCTREE).save(os.path.join(out, name + '.png'), optimize=True)
            ay = round((base - f['y0']) * scale) * 2
            man[name] = {'w': big.width, 'h': big.height, 'ax': big.width // 2, 'ay': min(ay, big.height + 40), 'left': False, 'ss': 2.0, 'ss0': 2}
    json.dump(dict(sorted(man.items())), open(man_p, 'w'), indent=1)


# Hand-painted construction stages (art/sheets/raw/sites_<faction>.png, see PROMPTS.md): 5 columns
# in building order, 5 rows: staked plot, foundation, walls in scaffolding, roof half done, ruin.
# Rows 1-4 become site_<faction>_<type>_0..3, row 5 ruin_<faction>_<type> (except the Kingdom keep,
# whose ruin comes from kd_keep_states). The damaged state stays derived (site-stages.py).
SITE_FAC = {'kingdom': 'kd', 'sultanate': 'or', 'shogunate': 'jp'}
SITE_TYPES = ('hall', 'farm', 'barracks', 'workshop', 'tower')
SAND_HUE = 41 / 360


def split_tall(figs, sheet_h, n_rows=5):
    """Banners of neighbouring stages touch across rows: a figure spanning two rows is cut at its
    thinnest line around the middle."""
    out = []
    for f in figs:
        h = f['y1'] - f['y0']
        if h < 1.5 * sheet_h / n_rows:
            out.append(f); continue
        rs = f['mask'].sum(1)
        lo, hi = int(h * 0.3), int(h * 0.7)
        c = lo + int(np.argmin(rs[lo:hi]))
        for y0, y1 in ((0, c), (c, h)):
            m = f['mask'][y0:y1]
            xs = np.nonzero(m.any(0))[0]
            if not len(xs): continue
            x0, x1 = xs[0], xs[-1] + 1
            out.append({'y0': f['y0'] + y0, 'y1': f['y0'] + y1, 'x0': f['x0'] + x0, 'x1': f['x0'] + x1,
                        'mask': m[:, x0:x1], 'rgb': f['rgb'][y0:y1, x0:x1]})
    return out


def columns_of(row, want, gap=8):
    """Merges the loose parts of a row (crates, stones, smoke) into `want` figures by x overlap."""
    row = sorted(row, key=lambda f: f['x0'])
    groups = []
    for f in row:
        if groups and f['x0'] <= groups[-1][-1]['x1'] + gap:
            groups[-1].append(f)
        else:
            groups.append([f])
    while len(groups) > want:  # a stray part off to one side: join it to its nearest neighbour
        i = min(range(len(groups)), key=lambda i: sum(g['mask'].sum() for g in groups[i]))
        j = i - 1 if i > 0 and (i == len(groups) - 1 or groups[i][0]['x0'] - groups[i - 1][-1]['x1'] <= groups[i + 1][0]['x0'] - groups[i][-1]['x1']) else i + 1
        groups[min(i, j)] = groups[i] + groups[j]; del groups[max(i, j)]
    out = []
    for g in groups:
        x0, x1 = min(f['x0'] for f in g), max(f['x1'] for f in g)
        y0, y1 = min(f['y0'] for f in g), max(f['y1'] for f in g)
        mask = np.zeros((y1 - y0, x1 - x0), bool); rgb = np.zeros((y1 - y0, x1 - x0, 3), np.uint8)
        for f in g:
            sl = (slice(f['y0'] - y0, f['y1'] - y0), slice(f['x0'] - x0, f['x1'] - x0))
            mask[sl] |= f['mask']; rgb[sl][f['mask']] = f['rgb'][f['mask']]
        out.append({'y0': y0, 'y1': y1, 'x0': x0, 'x1': x1, 'mask': mask, 'rgb': rgb})
    return out


def kingdom_tones(im):
    """The Kingdom stage sheet paints grey castle stone and blue roofs; the in-game keep is sand
    with red roofs. Grey is shifted to the keep's sand tone for tone, blue to the roof red."""
    import colorsys
    a = np.array(im)
    hsv = np.array(im.convert('RGB').convert('HSV')).astype(np.float32) / 255
    h, s_, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    on = a[..., 3] > 0
    grey = on & (s_ < 0.16) & (v > 0.3) & ~((h > 0.08) & (h < 0.16) & (s_ > 0.08))
    blue = on & (s_ > 0.25) & (h > 0.52) & (h < 0.72)
    for y, x in zip(*np.nonzero(grey)):
        vv = min(1.0, v[y, x] * 1.04)
        r, g, b = colorsys.hsv_to_rgb(SAND_HUE, 0.3 + 0.35 * (1 - vv), vv)
        a[y, x, :3] = (int(r * 255), int(g * 255), int(b * 255))
    for y, x in zip(*np.nonzero(blue)):
        r, g, b = colorsys.hsv_to_rgb(RED_HUE, max(s_[y, x], 0.8), v[y, x])
        a[y, x, :3] = (int(r * 255), int(g * 255), int(b * 255))
    return Image.fromarray(a, 'RGBA')


def grey_smoke(im):
    """The sheet's smoke is tinted by the magenta background: purple puffs become grey."""
    a = np.array(im)
    hsv = np.array(im.convert('RGB').convert('HSV')).astype(np.float32) / 255
    puff = (a[..., 3] > 0) & (hsv[..., 0] > 0.75) & (hsv[..., 0] < 0.97) & (hsv[..., 1] > 0.1)
    v = (a[..., :3].astype(np.float32).mean(-1) * 0.85).astype(np.uint8)
    a[puff, 0] = a[puff, 1] = a[puff, 2] = v[puff]
    return Image.fromarray(a, 'RGBA')


def save_art(art, key, man, out, anchor=None):
    big = art.resize((art.width * 2, art.height * 2), Image.NEAREST)
    big.quantize(128, method=Image.Quantize.FASTOCTREE).save(os.path.join(out, key + '.png'), optimize=True)
    ax, ay = anchor or (big.width // 2, big.height)
    man[key] = {'w': big.width, 'h': big.height, 'ax': ax, 'ay': ay, 'left': False, 'ss': 2, 'ss0': 2}


def sites(sheet, fac, out):
    """Cuts a stage sheet. Every stage is placed on the finished building's canvas (assets.js then
    reuses its opaque box): scaled so the almost finished stage is as wide as the finished sprite,
    centred on it and standing on its bottom row."""
    im = Image.open(sheet)
    rows = rows_of(split_tall(figures(im), im.height), 5)
    rows = [columns_of(r, len(SITE_TYPES)) for r in rows]
    if any(len(r) != len(SITE_TYPES) for r in rows):
        sys.exit('%s: rows of %s figures, expected 5x5' % (sheet, [len(r) for r in rows]))
    man_p = os.path.join(out, 'manifest.json')
    man = json.load(open(man_p))
    for col, typ in enumerate(SITE_TYPES):
        key = '%s_%s' % (SITE_FAC[fac], typ)
        full = np.array(Image.open(os.path.join(out, key + '.png')).convert('RGBA'))
        on = full[..., 3] > 40
        xs = np.nonzero(on.any(0))[0]; ys = np.nonzero(on.any(1))[0]
        W, H = full.shape[1] // 2, full.shape[0] // 2
        cx, bottom = (xs[0] + xs[-1] + 1) / 4, (ys[-1] + 1) // 2
        near = rows[3][col]
        scale = (xs[-1] - xs[0] + 1) / 2 / (near['x1'] - near['x0'])
        for st in range(4):
            art = to_art(rows[st][col], scale, palette_n=96)
            if fac == 'kingdom':
                art = kingdom_tones(art)
            canvas = Image.new('RGBA', (W, H))
            x = int(round(cx - art.width / 2)); y = bottom - art.height
            if y < 0:  # taller than the finished sprite: crop the top rather than shift the footprint
                art = art.crop((0, -y, art.width, art.height)); y = 0
            canvas.paste(art, (x, y), art)
            save_art(canvas, 'site_%s_%s_%d' % (fac, typ, st), man, out, (man[key]['ax'], man[key]['ay']))
        if (fac, typ) != ('kingdom', 'hall'):
            # Own tight canvas: assets.js draws it at the finished sprite's scale (refW), bottom centred.
            art = grey_smoke(to_art(rows[4][col], scale, palette_n=96))
            if fac == 'kingdom':
                art = grey_smoke(kingdom_tones(art))
            save_art(art, 'ruin_%s_%s' % (fac, typ), man, out)
        print('built site_%s_%s_0..3 + ruin' % (fac, typ), 'scale %.2f' % scale)
    json.dump(dict(sorted(man.items())), open(man_p, 'w'), indent=1)


def main():
    if sys.argv[1:] == ['--red-roofs']:
        kd_red_roofs(os.path.join(ROOT, 'client/assets/factions'))
        return
    if sys.argv[1:] == ['--sites']:
        for fac in SITE_FAC:
            sites(os.path.join(ROOT, 'art/sheets/raw/sites_%s.png' % fac), fac, os.path.join(ROOT, 'client/assets/factions'))
        return
    if sys.argv[1:] == ['--all']:
        raw = os.path.join(ROOT, 'art/sheets/raw')
        for fac in ('or', 'jp'):
            for role, ref in REFS.items():
                sys.argv = [sys.argv[0], os.path.join(raw, '%s_%s.png' % (fac, role)), '%s_%s' % (fac, role), ref]
                main()
        for fac in ('kd', 'or', 'jp'):
            buildings(os.path.join(raw, '%s_buildings.png' % fac), fac, os.path.join(ROOT, 'client/assets/factions'))
        # After the Kingdom buildings: the castle states are scaled against kd_hall.
        keep_states(os.path.join(raw, 'kd_keep_states.png'), os.path.join(ROOT, 'client/assets/factions'))
        kd_red_roofs(os.path.join(ROOT, 'client/assets/factions'))
        for fac in SITE_FAC:
            sheet = os.path.join(raw, 'sites_%s.png' % fac)
            if os.path.exists(sheet):
                sites(sheet, fac, os.path.join(ROOT, 'client/assets/factions'))
        # Catapult diagonals (the herpderp set only has the side, s and n views).
        sys.argv = [sys.argv[0], os.path.join(raw, 'kd_siege_diag.png'), 'catapult', 'catapult', '--diag']
        main()
        if os.path.exists(os.path.join(raw, 'goldmine.png')):
            mine(os.path.join(raw, 'goldmine.png'), os.path.join(ROOT, 'client/assets/factions'))
        # Tool rows after the unit sheets: a unit import clears every <key>_* frame first.
        for sp in TOOL_SHEETS:
            sheet = os.path.join(raw, '%s_tools.png' % sp)
            if os.path.exists(sheet):
                tools(sheet, sp, os.path.join(ROOT, 'client/assets/factions'))
        return
    ap = argparse.ArgumentParser()
    ap.add_argument('sheet'); ap.add_argument('key'); ap.add_argument('ref')
    ap.add_argument('--out', default=os.path.join(ROOT, 'client/assets/factions'))
    ap.add_argument('--siege', action='store_true')
    ap.add_argument('--diag', action='store_true', help='two rows: se and ne idle1-4 + walk1-8')
    ap.add_argument('--preview')
    o = ap.parse_args()
    layout = DIAG_ROWS if o.diag else SIEGE_ROWS if o.siege else UNIT_ROWS
    rows = rows_of(figures(Image.open(o.sheet)), len(layout))
    print('rows found:', [len(r) for r in rows], 'expected:', [len(r) for r in layout])
    hdm = json.load(open(os.path.join(HD, 'manifest.json')))
    # Size by painted area, not height: plumes, long bows and banners would otherwise shrink
    # the whole figure. The reference area is counted on the half-resolution art grid.
    ref_im = np.array(Image.open(os.path.join(HD, o.ref + '_idle1.png')).convert('RGBA'))[::2, ::2, 3] > 127
    idle = [f for r in rows[:len(DIAG_ROWS) if o.diag else 1] for f in r[:4]]
    src_area = np.median([f['mask'].sum() for f in idle])
    scale = (ref_im.sum() / src_area) ** 0.5
    man_p = os.path.join(o.out, 'manifest.json')
    man = json.load(open(man_p)) if os.path.exists(man_p) else {}
    os.makedirs(o.out, exist_ok=True)
    for k in [k for k in man if k.startswith(o.key + '_')]:
        if os.path.exists(os.path.join(o.out, k + '.png')): os.remove(os.path.join(o.out, k + '.png'))
        del man[k]
    frames = []
    full = [r for r, names in zip(rows, layout) if len(r) == len(names) == 12]
    centres = [float(np.median([(r[i]['x0'] + r[i]['x1']) / 2 for r in full])) for i in range(12)] if full else None
    for r, names in zip(rows, layout):
        r = split_merged(r, len(names), centres)
        if len(r) < len(names) and any(a == 'dead' for a, _ in names):
            # a frame short: keep the death and hit frames (counted from the right), drop attack frames
            tail = [n for n in names if n[0] != 'attack']
            names = [n for n in names if n[0] == 'attack'][:max(0, len(r) - len(tail))] + tail
            print('short combat row: %d attack frames' % sum(1 for n in names if n[0] == 'attack'))
        if len(r) != len(names): print('row mismatch', len(r), 'vs', len(names), '-> taking the first', min(len(r), len(names)))
        # one foot line per row: frames keep their vertical offset (bob, fall) against it
        base = np.median([f['y1'] for f in r])
        for f, (anim, i) in zip(r, names):
            art = to_art(f, scale)
            big = art.resize((art.width * 2, art.height * 2), Image.NEAREST)
            name = '%s_%s%d' % (o.key, anim, i)
            # indexed PNG with a transparent entry: a third of the bytes, same pixels
            big.quantize(64, method=Image.Quantize.FASTOCTREE).save(os.path.join(o.out, name + '.png'), optimize=True)
            ay = round((base - f['y0']) * scale) * 2
            man[name] = {'w': big.width, 'h': big.height, 'ax': big.width // 2, 'ay': min(ay, big.height + 40), 'left': False, 'ss': 2.0, 'ss0': 2}
            frames.append((name, big))
    if o.diag:
        # Diagonals sit next to the Siege side/s/n views: reuse Siege's anchors (lower-body centre,
        # lowest row - 3) when it has the same frame, so turning does not make the unit hop.
        hd_p = os.path.join(HD, 'manifest.json')
        hd = json.load(open(hd_p)) if os.path.exists(hd_p) else {}
        for name, big in frames:
            h = hd.get(name)
            if h and (h['w'], h['h']) == big.size: man[name].update(ax=h['ax'], ay=h['ay'])
    if not o.diag and o.key + '_idle1' in man:
        Image.open(os.path.join(o.out, o.key + '_idle1.png')).save(os.path.join(o.out, o.key + '_idle.png'))
        man[o.key + '_idle'] = dict(man[o.key + '_idle1'])
    json.dump(dict(sorted(man.items())), open(man_p, 'w'), indent=1)
    print('wrote', len(frames), 'frames for', o.key)
    if o.preview:
        cw = max(b.width for _, b in frames) + 8; ch = max(b.height for _, b in frames) + 8
        cols = 12; n = len(frames)
        P = Image.new('RGBA', (cw * cols, ch * ((n + cols - 1) // cols)), (70, 90, 60, 255))
        for j, (_, b) in enumerate(frames): P.alpha_composite(b, ((j % cols) * cw + 4, (j // cols) * ch + ch - 4 - b.height))
        P.save(o.preview)


if __name__ == '__main__':
    main()
