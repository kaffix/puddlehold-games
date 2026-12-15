#!/usr/bin/env python3
"""HerpDerp v6: re-renders the figure frames from the painted source sheets instead of the
coarse pixel grid the earlier cutters produced.

    python3 scripts/herpderp-v6.py                 # every family that has source sheets
    python3 scripts/herpderp-v6.py jeanne monk     # some families
    python3 scripts/herpderp-v6.py jeanne --preview p.png --dry
    python3 scripts/herpderp-v6.py --grid art/sheets/v6       # new ChatGPT sheets (v6-plan.json)

The older imports shrank each painted figure to ~40 % on a pixel grid, cut it to 48 colours,
inked the edge and doubled it with nearest neighbour. The frames are kept (size, anchor, pose
order), but their pixels are replaced: every frame is matched against the figures on the
source sheets in art/sheets/roh3 (Siege sheets, magenta key; not in git, ~190 MB: copy them from
feudal-siege/sprites/sheets/herpderp/roh3) and the best match is drawn into
the frame's painted box with a premultiplied Lanczos filter, soft alpha and full colour.
An animation is redrawn only when all its frames match; the rest keeps its old pixels and is
listed in art/sheets/v6-report.json.
The rewritten entries get `soft: true` (scripts/lod.py keeps their full colours at zoom 1) and
are skipped by later runs, which only try the frames still left.
"""
import argparse
import glob
import importlib.util
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HD = os.path.join(ROOT, 'client/assets/herpderp')
SRC = os.path.join(ROOT, 'art/sheets/roh3')

_spec = importlib.util.spec_from_file_location('hero_sheets', os.path.join(ROOT, 'scripts/hero-sheets.py'))
hs = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(hs)

# DOTP family -> name of its source sheets (hd5-<name>*.png, c-<name>.png, <name>.png)
ALIAS = {'palaceGuard': 'or_footman', 'bazaarArcher': 'or_archer', 'camelRam': 'or_siege', 'battleChicken': 'chicken'}
# sheets that mix several families (hit/dead poses, animals)
SHARED = ('hitdead-A', 'hitdead-B', 'tiere', 'eat')
# match quality: share of the painted box both silhouettes cover, and mean colour distance
MIN_IOU = 0.80
MAX_ERR = 45.0
# share of a family's frames that must match before any of them is redrawn
MIN_SHARE = 0.5
THUMB = 24


def sheets_for(fam):
    name = ALIAS.get(fam, fam)
    out = []
    for f in sorted(glob.glob(os.path.join(SRC, '*.png'))):
        stem = os.path.basename(f)[:-4]
        base = stem[4:] if stem.startswith('hd5-') else stem[2:] if stem.startswith('c-') else stem
        if base == name or base.startswith(name + '-') or stem in SHARED:
            out.append(f)
    return out


# the soft renderer is shared with the Sultanate cutter
clean, resample = hs.clean, hs.resample


def candidates(fam):
    cands = []
    for path in sheets_for(fam):
        im = Image.open(path)
        for f in hs.figures(im):
            rgba = clean(f)
            ys, xs = np.nonzero(rgba[..., 3])
            if not len(ys):
                continue
            rgba = rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
            for flip in (False, True):
                c = rgba[:, ::-1] if flip else rgba
                th = resample(c, (THUMB, THUMB), Image.BOX).astype(np.float32)
                cands.append({'rgba': c, 'thumb': th, 'sheet': os.path.basename(path), 'flip': flip,
                              'box': (f['x0'], f['y0'], f['x1'], f['y1']), 'ar': c.shape[1] / c.shape[0]})
    return cands


def art_of(im):
    """The frame's art pixels (the ss 2 files are doubled with nearest neighbour)."""
    a = np.array(im.convert('RGBA'))
    small = a[::2, ::2] if a.shape[0] % 2 == 0 and a.shape[1] % 2 == 0 else np.array(im.convert('RGBA').resize((im.width // 2, im.height // 2), Image.NEAREST))
    return small


def score(art, cand):
    """Colour error and silhouette overlap of a candidate drawn into the frame's art box."""
    h, w = art.shape[:2]
    c = resample(cand['rgba'], (w, h), Image.BOX)
    tm, cm = art[..., 3] > 127, c[..., 3] > 127
    union = (tm | cm).sum()
    iou = (tm & cm).sum() / max(union, 1)
    # colours away from the edge: the old cutter painted the silhouette edge in ink
    both = ndimage.binary_erosion(tm, iterations=1) & ndimage.binary_erosion(cm, iterations=1)
    err = np.abs(art[..., :3].astype(int) - c[..., :3].astype(int))[both].mean() if both.any() else 255
    return float(err), float(iou)


def rebuild(fam, man, dry=False):
    keys = [k for k in man if k.split('_')[0] == fam and '@' not in k and man[k].get('ss', 2) == 2 and not man[k].get('soft')]
    cands = candidates(fam)
    if not cands:
        return None
    thumbs = np.stack([c['thumb'] for c in cands])
    ars = np.array([c['ar'] for c in cands])
    done, kept, used, pixels = {}, [], set(), {}
    for k in keys:
        e = man[k]
        im = Image.open(os.path.join(HD, e.get('file') or k + '.png')).convert('RGBA')
        art = art_of(im)
        ys, xs = np.nonzero(art[..., 3] > 127)
        if not len(ys):
            kept.append((k, 'empty')); continue
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        box = art[y0:y1, x0:x1]
        tt = resample(box, (THUMB, THUMB), Image.BOX).astype(np.float32)
        ar = box.shape[1] / box.shape[0]
        # coarse pass on thumbnails, the closest few get the exact comparison
        ok = np.abs(np.log(ars / ar)) < 0.25
        if not ok.any():
            kept.append((k, 'no shape')); continue
        al = (thumbs[..., 3:] + tt[None, ..., 3:]) / 510
        d = (np.abs(thumbs[..., :3] - tt[None, ..., :3]) * al).mean((1, 2, 3)) + np.abs(thumbs[..., 3] - tt[None, ..., 3]).mean((1, 2)) * 0.5
        d[~ok] = np.inf
        best = None
        for i in np.argsort(d)[:10]:
            if not np.isfinite(d[i]): break
            err, iou = score(box, cands[i])
            s = err + 100 * (1 - iou)
            if best is None or s < best[0]:
                best = (s, err, iou, i)
        if best is None or best[2] < MIN_IOU or best[1] > MAX_ERR:
            kept.append((k, 'err %.1f iou %.2f' % (best[1], best[2]) if best else 'none')); continue
        c = cands[best[3]]
        H2, W2 = (y1 - y0) * 2, (x1 - x0) * 2
        if c['rgba'].shape[0] < H2 * 0.9:
            kept.append((k, 'source smaller than frame')); continue
        out = np.zeros((im.height, im.width, 4), np.uint8)
        out[y0 * 2:y0 * 2 + H2, x0 * 2:x0 * 2 + W2] = resample(c['rgba'], (W2, H2))
        done[k] = {'sheet': c['sheet'], 'box': [int(v) for v in c['box']], 'flip': c['flip'], 'err': round(best[1], 1), 'iou': round(best[2], 3)}
        pixels[k] = out
    # An animation is redrawn whole or not at all, so it never flickers between the two looks;
    # a family whose sheets mostly do not match (other art under the same name) stays as it was.
    missed = {group(k) for k, _ in kept}
    if len(done) < MIN_SHARE * len(keys):
        missed |= {group(k) for k in done}
    for k in [k for k in done if group(k) in missed]:
        kept.append((k, 'animation not complete' if len(done) >= MIN_SHARE * len(keys) else 'family mostly unmatched'))
        del done[k]
    for k in done:
        used.add(done[k]['sheet'])
        if not dry:
            e = man[k]
            Image.fromarray(pixels[k], 'RGBA').save(os.path.join(HD, e.get('file') or k + '.png'), optimize=True)
            e['soft'] = True
    return {'family': fam, 'frames': len(keys), 'replaced': done, 'kept': kept, 'sheets': sorted(used)}


def group(key):
    """Animation of a frame key: jeanne_se_walk3 -> jeanne_se_walk."""
    return key.rstrip('0123456789')


def families(man):
    fams = sorted({k.split('_')[0] for k in man})
    return [f for f in fams if sheets_for(f) and any(not os.path.basename(s)[:-4] in SHARED for s in sheets_for(f))]


def preview(fam, man, path):
    keys = [k for k in man if k.split('_')[0] == fam and '@' not in k][:24]
    ims = [Image.open(os.path.join(HD, man[k].get('file') or k + '.png')).convert('RGBA') for k in keys]
    cw, ch = max(i.width for i in ims) + 6, max(i.height for i in ims) + 6
    P = Image.new('RGBA', (cw * 12, ch * ((len(ims) + 11) // 12)), (70, 96, 64, 255))
    for j, i in enumerate(ims):
        P.alpha_composite(i, ((j % 12) * cw + 3, (j // 12) * ch + ch - 3 - i.height))
    P.save(path)


def rekey_green(im):
    """Effect sheets come on pure green (magenta would eat purple spells): turn the key into
    magenta and pull the green spill out of the anti-aliased rim."""
    a = np.array(im.convert('RGB')).astype(int)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    key = (g > 140) & (g - np.maximum(r, b) > 70)
    near = ndimage.binary_dilation(key, iterations=3) & ~key
    a[..., 1] = np.where(near, np.minimum(g, np.maximum(r, b) + 10), g)
    a[key] = (255, 0, 255)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8), 'RGB')


def place(man, key, fig, dry, flip_check=True):
    """Draws a cut figure into the frame `key`: same canvas, anchor and painted box as the old
    frame; mirrored when that matches the old frame better."""
    e = man[key]
    path = os.path.join(HD, e.get('file') or key + '.png')
    im = Image.open(path).convert('RGBA')
    a = np.array(im)
    ys, xs = np.nonzero(a[..., 3] > 127)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    rgba = clean(fig)
    fy, fx = np.nonzero(rgba[..., 3])
    rgba = rgba[fy.min():fy.max() + 1, fx.min():fx.max() + 1]
    if flip_check:
        old = a[y0:y1, x0:x1]
        def err(c):
            t = resample(c, (x1 - x0, y1 - y0), Image.BOX)
            return np.abs(t[..., 3].astype(int) - old[..., 3].astype(int)).mean()
        if err(rgba[:, ::-1]) < err(rgba):
            rgba = rgba[:, ::-1]
    out = np.zeros_like(a)
    out[y0:y1, x0:x1] = resample(rgba, (x1 - x0, y1 - y0))
    if not dry:
        Image.fromarray(out, 'RGBA').save(path, optimize=True)
        e['soft'] = True


def portrait(man, key, fig, dry):
    """A portrait is its solid square, cropped to its box and scaled to the 128 px tile."""
    e = man[key]
    sq = Image.fromarray(fig['rgb']).convert('RGB').resize((e['w'], e['h']), Image.LANCZOS)
    if not dry:
        sq.convert('RGBA').save(os.path.join(HD, e.get('file') or key + '.png'), optimize=True)
        e['soft'] = True


def blobs(im, min_px=40):
    """All painted pieces of a sheet, small sparkles included (hs.figures drops them)."""
    a, fg = hs.foreground(im)
    lab, n = ndimage.label(ndimage.binary_dilation(fg, iterations=2))
    out = []
    for i, sl in enumerate(ndimage.find_objects(lab)):
        m = (lab[sl] == i + 1) & fg[sl]
        if m.sum() < min_px: continue
        out.append({'y0': sl[0].start, 'y1': sl[0].stop, 'x0': sl[1].start, 'x1': sl[1].stop, 'mask': m, 'rgb': a[sl][..., :3], 'size': int(m.sum())})
    return out


def merge(parts, a):
    y0, y1 = min(p['y0'] for p in parts), max(p['y1'] for p in parts)
    x0, x1 = min(p['x0'] for p in parts), max(p['x1'] for p in parts)
    m = np.zeros((y1 - y0, x1 - x0), bool)
    for p in parts: m[p['y0'] - y0:p['y1'] - y0, p['x0'] - x0:p['x1'] - x0] |= p['mask']
    return {'y0': y0, 'y1': y1, 'x0': x0, 'x1': x1, 'mask': m, 'rgb': a[y0:y1, x0:x1][..., :3], 'size': int(m.sum())}


def regroup(row, k, a):
    """Splits the pieces of one row into k frames at the k-1 widest horizontal gaps, so an
    effect made of loose sparkles stays one frame."""
    row = sorted(row, key=lambda f: f['x0'])
    if len(row) < k: return None
    reach, gaps = row[0]['x1'], []
    for i in range(1, len(row)):
        gaps.append((row[i]['x0'] - reach, i))
        reach = max(reach, row[i]['x1'])
    cuts = sorted(i for _, i in sorted(gaps, reverse=True)[:k - 1])
    out, last = [], 0
    for c in cuts + [len(row)]:
        out.append(merge(row[last:c], a)); last = c
    return out


def grid_import(man, src, plan, dry=False, only=None):
    """New ChatGPT sheets (art/sheets/v6-plan.json): each sheet redraws a reference whose rows
    list known frame keys, so the cut figures are assigned by position, not by matching."""
    done = {}
    for p in plan:
        path = os.path.join(src, p['file'] + '.png')
        if (only and p['file'] not in only) or not os.path.exists(path):
            continue
        im = Image.open(path)
        if p['kind'] in ('fx', 'proj'):
            im = rekey_green(im)
        rows = p['keys']
        loose = p['kind'] in ('fx', 'proj', 'building')
        a = np.array(im.convert('RGBA'))
        lines = hs.rows_of(blobs(im) if loose else hs.figures(im), len(rows))
        pairs, bad = [], False
        for r, keys in zip(lines, rows):
            if loose and len(r) != len(keys):
                r = regroup(r, len(keys), a) or r
            if len(r) != len(keys):
                print('%s: row with %s has %d figures, %d expected' % (p['file'], keys[0], len(r), len(keys))); bad = True; break
            pairs += list(zip(keys, r))
        if bad: continue
        for k, f in pairs:
            if p['kind'] == 'portrait':
                portrait(man, k, f, dry)
            else:
                place(man, k, f, dry, flip_check=p['kind'] in ('unit', 'hero', 'small'))
                # Unnumbered stills (e.g. "x_idle") show the first frame of their animation.
                still = k[:-1]
                if k.endswith('1') and still in man and not man[still].get('soft'):
                    place(man, still, f, dry, flip_check=p['kind'] in ('unit', 'hero', 'small'))
        done[p['file']] = len(pairs)
        print('%-14s %3d frames from %s' % (p['file'], len(pairs), os.path.basename(path)))
    return done


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('families', nargs='*')
    ap.add_argument('--dry', action='store_true', help='match only, write nothing')
    ap.add_argument('--preview')
    ap.add_argument('--report', default=os.path.join(ROOT, 'art/sheets/v6-report.json'))
    ap.add_argument('--grid', metavar='DIR', help='import the ChatGPT sheets of art/sheets/v6-plan.json from DIR')
    o = ap.parse_args()
    man = json.load(open(os.path.join(HD, 'manifest.json')))
    if o.grid:
        plan = json.load(open(os.path.join(ROOT, 'art/sheets/v6-plan.json')))
        grid_import(man, o.grid, plan, o.dry, set(o.families) or None)
        if not o.dry:
            json.dump(man, open(os.path.join(HD, 'manifest.json'), 'w'), indent=1)
        return
    fams = o.families or families(man)
    report = json.load(open(o.report)) if os.path.exists(o.report) else {}
    for fam in fams:
        r = rebuild(fam, man, o.dry)
        if r is None:
            print(fam, ': no source sheets'); continue
        print('%-14s %3d/%3d frames re-rendered, kept: %s' % (fam, len(r['replaced']), r['frames'], ', '.join(k for k, _ in r['kept']) or '-'))
        report[fam] = r
        if o.preview: preview(fam, man, o.preview.replace('.png', '-%s.png' % fam) if len(fams) > 1 else o.preview)
    if not o.dry:
        json.dump(man, open(os.path.join(HD, 'manifest.json'), 'w'), indent=1)
        json.dump(report, open(o.report, 'w'), indent=1, sort_keys=True)


if __name__ == '__main__':
    main()
