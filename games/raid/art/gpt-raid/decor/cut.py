#!/usr/bin/env python3
"""Cuts the ChatGPT world sheets (raw/, see notes.txt) into single props and textures.

    python3 art/gpt-raid/decor/cut.py

hd/ keeps full-resolution cut-outs. The game copies in src/assets/decor/ are never scaled up
(house rule: raw sprites, full quality): a prop keeps its raw pixels unless they exceed 4 image
px per world px, and src/assets/decor/manifest.json stores each prop's px-per-world-px (ss) so
the game draws it at its world size. Textures go to src/assets/decor/tex/ (at most 256 px).
"""
import json, os
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw')
HD = os.path.join(HERE, 'hd')
GAME = os.path.join(HERE, '..', '..', '..', 'src', 'assets', 'decor')

# sheet -> rows of (key, world size, 'h' or 'w' = which side the size fixes); None = skip
SHEETS = {
    'sultanat.png': [[('palm_0', 120, 'h'), ('palm_1', 112, 'h'), ('palm_2', 112, 'h'), ('shrub_0', 46, 'h'),
                      ('shrub_1', 50, 'h'), ('shrub_2', 44, 'h'), ('sandrock', 66, 'w'), ('sandboulder', 36, 'w'),
                      ('obelisk', 76, 'h')]],
    'shogunat.png': [[('cherry_0', 112, 'h'), ('cherry_1', 92, 'h'), ('bamboo', 112, 'h'), ('charred', 96, 'h'),
                      ('basaltrock', 66, 'w'), ('basaltboulder', 36, 'w'), ('lantern_on', 56, 'h')]],
    'shogunat_lantern_off.png': [[('lantern_off', 56, 'h')]],
    # puzzle: top row off/idle, bottom row on/active (paired by column, same scale as the top one)
    'puzzle.png': [[('windsand_off', 54, 'h'), ('windtomb_off', 54, 'h'), ('plantern_off', 62, 'h'), ('crystal_off', 50, 'h'),
                    ('cage_open', 70, 'h'), ('sundisc', 54, 'h'), ('mirror_0', 50, 'h'), ('bell_0', 60, 'h'),
                    ('banner', 72, 'h'), ('scroll', 26, 'h')],
                   [('windsand_on', None, None), ('windtomb_on', None, None), ('plantern_on', None, None), ('crystal_on', None, None),
                    ('cage_closed', None, None), ('mirror_1', None, None), ('bell_1', None, None)]],
    'traps.png': [[('plate_up', 44, 'w'), ('spikes_off', 50, 'w'), ('fire_off', 50, 'w'), ('ice', 64, 'w'), ('slit_0', 64, 'w')],
                  [('plate_down', None, None), ('spikes_on', None, None), ('fire_on', None, None), ('slit_1', None, None)]],
}
TEXTURES = {
    'planks.png': [('planks', (0, 0, 1254, 1254))],
    'walls.png': [('wall_sand', (18, 24, 505, 560)), ('wall_tomb', (525, 24, 1012, 560)), ('wall_plaster', (1032, 24, 1519, 560)),
                  ('top_sand', (18, 586, 505, 1005)), ('top_tomb', (525, 586, 1012, 1005)), ('top_plaster', (1032, 586, 1519, 1005))],
    'walls_more.png': [('wall_stone', (15, 118, 383, 500)), ('wall_palisade', (399, 118, 759, 500)), ('wall_bamboo', (778, 118, 1135, 500)),
                       ('wall_hedge', (1155, 118, 1520, 500)), ('top_stone', (15, 524, 383, 890)), ('top_palisade', (399, 524, 759, 890)),
                       ('top_bamboo', (778, 524, 1135, 890)), ('top_hedge', (1155, 524, 1520, 890))],
    'grounds.png': [('lava', (322, 18, 759, 458)), ('quicksand', (779, 18, 1216, 458)), ('rail_straight', (47, 489, 515, 960)),
                    ('rail_curve', (534, 489, 1002, 960)), ('rail_cross', (1021, 489, 1488, 960))],
}
TEX_MAX = 256
INSET = 8  # rounded tile corners and the black grid stay out


def key_magenta(a):
    r, g, b = [a[..., i].astype(int) for i in range(3)]
    return (r > 120) & (b > 120) & (abs(r - b) < 70) & (g < np.minimum(r, b) - 60)


def components(a, alpha, grow=6):
    lab, n = ndimage.label(ndimage.binary_dilation(alpha, iterations=grow) if grow else alpha)
    out = []
    for i, sl in enumerate(ndimage.find_objects(lab)):
        m = (lab[sl] == i + 1) & alpha[sl]
        if m.sum() < 4000:
            continue
        ys, xs = np.nonzero(m)
        y0, x0 = sl[0].start + ys.min(), sl[1].start + xs.min()
        y1, x1 = sl[0].start + ys.max() + 1, sl[1].start + xs.max() + 1
        mm = (lab[y0:y1, x0:x1] == i + 1) & alpha[y0:y1, x0:x1]
        img = a[y0:y1, x0:x1].copy()
        img[..., 3] = np.where(mm, img[..., 3], 0)
        out.append({'x': (x0 + x1) / 2, 'y': (y0 + y1) / 2, 'img': img})
    return out


def rows_of(comps, n):
    comps = sorted(comps, key=lambda c: c['y'])
    if n == 1:
        return [sorted(comps, key=lambda c: c['x'])]
    ys = [c['y'] for c in comps]
    cut = max(range(1, len(ys)), key=lambda i: ys[i] - ys[i - 1])
    return [sorted(comps[:cut], key=lambda c: c['x']), sorted(comps[cut:], key=lambda c: c['x'])]


def save_prop(key, img, ss_raw, man):
    """img: RGBA array at raw px; ss_raw: raw px per world px."""
    im = Image.fromarray(img, 'RGBA')
    im.save(os.path.join(HD, key + '.png'))
    ss = ss_raw
    if ss_raw > 4:
        k = 4 / ss_raw
        im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
        ss = 4
    im.save(os.path.join(GAME, key + '.png'), optimize=True)
    man[key] = {'ss': round(ss, 4), 'w': im.width, 'h': im.height}
    print(f'{key:16s} raw {img.shape[1]}x{img.shape[0]} ss {ss:.2f} -> {im.size}')


def gates(man):
    """Gate frames (top row) and their portcullis grilles (bottom row) on magenta. Both of a
    column share one scale; the grille's offset from the frame (closed, bottoms level, columns
    centred as drawn) goes into the manifest."""
    a = np.array(Image.open(os.path.join(RAW, 'gates.png')).convert('RGBA'))
    alpha = ~key_magenta(a)
    alpha = ndimage.binary_opening(alpha, iterations=1)
    r_, g_, b_ = [a[..., i].astype(int) for i in range(3)]
    edge = alpha & ~ndimage.binary_erosion(alpha, iterations=2)
    pink = (r_ > g_ + 50) & (b_ > g_ + 50)
    a[edge & pink, :3] = (24, 14, 16)
    a[..., 3] = alpha * 255
    comps = [c for c in components(a, alpha, 2)]
    top, bot = rows_of(comps, 2)
    assert len(top) == 3 and len(bot) == 3, (len(top), len(bot))
    for fac, f, g in zip(('kd', 'or', 'jp'), top, bot):
        ss = f['img'].shape[1] / 46  # frame 46 world px wide
        save_prop(f'gate_{fac}_frame', f['img'], ss, man)
        save_prop(f'gate_{fac}_grille', g['img'], ss, man)
        fh, fw = f['img'].shape[:2]
        gh, gw = g['img'].shape[:2]
        # grille centre x and bottom relative to the frame's bottom centre, in world px
        man[f'gate_{fac}_grille']['dx'] = round((g['x'] - f['x']) / ss, 2)
        man[f'gate_{fac}_grille']['dy'] = round(-(fh - gh) * 0 / ss, 2)


def wall_gates(man):
    """The Ottoman frame recoloured with each desert wall's own colour ramp, so the gate reads as
    part of the sandstone or tomb wall it sits in (the turquoise arch did not fit)."""
    src = np.array(Image.open(os.path.join(HD, 'gate_or_frame.png')).convert('RGBA')).astype(float)
    ss = src.shape[1] / 46
    lum = src[..., :3] @ [.299, .587, .114]
    body = (src[..., 3] > 0) & (lum > 45)  # keep the dark outline
    lo, hi = np.percentile(lum[body], [2, 98])
    idx = (np.clip((lum - lo) / (hi - lo), 0, 1) * 255).astype(int)
    for t in ('sand', 'tomb'):
        tex = np.array(Image.open(os.path.join(HD, f'wall_{t}.png')).convert('RGB')).reshape(-1, 3).astype(float)
        ramp = tex[np.argsort(tex @ [.299, .587, .114])]
        lut = np.array([ramp[max(0, i - 200):i + 200].mean(0) for i in np.linspace(0, len(ramp) - 1, 256).astype(int)])
        a = src.copy()
        a[body, :3] = lut[idx[body]]
        save_prop(f'gate_{t}_frame', a.astype(np.uint8), ss, man)


def sultan_walls(man):
    """Ottoman wall set (2026-11-03): flat gate portal (magenta arch -> alpha), wall face, tower face
    and wall top, skewed onto the wall blocks in game. The merlon below stays unused for now."""
    im = Image.open(os.path.join(RAW, 'sultanat_walls.png')).convert('RGBA')
    tiles = {'gate_ott': 8, 'wall_ott': 450, 'tower_ott': 893, 'top_ott': 1334}
    inset = 7  # past the dark tile outline
    for key, x0 in tiles.items():
        t = im.crop((x0 + inset, 9 + inset, x0 + 431 - inset, 442 - inset))
        if key == 'gate_ott':
            a = np.array(t)
            r_, g_, b_ = [a[..., i].astype(int) for i in range(3)]
            hole = (r_ > 180) & (g_ < 110) & (b_ > 180)
            hole = ndimage.binary_dilation(hole, iterations=1)
            a[hole, 3] = 0
            t = Image.fromarray(a, 'RGBA')
        else:
            t = t.convert('RGB')
        t.save(os.path.join(HD, key + '.png'))
        s = TEX_MAX / max(t.size)
        if s < 1:
            t = t.resize((round(t.width * s), round(t.height * s)), Image.LANCZOS)
        t.save(os.path.join(GAME, 'tex', key + '.png'), optimize=True)
        print(f'{key:16s} tex {t.size}')
    # The Ottoman merlon below the row, keyed off magenta, 14 world px wide.
    a = np.array(im.crop((0, 450, im.width, im.height)))
    alpha = ~key_magenta(a)
    alpha = ndimage.binary_opening(alpha, iterations=1)
    lab, n = ndimage.label(alpha)
    big = max(range(1, n + 1), key=lambda i: (lab == i).sum())
    ys, xs = np.where(lab == big)
    a[..., 3] = (lab == big) * 255
    c = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    save_prop('merlon_ott', c, c.shape[1] / 14, man)


def shogun_walls():
    """Japanese castle wall set (2026-11-03: white walls looked like glass panes): flat
    gate facade (magenta opening -> alpha), wall face, tower face and kawara roof top."""
    a = np.array(Image.open(os.path.join(RAW, 'shogunat_walls.png')).convert('RGBA'))
    tiles = {'gate_jp': (20, 72, 531, 557), 'wall_jp': (562, 72, 519, 557),
             'tower_jp': (1092, 72, 519, 558), 'top_jp': (1622, 73, 530, 556)}
    inset = 8  # past the dark tile outline
    for key, (x0, y0, w, h) in tiles.items():
        t = a[y0 + inset:y0 + h - inset, x0 + inset:x0 + w - inset].copy()
        if key == 'gate_jp':
            hole = ndimage.binary_dilation(key_magenta(t), iterations=1)
            t[hole, 3] = 0
            t = Image.fromarray(t, 'RGBA')
        else:
            t = Image.fromarray(t, 'RGBA').convert('RGB')
        t.save(os.path.join(HD, key + '.png'))
        s = TEX_MAX / max(t.size)
        if s < 1:
            t = t.resize((round(t.width * s), round(t.height * s)), Image.LANCZOS)
        t.save(os.path.join(GAME, 'tex', key + '.png'), optimize=True)
        print(f'{key:16s} tex {t.size}')


# Painted isometric wall blocks (2026-11-03: walls must be real HerpDerp sprites). Rows of
# (wall, tower, gate) per set; the letter is the face the gate opening is painted on (l/r).
WALL_SHEETS = {
    'walls_kingdom.png': [('kd', 'l'), ('hedge', 'l')],
    'walls_sultanate.png': [('ott', 'l'), ('palace', 'l'), ('tomb', 'l')],
    'walls_shogunate.png': [('jp', 'l')],
}


def gate_hole(name, img, ss, man, prefix='blk'):
    """The gate opening as a white mask the size of the gate sprite: the biggest see-through
    region inside the sprite's row-by-row outline, below its top quarter."""
    op = img[..., 3] > 0
    span = np.zeros_like(op)
    for y in range(op.shape[0]):
        xs = np.nonzero(op[y])[0]
        if len(xs):
            span[y, xs.min():xs.max() + 1] = True
    gap = span & ~op
    gap[:op.shape[0] // 4] = False
    gap = ndimage.binary_opening(gap, iterations=3)
    lab, n = ndimage.label(gap)
    big = max(range(1, n + 1), key=lambda i: (lab == i).sum())
    m = ndimage.binary_dilation(lab == big, iterations=2)
    out = np.zeros_like(img)
    out[m] = (255, 255, 255, 255)
    save_prop(f'{prefix}_{name}_hole', out, ss, man)
    # Opening box in world px from the bottom centre (x right, y up): where the grille goes.
    ys, xs = np.nonzero(m)
    h, w = op.shape
    man[f'{prefix}_{name}_gate']['hole'] = [round((xs.min() - w / 2) / ss, 1), round((h - ys.max()) / ss, 1), round((xs.max() - w / 2) / ss, 1), round((h - ys.min()) / ss, 1)]


def wall_blocks(man):
    """Wall and gate blocks are scaled so their footprint (widest row in the lower part) is one
    tile, 64 world px; towers keep the wall's scale. Each is padded so the footprint's bottom corner is the image's bottom centre."""
    for sheet, sets in WALL_SHEETS.items():
        a = np.array(Image.open(os.path.join(RAW, sheet)).convert('RGBA'))
        alpha = a[..., 3] > 40
        if alpha.all():
            alpha = ~ndimage.binary_dilation(key_magenta(a), iterations=1)
        a[..., 3] = np.where(alpha, 255, 0)
        comps = sorted(components(a, alpha, 4), key=lambda c: c['y'])
        assert len(comps) == 3 * len(sets), (sheet, len(comps))
        for r, (name, side) in enumerate(sets):
            row = sorted(comps[3 * r:3 * r + 3], key=lambda c: c['x'])
            wall_ss = None
            for role, c in zip(('wall', 'tower', 'gate'), row):
                img = c['img']
                op = img[..., 3] > 0
                h = op.shape[0]
                widths = [(xs.max() - xs.min() + 1, xs.min(), xs.max()) for xs in (np.nonzero(op[y])[0] for y in range(h * 2 // 5, h)) if len(xs)]
                fw, l, rgt = max(widths)
                bottom = np.nonzero(op[max(0, h - 6):].any(axis=0))[0]
                cx = (bottom.min() + bottom.max()) / 2
                half = int(np.ceil(max(cx, op.shape[1] - cx)))
                pad = np.zeros((h, 2 * half, 4), np.uint8)
                off = int(round(half - cx))
                pad[:, off:off + op.shape[1]] = img
                key = f'blk_{name}_{role}'
                # A tower keeps the wall's scale (a slim minaret stays slim); wall and gate fill the tile.
                ss = wall_ss if role == 'tower' else fw / 64
                wall_ss = wall_ss or ss
                save_prop(key, pad, ss, man)
                if role == 'gate':
                    man[key]['side'] = side
                    gate_hole(name, pad, ss, man)


def wall_tex2(man):
    """Flat wall faces, tops and merlons matching the painted wall blocks (2026-11-03: the
    wall should run smooth, only gates and towers are whole sprites)."""
    tex = {
        'walls_tex_kingdom.png': [((10 + 379 * i, 76, 379, 366)) for i in range(4)],
        'walls_tex_sultanate.png': [(23, 22, 412, 401), (450, 23, 412, 398), (877, 22, 412, 401),
                                    (23, 441, 412, 404), (450, 440, 412, 404), (877, 441, 411, 404)],
    }
    keys = {
        'walls_tex_kingdom.png': ['wall_kd', 'top_kd', 'wall_hg', 'top_hg'],
        'walls_tex_sultanate.png': ['wall_ott2', 'wall_pal', 'wall_tomb2', 'top_ott2', 'top_pal', 'top_tomb2'],
    }
    merlons = {'walls_tex_kingdom.png': ['merlon_kd'], 'walls_tex_sultanate.png': ['merlon_ott2', 'merlon_pal']}
    inset = 6
    for sheet, boxes in tex.items():
        a = np.array(Image.open(os.path.join(RAW, sheet)).convert('RGBA'))
        for key, (x0, y0, w, h) in zip(keys[sheet], boxes):
            t = Image.fromarray(a[y0 + inset:y0 + h - inset, x0 + inset:x0 + w - inset]).convert('RGB')
            t.save(os.path.join(HD, key + '.png'))
            k = TEX_MAX / max(t.size)
            if k < 1:
                t = t.resize((round(t.width * k), round(t.height * k)), Image.LANCZOS)
            t.save(os.path.join(GAME, 'tex', key + '.png'), optimize=True)
            print(f'{key:16s} tex {t.size}')
        low = a.copy()
        low[:max(y + h for _, y, _, h in boxes) + 10] = (255, 0, 255, 255)
        alpha = ndimage.binary_opening(~key_magenta(low), iterations=1)
        comps = sorted(components(low, alpha, 4), key=lambda c: c['x'])
        assert len(comps) == len(merlons[sheet]), (sheet, len(comps))
        for key, c in zip(merlons[sheet], comps):
            save_prop(key, c['img'], c['img'].shape[1] / 14, man)


def fences():
    """Fence panels (2026-11-03): wooden palisade and bamboo, flat front views on magenta. The
    magenta (above the tips) becomes alpha; the game stands the panel up along each fence run."""
    a = np.array(Image.open(os.path.join(RAW, 'fences.png')).convert('RGBA'))
    hole = key_magenta(a)
    a[hole, 3] = 0
    a[ndimage.binary_dilation(hole, iterations=1) & ~hole, 3] = 255
    for key, (y0, y1), trim in (('fence_palisade', (0, 512), 0), ('fence_bamboo', (512, 1024), 16)):
        part = a[y0:y1]
        ys, xs = np.nonzero(part[..., 3] > 0)
        t = Image.fromarray(part[ys.min():ys.max() + 1, xs.min():xs.max() + 1 - trim], 'RGBA')
        t.save(os.path.join(HD, key + '.png'))
        s = TEX_MAX / max(t.size)
        if s < 1:
            t = t.resize((round(t.width * s), round(t.height * s)), Image.LANCZOS)
        t.save(os.path.join(GAME, 'tex', key + '.png'), optimize=True)
        print(f'{key:16s} tex {t.size}')


# Concept 2 walls (2026-11-04, owner picked "smooth block wall, arch gate in the wall"): one sheet
# per set, top row wall toward lower left, wall toward lower right, corner, gate; bottom row
# grille, merlon, flat-top wall. Set -> (sheet, share of the strip height above the face top).
WALL2 = {'kd': ('wall2_kingdom.png', 0.39), 'hedge': ('wall2_hedge.png', 0.25), 'ott': ('wall2_sultanate.png', 0.33),
         'palace': ('wall2_palace.png', 0.34), 'tomb': ('wall2_tomb.png', 0.30), 'jp': ('wall2_shogunate.png', 0.30)}
W2_FACE = 56  # face height in world px: the gate's opening fits a hero (concept 2 proportions)
W2_OLD_TOP = {'palace': 'top_pal', 'jp': 'top_jp'}
W2_TEX = 256  # strip width in the game (two tiles, 64 world px): 4 px per world px


def w2_pieces(sheet):
    a = np.array(Image.open(os.path.join(RAW, sheet)).convert('RGBA'))
    alpha = ndimage.binary_opening(~ndimage.binary_dilation(key_magenta(a), iterations=1), iterations=1)
    a[..., 3] = np.where(alpha, 255, 0)
    rows = rows_of(components(a, alpha, 4), 2)
    assert [len(r) for r in rows] == [4, 3], (sheet, [len(r) for r in rows])
    return rows


def w2_face(img):
    """The lower-left face of a piece: first column, bottom corner column and the bottom edge
    line y = k x + b (ChatGPT's slope is not exactly 0.5, so it is measured)."""
    op = img[..., 3] > 0
    W = op.shape[1]
    bot = np.array([np.nonzero(op[:, x])[0].max() if op[:, x].any() else -1 for x in range(W)])
    top = np.array([np.nonzero(op[:, x])[0].min() if op[:, x].any() else op.shape[0] for x in range(W)])
    xr = int(np.nonzero(bot >= bot.max() - 1)[0].mean())
    x0 = int(np.nonzero(op.any(0))[0].min())
    xs = np.arange(xr - int(0.3 * (xr - x0)), xr - 8)
    k, b = np.polyfit(xs, bot[xs], 1)
    # Lanterns hang past the face; the face starts where the bottom edge is on the line.
    on = np.abs(bot - (k * np.arange(W) + b)) < 4
    xl = int(np.nonzero(on[:xr])[0].min())
    return xl, xr, k, b, top, bot


def w2_unskew(img, xl, xr, k, b, ht):
    out = np.zeros((ht, xr - xl, 4), np.uint8)
    for u in range(xr - xl):
        yb = int(round(k * (xl + u) + b))
        for v in range(ht):
            y = yb - (ht - 1 - v)
            if 0 <= y < img.shape[0]:
                out[v, u] = img[y, xl + u]
    return out


def w2_window(s, target):
    """About `target` px from the middle of the strip, in whole merlon periods so copies side by
    side line up; stretched to `target` later."""
    a = s[..., 3] > 0
    ht, L = a.shape
    p = a[: ht // 3].sum(0).astype(float)
    p -= p.mean()
    best, per = 0, None
    for lag in range(30, L // 2):
        c = (p[:-lag] * p[lag:]).sum() / ((p * p).sum() + 1e-9)
        if c > best:
            best, per = c, lag
    w = min(round(target), L - 16)
    if per and best > 0.45:
        n = max(1, min(round(target / per), (L - 8) // per))
        w = n * per
    x0 = (L - w) // 2
    out = s[:, x0:x0 + w].astype(float)
    # Wrap seamlessly: fade the start into what follows the window (same merlon phase).
    k = min(28, L - (x0 + w), w // 4)
    if k > 4:
        nxt = s[:, x0 + w:x0 + w + k].astype(float)
        f = np.linspace(0, 1, k)[None, :, None]
        out[:, :k] = nxt * (1 - f) + out[:, :k] * f
    return out.round().astype(np.uint8)


def w2_strip(img, flip, crest):
    """The piece's front face with all above it, unskewed; and raw px per world px for a face
    W2_FACE world px high."""
    if flip:
        img = img[:, ::-1]
    xl, xr, k, b, top, _ = w2_face(img)
    ht = int(max(k * x + b - top[x] for x in range(xl, xr))) + 2
    ss = ht * (1 - crest) / W2_FACE
    s = w2_window(w2_unskew(img, xl, xr, k, b, ht), 64 * ss)
    return (s[:, ::-1] if flip else s), ss


def w2_cap(img, depth_px):
    """Top texture from the flat-top wall: its cap unskewed, stacked to one tile deep."""
    xl, xr, k, b, top, bot = w2_face(img)
    W = img.shape[1]
    xs = np.arange(xr + 4, W - 4)
    k2 = np.polyfit(xs, bot[xs], 1)[0] if len(xs) > 8 else -0.5
    hf = (k * (xl + 3) + b) - top[xl + 3]
    D = W - xr
    cap = np.zeros((D, xr - xl, 4), np.uint8)
    for u in range(xr - xl):
        y0 = k * (xl + u) + b - hf
        for t in range(D):
            x, y = xl + u + t, int(round(y0 + k2 * t))
            if x < W and 0 <= y < img.shape[0]:
                cap[D - 1 - t, u] = img[y, x]
    # Inner part only: no outline, no rounded ends.
    full = np.nonzero((cap[..., 3] > 0).mean(1) > 0.9)[0]
    cap = cap[full.min() + 6:full.max() - 5, 12:-12]
    reps = int(np.ceil(depth_px / cap.shape[0]))
    return np.concatenate([cap] * reps, 0)[:depth_px, :, :3]


def wall2(man):
    for name, (sheet, crest) in WALL2.items():
        rows = w2_pieces(sheet)
        (sl, ssl), (sr, ssr) = w2_strip(rows[0][0]['img'], False, crest), w2_strip(rows[0][1]['img'], True, crest)
        # One raw scale for the set (raw px per world px); each strip spans two tiles.
        ss = (ssl + ssr) / 2
        ht = (sl.shape[0] + sr.shape[0]) / 2
        # Flat-top wall (no merlons, for the dungeon), stretched to the face height plus its cap.
        fimg = rows[1][2]['img']
        xl, xr, k, b, top, _ = w2_face(fimg)
        fh = int(max(k * x + b - top[x] for x in range(xl, xr))) + 2
        fs = w2_unskew(fimg, xl, xr, k, b, fh)
        fs = fs[:, int(fs.shape[1] * 0.06):int(fs.shape[1] * 0.94)]
        t = Image.fromarray(fs, 'RGBA')
        t.save(os.path.join(HD, f'w2_{name}_f.png'))
        t.resize((W2_TEX, round(W2_TEX * (W2_FACE + 6) / 64)), Image.LANCZOS).save(os.path.join(GAME, 'tex', f'w2_{name}_f.png'), optimize=True)
        for key, s in ((f'w2_{name}_l', sl), (f'w2_{name}_r', sr)):
            t = Image.fromarray(s, 'RGBA')
            t.save(os.path.join(HD, key + '.png'))
            t = t.resize((W2_TEX, round(W2_TEX * ht / (ss * 64))), Image.LANCZOS)
            t.save(os.path.join(GAME, 'tex', key + '.png'), optimize=True)
            print(f'{key:16s} tex {t.size}')
        if name in W2_OLD_TOP:
            # Their caps are too thin to unskew (palace) or a roof (Shogunate): earlier tops.
            old = Image.open(os.path.join(HD, W2_OLD_TOP[name] + '.png')).convert('RGB')
            t = Image.new('RGB', (old.width * 2, old.height))
            t.paste(old, (0, 0))
            t.paste(old, (old.width, 0))
        else:
            t = Image.fromarray(w2_cap(rows[1][2]['img'], round(32 * ss)), 'RGB')
        t.save(os.path.join(HD, f'w2_{name}_top.png'))
        t.resize((W2_TEX, W2_TEX // 2), Image.LANCZOS).save(os.path.join(GAME, 'tex', f'w2_{name}_top.png'), optimize=True)
        man.pop(f'w2_{name}_gate', None)
        man[f'w2_{name}'] = {'wall': [round(ht * (1 - crest) / ss, 1), round(ht / ss, 1), W2_FACE + 6]}
        w2_gates(name, sheet.replace('wall2_', 'gate3_'), ht / ss, sl, man)


def w2_gates(name, sheet, ht, strip, man):
    """Gate facades (2026-11-04: gates must match the walls): flat front views of the wall
    with one narrow and one wide gateway, painted after the wall strip, plus the grille. The
    narrow one is cut to three tiles with the opening in the middle one; the wide one spans four.
    Openings stay transparent; their box goes to the manifest as shares of the facade."""
    a = np.array(Image.open(os.path.join(RAW, sheet)).convert('RGBA'))
    alpha = ndimage.binary_opening(~ndimage.binary_dilation(key_magenta(a), iterations=1), iterations=1)
    a[..., 3] = np.where(alpha, 255, 0)
    comps = sorted(components(a, alpha, 4), key=lambda c: c['x'])
    assert len(comps) == 3, (sheet, len(comps))
    # Same colours as the wall: shift each channel's mean onto the strip's.
    ref = strip[strip[..., 3] > 0][:, :3].astype(float).mean(0)
    out = {}
    for key, c, tiles, keep in (('g1', comps[0], 3, 0.75), ('g3', comps[1], 4, 1.0)):
        img = c['img']
        w = img.shape[1]
        trim = int(w * 0.012)
        img = img[:, trim:w - trim]
        w = img.shape[1]
        x0 = int(w * (1 - keep) / 2)
        img = img[:, x0:w - x0].copy()
        op = img[..., 3] > 0
        rgb = img[..., :3].astype(float)
        rgb[op] += (ref - rgb[op].mean(0)) * 0.8
        img[..., :3] = np.clip(rgb, 0, 255).astype(np.uint8)
        lab, n = ndimage.label(~op)
        top = set(lab[0].tolist())
        holes = [i for i in range(1, n + 1) if i not in top]
        hole = max(holes, key=lambda i: (lab == i).sum())
        ys, xs = np.nonzero(lab == hole)
        H, W = op.shape
        out[key] = [round(xs.min() / W, 4), round((xs.max() + 1) / W, 4), round(ys.min() / H, 4)]
        t = Image.fromarray(img, 'RGBA')
        t.save(os.path.join(HD, f'w2_{name}_{key}.png'))
        t.resize((tiles * 128, round(ht * 4)), Image.LANCZOS).save(os.path.join(GAME, 'tex', f'w2_{name}_{key}.png'), optimize=True)
        print(f'w2_{name}_{key} tex', tiles * 128, round(ht * 4), out[key])
    g = Image.fromarray(comps[2]['img'], 'RGBA')
    g.save(os.path.join(HD, f'w2_{name}_grille.png'))
    k = 256 / max(g.size)
    g.resize((round(g.width * k), round(g.height * k)), Image.LANCZOS).save(os.path.join(GAME, 'tex', f'w2_{name}_grille.png'), optimize=True)
    man[f'w2_{name}'].update(out)


def main():
    os.makedirs(HD, exist_ok=True)
    os.makedirs(os.path.join(GAME, 'tex'), exist_ok=True)
    mp = os.path.join(GAME, 'manifest.json')
    man = json.load(open(mp)) if os.path.exists(mp) else {}
    for sheet, rows in SHEETS.items():
        im = Image.open(os.path.join(RAW, sheet)).convert('RGBA')
        a = np.array(im)
        alpha = a[..., 3] > 40
        if not (~alpha).any() or key_magenta(a).mean() > 0.2:
            alpha = ~key_magenta(a)
        comps = components(a, alpha, 0 if sheet == 'traps.png' else 6)
        got = rows_of(comps, len(rows))
        top_ss = []
        for r, (spec, found) in enumerate(zip(rows, got)):
            if r == 0:
                assert len(found) == len(spec), (sheet, len(found), len(spec))
                for (key, size, side), c in zip(spec, found):
                    h, w = c['img'].shape[:2]
                    ss = (h if side == 'h' else w) / size
                    top_ss.append((c['x'], ss))
                    save_prop(key, c['img'], ss, man)
            else:
                assert len(found) == len(spec), (sheet, r, len(found), len(spec))
                for (key, _, _), c in zip(spec, found):
                    # same scale as the top item in this column
                    ss = min(top_ss, key=lambda t: abs(t[0] - c['x']))[1]
                    save_prop(key, c['img'], ss, man)
    gates(man)
    for sheet, tiles in TEXTURES.items():
        im = Image.open(os.path.join(RAW, sheet)).convert('RGB')
        for key, (x0, y0, x1, y1) in tiles:
            t = im.crop((x0 + INSET, y0 + INSET, x1 - INSET, y1 - INSET))
            t.save(os.path.join(HD, key + '.png'))
            s = TEX_MAX / max(t.size)
            if s < 1:
                t = t.resize((round(t.width * s), round(t.height * s)), Image.LANCZOS)
            t.save(os.path.join(GAME, 'tex', key + '.png'), optimize=True)
            print(f'{key:16s} tex {t.size}')
    wall_gates(man)
    sultan_walls(man)
    fences()
    shogun_walls()
    wall_blocks(man)
    wall_tex2(man)
    wall2(man)
    json.dump(dict(sorted(man.items())), open(mp, 'w'), indent=1)


if __name__ == '__main__':
    main()


C1 = {'kd1': ('concept_1.png', 'kd', 0.30), 'hedge1': ('c1_hedge.png', 'hedge', 0.12),
      'ott1': ('c1_sultanate.png', 'ott', 0.33), 'palace1': ('c1_palace.png', 'palace', 0.34),
      'tomb1': ('c1_tomb.png', 'tomb', 0.15), 'jp1': ('c1_shogunate.png', 'jp', 0.30)}
# Openings the flood fill cannot find (the Shogunate door sits under a dark roof): polygon in
# the gate piece's own px, measured on the sheet.
C1_DOOR = {'jp1': [(124, 222), (238, 262), (238, 418), (124, 372)]}


def c1(man):
    """Concept 1 (2026-11-04: "genau so wie in dem sprite"): thin curtain wall with towers at
    corners and ends and a gatehouse over each gate. Strips come from the sheet's two wall pieces
    (same pipeline as wall2); tower and gatehouse keep the strips' scale, so all stones match.
    Blocks and facades of the base set (top, flat wall, g1/g3) are reused."""
    for name, (sheet, base, crest) in C1.items():
        if not os.path.exists(os.path.join(RAW, sheet)):
            continue
        a = np.array(Image.open(os.path.join(RAW, sheet)).convert('RGBA'))
        alpha = ndimage.binary_opening(~ndimage.binary_dilation(key_magenta(a), iterations=1), iterations=1)
        a[..., 3] = np.where(alpha, 255, 0)
        comps = components(a, alpha, 4)
        # concept_1 has the assembled wall above its row of pieces; the world sheets only the row.
        pieces = sorted(rows_of(comps, 2)[1] if len(comps) > 4 else comps, key=lambda c: c['x'])
        assert len(pieces) == 4, (sheet, len(pieces))
        (sl, ssl), (sr, ssr) = w2_strip(pieces[0]['img'], False, crest), w2_strip(pieces[1]['img'], True, crest)
        ss = (ssl + ssr) / 2
        ht = (sl.shape[0] + sr.shape[0]) / 2
        for key, s in ((f'w2_{name}_l', sl), (f'w2_{name}_r', sr)):
            t = Image.fromarray(s, 'RGBA')
            t.save(os.path.join(HD, key + '.png'))
            t.resize((W2_TEX, round(W2_TEX * ht / (ss * 64))), Image.LANCZOS).save(os.path.join(GAME, 'tex', key + '.png'), optimize=True)
        for part in ('top', 'f', 'g1', 'g3', 'grille'):
            Image.open(os.path.join(GAME, 'tex', f'w2_{base}_{part}.png')).save(os.path.join(GAME, 'tex', f'w2_{name}_{part}.png'), optimize=True)
        man[f'w2_{name}'] = {**man[f'w2_{base}'], 'wall': [round(ht * (1 - crest) / ss, 1), round(ht / ss, 1), W2_FACE + 6]}
        # Tower and gatehouse: padded so the bottom corner of the footprint is the bottom centre.
        for role, c in (('tower', pieces[2]), ('gate', pieces[3])):
            img = c['img']
            op = img[..., 3] > 0
            h = op.shape[0]
            bottom = np.nonzero(op[max(0, h - 6):].any(axis=0))[0]
            cx = (bottom.min() + bottom.max()) / 2
            half = int(np.ceil(max(cx, op.shape[1] - cx)))
            pad = np.zeros((h, 2 * half, 4), np.uint8)
            off = int(round(half - cx))
            pad[:, off:off + op.shape[1]] = img
            if role == 'gate':
                poly = C1_DOOR.get(name)
                pad = c1_open(pad, [(x + off, y) for x, y in poly] if poly else None)
            save_prop(f'blk_{name}_{role}', pad, ss, man)
            # Footprint in tiles: left of the bottom corner runs the front face (along the wall),
            # right of it the side face (the depth). The game centres the footprint on the wall.
            xs = np.nonzero(op.any(0))[0]
            man[f'blk_{name}_{role}']['foot'] = [round((cx - xs.min()) / ss / 32, 3), round((xs.max() + 1 - cx) / ss / 32, 3)]
            if role == 'gate':
                gate_hole(name, pad, ss, man)
        print(name, 'ss', round(ss, 2), 'ht', round(ht / ss, 1))


def c1_open(img, poly=None):
    """Clear the painted grille or door out of the gatehouse opening, so the game can lift its
    own grille. The see-through gaps inside the sprite mark the opening; each row is widened
    over iron and wood up to the stone, then the rows are smoothed."""
    if poly:
        mk = Image.new('L', (img.shape[1], img.shape[0]), 0)
        ImageDraw.Draw(mk).polygon(poly, fill=255)
        out = img.copy()
        out[np.array(mk) > 0, 3] = 0
        return out
    rgb = img[..., :3].astype(int)
    op = img[..., 3] > 0
    H, W = op.shape
    lum = rgb.mean(-1)
    sat = rgb.max(-1) - rgb.min(-1)
    stone = op & (lum > 150)
    span = np.zeros_like(op)
    for y in range(H):
        xs = np.nonzero(op[y])[0]
        if len(xs):
            span[y, xs.min():xs.max() + 1] = True
    gap = ndimage.binary_opening(span & ~op, iterations=1)
    gap[:H // 4] = False
    # Keep the main cluster of gaps (the opening), not specks elsewhere.
    lab, n = ndimage.label(ndimage.binary_dilation(gap, iterations=10))
    big = max(range(1, n + 1), key=lambda i: (gap & (lab == i)).sum())
    gap &= lab == big
    # Flood from the gap over everything that is not light stone; thin outlines are cut by
    # an opening, so the flood stays inside the arch.
    dark = span & ~stone
    dark = ndimage.binary_opening(dark, iterations=5) | gap
    lab2, _ = ndimage.label(dark)
    ids = set(np.unique(lab2[gap]).tolist()) - {0}
    m = np.isin(lab2, list(ids))
    m = ndimage.binary_closing(m, iterations=3) & span
    m = ndimage.binary_dilation(m, iterations=2) & span & ~stone | m
    out = img.copy()
    out[m, 3] = 0
    return out
