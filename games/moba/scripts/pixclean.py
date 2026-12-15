#!/usr/bin/env python3
"""Cleans HerpDerp figure sprites on their 1x art grid (HerpDerp v6 "Aufgeraeumt").

    python3 scripts/pixclean.py [set] [level]     # defaults: herpderp 3, edits in place

Only sprites that are pixel art doubled with nearest neighbour are touched; each is read back
to its 1x grid, cleaned and doubled again, so the 2x sheet and the exact @1 variant of
scripts/lod.py stay identical in shape.
level 2: stray pixels, outline spurs, outline pinholes
level 3: level 2 + one- and two-pixel specks + closed 1-px outline wherever the silhouette lacks one
"""
import sys, json, os
from collections import Counter
import numpy as np
from PIL import Image

NOT_FIG = ('fx', 'proj', 'icon', 'item', 'relic', 'portrait', 'drop', 'tex', 'mut', 'ui', 'site', 'dmg', 'ruin')
NOT_FIG_PART = ('cloud', 'fly', 'barracks', 'farm', 'hall', 'tower', 'workshop', 'keep', 'house', 'burg', 'camp', 'goldmine', 'site', 'ruin', 'dmg')
OUT = np.array([43, 26, 14], np.int16)  # v5 outline tone #2b1a0e

def lum(c): return 0.3 * c[..., 0] + 0.59 * c[..., 1] + 0.11 * c[..., 2]

def clean(a1, level):
    rgb = a1[..., :3].astype(np.int16); A = a1[..., 3] > 127
    H, W = A.shape
    def nb(arr, dy, dx, fill):
        o = np.full_like(arr, fill)
        ys = slice(max(dy, 0), H + min(dy, 0)); yd = slice(max(-dy, 0), H + min(-dy, 0))
        xs = slice(max(dx, 0), W + min(dx, 0)); xd = slice(max(-dx, 0), W + min(-dx, 0))
        o[yd, xd] = arr[ys, xs]; return o
    dirs = [(-1, 0), (1, 0), (0, -1), (0, 1)]
    dark = A & (lum(rgb) < 70)
    # 1) outline pinholes: transparent pixel closed in by dark pixels on opposite sides or 3+ sides
    for _ in range(2):
        nA = [nb(A, dy, dx, False) for dy, dx in dirs]
        nD = [nb(dark, dy, dx, False) for dy, dx in dirs]
        cnt = sum(n.astype(int) for n in nA)
        opp = (nD[0] & nD[1]) | (nD[2] & nD[3])
        hole = (~A) & ((cnt >= 3) | opp)
        rgb[hole] = OUT; A = A | hole; dark = dark | hole
    # 2) spurs: a dark pixel sticking out with a single opaque neighbour that is dark too
    nA = [nb(A, dy, dx, False) for dy, dx in dirs]
    cnt = sum(n.astype(int) for n in nA)
    spur = dark & (cnt <= 1)
    A = A & ~spur
    # 3) stray interior pixels: differs from 4 neighbours that agree (or 3 of 4 agree and it is far off)
    flat = rgb.reshape(-1, 3)
    key = (rgb[..., 0].astype(np.int64) << 16) | (rgb[..., 1].astype(np.int64) << 8) | rgb[..., 2]
    nk = [nb(key, dy, dx, -1) for dy, dx in dirs]
    nAa = [nb(A, dy, dx, False) for dy, dx in dirs]
    allA = nAa[0] & nAa[1] & nAa[2] & nAa[3]
    new = key.copy()
    for i in range(4):
        same = sum((nk[i] == nk[j]).astype(int) for j in range(4))
        nr = (nk[i] >> 16) & 255; ng = (nk[i] >> 8) & 255; nbb = nk[i] & 255
        dl = np.abs(lum(rgb) - (0.3 * nr + 0.59 * ng + 0.11 * nbb))
        # noise only: features such as pupils or highlights differ strongly in brightness
        m = A & allA & (key != nk[i]) & (same >= 3) & (dl < 45) & (lum(rgb) >= 70)
        # skip deliberate details: eye pupils, highlights in dark lines
        new = np.where(m & (new == key), nk[i], new)
    changed = new != key
    rgb[changed, 0] = (new[changed] >> 16) & 255; rgb[changed, 1] = (new[changed] >> 8) & 255; rgb[changed, 2] = new[changed] & 255
    if level >= 3:
        # 4) pixel clusters: specks of one or two pixels inside a colour area take the
        #    colour around them (pupils, lines and highlights differ in brightness and stay)
        from scipy import ndimage
        for _ in range(2):
            key = (rgb[..., 0].astype(np.int64) << 16) | (rgb[..., 1].astype(np.int64) << 8) | rgb[..., 2]
            key = np.where(A, key, -1)
            L = lum(rgb)
            for val in np.unique(key[A]):
                mask = key == val
                lab, n = ndimage.label(mask)
                if not n: continue
                sizes = ndimage.sum(mask, lab, range(1, n + 1))
                for ci in np.nonzero(sizes <= 2)[0]:
                    comp = lab == ci + 1
                    ring = ndimage.binary_dilation(comp) & ~comp
                    if (ring & ~A).any(): continue
                    vals, cnts = np.unique(key[ring], return_counts=True)
                    best = vals[np.argmax(cnts)]
                    if cnts.max() < ring.sum() * 0.6: continue
                    br = ((best >> 16) & 255) * 0.3 + ((best >> 8) & 255) * 0.59 + (best & 255) * 0.11
                    if abs(L[comp].mean() - br) > 45 or L[comp].mean() < 70: continue
                    rgb[comp] = [(best >> 16) & 255, (best >> 8) & 255, best & 255]
        # 5) closed outline: transparent pixel touching a light silhouette pixel becomes outline
        light = A & (lum(rgb) >= 70)
        nL = [nb(light, dy, dx, False) for dy, dx in dirs]
        edge = (~A) & (nL[0] | nL[1] | nL[2] | nL[3])
        rgb[edge] = OUT; A = A | edge
    out = np.zeros_like(a1)
    out[..., :3] = np.clip(rgb, 0, 255); out[..., 3] = np.where(A, 255, 0)
    return out

def doubled(im):
    h, w = im.shape[0] // 2 * 2, im.shape[1] // 2 * 2
    b = im[:h, :w]
    if not h or not w or im[h:, :, 3].any() or im[:, w:, 3].any():
        return False
    return all(np.array_equal(b[dy::2, dx::2], b[0::2, 0::2]) for dy, dx in ((0, 1), (1, 0), (1, 1)))

def run(src, dst, level, keys):
    os.makedirs(dst, exist_ok=True)
    n = 0
    for k in keys:
        f = os.path.join(src, k)
        im = np.array(Image.open(f).convert('RGBA'))
        if not doubled(im):
            continue
        h, w = im.shape[:2]
        a1 = im[0:h - h % 2:2, 0:w - w % 2:2]
        c = clean(a1, level)
        up = np.repeat(np.repeat(c, 2, 0), 2, 1)
        o = np.zeros_like(im); o[:up.shape[0], :up.shape[1]] = up
        if not np.array_equal(o, im):
            Image.fromarray(o).save(os.path.join(dst, k), optimize=True)
            n += 1
    return n

if __name__ == '__main__':
    ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    src = dst = os.path.join(ROOT, 'client/assets', sys.argv[1] if len(sys.argv) > 1 else 'herpderp')
    level = int(sys.argv[2]) if len(sys.argv) > 2 else 3
    man = json.load(open(os.path.join(src, 'manifest.json')))
    # figures: families with whole animation sets (heroes, creeps, bosses, animals, villagers);
    # effects, missiles, icons and interface keep their soft or deliberate pixels
    fam = Counter(k.split('_')[0] for k in man if '@' not in k)
    def figure(k, m):
        f = (m.get('file') or k + '.png')[:-4]
        # buildings and effects can share a figure family (or_hall, robin_arrow_fly -> proj_arrow_0)
        return ('@' not in k and fam[k.split('_')[0]] >= 40 and (m.get('ss') or 2) >= 2
                and not {k.split('_')[0], f.split('_')[0]} & set(NOT_FIG)
                and not any(t in NOT_FIG_PART for t in k.split('_') + f.split('_')))
    keys = [m.get('file') or k + '.png' for k, m in man.items() if figure(k, m)]
    keys = sorted(set(keys))
    print('%d of %d figure sprites cleaned' % (run(src, dst, level, keys), len(keys)))
