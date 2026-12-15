#!/usr/bin/env python3
# Turns the generated sprites in art/raw (ChatGPT, flat magenta background, 1254 px) into
# HerpDerp-sized sprites: magenta keyed out, fringe despilled, cropped, scaled to sprite size,
# reduced to a small palette with hard alpha.
#   python3 tools/import_raw.py [name ...]  ->  assets/art/<name>.png (dom_*) or assets/art/gen_<name>.png
import os, sys
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'art', 'raw')
OUT = os.path.join(ROOT, 'assets', 'art')
HEIGHT = 200  # painted height, about the size of the big Siege figures


def out_name(name):
    return name if name.startswith(('dom_', 'pfuetze_')) else 'gen_' + name


def key_magenta(im):
    a = np.array(im.convert('RGB')).astype(int)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # magenta-ness: red and blue high, green low
    mag = np.minimum(r, b) - g
    alpha = np.where(mag > 90, 0, np.where(mag > 40, (90 - mag) * 255 // 50, 255)).astype(np.uint8)
    # despill the half-transparent fringe toward its own green level
    spill = (alpha < 255) & (mag > 0)
    a[..., 0] = np.where(spill, np.minimum(r, g + (r - g) // 3), r)
    a[..., 2] = np.where(spill, np.minimum(b, g + (b - g) // 3), b)
    out = Image.fromarray(np.dstack([a.clip(0, 255).astype(np.uint8), alpha]), 'RGBA')
    return out


def convert(name):
    im = key_magenta(Image.open(os.path.join(RAW, name + '.png')))
    bb = im.getchannel('A').point(lambda v: 255 if v > 128 else 0).getbbox()
    im = im.crop(bb)
    # HerpDerp v6: one art pixel = 2 screen pixels (ss 2), small palette, inked silhouette
    art_h = HEIGHT // 2
    f = art_h / im.height
    if im.width * f > art_h * 1.4:
        f = art_h * 1.4 / im.width
    im = im.resize((max(1, round(im.width * f)), max(1, round(im.height * f))), Image.LANCZOS)
    alpha = np.array(im.getchannel('A')) > 110
    rgb = im.convert('RGB').quantize(colors=48, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    px = np.array(rgb)
    # one-pixel ink rim where the silhouette meets transparency
    pad = np.pad(alpha, 1)
    edge = alpha & ~(pad[:-2, 1:-1] & pad[2:, 1:-1] & pad[1:-1, :-2] & pad[1:-1, 2:])
    dark = px.sum(axis=2) < 200
    px[edge & ~dark] = (px[edge & ~dark] * 0.35).astype(np.uint8)
    out = Image.fromarray(np.dstack([px, (alpha * 255).astype(np.uint8)]), 'RGBA')
    out = out.resize((out.width * 2, out.height * 2), Image.NEAREST)
    out.save(os.path.join(OUT, out_name(name) + '.png'), optimize=True)
    return out_name(name)


def main():
    # bg_* are painted backgrounds, used as they are by tools/cardart.py
    names = sys.argv[1:] or sorted(f[:-4] for f in os.listdir(RAW) if f.endswith('.png') and not f.startswith('bg_'))
    for n in names:
        print(n, '->', convert(n))


if __name__ == '__main__':
    main()
