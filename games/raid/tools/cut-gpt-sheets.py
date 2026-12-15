#!/usr/bin/env python3
"""Cuts the ChatGPT figure sheets (art/chatgpt-raid/<fig>.png) into Raid sprites.

    python3 tools/cut-gpt-sheets.py

Each sheet is 1536x1024 with 5 rows: walk 8, attack 6, hit 2, idle 4, dead 4, facing right.
Frames keep their raw pixels (always use the raw sprites); only `ss` (sheet px per
screen px) is chosen so the figure stands as tall as the Siege figure it replaces. Output goes
to scripts/extra/ (<fig>_<anim><n>.png + manifest.json), which build-atlas.py packs.
"""
import json
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
SRC = os.path.join(ROOT, 'art', 'chatgpt-raid')
OUT = os.path.join(ROOT, 'scripts', 'extra')
SIEGE_MANIFEST = os.environ.get('SIEGE_MANIFEST', '/home/claude/siege/client/assets/herpderp/manifest.json')

ROWS = [('walk', 8), ('attack', 6), ('hit', 2), ('idle', 4), ('dead', 4)]

# figure -> Siege figure whose standing height it takes over (the placeholder it replaces).
TEMPLATE = {
    'raider': 'landsknecht', 'scorpion': 'rat', 'camel': 'oxram', 'knifer': 'poacher', 'charmer': 'monk',
    'snake': 'rat', 'tombguard': 'peasant', 'assassin': 'johann', 'palaceguard': 'relicGuard', 'corsair': 'landsknecht',
    'croc': 'wolf', 'dervish': 'monk', 'ashigaru': 'landsknecht', 'ninja': 'poacher', 'yumi': 'poacher',
    'samurai': 'raubritter', 'ikki': 'peasant', 'kunoichi': 'poacher', 'sohei': 'landsknecht', 'sumo': 'cavetroll',
    'nightstalker': 'monk', 'monkhealer': 'monk', 'thief': 'peasant',
    'boss_corsair': 'barbarossa', 'boss_croc': 'cavetroll', 'conjurer': 'ablass', 'vizier': 'titheCount',
    'treasurer': 'titheCount', 'smithmaster': 'cavetroll', 'boss_benkei': 'landsknecht', 'kunoichi_lady': 'landsknecht',
    'shogun': 'blackKnight', 'yokozuna': 'cavetroll', 'wyrm': 'oxram',
    'totentaenzer': 'landsknecht',
    # Lande unter's first bosses (revision 11.11.2026): own figures instead of a blown-up rat and wolf.
    'boss_kornfresser': 'rat', 'boss_leitwolf': 'wolf',
}
# Figures drawn bigger than their template, at the size the old scaled-up placeholder had, so the
# game needs no scale factor (that made the pixels coarser than everything around them).
SIZE = {'boss_kornfresser': 2.5, 'boss_leitwolf': 2.4}
ALPHA = 40  # alpha above this counts as figure when finding frames
# Long creatures: the lowest pixels jump between feet and tail tip, so their frames are lined
# up on the head instead (it stays put while the body and tail swing).
HEAD_ANCHOR = {'wyrm'}
# Rows whose frames touch and no clean gap is found: the cut columns between the frames, set by
# eye (Benkei's blade tip touches the next frame's head wrap).
SEAMS = {('boss_benkei', 'hit'): [192]}


def key_haze(a: np.ndarray) -> np.ndarray:
    """A sheet whose background is a light semi-transparent haze: clear every pale, grey pixel
    connected to the sheet border (white parts inside the ink outline stay)."""
    rgb, al = a[..., :3].astype(int), a[..., 3]
    if np.median(al[:20, :20]) < 60:
        return a
    pale = (rgb.min(axis=2) > 165) & (rgb.max(axis=2) - rgb.min(axis=2) < 30)
    bg = np.zeros_like(pale)
    bg[0, :], bg[-1, :], bg[:, 0], bg[:, -1] = pale[0, :], pale[-1, :], pale[:, 0], pale[:, -1]
    while True:
        grown = bg.copy()
        grown[1:] |= bg[:-1]
        grown[:-1] |= bg[1:]
        grown[:, 1:] |= bg[:, :-1]
        grown[:, :-1] |= bg[:, 1:]
        grown &= pale
        if (grown == bg).all():
            break
        bg = grown
    out = a.copy()
    out[..., 3] = np.where(bg, 0, 255)
    return out


def runs(mask1d: np.ndarray, gap: int):
    """[start, end) runs of True, joining runs split by fewer than `gap` False entries."""
    out, start, last = [], None, -10**9
    for i, v in enumerate(mask1d):
        if v:
            if start is None:
                start = i
            elif i - last > gap:
                out.append((start, last + 1))
                start = i
            last = i
    if start is not None:
        out.append((start, last + 1))
    return out


def frames_of(a: np.ndarray, grid_rows: set | None = None, fig: str = ''):
    h, w = a.shape[:2]
    solid = a[..., 3] > ALPHA
    bands = [r for r in runs(solid.any(axis=1), 6) if r[1] - r[0] > 40]
    if len(bands) != len(ROWS):
        step = h / len(ROWS)
        bands = [(int(i * step), int((i + 1) * step)) for i in range(len(ROWS))]
    out = {}
    for (anim, n), (y0, y1) in zip(ROWS, bands):
        band = solid[y0:y1]
        cols = [r for r in runs(band.any(axis=0), 3) if r[1] - r[0] > 12]
        # Merge splinters (sparks, a loose weapon tip) into their neighbour until n remain.
        while len(cols) > n:
            gaps = [cols[i + 1][0] - cols[i][1] for i in range(len(cols) - 1)]
            i = int(np.argmin(gaps))
            cols[i:i + 2] = [(cols[i][0], cols[i + 1][1])]
        if len(cols) < n:  # frames touch: fall back to the even grid
            if grid_rows is not None:
                grid_rows.add(anim)
            # Cut between the frames where the fewest pixels are (a staff or a lying body
            # reaches over the grid line), and let the last frame run to the sheet's edge.
            cw = w / 8
            dens = band.sum(axis=0)
            cuts = [0]
            for i in range(1, n):
                lo, hi = int(i * cw - 0.35 * cw), int(i * cw + 0.35 * cw)
                win = dens[lo:hi]
                empty = np.nonzero(win == 0)[0]
                # An empty column right of a loose blade tip or spark keeps it with its own
                # figure (all face right); without one, the thinnest column.
                cuts.append(lo + int(empty[-1] if len(empty) else np.argmin(win)))
            cuts.append(w)
            if (fig, anim) in SEAMS:
                cuts = [0, *SEAMS[(fig, anim)], w]
            cols = [(cuts[i], cuts[i + 1]) for i in range(n)]
        out[anim] = [(x0, y0, x1, y1) for x0, x1 in cols]
    return out


def frames_by_body(a: np.ndarray, boxes) -> dict:
    """Frames whose heads or tails reach into the next cell: split each row by its bodies (the
    big connected shapes, left to right) and give every small piece (fire, marks) to the
    nearest body, so no frame is cut off at a grid line."""
    from scipy import ndimage
    out = {}
    for anim, bs in boxes.items():
        y0, y1 = bs[0][1], bs[0][3]
        band = a[y0:y1]
        lab, n = ndimage.label(band[..., 3] > ALPHA)
        sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
        sl = ndimage.find_objects(lab)
        order = sorted(range(n), key=lambda i: -sizes[i])
        bodies = sorted(order[:len(bs)], key=lambda i: sl[i][1].start)
        owner = {}
        for i in range(n):
            if i in bodies:
                owner[i] = i
                continue
            cx = (sl[i][1].start + sl[i][1].stop) / 2
            owner[i] = min(bodies, key=lambda b: 0 if sl[b][1].start <= cx < sl[b][1].stop else min(abs(cx - sl[b][1].start), abs(cx - sl[b][1].stop)))
        for f, b in enumerate(bodies):
            ids = [i + 1 for i in range(n) if owner[i] == b]
            keep = ndimage.binary_dilation(np.isin(lab, ids), iterations=2)
            img = band.copy()
            img[..., 3] = np.where(keep, img[..., 3], 0)
            ys, xs = np.nonzero(img[..., 3] > 8)
            out[f'{anim}{f + 1}'] = img[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    return out


def split_row(a: np.ndarray, y0: int, y1: int, n: int):
    """A row whose frames reach over the grid lines (a raised hammer, a swoosh): cut it by its
    bodies instead, like frames_by_body. None when the row does not hold n clear bodies (two
    figures touching), so the caller keeps the grid."""
    from scipy import ndimage
    band = a[y0:y1]
    lab, k = ndimage.label(band[..., 3] > ALPHA)
    if k < n:
        return None
    sizes = ndimage.sum(np.ones_like(lab), lab, range(1, k + 1))
    sl = ndimage.find_objects(lab)
    order = sorted(range(k), key=lambda i: -sizes[i])
    bodies = sorted(order[:n], key=lambda i: sl[i][1].start)
    # Each body must be a whole figure: no tiny body, none much wider than a cell.
    cw = a.shape[1] / 8
    if sizes[order[n - 1]] < 0.25 * sizes[order[0]] or any(sl[b][1].stop - sl[b][1].start > 1.3 * cw for b in bodies):
        return None
    owner = {}
    for i in range(k):
        cx = (sl[i][1].start + sl[i][1].stop) / 2
        inside = [b for b in bodies if sl[b][1].start <= cx < sl[b][1].stop]
        left = [b for b in bodies if sl[b][1].stop <= cx]
        right = [b for b in bodies if sl[b][1].start > cx]
        if i in bodies:
            owner[i] = i
        elif inside:
            owner[i] = inside[0]
        elif left and right:
            # Between two figures: a thrown knife, a spark or a swoosh flies ahead of the figure
            # that made it (all face right), so it goes left unless clearly hugging the right one.
            dl, dr = cx - sl[left[-1]][1].stop, sl[right[0]][1].start - cx
            owner[i] = left[-1] if dl <= 2 * dr else right[0]
        else:
            owner[i] = left[-1] if left else right[0]
    out = []
    for b in bodies:
        ids = [i + 1 for i in range(k) if owner[i] == b]
        keep = ndimage.binary_dilation(np.isin(lab, ids), iterations=2)
        img = band.copy()
        img[..., 3] = np.where(keep, img[..., 3], 0)
        ys, xs = np.nonzero(img[..., 3] > 8)
        out.append(img[ys.min():ys.max() + 1, xs.min():xs.max() + 1])
    return out


def main_body(img: np.ndarray) -> np.ndarray:
    """Drop splinters of the neighbouring frame (a tail tip, motion marks) at the cell edge."""
    from scipy import ndimage
    lab, n = ndimage.label(img[..., 3] > ALPHA)
    if n < 2:
        return img
    sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
    keep = np.isin(lab, [i + 1 for i, sz in enumerate(sizes) if sz >= 0.05 * sizes.max()])
    keep = ndimage.binary_dilation(keep, iterations=2)
    out = img.copy()
    out[..., 3] = np.where(keep, out[..., 3], 0)
    return out


def edge_splinters(img: np.ndarray) -> np.ndarray:
    """Drop small pieces of the neighbouring frame cut off at the cell's left or right edge (the
    tip of a staff, an orb), keeping marks and sparks inside the cell."""
    from scipy import ndimage
    lab, n = ndimage.label(img[..., 3] > 8)
    if n < 2:
        return img
    sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
    edge = set(lab[:, 0][lab[:, 0] > 0]) | set(lab[:, -1][lab[:, -1] > 0])
    drop = [i for i in edge if sizes[i - 1] < 0.02 * sizes.max()]
    if not drop:
        return img
    out = img.copy()
    out[..., 3] = np.where(np.isin(lab, drop), 0, out[..., 3])
    return out


def head_x(img: np.ndarray) -> float:
    """Centre x of the top 20% of the figure (horns and head)."""
    al = img[..., 3] > 128
    ys, xs = np.nonzero(al)
    top = ys.min() + 0.2 * (ys.max() - ys.min())
    return float(xs[ys <= top].mean())


def foot_anchor(img: np.ndarray, lying: bool):
    al = img[..., 3] > 128
    if not al.any():
        al = img[..., 3] > 8
    ys, xs = np.nonzero(al)
    bottom = ys.max()
    if lying:
        return int((xs.min() + xs.max()) / 2), int(bottom)
    low = al[max(0, bottom - max(6, int((bottom - ys.min()) * 0.12))):bottom + 1]
    lx = np.nonzero(low.any(axis=0))[0]
    return int((lx.min() + lx.max()) / 2), int(bottom)


def main():
    figs = sys.argv[1:] or list(TEMPLATE)
    # Without a Siege checkout each figure keeps the scale of its last cut.
    siege = None
    if os.path.exists(SIEGE_MANIFEST):
        with open(SIEGE_MANIFEST) as f:
            siege = json.load(f)
    path = os.path.join(OUT, 'manifest.json')
    with open(path) as f:
        old = json.load(f)
    manifest = {k: v for k, v in old.items() if not any(k.startswith(fig + '_') for fig in figs)}
    for fig in figs:
        tpl = TEMPLATE[fig]
        for fn in os.listdir(OUT):
            if fn.startswith(fig + '_') and fn.endswith('.png'):
                os.remove(os.path.join(OUT, fn))
        a = key_haze(np.array(Image.open(os.path.join(SRC, f'{fig}.png')).convert('RGBA')))
        a[..., 3][a[..., 3] < 24] = 0  # faint haze some sheets carry
        grid_rows: set = set()
        boxes = frames_of(a, grid_rows, fig)
        cut = {}
        if fig not in HEAD_ANCHOR:
            for anim in sorted(grid_rows):
                bs = boxes[anim]
                parts = split_row(a, bs[0][1], bs[0][3], len(bs))
                if parts:
                    cut.update({f'{fig}_{anim}{i + 1}': img for i, img in enumerate(parts)})
                    del boxes[anim]
        if fig in HEAD_ANCHOR:
            cut = {f'{fig}_{k}': v for k, v in frames_by_body(a, boxes).items()}
            boxes = {}
        for anim, bs in boxes.items():
            for i, (x0, y0, x1, y1) in enumerate(bs):
                img = a[y0:y1, x0:x1].copy()
                if fig in HEAD_ANCHOR and anim != 'attack':
                    img = main_body(img)
                elif anim in grid_rows:
                    img = edge_splinters(img)
                al = img[..., 3] > 8
                ys, xs = np.nonzero(al)
                img = img[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
                cut[f'{fig}_{anim}{i + 1}'] = img
        # Scale: the GPT idle height against the Siege figure's idle (or walk) height.
        if siege is not None:
            tpl_h = [m['h'] / m.get('ss', 2) for k, m in siege.items() if k.startswith(f'{tpl}_idle') or k == f'{tpl}_walk1']
            own_h = [im.shape[0] for k, im in cut.items() if k.startswith(f'{fig}_idle')]
            ss = round(float(np.median(own_h)) / (float(np.median(tpl_h)) * SIZE.get(fig, 1)), 3)
        elif f'{fig}_idle1' in old:
            ss = old[f'{fig}_idle1']['ss']
        else:
            # A new figure without a Siege checkout: as tall on screen as an earlier figure
            # that took the same Siege template.
            sib = next(f for f, t in TEMPLATE.items() if t == tpl and f != fig and f'{f}_idle1' in old)
            sib_h = float(np.median([m['h'] / m['ss'] for k, m in old.items() if k.startswith(f'{sib}_idle')]))
            own_h = [im.shape[0] for k, im in cut.items() if k.startswith(f'{fig}_idle')]
            ss = round(float(np.median(own_h)) / sib_h, 3)
        heads = {k: head_x(img) for k, img in cut.items()} if fig in HEAD_ANCHOR else {}
        for k, img in cut.items():
            ax, ay = foot_anchor(img, k.startswith(f'{fig}_dead') and not k.endswith('dead1'))
            if fig in HEAD_ANCHOR and not k.startswith(f'{fig}_dead'):
                # Same head-to-anchor offset in every frame of an animation (its median).
                anim = k[len(fig) + 1:].rstrip('0123456789')
                offs = [heads[j] - foot_anchor(im, False)[0] for j, im in cut.items() if j.startswith(f'{fig}_{anim}')]
                ax = int(round(heads[k] - float(np.median(offs))))
            Image.fromarray(img).save(os.path.join(OUT, f'{k}.png'), optimize=True)
            manifest[k] = {'w': int(img.shape[1]), 'h': int(img.shape[0]), 'ax': ax, 'ay': ay, 'left': False, 'ss': ss}
        print(f'{fig:14s} ss={ss:5.2f} frames={len(cut)}')
    with open(path, 'w') as f:
        json.dump(manifest, f, indent=1, sort_keys=True)


if __name__ == '__main__':
    main()
