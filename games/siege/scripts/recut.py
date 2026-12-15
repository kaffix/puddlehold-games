#!/usr/bin/env python3
"""Re-cuts HerpDerp figure frames from the raw ChatGPT sheet in raw quality.

    python3 scripts/recut.py <raw.png> <sauber5.json> <asset-dir> [--dry] [--report r.json]

Frames are found in reading order (row bands, then column gaps), matched to the frame names of
the sauber5 cut, scaled with one factor per sheet so the figure keeps its on-screen height, and
written as true 2x art (premultiplied Lanczos, hard alpha) with the old anchor relation.
"""
import sys, json, os, argparse
import numpy as np
from PIL import Image
from scipy import ndimage

def unmix(im):
    a = np.asarray(im.convert('RGB')).astype(np.float64)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    t = np.clip((np.minimum(r, b) - g - 20) / 235.0, 0, 1)
    t[t > 0.92] = 1
    al = 1 - t
    C = (a - t[..., None] * np.array([255, 0, 255.0])) / np.maximum(al, 1e-3)[..., None]
    return np.dstack([np.clip(C, 0, 255), al * 255])

def bands(mask1d, mingap):
    idx = np.nonzero(mask1d)[0]
    if not len(idx): return []
    out = []; s = idx[0]; p = idx[0]
    for i in idx[1:]:
        if i - p > mingap: out.append((s, p + 1)); s = i
        p = i
    out.append((s, p + 1)); return out

def frames_gap(rgba, n_expected, mingap=6):
    return [b for r in frames_gap_rows(rgba, mingap) for b in r]

def frames_gap_rows(rgba, mingap=6):
    m = rgba[..., 3] > 128
    m = ndimage.binary_opening(m, iterations=1)
    lab, n = ndimage.label(m)
    sizes = ndimage.sum(m, lab, range(1, n + 1))
    keep = np.isin(lab, 1 + np.nonzero(sizes >= 12)[0])
    rows = [b for b in bands(keep.any(1), 10) if b[1] - b[0] > 30]
    out = []
    for y0, y1 in rows:
        out.append([])
        sub = keep[y0:y1]
        cols = [c for c in bands(sub.any(0), mingap) if c[1] - c[0] > 6]
        # merge tiny column bands (sparkles) into the nearest big one
        big = [c for c in cols if c[1] - c[0] > 30]
        for c in cols:
            if c in big: continue
            j = min(range(len(big)), key=lambda k: min(abs(c[0] - big[k][1]), abs(big[k][0] - c[1])))
            big[j] = (min(big[j][0], c[0]), max(big[j][1], c[1]))
        for x0, x1 in sorted(big):
            fm = keep[y0:y1, x0:x1]
            ys, xs = np.nonzero(fm)
            out[-1].append((x0 + xs.min(), y0 + ys.min(), x0 + xs.max() + 1, y0 + ys.max() + 1))
    return out

def frames_cc(rgba, n_expected):
    m = rgba[..., 3] > 128
    m = ndimage.binary_opening(m, iterations=1)
    lab, n = ndimage.label(m, structure=np.ones((3, 3)))
    objs = ndimage.find_objects(lab)
    sizes = ndimage.sum(m, lab, range(1, n + 1))
    big = [i for i in range(n) if sizes[i] > 400]
    boxes = [[objs[i][1].start, objs[i][0].start, objs[i][1].stop, objs[i][0].stop] for i in big]
    for i in range(n):
        if i in big or sizes[i] < 12: continue
        o = objs[i]; cx, cy = (o[1].start + o[1].stop) / 2, (o[0].start + o[0].stop) / 2
        def dist(b): return max(b[0] - cx, 0, cx - b[2]) + max(b[1] - cy, 0, cy - b[3])
        j = min(range(len(boxes)), key=lambda k: dist(boxes[k]))
        if dist(boxes[j]) < 40:
            b = boxes[j]; boxes[j] = [min(b[0], o[1].start), min(b[1], o[0].start), max(b[2], o[1].stop), max(b[3], o[0].stop)]
    # reading order: rows by vertical overlap
    boxes.sort(key=lambda b: b[3])
    rows = []
    for b in sorted(boxes, key=lambda b: (b[1] + b[3]) / 2):
        cy = (b[1] + b[3]) / 2
        for r in rows:
            if abs(r[0] - cy) < 50: r[1].append(b); break
        else: rows.append([cy, [b]])
    return [[tuple(b) for b in sorted(bs, key=lambda b: b[0])] for cy, bs in sorted(rows, key=lambda r: r[0])]

def frames_anchor(rgba, n, y0, y1):
    # the n largest blobs of one row band are the figures; effects join the nearest one
    m = ndimage.binary_opening(rgba[y0:y1, :, 3] > 128, iterations=1)
    lab, k = ndimage.label(m, structure=np.ones((3, 3)))
    if k < n: return []
    objs = ndimage.find_objects(lab)
    sizes = ndimage.sum(m, lab, range(1, k + 1))
    order = list(np.argsort(-sizes))
    anchors = sorted(order[:n], key=lambda i: objs[i][1].start)
    boxes = [[objs[i][1].start, objs[i][0].start, objs[i][1].stop, objs[i][0].stop] for i in anchors]
    for i in order[n:]:
        if sizes[i] < 12: continue
        o = objs[i]; cx, cy = (o[1].start + o[1].stop) / 2, (o[0].start + o[0].stop) / 2
        def dist(b): return max(b[0] - cx, 0, cx - b[2]) + max(b[1] - cy, 0, cy - b[3])
        j = min(range(n), key=lambda q: dist(boxes[q]))
        if dist(boxes[j]) < 40:
            b = boxes[j]; boxes[j] = [min(b[0], o[1].start), min(b[1], o[0].start), max(b[2], o[1].stop), max(b[3], o[0].stop)]
    return [(b[0], b[1] + y0, b[2], b[3] + y0) for b in boxes]

def rowwise(rgba, groups, bandgap):
    # per row band: whole animations in sheet order, each band cut by whichever method finds them
    m = ndimage.binary_opening(rgba[..., 3] > 128, iterations=1)
    lab, n = ndimage.label(m); sizes = ndimage.sum(m, lab, range(1, n + 1))
    keep = np.isin(lab, 1 + np.nonzero(sizes >= 12)[0])
    bl = [b for b in bands(keep.any(1), bandgap) if b[1] - b[0] > 30]
    # two rows touching (a raised club): split a tall band at its thinnest line
    h0 = min(b[1] - b[0] for b in bl); sp = []
    for y0, y1 in bl:
        if y1 - y0 > 1.6 * h0:
            cnt = keep[y0:y1].sum(1); q = (y1 - y0) // 4
            c = y0 + q + int(np.argmin(cnt[q:-q])); sp += [(y0, c), (c, y1)]
        else: sp.append((y0, y1))
    bl = sp
    out, gi = [], 0
    for y0, y1 in bl:
        if gi >= len(groups): break
        sub = np.zeros_like(rgba); sub[y0:y1] = rgba[y0:y1]
        cands = [frames_gap(sub, 0), frames_gap(sub, 0, 1)]
        cap = max(len(c) for c in cands)
        take = 0
        while gi < len(groups) and take + len(groups[gi][1]) <= cap:
            take += len(groups[gi][1]); gi += 1
        if take == 0:
            take = len(groups[gi][1]); gi += 1
            row = frames_anchor(rgba, take, y0, y1)
        else:
            row = next(c for c in cands if len(c) >= take)
        if len(row) < take: return None
        out += sorted(row, key=lambda b: b[0])[:take]
    return out if gi == len(groups) else None

def frames(rgba, n_expected):
    tries = [frames_gap(rgba, n_expected), frames_gap(rgba, n_expected, 1), [b for r in frames_cc(rgba, n_expected) for b in r]]
    for t in tries:
        if len(t) == n_expected: return t
    return min(tries, key=lambda t: abs(len(t) - n_expected))

def opaque_box(a):
    ys, xs = np.nonzero(a[..., 3] > 127)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1

def lower_cx(a):
    A = a[..., 3] > 127; ys, xs = np.nonzero(A)
    y0, y1 = ys.min(), ys.max() + 1
    cut = y0 + int((y1 - y0) * 0.55)
    return np.nonzero(A[cut:])[1].mean()

def render(rgba, box, s):
    x0, y0, x1, y1 = box
    pad = 4
    crop = rgba[max(0, y0 - pad):y1 + pad, max(0, x0 - pad):x1 + pad].copy()
    al = crop[..., 3:4] / 255.0
    pm = np.dstack([crop[..., :3] * al, crop[..., 3]])
    h, w = crop.shape[:2]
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

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('raw'); ap.add_argument('spec'); ap.add_argument('dst')
    ap.add_argument('--dry', action='store_true'); ap.add_argument('--report')
    ap.add_argument('--only', default='')
    ap.add_argument('--orig', help='untouched asset dir to measure the old frames in')
    o = ap.parse_args()
    names = [f['name'] for f in json.load(open(o.spec, encoding='utf-8-sig'))['frames']]
    rgba = unmix(Image.open(o.raw))
    rep = {'sheet': os.path.basename(o.raw), 'names': len(names), 'frames': {}}
    boxes = frames(rgba, len(names))
    if len(boxes) != len(names):
        # a row with extra drawings (the old cut kept the first ones): match row by row
        import re
        groups = []
        for n in names:
            g = re.sub(r'\d+$', '', n)
            if groups and groups[-1][0] == g: groups[-1][1].append(n)
            else: groups.append([g, [n]])
        for rows in (frames_gap_rows(rgba), frames_gap_rows(rgba, 1)) + ((frames_cc(rgba, len(names)),) if len(groups) > 1 else ()):
            # each row holds one or more whole animations in sheet order; extra drawings at a row end are dropped
            got, gi, ok = [], 0, True
            for r in rows:
                if gi >= len(groups): break
                take = 0
                while gi < len(groups) and take + len(groups[gi][1]) <= len(r):
                    take += len(groups[gi][1]); gi += 1
                if take == 0: ok = False; break
                got += r[:take]
            if ok and gi == len(groups):
                boxes = got
                rep['rowtrim'] = True
                break
        else:
          for bandgap in (10, 3):
            got = rowwise(rgba, groups, bandgap)
            if got: boxes = got; rep['rowwise'] = bandgap; break
          else:
            if len(groups) == 1:
                m = ndimage.binary_opening(rgba[..., 3] > 128, iterations=1)
                band = [b for b in bands(m.any(1), 10) if b[1] - b[0] > 30][0]
                boxes = frames_anchor(rgba, len(names), *band)
                rep['anchor'] = True
    rep['found'] = len(boxes)
    if len(boxes) != len(names):
        rep['error'] = 'count mismatch'
        print(json.dumps(rep)); return 2
    man_p = os.path.join(o.dst, 'manifest.json'); man = json.load(open(man_p))
    oman = json.load(open(os.path.join(o.orig, 'manifest.json'))) if o.orig else man
    pairs = []
    for n, b in zip(names, boxes):
        p = os.path.join(o.orig or o.dst, f'{n}.png')
        if n not in man or not os.path.exists(p): rep['frames'][n] = 'missing in game'; continue
        old = np.asarray(Image.open(p).convert('RGBA'))
        ob = opaque_box(old)
        pairs.append((n, b, old, ob))
    ratios = [(ob[3] - ob[1]) / (b[3] - b[1]) for n, b, old, ob in pairs]
    s = float(np.median(ratios))
    rep['scale'] = round(s, 4)
    only = set(o.only.split(',')) if o.only else None
    for (n, b, old, ob), r in zip(pairs, ratios):
        if only and n not in only: continue
        new = render(rgba, b, s)
        nb = opaque_box(new)
        m = oman[n]
        # keep the anchor where it sat relative to the feet and the lower body
        dy = m['ay'] - ob[3]
        dx = m['ax'] - lower_cx(old)
        pad = 2
        crop = new[nb[1]:nb[3], nb[0]:nb[2]]
        H, W = crop.shape[0] + 2 * pad, crop.shape[1] + 2 * pad
        canvas = np.zeros((H, W, 4), np.uint8); canvas[pad:pad + crop.shape[0], pad:pad + crop.shape[1]] = crop
        ay = (pad + crop.shape[0]) + dy
        ax = lower_cx(canvas) + dx
        hdiff = (crop.shape[0] - (ob[3] - ob[1]))
        # silhouette overlap with the old frame, both placed on their anchors
        S = 1600; A1 = np.zeros((S, S), bool); A2 = np.zeros((S, S), bool)
        oa = old[..., 3] > 127; na = canvas[..., 3] > 127
        ox, oy = 800 - m['ax'], 1200 - m['ay']; nx, ny = 800 - int(round(ax)), 1200 - int(round(ay))
        A1[oy:oy + oa.shape[0], ox:ox + oa.shape[1]] = oa; A2[ny:ny + na.shape[0], nx:nx + na.shape[1]] = na
        iou = (A1 & A2).sum() / max(1, (A1 | A2).sum())
        rep['frames'][n] = {'ratio': round(r / s, 3), 'dh': int(hdiff), 'w': W, 'h': H, 'iou': round(float(iou), 3)}
        if not o.dry:
            Image.fromarray(canvas, 'RGBA').quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(os.path.join(o.dst, f'{n}.png'), optimize=True)
            man[n] = {**m, 'w': W, 'h': H, 'ax': int(round(ax)), 'ay': int(round(ay)), 'hq': True}
    if not o.dry:
        json.dump(man, open(man_p, 'w'), indent=1); open(man_p, 'a').write('\n')
    if o.report: json.dump(rep, open(o.report, 'w'), indent=1)
    bad = {k: v for k, v in rep['frames'].items() if isinstance(v, str) or abs(v['ratio'] - 1) > 0.1 or v['iou'] < 0.7}
    print(rep['sheet'], 'frames', len(names), 'scale', rep['scale'], 'flagged', bad)
    return 0

if __name__ == '__main__':
    sys.exit(main())
