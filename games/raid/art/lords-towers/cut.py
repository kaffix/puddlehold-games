#!/usr/bin/env python3
"""Cuts the watch towers out of the Lords faction building sheets (raw ChatGPT sheets, magenta
background, copied from ledestru/lords art/sheets/raw) for the turret spell in Raid.

    python3 art/lords-towers/cut.py

Full-resolution cut-out (hd/), the Kingdom roof shifted from blue to red like in Lords
(sheet-import.py kd_red_roofs), then scaled down (Lanczos, never up) to 4 image px per world px
into src/assets/decor/tower_<kd|or|jp>.png. All three share one scale so they keep their sizes.
"""
import colorsys, os
import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.join(HERE, '..', '..', 'src', 'assets', 'decor')
WIDTH = 46 * 4  # Kingdom tower width in image px at 4 px per world px (raw is 193 px: only downscaled)


def key_mask(rgb):
    r, g, b = [rgb[..., i].astype(int) for i in range(3)]
    return (r > 120) & (b > 120) & (abs(r - b) < 70) & (g < np.minimum(r, b) - 60)


def tower(sheet):
    a = np.array(Image.open(sheet).convert('RGBA'))
    fg = ndimage.binary_opening(~key_mask(a[..., :3]), iterations=1)
    lab, n = ndimage.label(ndimage.binary_dilation(fg, iterations=3))
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    boxes = ndimage.find_objects(lab)
    big = [i for i in range(n) if sizes[i] > sizes.max() * 0.04]
    i = max(big, key=lambda i: boxes[i][1].start)  # rightmost building = the watch tower
    sl = boxes[i]
    m = (lab[sl] == i + 1) & fg[sl]
    lab2, n2 = ndimage.label(m)
    sz = ndimage.sum(m, lab2, range(1, n2 + 1))
    m = np.isin(lab2, [j + 1 for j, v in enumerate(sz) if v >= 40])
    # only small holes are key flecks; big ones (open lattice, between posts) stay see-through
    holes = ndimage.binary_fill_holes(m) & ~m
    hl, hn = ndimage.label(holes)
    hs = ndimage.sum(holes, hl, range(1, hn + 1))
    filled = m | np.isin(hl, [j + 1 for j, v in enumerate(hs) if v < 60])
    rgb = a[sl][..., :3].copy()
    # magenta flecks inside the silhouette take the nearest real pixel
    idx = ndimage.distance_transform_edt(~m, return_distances=False, return_indices=True)
    rgb = rgb[idx[0], idx[1]]
    # magenta halo on the outer edge becomes outline ink
    edge = filled & ~ndimage.binary_erosion(filled, border_value=0)
    r_, g_, b_ = [rgb[..., k].astype(int) for k in range(3)]
    pink = (r_ > g_ + 50) & (b_ > g_ + 50)
    near = ndimage.binary_dilation(edge, iterations=2)
    rgb[(edge | near) & pink] = (24, 14, 16)
    out = np.dstack([rgb, filled * 255]).astype(np.uint8)
    ys, xs = np.nonzero(filled)
    return Image.fromarray(out[ys.min():ys.max() + 1, xs.min():xs.max() + 1], 'RGBA')


def red_roof(im):
    a = np.array(im)
    hsv = np.array(Image.fromarray(a[..., :3], 'RGB').convert('HSV')).astype(np.float32) / 255
    blue = (a[..., 3] > 0) & (hsv[..., 1] > 0.25) & (hsv[..., 0] > 0.52) & (hsv[..., 0] < 0.72)
    for y, x in zip(*np.nonzero(blue)):
        h, s, v = colorsys.rgb_to_hsv(*(a[y, x, :3] / 255))
        a[y, x, :3] = [int(c * 255) for c in colorsys.hsv_to_rgb(8 / 360, max(s, 0.8), v)]
    return Image.fromarray(a, 'RGBA')


def main():
    os.makedirs(os.path.join(HERE, 'hd'), exist_ok=True)
    os.makedirs(GAME, exist_ok=True)
    hd = {}
    for fac in ('kd', 'or', 'jp'):
        im = tower(os.path.join(HERE, 'raw', f'{fac}_buildings.png'))
        if fac == 'kd':
            im = red_roof(im)
        im.save(os.path.join(HERE, 'hd', f'tower_{fac}.png'))
        hd[fac] = im
    k = WIDTH / hd['kd'].width
    for fac, im in hd.items():
        w, h = round(im.width * k), round(im.height * k)
        small = im.resize((w, h), Image.LANCZOS)
        al = np.array(small)
        al[..., 3] = np.where(al[..., 3] > 110, 255, 0)
        Image.fromarray(al, 'RGBA').save(os.path.join(GAME, f'tower_{fac}.png'), optimize=True)
        print(fac, im.size, '->', (w, h))


if __name__ == '__main__':
    main()
