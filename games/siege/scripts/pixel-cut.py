# Cuts pixel-art sprites out of a generated sheet on a white background and packs them into an
# asset folder with a merged manifest.json.
#
#   python3 scripts/pixel-cut.py <sheet.png> <spec.json> <dst-dir>
#
# Spec keys: boxes {name: [x0,y0,x1,y1]} (sheet pixels), scale {name: int} nearest upscale,
# ss {name: n} asset px per screen px, default_ss, anchor {name: [fx,fy]}, left [names],
# min_component {name: fraction of the largest blob kept, default 0.25}, tex {name: box}
# (ground tiles: the box is shrunk to the tile, its outline trimmed and, with tex_seamless, cross-
# faded with itself so it repeats without seams; tex_mirror mirrors it 2x2 instead),
# rects {name: box} (kept rectangular, e.g. portraits), reuse {name: {of, ...}}.
# Needs numpy, Pillow and scipy; not part of the game's runtime.
import sys, json, os
import numpy as np
from PIL import Image
from scipy import ndimage

src, spec_path, dst = sys.argv[1], sys.argv[2], sys.argv[3]
spec = json.load(open(spec_path))
im = Image.open(src).convert('RGB')
a = np.asarray(im).astype(np.int16)
mx, mn = a.max(2), a.min(2)
# White paper: bright and colourless. Everything else is sprite (outlines are dark anyway).
fg_all = ~((mn > 212) & (mx - mn < 26))

os.makedirs(dst, exist_ok=True)
man_path = os.path.join(dst, 'manifest.json')
manifest = json.load(open(man_path)) if os.path.exists(man_path) else {}
scales = spec.get('scale', {})
sss = spec.get('ss', {})
default_ss = spec.get('default_ss', 1.5)
anchors = spec.get('anchor', {})
lefts = set(spec.get('left', []))
minc = spec.get('min_component', {})
cuts = {}


def upscale(img, k):
    return img if k == 1 else img.resize((img.width * k, img.height * k), Image.NEAREST)


for name, (x0, y0, x1, y1) in spec.get('boxes', {}).items():
    m = fg_all[y0:y1, x0:x1].copy()
    # Close one-pixel gaps so a figure and its outline form one blob, then fill enclosed holes
    # (white highlights, the paper showing through a goose's wing) so they stay opaque.
    m = ndimage.binary_closing(m, iterations=2, border_value=0)
    m = ndimage.binary_fill_holes(m)
    lab, n = ndimage.label(m)
    if n == 0:
        print('empty', name); continue
    sizes = ndimage.sum(m, lab, range(1, n + 1))
    keep = [i + 1 for i, s in enumerate(sizes) if s >= sizes.max() * minc.get(name, 0.25)]
    m = np.isin(lab, keep)
    # Light grey anti-aliasing around the outline is paper, not sprite.
    m &= fg_all[y0:y1, x0:x1]
    m = ndimage.binary_fill_holes(m)
    ys, xs = np.where(m)
    cy0, cy1, cx0, cx1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    crop = a[y0 + cy0:y0 + cy1, x0 + cx0:x0 + cx1].astype(np.uint8)
    alpha = (m[cy0:cy1, cx0:cx1] * 255).astype(np.uint8)
    out = Image.fromarray(np.dstack([crop, alpha]), 'RGBA')
    out = upscale(out, scales.get(name, 1))
    cuts[name] = out

# `fit` {name: screen px}, `fit_w` {name: screen px wide} and `fit_type` {type: screen px of <type>_idle, same factor for its
# other poses} shrink oversized generated art to `fit_ss` (default 2) asset px per screen px
# with a proper filter, so the browser only halves it and the result stays crisp.
fit_ss = spec.get('fit_ss', 2)
factors = {name: px * fit_ss / cuts[name].height for name, px in spec.get('fit', {}).items() if name in cuts}
factors.update({name: px * fit_ss / cuts[name].width for name, px in spec.get('fit_w', {}).items() if name in cuts})
for t, px in spec.get('fit_type', {}).items():
    base = px * fit_ss / cuts[f'{t}_idle'].height
    for name in cuts:
        if name.startswith(t + '_'): factors[name] = base
for name, out in cuts.items():
    if name in factors:
        f = factors[name]
        out = out.resize((max(1, round(out.width * f)), max(1, round(out.height * f))), Image.LANCZOS)
        sss.setdefault(name, fit_ss)
    out.save(os.path.join(dst, f'{name}.png'), optimize=True)
    fx, fy = anchors.get(name, [0.5, 0.96])
    manifest[name] = {'w': out.width, 'h': out.height, 'ax': round(out.width * fx), 'ay': round(out.height * fy),
                      'left': name in lefts, 'ss': sss.get(name, default_ss)}
    print(name, out.size)

for name, (x0, y0, x1, y1) in spec.get('tex', {}).items():
    ys, xs = np.where(fg_all[y0:y1, x0:x1])
    t = spec.get('tex_trim', 3)
    X0, X1, Y0, Y1 = x0 + xs.min() + t, x0 + xs.max() + 1 - t, y0 + ys.min() + t, y0 + ys.max() + 1 - t
    tile = a[Y0:Y1, X0:X1]
    # Paper left along an edge (the tiles are not drawn exactly square) would repeat as a line.
    while tile.shape[1] > 8 and tile[:, 0].min(1).mean() > 190: tile = tile[:, 1:]
    while tile.shape[1] > 8 and tile[:, -1].min(1).mean() > 190: tile = tile[:, :-1]
    while tile.shape[0] > 8 and tile[0].min(1).mean() > 190: tile = tile[1:]
    while tile.shape[0] > 8 and tile[-1].min(1).mean() > 190: tile = tile[:-1]
    out = Image.fromarray(tile.astype(np.uint8))
    if spec.get('tex_seamless'):
        # The generated tiles are not seamless. Cross-fade the tile with itself rolled by half
        # its size: the borders then come from the rolled copy, which is continuous across them,
        # and the centre from the original, so the tile repeats without seams or mirror symmetry.
        base = np.asarray(out).astype(np.float32)
        th, tw = base.shape[:2]
        rolled = np.roll(np.roll(base, th // 2, 0), tw // 2, 1)
        yy, xx = np.mgrid[0:th, 0:tw]
        d = np.maximum(np.abs(xx - tw / 2) / (tw / 2), np.abs(yy - th / 2) / (th / 2))
        wt = np.clip((1 - d) / 0.35, 0, 1)[..., None]
        out = Image.fromarray((base * wt + rolled * (1 - wt)).round().astype(np.uint8))
    if spec.get('tex_mirror'):
        # The generated tiles are not seamless: a 2x2 mirrored block repeats without seams.
        w, h = out.size
        big = Image.new('RGB', (w * 2, h * 2))
        for i in range(2):
            for j in range(2):
                t = out
                if i: t = t.transpose(Image.FLIP_LEFT_RIGHT)
                if j: t = t.transpose(Image.FLIP_TOP_BOTTOM)
                big.paste(t, (i * w, j * h))
        out = big
    out = upscale(out, scales.get(name, 1))
    out.save(os.path.join(dst, f'{name}.png'), optimize=True)
    manifest[name] = {'w': out.width, 'h': out.height, 'ss': sss.get(name, 1)}
    print(name, out.size)

for name, (x0, y0, x1, y1) in spec.get('rects', {}).items():
    out = upscale(Image.fromarray(a[y0:y1, x0:x1].astype(np.uint8)), scales.get(name, 1))
    out.save(os.path.join(dst, f'{name}.png'), optimize=True)
    manifest[name] = {'w': out.width, 'h': out.height}
    print(name, out.size)

# Uniform scale: `height` gives the screen height (zoom 1) of `<type>_idle`; the type's other
# poses get the same screen height (the sheets draw walk frames at slightly different sizes),
# attack poses may grow 10 % for a raised weapon, death poses keep the idle scale.
# `height_each` sets one asset's screen height directly.
for t, target in spec.get('height', {}).items():
    idle = manifest.get(f'{t}_idle')
    if not idle:
        print('no idle for', t); continue
    base = idle['h'] / target
    for name, e in manifest.items():
        if not name.startswith(t + '_') or 'ax' not in e: continue
        pose = name[len(t) + 1:]
        if pose.startswith('dead'): e['ss'] = round(base, 3)
        elif pose.startswith('attack'): e['ss'] = round(max(base, e['h'] / (target * 1.1)), 3)
        else: e['ss'] = round(e['h'] / target, 3)
for name, target in spec.get('height_each', {}).items():
    manifest[name]['ss'] = round(manifest[name]['h'] / target, 3)

for name, m in spec.get('reuse', {}).items():
    e = manifest[m['of']]
    manifest[name] = {**e, 'file': e.get('file', f"{m['of']}.png"), **{k: v for k, v in m.items() if k != 'of'}}
    print(name, '->', m['of'])

json.dump(manifest, open(man_path, 'w'), indent=1)
print(len(manifest), 'assets in', man_path)
