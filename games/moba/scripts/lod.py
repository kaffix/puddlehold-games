#!/usr/bin/env python3
"""Rasterises a 2x sprite set once per smaller zoom step, so the client blits fixed pixels
instead of letting the browser shrink the 2x image every frame.

    python3 scripts/lod.py herpderp        # npm run sprites:lod

For every entry of client/assets/<set>/manifest.json (figures, props, effects; interface,
icons, portraits and textures are left to the browser) it writes `<key>@1.png` (ss 1, the
zoom 1 step) next to it and lists it in `manifest.lod.json`. Zoom 0.5 stays with the browser:
the figures are a few pixels tall there and a second tier would cost more download than it
shows. The variants are build output (gitignored): the Pages workflow and `npm run atlas`
pick them up, scripts/atlas.py packs them with the base sprites, and render/assets.js hands
out the variant of the current pixel scale.

Most HerpDerp sprites are pixel art doubled with nearest neighbour: their zoom 1 step is the
art itself, every second pixel, with all its colours (a palette cut merges tones into blotches).
The rest is averaged with a 2:1 box filter, the alpha hardened (no soft edge), the colours
reduced to a small palette and the silhouette edge inked in the sprite's own darkest tone.
HerpDerp v6 sprites (manifest `soft: true`, scripts/herpderp-v6.py and hero-sheets.py) are
painted, not pixel art: they keep their full colours (box filter, light sharpening) and only
get the hard silhouette with a darkened rim. Figures re-cut from the raw sheets (`hq`) are
shrunk with Lanczos and keep all colours.
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TIERS = (1,)
PALETTE = {1: 48}
# families drawn outside the world or scaled by their own rules
SKIP = ('icon', 'item', 'relic', 'portrait', 'tex', 'mut', 'ui')


def luminance(rgb):
    return rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114


def shrink(im, factor, tier):
    """`im` (RGBA, ss 2) reduced by `factor` with hard alpha, palette and edge ink."""
    rgba = np.array(im.convert('RGBA'))
    W, H = max(1, round(im.width / factor)), max(1, round(im.height / factor))
    pm = rgba.astype(np.float32)
    pm[..., :3] *= pm[..., 3:] / 255
    sm = np.array(Image.fromarray(pm.astype(np.uint8), 'RGBA').resize((W, H), Image.BOX)).astype(np.float32)
    al = np.array(im.getchannel('A').resize((W, H), Image.BOX)).astype(np.float32)
    keep = al > 127
    if not keep.any():
        return Image.new('RGBA', (W, H), (0, 0, 0, 0))
    rgb = (sm[..., :3] * 255 / np.maximum(al[..., None], 1)).clip(0, 255).astype(np.uint8)
    mean = rgb[keep].mean(0).astype(np.uint8)
    rgb = np.where(keep[..., None], rgb, mean)
    q = Image.fromarray(rgb, "RGB").quantize(PALETTE[tier], method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    rgb = np.array(q.convert('RGB'))
    lum = luminance(rgb.astype(float))
    ink = rgb[keep][np.argmin(lum[keep])]
    # a closed silhouette edge only where the art already has a dark outline; glows and
    # smoke (no dark tone at all) keep their soft colours
    if luminance(ink.astype(float)) < 90:
        edge = keep & ~ndimage.binary_erosion(keep, border_value=0)
        rgb[edge] = ink
    return Image.fromarray(np.dstack([rgb, keep * 255]).astype(np.uint8), 'RGBA')


INK = (24, 14, 16)


def shrink_soft(im, factor):
    """HerpDerp v6 sprites (`soft` in the manifest): full colour from a premultiplied box
    filter, lightly sharpened, then a hard silhouette with an inked edge. The painted detail
    survives and the figure still reads against the ground at zoom 1 (a soft edge melts into
    busy terrain)."""
    a = np.array(im.convert('RGBA')).astype(np.float32)
    W, H = max(1, round(im.width / factor)), max(1, round(im.height / factor))
    pm = a.copy()
    pm[..., :3] *= a[..., 3:] / 255
    out = np.dstack([np.array(Image.fromarray(pm[..., i], 'F').resize((W, H), Image.BOX)) for i in range(4)])
    al = out[..., 3]
    rgb = np.where(al[..., None] > 0, out[..., :3] * 255 / np.maximum(al[..., None], 1e-3), 0).clip(0, 255).astype(np.uint8)
    rgb = np.array(Image.fromarray(rgb, 'RGB').filter(ImageFilter.UnsharpMask(radius=1, percent=80, threshold=2)))
    keep = al > 110
    if not keep.any():
        return Image.new('RGBA', (W, H), (0, 0, 0, 0))
    lum = luminance(rgb.astype(float))
    ink = rgb[keep][np.argmin(lum[keep])].astype(float)
    # glows and smoke (no dark tone) keep their colours on the edge; outlined figures get the
    # HerpDerp ink on their rim, mixed with a little of the painted colour
    if luminance(ink) < 90:
        edge = keep & ~ndimage.binary_erosion(keep, border_value=0)
        rgb[edge] = (rgb[edge] * 0.2 + np.array(INK) * 0.8).astype(np.uint8)
    return Image.fromarray(np.dstack([rgb, keep * 255]).astype(np.uint8), 'RGBA')


def hq_shrink(im, factor):
    """Raw-quality figures (manifest `hq`, scripts/recut.py): premultiplied Lanczos with hard
    alpha and every colour kept, so faces stay as drawn instead of turning into palette blotches."""
    a = np.array(im.convert('RGBA')).astype(np.float32)
    W, H = max(1, round(im.width / factor)), max(1, round(im.height / factor))
    al = a[..., 3] / 255
    chans = [a[..., i] * al for i in range(3)] + [a[..., 3]]
    r = [np.array(Image.fromarray(c, 'F').resize((W, H), Image.LANCZOS)) for c in chans]
    A = np.clip(r[3], 0, 255) / 255
    rgb = np.stack(r[:3], -1) / np.maximum(A, 1e-3)[..., None]
    keep = A > 0.5
    out = np.zeros((H, W, 4), np.uint8)
    out[..., :3] = np.where(keep[..., None], np.clip(rgb, 0, 255), 0).astype(np.uint8)
    out[..., 3] = keep * 255
    return Image.fromarray(out, 'RGBA')


def doubled(im):
    """The 1x art when `im` is pixel art doubled with nearest neighbour, else None."""
    a = np.array(im)
    h, w = a.shape[0] // 2 * 2, a.shape[1] // 2 * 2
    if h == 0 or w == 0:
        return None
    b = a[:h, :w]
    one = b[0::2, 0::2]
    for dy, dx in ((0, 1), (1, 0), (1, 1)):
        if not np.array_equal(b[dy::2, dx::2], one):
            return None
    if a.shape[0] > h and a[h:, :, 3].any() or a.shape[1] > w and a[:, w:, 3].any():
        return None
    one = one.copy()
    one[..., 3] = np.where(one[..., 3] > 127, 255, 0)
    return Image.fromarray(one, 'RGBA')


def main():
    name = sys.argv[1] if len(sys.argv) > 1 else 'herpderp'
    base = os.path.join(ROOT, 'client/assets', name)
    man = json.load(open(os.path.join(base, 'manifest.json')))
    out = {}
    n = 0
    for key, m in man.items():
        if '@' in key or key.split('_')[0] in SKIP or m.get('ss', 2) != 2:
            continue
        im = Image.open(os.path.join(base, m.get('file') or key + '.png')).convert('RGBA')
        if im.size != (m['w'], m['h']):
            im = im.resize((m['w'], m['h']), Image.NEAREST)
        exact = None if m.get('soft') or m.get('hq') else doubled(im)
        for tier in TIERS:
            f = 2 / tier
            vk = '%s@%g' % (key, tier)
            if exact is not None and tier == 1:
                # doubled pixel art: its zoom 1 step is the art itself with all its colours
                v = exact
                v.save(os.path.join(base, vk + '.png'), optimize=True)
            elif m.get('hq'):
                v = hq_shrink(im, f)
                v.save(os.path.join(base, vk + '.png'), optimize=True)
            elif m.get('soft'):
                v = shrink_soft(im, f)
                v.save(os.path.join(base, vk + '.png'), optimize=True)
            else:
                v = shrink(im, f, tier)
                v.quantize(PALETTE[tier] + 1, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(os.path.join(base, vk + '.png'), optimize=True)
            out[vk] = {'w': v.width, 'h': v.height, 'ax': round(m.get('ax', m['w'] / 2) / f), 'ay': round(m.get('ay', m['h']) / f),
                       'left': bool(m.get('left')), 'ss': tier, 'ss0': tier, **({'soft': True} if m.get('soft') else {}), **({'hq': True} if m.get('hq') else {})}
        n += 1
    json.dump(out, open(os.path.join(base, 'manifest.lod.json'), 'w'), separators=(',', ':'))
    print('%s: %d sprites x %d zoom steps' % (name, n, len(TIERS)))


if __name__ == '__main__':
    main()
