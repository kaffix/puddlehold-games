#!/usr/bin/env python3
"""Neutral faction emblems on the building art (revision 11.11.2026, LOR-40).

The painted faction buildings showed a cross (Kingdom), a crescent (Sultanate) and a red sun disc
(Shogunate) on their flags and banners. This swaps each of those marks for the faction's neutral
emblem from pixel-sprites.py: lion, palm and waves. A mark is a patch of the mark colour, shaped
like the old sign, that the banner colour surrounds. It is painted over from the banner around it
(smoothly, so folds and shading carry on) and the emblem figure is set in its place, in the
colour the mark had; whatever stands in front of the banner (a pole, a rope) stays in front.

    python3 scripts/neutral-emblems.py [--preview DIR]

Run it again after sheet-import.py or site-stages.py: their raw sheets still carry the old marks.
Without marks left it changes nothing. Derived states (2x2 pixel grid) are edited on their grid,
palette images keep their palette. Sizes below are in pixels of that grid.
"""
import functools
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as nd

ROOT = os.path.join(os.path.dirname(__file__), '..', 'client', 'assets')
OUT = os.path.join(ROOT, 'factions')
EMBLEMS = os.path.join(ROOT, 'lords')

# mark: colour of the old sign; banner: the cloth around it; fig: colour of the figure in
# emblem_<faction>.png; fill and aspect: share of its box the sign covers, box height / width;
# wave: signs squatter than this sit on waving flags (the Kingdom's crosses fill their flag from
# edge to edge there), all others on hanging banners.
FACTIONS = {
    'kingdom': {'pre': 'kd', 'mark': 'cream', 'banner': 'red', 'fig': 'gold', 'fill': (0.18, 0.55), 'aspect': (1.3, 3.2), 'wave': 2.0},
    'sultanate': {'pre': 'or', 'mark': 'cream', 'banner': 'green', 'fig': 'gold', 'fill': (0.22, 0.6), 'aspect': (1.1, 2.0), 'wave': 0},
    'shogunate': {'pre': 'jp', 'mark': 'red', 'banner': 'white', 'fig': 'red', 'fill': (0.6, 0.92), 'aspect': (1.0, 2.8), 'wave': 0},
}
TYPES = ('barracks', 'farm', 'hall', 'tower', 'workshop')
# Smaller patches are stripes, wall corners or roof edges, never one of the signs (smallest: 8 x 24).
MIN_BOX = 100
# Signs the shape test cannot see: the torn banners of the sultanate barracks ruin carry two thin,
# faded crescents. Boxes as (x0, y0, x1, y1).
EXTRA = {'ruin_sultanate_barracks.png': [(51, 64, 67, 84), (129, 96, 143, 111)]}


def hsv(a):
    rgb = a[..., :3].astype(float) / 255
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = mx - mn
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    h = np.zeros_like(mx)
    on = d > 1e-9
    rm = on & (mx == r)
    gm = on & (mx == g) & ~rm
    bm = on & ~rm & ~gm
    h[rm] = ((g - b)[rm] / d[rm]) % 6
    h[gm] = (b - r)[gm] / d[gm] + 2
    h[bm] = (r - g)[bm] / d[bm] + 4
    return h * 60, np.where(mx > 0, d / np.maximum(mx, 1e-9), 0), mx


COLOURS = {
    'red': lambda h, s, v: ((h < 14) | (h > 346)) & (s > 0.55) & (v > 0.3),
    'cream': lambda h, s, v: (h > 25) & (h < 70) & (s > 0.15) & (v > 0.5),
    'gold': lambda h, s, v: (h > 22) & (h < 60) & (s > 0.35) & (v > 0.35),
    'green': lambda h, s, v: (h > 95) & (h < 175) & (s > 0.35) & (v > 0.2),
    'white': lambda h, s, v: (s < 0.22) & (v > 0.72),
}


# The mark's hue at any brightness: the part of a sign in a fold's shadow.
SHADES = {
    'cream': lambda h, s, v: (h > 25) & (h < 70) & (s > 0.25) & (v > 0.12),
    'red': lambda h, s, v: ((h < 14) | (h > 346)) & (s > 0.5) & (v > 0.12),
}


def classes(a, name):
    h, s, v = hsv(a)
    return COLOURS[name](h, s, v) & (a[..., 3] > 128)


@functools.cache
def figure(fac):
    """The emblem figure of a faction as RGBA, cut to its box (only the figure colour)."""
    a = np.array(Image.open(os.path.join(EMBLEMS, f'emblem_{fac}.png')).convert('RGBA'))
    m = classes(a, FACTIONS[fac]['fig'])
    a[~m] = 0
    ys, xs = np.where(m)
    return a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def overlap(mask, fac):
    """How well a patch and the emblem figure, stretched to the patch's box, cover each other
    (intersection over union)."""
    ys, xs = np.where(mask)
    box = mask[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    fig = Image.fromarray((figure(fac)[..., 3] > 0).astype(np.uint8) * 255)
    fit = np.array(fig.resize((box.shape[1], box.shape[0]), Image.BILINEAR)) >= 128
    both = (box & fit).sum()
    return both / (box.sum() + fit.sum() - both)


def is_emblem(a, sign, fac):
    """Whether a patch already belongs to a new emblem, so a second run leaves it alone: the patch
    itself, or all that hangs together with it off the cloth (a palm's dark fronds), has the
    figure's shape. The old signs match it half at most, a set emblem almost fully."""
    ys, xs = np.where(sign)
    pad = max(ys.max() - ys.min(), xs.max() - xs.min()) // 2 + 5
    y0, x0 = max(0, ys.min() - pad), max(0, xs.min() - pad)
    sub = a[y0:ys.max() + pad + 1, x0:xs.max() + pad + 1]
    other = (sub[..., 3] > 128) & ~classes(sub, FACTIONS[fac]['banner'])
    lab, _ = nd.label(other, structure=np.ones((3, 3)))
    near = sign[y0:y0 + sub.shape[0], x0:x0 + sub.shape[1]] & other
    obj = np.isin(lab, np.unique(lab[near])) & other
    return max(overlap(sign, fac), overlap(obj, fac) if obj.any() else 0) >= 0.65


def grid_of(a):
    h, w = a.shape[:2]
    if h % 2 == 0 and w % 2 == 0 and (np.repeat(np.repeat(a[::2, ::2], 2, 0), 2, 1) == a).all():
        return 2
    return 1


def marks(a, fac):
    """Old signs as (sign, whole, colour): patches of the mark colour inside the banner, shaped
    like it. Pieces of one sign that a pole or a crack cuts apart count as one; whole adds the
    parts that lie in a fold's shadow (darker, same hue)."""
    f = FACTIONS[fac]
    op = a[..., 3] > 128
    m = classes(a, f['mark'])
    bg = classes(a, f['banner'])
    lab, n = nd.label(m, structure=np.ones((3, 3)))
    keep = np.zeros_like(m)
    for i, sl in enumerate(nd.find_objects(lab), 1):
        c = lab[sl] == i
        size = c.sum()
        if size < 12:
            continue
        hh, ww = c.shape
        if not (f['fill'][0] <= size / (hh * ww) <= f['fill'][1] and f['aspect'][0] <= hh / ww <= f['aspect'][1]):
            continue
        y0, x0 = max(0, sl[0].start - 3), max(0, sl[1].start - 3)
        big = np.zeros((hh + 6, ww + 6), bool)
        big[sl[0].start - y0:sl[0].start - y0 + hh, sl[1].start - x0:sl[1].start - x0 + ww] = c
        win = (slice(y0, y0 + big.shape[0]), slice(x0, x0 + big.shape[1]))
        big = big[:op[win].shape[0], :op[win].shape[1]]
        ring = nd.binary_dilation(big, iterations=2) & ~big & op[win]
        if (bg[win] & ring).sum() / max(1, ring.sum()) < 0.3:
            continue
        col = np.median(a[sl][c][:, :3], 0)
        if max(col) < 170:  # dark shading of the banner itself, not a sign
            continue
        keep[sl] |= c
    groups, n = nd.label(nd.binary_dilation(keep, iterations=4))
    shade = SHADES[f['mark']](*hsv(a)) & op
    found = []
    for i in range(1, n + 1):
        sign = keep & (groups == i)
        ys, xs = np.where(sign)
        hh, ww = ys.max() - ys.min() + 1, xs.max() - xs.min() + 1
        if hh * ww < MIN_BOX or is_emblem(a, sign, fac):
            continue
        col = np.median(a[sign][:, :3], 0)
        whole = nd.binary_dilation(sign, np.ones((3, 3)), iterations=max(2, round(hh * 0.35)),
                                   mask=shade | blends(a, sign, bg, col))
        found.append((sign, whole, col))
    return found


def blends(a, sign, cloth, col):
    """Pixels whose colour lies between the sign's and the cloth's next to it: the sign's soft
    edge, which the colour classes miss (a crescent's thin tips)."""
    near = nd.binary_dilation(sign, iterations=6) & cloth & ~sign
    if not near.any():
        return np.zeros_like(sign)
    cc = np.median(a[near][:, :3], 0)
    d = col - cc
    t = a[..., :3].astype(float) - cc
    k = np.clip(t @ d / max(d @ d, 1), 0, 1)
    off = np.linalg.norm(t - k[..., None] * d, axis=-1)
    return (k > 0.1) & (off < 30) & (a[..., 3] > 128)


def extra(a, fac, name):
    m = classes(a, FACTIONS[fac]['mark'])
    found = []
    for x0, y0, x1, y1 in EXTRA.get(name, ()):
        sign = np.zeros_like(m)
        sign[y0:y1, x0:x1] = m[y0:y1, x0:x1]
        if sign.sum() >= 12 and not is_emblem(a, sign, fac):
            found.append((sign, sign, np.median(a[sign][:, :3], 0)))
    return found


def paint_over(a, mask, fac, grow):
    """Paints the sign and its surroundings over from the banner cloth further out (along the folds
    of a hanging banner, smoothly on a waving flag; the cloth stays fixed), so the old sign leaves
    no edge, glow or shade and nothing else bleeds in."""
    f = FACTIONS[fac]
    ys, xs = np.where(mask)
    pad = grow + 6
    y0, y1 = max(0, ys.min() - pad), min(a.shape[0], ys.max() + pad + 1)
    x0, x1 = max(0, xs.min() - pad), min(a.shape[1], xs.max() + pad + 1)
    sub = a[y0:y1, x0:x1].astype(float)
    m = mask[y0:y1, x0:x1]
    op = sub[..., 3] > 128
    cloth = classes(a[y0:y1, x0:x1], f['banner'])
    # What stands in front (a pole, a rope, the banner's own edge) reaches past the sign's
    # surroundings; the sign's own outline and shade do not. Light specks of its glow go with it,
    # dark ones (an arrow in the cloth, soot) stay.
    other = op & ~cloth & ~m
    reach = nd.binary_dilation(m, iterations=grow + 2)
    lab, _ = nd.label(other, structure=np.ones((3, 3)))
    front = np.zeros_like(other)
    for i, sl in enumerate(nd.find_objects(lab), 1):
        part = lab[sl] == i
        if (part & ~reach[sl]).any():
            front[sl] |= part
    glow = other & reach & (sub[..., :3].max(-1) >= 100)
    fill = (nd.binary_dilation(m, iterations=grow) | glow) & op & ~front
    known = cloth & ~fill
    seed = np.median(sub[known][:, :3], 0) if known.any() else np.median(sub[m][:, :3], 0)
    if ys.max() - ys.min() + 1 < f['wave'] * (xs.max() - xs.min() + 1):
        # a waving flag: light and shade follow the wave, a smooth fill suits it
        val = harmonic(sub[..., :3], known, fill, seed)
    else:
        val = bridge(sub[..., :3], known, fill, seed)
    out = a.copy()
    region = out[y0:y1, x0:x1]
    region[fill, :3] = np.clip(np.round(val[fill]), 0, 255).astype(np.uint8)
    region[fill, 3] = 255
    paintable = np.zeros(a.shape[:2], bool)
    paintable[y0:y1, x0:x1] = fill | cloth
    return out, paintable


def bridge(val, known, fill, seed):
    """A hanging banner's folds run downwards: each column is bridged from the cloth above to the
    cloth below, where a smooth fill would smear a dark fold sideways. The rest is filled
    smoothly."""
    val = val.copy()
    done = known.copy()
    for x in range(fill.shape[1]):
        col = np.flatnonzero(fill[:, x])
        for run in np.split(col, np.flatnonzero(np.diff(col) > 1) + 1) if len(col) else ():
            top, bot = run[0] - 1, run[-1] + 1
            if top < 0 or bot >= fill.shape[0] or not (known[top, x] and known[bot, x]):
                continue
            up = val[max(0, top - 1):top + 1, x][known[max(0, top - 1):top + 1, x]].mean(0)
            down = val[bot:bot + 2, x][known[bot:bot + 2, x]].mean(0)
            t = ((run - top) / (bot - top))[:, None]
            val[run, x] = up * (1 - t) + down * t
            done[run, x] = True
    return harmonic(val, done, fill & ~done, seed)


def harmonic(val, fixed, free, seed):
    """Fills the free pixels so that each is the mean of its fixed or free neighbours."""
    val = val.copy()
    val[free] = seed
    w = fixed | free
    for _ in range(400 if free.any() else 0):
        acc = np.zeros_like(val)
        cnt = np.zeros(val.shape[:2])
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            acc += np.roll(val, (dy, dx), (0, 1)) * np.roll(w, (dy, dx), (0, 1))[..., None]
            cnt += np.roll(w, (dy, dx), (0, 1))
        new = acc / np.maximum(cnt, 1)[..., None]
        val[free] = np.where(cnt[free, None] > 0, new[free], val[free])
    return val


def place(a, fig, mask, col, paintable, hard):
    """Sets the emblem figure, tinted to the old sign's colour, centred in the sign's box; only
    on the banner cloth, so a pole in front of it stays in front. hard: whole pixels only (palette
    images, whose few colours turn soft edges into a fringe)."""
    ys, xs = np.where(mask)
    bw, bh = xs.max() - xs.min() + 1, ys.max() - ys.min() + 1
    fh, fw = fig.shape[:2]
    k = min(bw * 1.05 / fw, bh * 0.8 / fh)
    w, h = max(3, round(fw * k)), max(3, round(fh * k))
    pm = fig.astype(float)
    pm[..., :3] *= pm[..., 3:4] / 255
    rgb = np.array(Image.fromarray(np.clip(pm[..., :3], 0, 255).astype(np.uint8)).resize((w, h), Image.LANCZOS)).astype(float)
    al = np.clip(np.array(Image.fromarray(fig[..., 3]).resize((w, h), Image.LANCZOS)).astype(float) / 255, 0, 1)
    lum = rgb.sum(-1) / np.maximum(al * 3, 1e-6)
    # keep the figure's own light and shade around the colour of the old sign
    ref = np.median(fig[fig[..., 3] > 0][:, :3].sum(-1) / 3)
    shade = np.clip(lum / max(ref, 1), 0.6, 1.25)[..., None]
    tint = np.clip(col[None, None, :] * shade, 0, 255)
    cx, cy = (xs.min() + xs.max() + 1) / 2, (ys.min() + ys.max() + 1) / 2
    x0, y0 = int(round(cx - w / 2)), int(round(cy - h / 2))
    if hard:
        al = (al >= 0.4).astype(float)
    out = a.copy()
    for j in range(h):
        for i in range(w):
            y, x = y0 + j, x0 + i
            if not (0 <= y < a.shape[0] and 0 <= x < a.shape[1]) or al[j, i] <= 0.02 or not paintable[y, x]:
                continue
            t = al[j, i]
            out[y, x, :3] = np.round(out[y, x, :3] * (1 - t) + tint[j, i] * t).astype(np.uint8)
    return out


BAYER = (np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) + 0.5) / 16


def dithered(a):
    """Where the art shades with a checker dither (soot and shadow on the damaged states): pixels
    unlike their side neighbours but like their diagonal one."""
    c = a[..., :3].astype(int)

    def diff(dy, dx):
        return np.abs(c - np.roll(c, (dy, dx), (0, 1))).sum(-1)

    return nd.binary_dilation((diff(0, 1) > 60) & (diff(1, 0) > 60) & (diff(1, 1) < 30), iterations=3)


def to_palette(edited, src, g, dither):
    """Back into the palette of the source image: a changed pixel takes the nearest opaque
    colour; inside dithered shading (dither, on the image's pixel grid g) it takes an ordered
    dither of the two colours it lies between, like the shading around it."""
    pal = np.array(src.getpalette()[:768]).reshape(-1, 3).astype(float)
    idx = np.array(src).copy()
    before = np.array(src.convert('RGBA'))
    trans = src.info.get('transparency')
    bad = np.zeros(len(pal), bool)
    if isinstance(trans, bytes):
        bad[[i for i in range(len(trans)) if trans[i] < 255]] = True
    elif isinstance(trans, int):
        bad[trans] = True
    used = np.zeros(len(pal), bool)
    used[np.unique(idx)] = True
    ok = used & ~bad
    ys, xs = np.where((edited != before).any(-1))
    for y, x in zip(ys, xs):
        t = edited[y, x, :3].astype(float)
        d = ((pal - t) ** 2).sum(-1)
        d[~ok] = np.inf
        i = int(d.argmin())
        v = pal - pal[i]
        k = np.clip((v @ (t - pal[i])) / np.maximum((v * v).sum(-1), 1), 0, 1)
        off = ((t - pal[i] - k[:, None] * v) ** 2).sum(-1)
        off[~ok | (k < 0.25) | (k > 0.75)] = np.inf
        j = int(off.argmin())
        if dither[y // g, x // g] and off[j] < d[i] * 0.25 and k[j] > BAYER[(y // g) % 4, (x // g) % 4]:
            i = j
        idx[y, x] = i
    out = Image.fromarray(idx, 'P')
    out.putpalette(src.getpalette())
    if trans is not None:
        out.info['transparency'] = trans
    return out


def files():
    for fac, f in FACTIONS.items():
        for t in TYPES:
            yield fac, f"{f['pre']}_{t}.png"
            yield fac, f'dmg_{fac}_{t}.png'
            yield fac, f'ruin_{fac}_{t}.png'
            for st in range(4):
                yield fac, f'site_{fac}_{t}_{st}.png'


def main():
    preview = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None
    figs = {fac: figure(fac) for fac in FACTIONS}
    total = 0
    for fac, name in files():
        path = os.path.join(OUT, name)
        if not os.path.exists(path):
            continue
        src = Image.open(path)
        full = np.array(src.convert('RGBA'))
        g = grid_of(full)
        a = full[::g, ::g].copy()
        found = marks(a, fac) + extra(a, fac, name)
        if not found:
            continue
        b = a
        for sign, whole, col in found:
            b, paintable = paint_over(b, whole, fac, 3 if g == 1 else 2)
            b = place(b, figs[fac], sign, col, paintable, src.mode == 'P')
        edited = np.repeat(np.repeat(b, g, 0), g, 1) if g > 1 else b
        out = to_palette(edited, src, g, dithered(a)) if src.mode == 'P' else Image.fromarray(edited, 'RGBA')
        if preview:
            os.makedirs(preview, exist_ok=True)
            shown = np.array(out.convert('RGBA'))[::g, ::g]
            for k, (_, whole, _) in enumerate(found):
                ys, xs = np.where(whole)
                pad = 14 // g
                y0, y1 = max(0, ys.min() - pad), min(a.shape[0], ys.max() + pad + 1)
                x0, x1 = max(0, xs.min() - pad), min(a.shape[1], xs.max() + pad + 1)
                pair = np.concatenate([a[y0:y1, x0:x1], np.zeros((y1 - y0, 4, 4), np.uint8), shown[y0:y1, x0:x1]], 1)
                z = 6 if g > 1 else 3
                Image.fromarray(pair, 'RGBA').resize((pair.shape[1] * z, pair.shape[0] * z), Image.NEAREST).save(
                    os.path.join(preview, f'{name[:-4]}_{k}.png'))
        else:
            out.save(path, optimize=True)
        total += len(found)
        print(f'{name}: {len(found)} sign(s)')
    print('done,', total, 'signs')


if __name__ == '__main__':
    main()
