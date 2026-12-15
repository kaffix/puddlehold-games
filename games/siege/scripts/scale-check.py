#!/usr/bin/env python3
"""Measures and equalises the drawn scale of every HerpDerp figure across views and poses.

    python3 scripts/scale-check.py measure [--out scale.json] [--only jeanne,karl]
    python3 scripts/scale-check.py apply scale.json [--min 0.03] [--dry]

Each view/pose row (`F_idle1..`, `F_walk1..`, `F_n_walk1..`, ...) was cut from its own
generated sheet and scaled with one factor per sheet (scripts/recut.py), so rows differ in
figure size and a figure grows or shrinks when it starts walking or turns. The reference is
the side idle row (`F_idle1..4`); every other row gets one factor relative to it:

- view idle rows (`F_s_idle`, `F_se_idle`, `F_n_idle`, `F_ne_idle`): figure height from the
  lowest opaque pixel to the head top (median over the row). Thin props are removed by an
  opening and the top is read in a narrow column band over the anchor, so flags and spears
  beside the head do not count. Only figures in CROSS_VIEW get this correction: plumes,
  pointed hats, tilted crowns or a hunched side pose change the height between views
  without a change in scale (checked by eye on contact sheets).
- every other row: multi-scale template match (normalised cross-correlation) of the head
  of the same view's idle1 frame, median over frames that match well (NCC >= 0.75). It
  ignores the walk bob and works for action poses as long as the head is visible. Rows
  without enough good matches stay unmeasured and unchanged.

Animals and vehicles (EXCLUDED) are left alone: their silhouette height depends on the view
and their heads match too weakly.

`apply` rescales rows off by more than --min with recut.py's resampling (premultiplied
Lanczos, hard alpha, 256-colour quantise), so the row returns to the reference scale, and
scales w/h/ax/ay in manifest.json (ss stays). Zoom variants (`@1`) are rebuilt by lod.py.
"""
import argparse
import collections
import json
import os
import re
import sys

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.signal import fftconvolve

D = 'client/assets/herpderp'
ANIMALS = {'chicken', 'goose', 'hen', 'pig', 'rat', 'sheep', 'wolf'}
EXCLUDED = ANIMALS | {'catapult', 'oxram'}
CROSS_VIEW = {'ablass', 'barde', 'hildegard', 'jeanne', 'karl', 'kuschelbaer', 'monk', 'peasant',
              'poacher', 'robin', 'vill1', 'vill2', 'vill3', 'vill4', 'vill5', 'vill6'}
SKIP_POSES = {'dust', 'cloud'}
NCC_MIN = 0.75


def load_manifest():
    return json.load(open(f'{D}/manifest.json'))


def figures(man):
    return sorted({k.split('_')[0] for k in man if re.match(r'^[a-z0-9]+_(idle|idle1|s_idle1)$', k)})


def rows(man):
    figs = set(figures(man))
    r = collections.defaultdict(list)
    for k in man:
        m = re.match(r'^([a-z0-9]+)_(?:(s|se|n|ne)_)?([a-z]+?)(\d*)$', k)
        if not m or m.group(1) not in figs or m.group(3) in SKIP_POSES:
            continue
        # the undigited `F_idle` comes from an older sheet than `F_idle1..`: its own row
        pose = m.group(3) + ('' if m.group(4) else '0')
        r[(m.group(1), m.group(2) or 'side', pose)].append(k)
    for v in r.values():
        v.sort(key=lambda k: int(re.search(r'(\d*)$', k).group(1) or 0))
    return r


def load(k):
    return np.asarray(Image.open(f'{D}/{k}.png').convert('RGBA'))


def disk(r):
    y, x = np.ogrid[-r:r + 1, -r:r + 1]
    return x * x + y * y <= r * r


def clean(m):
    # drop specks and stray line fragments the sheet cut left above some heads
    lab, n = ndimage.label(m)
    if n < 2:
        return m
    sz = ndimage.sum(m, lab, range(1, n + 1))
    keep = np.zeros(n + 1, bool)
    keep[1:] = sz >= 0.01 * sz.sum()
    return keep[lab]


def head_top(k, man, a=None, hw=8):
    """Height of the head top above the anchor, in image px."""
    if a is None:
        a = load(k)
    mt = man[k]
    m = clean(ndimage.binary_opening(a[..., 3] > 127, structure=disk(2)))
    if k.split('_')[0] in ANIMALS:
        return mt['ay'] - float(np.nonzero(m)[0].min())
    m = ndimage.binary_opening(m, structure=np.ones((1, 9)))
    tops = [np.nonzero(m[:, x])[0].min() for x in range(max(0, mt['ax'] - hw), min(m.shape[1], mt['ax'] + hw + 1)) if m[:, x].any()]
    return mt['ay'] - float(np.median(tops))


def feet(k):
    m = clean(ndimage.binary_opening(load(k)[..., 3] > 127, structure=disk(2)))
    return float(np.nonzero(m)[0].max() + 1)


def resample(a, s):
    """recut.render without the crop: premultiplied Lanczos, hard alpha."""
    al = a[..., 3:4] / 255.0
    pm = np.dstack([a[..., :3] * al, a[..., 3]])
    h, w = a.shape[:2]
    W, H = max(1, round(w * s)), max(1, round(h * s))
    ch = [np.asarray(Image.fromarray(pm[..., i].astype(np.float32), 'F').resize((W, H), Image.LANCZOS)) for i in range(4)]
    A = np.clip(ch[3], 0, 255) / 255.0
    rgb = np.stack(ch[:3], -1) / np.maximum(A, 1e-3)[..., None]
    hard = A > 0.5
    out = np.zeros((H, W, 4), np.uint8)
    out[..., :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    out[..., 3] = hard * 255
    out[~hard] = 0
    return out


BG = np.array([128, 128, 128.0])


def flat(a):
    return np.where(a[..., 3:4] > 127, a[..., :3].astype(float), BG)


def ncc_max(I, T):
    th, tw = T.shape[:2]
    ones = np.ones((th, tw))
    n = th * tw
    tot = 0
    for c in range(3):
        t = T[..., c] - T[..., c].mean()
        i = I[..., c]
        num = fftconvolve(i, t[::-1, ::-1], 'valid')
        s1 = fftconvolve(i, ones, 'valid')
        s2 = fftconvolve(i * i, ones, 'valid')
        tot = tot + num / np.sqrt(np.maximum(s2 - s1 * s1 / n, 1e-6) * (t * t).sum() + 1e-6)
    return float(tot.max() / 3)


def head_crop(k, man):
    a, mt = load(k), man[k]
    H = head_top(k, man, a)
    y0, y1 = int(round(mt['ay'] - H)) - 3, int(round(mt['ay'] - H + 0.36 * H))
    x0, x1 = int(mt['ax'] - 0.26 * H), int(mt['ax'] + 0.26 * H)
    a = np.pad(a, ((40, 40), (40, 40), (0, 0)))
    return a[y0 + 40:y1 + 40, x0 + 40:x1 + 40]


def head_scale(ref, k, man, lo=0.82, hi=1.22, step=0.01):
    """Scale of frame k relative to frame ref (>1: k is drawn bigger), and the match quality."""
    T = flat(head_crop(ref, man))
    B = np.pad(load(k), ((60, 60), (60, 60), (0, 0)))
    best = max((ncc_max(flat(resample(B, 1 / s)), T), s) for s in np.arange(lo, hi + 1e-9, step))
    return float(best[1]), best[0]


def pick(v, n=4):
    if len(v) <= n:
        return v
    return [v[i] for i in np.linspace(0, len(v) - 1, n).round().astype(int)]


def measure(man, only=None):
    R = rows(man)
    raw = {}
    for f in figures(man):
        if f in EXCLUDED or (only and f not in only):
            continue
        for (ff, vw, p), v in R.items():
            if ff != f or (f, vw, 'idle') not in R:
                continue
            ref = R[(f, vw, 'idle')][0]
            hs = [head_top(k, man) + feet(k) - man[k]['ay'] for k in v]
            ms = [head_scale(ref, k, man) for k in (v[1:] if p == 'idle' else pick(v))]
            raw[(f, vw, p)] = (float(np.median(hs)), ms)
        print(f, file=sys.stderr, flush=True)
    out = {}
    for (f, vw, p), (h, ms) in raw.items():
        if (f, 'side', 'idle') not in raw:
            continue
        href = raw[(f, 'side', 'idle')][0]
        good = [s for s, c in ms if c >= NCC_MIN]
        n = float(np.median(good)) if good else None
        hr = h / href
        xv = raw[(f, vw, 'idle')][0] / href
        base = xv if vw != 'side' and f in CROSS_VIEW else 1.0
        if p == 'idle':
            est, how = base, ('ref' if vw == 'side' else 'height' if f in CROSS_VIEW else 'view-ref')
        elif n is not None and len(good) >= min(2, len(ms)):
            est, how = base * n, 'head'
        else:
            est, how = None, 'unmeasured'
        out[f'{f}|{vw}|{p}'] = {'scale': est and round(est, 4), 'how': how, 'height': round(hr, 4), 'view': round(xv, 4),
                                'head': n and round(n, 4), 'matched': f'{len(good)}/{len(ms)}', 'keys': R[(f, vw, p)]}
    return out


def rescale_frame(k, s, man):
    a, mt = load(k), man[k]
    pad = 4
    a = np.pad(a, ((pad, pad), (pad, pad), (0, 0)))
    out = resample(a, s)
    sx, sy = out.shape[1] / a.shape[1], out.shape[0] / a.shape[0]
    ys, xs = np.nonzero(out[..., 3] > 127)
    x0, y0, x1, y1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    p = 2
    crop = out[y0:y1, x0:x1]
    canvas = np.zeros((crop.shape[0] + 2 * p, crop.shape[1] + 2 * p, 4), np.uint8)
    canvas[p:p + crop.shape[0], p:p + crop.shape[1]] = crop
    ax = (mt['ax'] + pad) * sx - x0 + p
    ay = (mt['ay'] + pad) * sy - y0 + p
    Image.fromarray(canvas, 'RGBA').quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(f'{D}/{k}.png', optimize=True)
    man[k] = {**mt, 'w': canvas.shape[1], 'h': canvas.shape[0], 'ax': int(round(ax)), 'ay': int(round(ay))}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['measure', 'apply'])
    ap.add_argument('table', nargs='?')
    ap.add_argument('--out', default='scale.json')
    ap.add_argument('--only', default='')
    ap.add_argument('--min', type=float, default=0.03)
    ap.add_argument('--dry', action='store_true')
    o = ap.parse_args()
    man = load_manifest()
    if o.cmd == 'measure':
        t = measure(man, set(o.only.split(',')) if o.only else None)
        json.dump(t, open(o.out, 'w'), indent=1)
        for k, e in sorted(t.items()):
            print(k, e['scale'], e['how'], 'height', e['height'], 'head', e['head'], e['matched'])
        return 0
    t = json.load(open(o.table))
    done = 0
    for k, e in sorted(t.items()):
        s = e['scale']
        if s is None or abs(s - 1) <= o.min:
            continue
        print(k, 'x%.4f' % (1 / s), len(e['keys']), 'frames')
        if not o.dry:
            for key in e['keys']:
                rescale_frame(key, 1 / s, man)
        done += 1
    if not o.dry:
        with open(f'{D}/manifest.json', 'w') as fh:
            json.dump(man, fh, indent=1)
            fh.write('\n')
    print('rows rescaled', done)
    return 0


if __name__ == '__main__':
    sys.exit(main())
