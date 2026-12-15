"""Brunnengräber digger: the HerpDerp peasant with the gear he bought (08.11.2026: a bought
pickaxe or lantern has to show on the figure).

The peasant frames come from client/assets/herpderp. For each pickaxe tier the pitchfork's tines
are cut out and a pickaxe head is painted onto the handle tip, across the handle. Every frame is
padded so the head fits; anchors and the attach points for the basket (back) and lantern (hip) go
to client/brunnen/sprites/digger.json. Basket and lantern are own pixel sprites (2x files).

Usage: python3 scripts/make-brunnen-digger.py
"""
import json
import math
import os

from PIL import Image

HERE = os.path.dirname(__file__)
HD = os.path.join(HERE, '..', 'client', 'assets', 'herpderp')
DST = os.path.join(HERE, '..', 'client', 'brunnen', 'sprites')
PAD = 28
INK = (43, 26, 14, 255)
FRAMES = ([f'peasant_idle{i}' for i in range(1, 5)] + [f'peasant_walk{i}' for i in range(1, 9)]
          + [f'peasant_attack{i}' for i in range(1, 7)] + [f'peasant_n_walk{i}' for i in range(1, 9)]
          + ['peasant_hit1', 'peasant_hit2'])
# pickaxe heads: dark, mid, light, shine
TIERS = {
    'eisen': [(70, 72, 80), (128, 130, 138), (176, 178, 184), (226, 228, 232)],
    'stahl': [(46, 64, 96), (92, 124, 168), (150, 186, 222), (226, 242, 255)],
    'gold': [(122, 78, 16), (204, 148, 34), (248, 206, 74), (255, 246, 184)],
}


def metal(p):
    r, g, b, a = p
    return a > 200 and max(r, g, b) - min(r, g, b) < 34 and max(r, g, b) > 96


def components(px, w, h, pred):
    seen, comps = set(), []
    for y in range(h):
        for x in range(w):
            if (x, y) in seen or not pred(px[x, y]):
                continue
            stack, comp = [(x, y)], []
            seen.add((x, y))
            while stack:
                cx, cy = stack.pop()
                comp.append((cx, cy))
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen and pred(px[nx, ny]):
                            seen.add((nx, ny))
                            stack.append((nx, ny))
            comps.append(comp)
    return comps


def tines(im):
    """The pitchfork's metal: the largest grey component (the eye whites are smaller)."""
    px = im.load()
    comps = [c for c in components(px, im.width, im.height, metal) if len(c) >= 250]
    return max(comps, key=len) if comps else []


def cut(im, pts):
    """Remove the tines and the ink lines that only outlined them."""
    px = im.load()
    gone = set(pts)
    for p in pts:
        px[p] = (0, 0, 0, 0)
    if not pts:
        return
    x0, x1 = min(p[0] for p in pts) - 3, max(p[0] for p in pts) + 3
    y0, y1 = min(p[1] for p in pts) - 3, max(p[1] for p in pts) + 3
    # ink between and around the tines: dark pixels in the tine box that touch no colour any more
    for _ in range(4):
        kill = []
        for y in range(max(0, y0), min(im.height, y1 + 1)):
            for x in range(max(0, x0), min(im.width, x1 + 1)):
                r, g, b, a = px[x, y]
                if not a or max(r, g, b) > 80:
                    continue
                coloured = 0
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        if 0 <= x + dx < im.width and 0 <= y + dy < im.height:
                            q = px[x + dx, y + dy]
                            if q[3] and max(q[:3]) > 80:
                                coloured += 1
                if coloured == 0:
                    kill.append((x, y))
        for p in kill:
            px[p] = (0, 0, 0, 0)
    # leftover outline bits of the tines float free now: keep only the figure itself
    blobs = components(px, im.width, im.height, lambda q: q[3] > 0)
    keep = max(blobs, key=len)
    for b in blobs:
        if b is not keep:
            for p in b:
                px[p] = (0, 0, 0, 0)


def head(im, tip, d, tones):
    """Paint a pickaxe head across the handle at tip; d points from the hands to the tip."""
    px = im.load()
    n = (-d[1], d[0])
    shape = {}
    L = 21
    for i in range(-L * 4, L * 4 + 1):
        t = i / 4
        # curved back towards the hands, pointed at both ends
        bend = (t * t) / 70
        r = 4.2 * (1 - (abs(t) / (L + 1)) ** 2.2) + 1.1
        c = (tip[0] + n[0] * t - d[0] * bend + d[0] * 2, tip[1] + n[1] * t - d[1] * bend + d[1] * 2)
        for yy in range(int(c[1] - r - 1), int(c[1] + r + 2)):
            for xx in range(int(c[0] - r - 1), int(c[0] + r + 2)):
                if (xx - c[0]) ** 2 + (yy - c[1]) ** 2 <= r * r:
                    # light from the top left: offset of the pixel from the centre line
                    lit = -(xx - c[0]) * 0.6 - (yy - c[1])
                    shape[(xx, yy)] = max(shape.get((xx, yy), -99), lit / max(r, 1))
    # collar where head and handle meet
    for yy in range(int(tip[1] - 5), int(tip[1] + 6)):
        for xx in range(int(tip[0] - 5), int(tip[0] + 6)):
            if (xx - tip[0]) ** 2 + (yy - tip[1]) ** 2 <= 20:
                shape.setdefault((xx, yy), -0.2)
    behind = {k for k in shape if 0 <= k[0] < im.width and 0 <= k[1] < im.height and px[k][3] == 0}
    for (x, y), lit in shape.items():
        # the head passes behind the face and body, only the collar sits on the handle
        if (x, y) in behind or (x - tip[0]) ** 2 + (y - tip[1]) ** 2 <= 20:
            col = tones[3] if lit > 0.75 else tones[2] if lit > 0.15 else tones[1] if lit > -0.55 else tones[0]
            px[x, y] = (*col, 255)
    for (x, y) in shape:  # ink outline outside the shape
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            q = (x + dx, y + dy)
            if q not in shape and 0 <= q[0] < im.width and 0 <= q[1] < im.height and px[q][3] == 0:
                px[q] = INK


def runs(vals):
    vals = sorted(vals)
    return 1 + sum(1 for a, b in zip(vals, vals[1:]) if b - a > 1)


def fork_axis(pts):
    """Handle direction and handle end of the fork: the prongs run along the handle, so lines
    across the handle cut several prongs; the crossbar end (one run) sits on the handle."""
    rows, cols = {}, {}
    for x, y in pts:
        rows.setdefault(y, []).append(x)
        cols.setdefault(x, []).append(y)
    r_runs = sum(runs(v) for v in rows.values()) / len(rows)
    c_runs = sum(runs(v) for v in cols.values()) / len(cols)
    lines, vertical = (rows, True) if r_runs >= c_runs else (cols, False)
    keys = sorted(lines)
    k = max(2, len(keys) // 4)
    lo = sum(runs(lines[i]) for i in keys[:k]) / k
    hi = sum(runs(lines[i]) for i in keys[-k:]) / k
    # base = the end with fewer runs (crossbar); d points from the base to the prong tips
    base = keys[:k] if lo < hi else keys[-k:]
    sign = 1 if lo < hi else -1
    bp = [p for p in pts if (p[1] if vertical else p[0]) in base]
    tip = (sum(p[0] for p in bp) / len(bp), sum(p[1] for p in bp) / len(bp))
    d = (0, sign) if vertical else (sign, 0)
    return d, tip


def leftmost(im, y, x_max=None):
    px = im.load()
    for x in range(im.width if x_max is None else x_max):
        if px[x, y][3] > 200:
            return x
    return None


def derive():
    manifest = json.load(open(os.path.join(HD, 'manifest.json')))
    meta = {}
    for name in FRAMES:
        src = Image.open(os.path.join(HD, name + '.png')).convert('RGBA')
        ax, ay = manifest[name]['ax'], manifest[name]['ay']
        base = Image.new('RGBA', (src.width + PAD * 2, src.height + PAD * 2))
        base.paste(src, (PAD, PAD))
        AX, AY = ax + PAD, ay + PAD
        pts = tines(base)
        bare = base.copy()
        cut(bare, pts)
        back = 'n_' in name
        # attach points (file px in the padded frame): shoulder line and hip line, behind the body
        sy, hy = AY - 74, AY - 40
        if back:
            xs = [x for x in range(bare.width) if bare.getpixel((x, sy))[3] > 200]
            bx = (min(xs) + max(xs)) // 2 if xs else AX
            meta_f = {'ax': AX, 'ay': AY, 'back': [bx, sy - 6], 'hip': [max(xs) - 2 if xs else AX + 20, hy], 'rear': True}
        else:
            meta_f = {'ax': AX, 'ay': AY, 'back': [(leftmost(bare, sy, AX) or AX - 30) + 8, sy - 8],
                      'hip': [(leftmost(bare, hy, AX) or AX - 28) + 4, hy], 'rear': False}
        meta[name] = meta_f
        base.save(os.path.join(DST, f'dig_gabel_{name[8:]}.png'), optimize=True)
        if not pts:
            for tier in TIERS:
                base.save(os.path.join(DST, f'dig_{tier}_{name[8:]}.png'), optimize=True)
            continue
        d, tip = fork_axis(pts)
        for tier, tones in TIERS.items():
            im = bare.copy()
            head(im, tip, d, tones)
            im.save(os.path.join(DST, f'dig_{tier}_{name[8:]}.png'), optimize=True)
    return meta


# ---------- basket and lantern (1x art, saved at 2x) ----------
def art(rows, pal):
    im = Image.new('RGBA', (len(rows[0]), len(rows)))
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch != '.':
                im.putpixel((x, y), (*pal[ch], 255))
    return im.resize((im.width * 2, im.height * 2), Image.NEAREST)


PAL = {'o': INK[:3], 'w': (110, 63, 28), 'W': (170, 112, 58), 'V': (214, 164, 100), 'e': (84, 54, 30),
       's': (88, 90, 100), 'S': (150, 154, 166), 'T': (210, 214, 222),
       'g': (150, 98, 24), 'G': (226, 172, 52), 'H': (255, 232, 150),
       'y': (255, 196, 80), 'Y': (255, 236, 160), 'Z': (255, 255, 230), 'r': (150, 40, 26)}


def basket(w, h):
    """Woven back basket (Kiepe), w x h art px, straps on the right edge."""
    rows = []
    for y in range(h):
        row = ''
        for x in range(w):
            inset = 1 if y > h * 0.6 else 0
            inset += 1 if y > h * 0.85 else 0
            if x < inset or x >= w - inset:
                row += '.'
            elif y == 0 or y == h - 1 or x == inset or x == w - 1 - inset:
                row += 'o'
            elif y <= 2:
                row += 'V' if y == 1 else 'W'
            else:
                row += ('V' if (x + y // 2) % 2 else 'W') if y % 2 else ('W' if (x + y // 2) % 2 else 'w')
        rows.append(row)
    return art(rows, PAL)


LANTERNS = {
    # tin candle lantern
    'laterne_1': ['..oo..', '.o..o.', '.oooo.', 'osTTso', 'oyYYyo', 'oyZYyo', 'osTTso', '.oooo.'],
    # iron lantern
    'laterne_2': ['...oo...', '..o..o..', '.oooooo.', 'osSTTSso', 'osyYYyso', 'osYZZYso', 'osyYYyso', 'osSTTSso', '.oooooo.', '..oooo..'],
    # brass lantern
    'laterne_3': ['....oo....', '...o..o...', '..oooooo..', '.oGHHHHGo.', 'ogoyYYYyogo'[:10], 'ogyYZZYygo', 'ogyZZZZygo', 'ogyYZZYygo', 'ogoyYYyogo', '.oGHHHHGo.', '..oooooo..', '...oooo...'],
}


def main():
    os.makedirs(DST, exist_ok=True)
    meta = derive()
    for i, (w, h) in enumerate([(14, 16), (17, 20), (20, 24)], 1):
        basket(w, h).save(os.path.join(DST, f'kiepe_{i}.png'), optimize=True)
    for k, rows in LANTERNS.items():
        art(rows, PAL).save(os.path.join(DST, f'{k}.png'), optimize=True)
    with open(os.path.join(DST, 'digger.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'))
    print(f'digger: {len(meta)} frames x 4 tools, basket and lantern sprites')


if __name__ == '__main__':
    main()
