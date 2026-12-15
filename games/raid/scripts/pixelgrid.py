"""HerpDerp pixel grid for painted sprites (revision 11.11.2026, decision 1a: one picture style).

The ChatGPT frames (scripts/extra, from tools/cut-gpt-sheets.py and tools/cut-hero-gear.py) are
painted: soft, half-transparent edges and an odd sheet scale `ss` (image px per world px, 1.3 to
4.4) chosen to match the figure heights. The HerpDerp figures are hard pixel art at ss 2. This
brings a painted group onto that grid, so both kinds look alike next to each other:

- resampled to ss 2 (same size on screen, anchor scaled along),
- hard alpha (no half-transparent edge), single specks dropped and pinholes closed,
- one colour palette per group (no gradients, and every frame of a figure shares the colours),
- a 1-px ink outline (v5 tone #2b1a0e, as scripts/pixclean.py) where the silhouette lacks one.

Hard sprites pass through unchanged. The raw art in art/ and scripts/extra stays as it is.
"""
import numpy as np
from PIL import Image

SS = 2.0
OUT = np.array([43, 26, 14], np.uint8)
COLOURS = 64


def lum(rgb):
    return 0.3 * rgb[..., 0] + 0.59 * rgb[..., 1] + 0.11 * rgb[..., 2]


def soft_share(img):
    """Share of half-transparent pixels among the visible ones (painted art: 8 to 45 %)."""
    a = np.asarray(img.convert('RGBA'))[..., 3]
    vis = a > 0
    return float(((a > 0) & (a < 250)).sum()) / max(1, int(vis.sum()))


def is_painted(imgs):
    return np.mean([soft_share(im) for im in imgs]) > 0.02


def _resample(img, k):
    w, h = max(1, round(img.width * k)), max(1, round(img.height * k))
    # premultiplied, so the transparent surround does not darken the edge colours
    pm = img.convert('RGBa').resize((w, h), Image.BOX if k < 1 else Image.LANCZOS)
    return pm.convert('RGBA')


def _nb(arr, dy, dx, fill):
    H, W = arr.shape[:2]
    o = np.full_like(arr, fill)
    ys = slice(max(dy, 0), H + min(dy, 0))
    yd = slice(max(-dy, 0), H + min(-dy, 0))
    xs = slice(max(dx, 0), W + min(dx, 0))
    xd = slice(max(-dx, 0), W + min(-dx, 0))
    o[yd, xd] = arr[ys, xs]
    return o


DIRS = [(-1, 0), (1, 0), (0, -1), (0, 1)]


def _harden(a):
    """Hard alpha mask without single specks and with pinholes closed."""
    A = a[..., 3] >= 128
    cnt = sum(_nb(A, dy, dx, False).astype(int) for dy, dx in DIRS)
    A = A & (cnt > 0)                    # lone pixels
    hole = (~A) & (cnt >= 3)             # pinholes in the silhouette
    if hole.any():
        # colour of a filled hole: mean of its opaque neighbours
        acc = np.zeros(a.shape[:2] + (3,), np.float64)
        n = np.zeros(a.shape[:2], np.float64)
        for dy, dx in DIRS:
            m = _nb(A, dy, dx, False)
            acc += _nb(a[..., :3].astype(np.float64), dy, dx, 0) * m[..., None]
            n += m
        a[hole, :3] = (acc[hole] / np.maximum(n[hole], 1)[:, None]).astype(np.uint8)
        A = A | hole
    a[..., 3] = np.where(A, 255, 0)
    a[~A, :3] = 0
    return a


def _outline(a):
    A = a[..., 3] > 0
    edge = A & ~(_nb(A, -1, 0, False) & _nb(A, 1, 0, False) & _nb(A, 0, -1, False) & _nb(A, 0, 1, False))
    light = edge & (lum(a[..., :3].astype(np.float64)) >= 70)
    a[light, :3] = OUT
    return a


def pixelate_group(frames):
    """frames: {key: (img, meta)} with meta {'ax', 'ay', 'ss'} -> same keys, new (img, meta)."""
    out = {}
    for k, (img, m) in frames.items():
        kf = SS / float(m['ss'])
        a = np.array(_resample(img.convert('RGBA'), kf))
        a = _harden(a)
        out[k] = [a, {**m, 'ax': int(round(m['ax'] * kf)), 'ay': int(round(m['ay'] * kf)), 'ss': SS}]
    # one palette for the whole group: median cut over every visible pixel of every frame
    px = np.concatenate([a[a[..., 3] > 0][:, :3] for a, _ in out.values()])
    side = int(np.ceil(np.sqrt(len(px))))
    mosaic = np.zeros((side * side, 3), np.uint8)
    mosaic[:len(px)] = px
    mosaic[len(px):] = px[0]
    # octree keeps small bright details (eyes, gems) that median cut merges into the big areas
    pal = Image.fromarray(mosaic.reshape(side, side, 3), 'RGB').quantize(COLOURS, method=Image.Quantize.FASTOCTREE)
    for k, (a, m) in out.items():
        q = Image.fromarray(np.ascontiguousarray(a[..., :3]), 'RGB').quantize(palette=pal, dither=Image.Dither.NONE).convert('RGB')
        a[..., :3] = np.where(a[..., 3:4] > 0, np.asarray(q), 0)
        a = _outline(a)
        out[k] = (Image.fromarray(a, 'RGBA'), m)
    return out
