#!/usr/bin/env python3
"""Construction stages and ruins for every faction building, derived from the finished sprite so
they match its HerpDerp art exactly.

    python3 scripts/site-stages.py

Writes site_<fac>_<type>_<0..3>.png and ruin_<fac>_<type>.png into client/assets/factions and
merges them into its manifest. Each output has the finished sprite's canvas size, so the client
fits it with the building's own FIT (assets.js copies the finished sprite's opaque box).
Stages: 0 staked plot with timber, 1 foundation and low walls, 2 walls in scaffolding,
3 roofed but still scaffolded. Ruins: walls broken off, charred, rubble on the plot.
"""
import json, os, random
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', 'client', 'assets')
OUT = os.path.join(ROOT, 'factions')
SHEETS = os.path.join(os.path.dirname(__file__), '..', 'art', 'sheets', 'raw')
SETS = ['lords', 'factions', 'rts', 'herpderp']  # client precedence
SPRITES = {
    'kingdom': {t: 'kd_' + t for t in ('hall', 'farm', 'barracks', 'workshop', 'tower')},
    'sultanate': {t: 'or_' + t for t in ('hall', 'farm', 'barracks', 'workshop', 'tower')},
    'shogunate': {t: 'jp_' + t for t in ('hall', 'farm', 'barracks', 'workshop', 'tower')},
}
# Must match FIT in client/js/render.js: sprite width / footprint width, art below the front corner.
FIT = {'hall': (1.08, 0.1), 'farm': (1.25, 0.1), 'barracks': (1.12, 0.12), 'workshop': (1.25, 0.12), 'tower': (0.62, 0.3)}
# The Kingdom keep's damaged and ruined states are drawn art (sheet-import.py keep_states), not derived.
PAINTED_STATES = {('kingdom', 'hall')}

INK = (24, 14, 16, 255)
DIRT, DIRT_D, DIRT_L = (150, 112, 70, 255), (118, 84, 52, 255), (178, 140, 92, 255)
STONE, STONE_D, STONE_L = (150, 146, 140, 255), (110, 106, 102, 255), (190, 186, 176, 255)
WOOD, WOOD_D, WOOD_L = (150, 98, 52, 255), (106, 66, 36, 255), (196, 140, 80, 255)
ROPE = (230, 214, 160, 255)


def load(key):
    for s in SETS:
        m = json.load(open(os.path.join(ROOT, s, 'manifest.json')))
        if key in m:
            return Image.open(os.path.join(ROOT, s, m[key].get('file') or key + '.png')).convert('RGBA'), m[key]
    raise KeyError(key)


class Art:
    """Draws on the 1x art grid; saved at 2x nearest like every HerpDerp sprite."""

    def __init__(self, w, h):
        self.a = np.zeros((h, w, 4), np.uint8)

    def px(self, x, y, c):
        if 0 <= x < self.a.shape[1] and 0 <= y < self.a.shape[0]:
            self.a[y, x] = c

    def rect(self, x0, y0, x1, y1, c):
        x0, x1 = max(0, x0), min(self.a.shape[1], x1)
        y0, y1 = max(0, y0), min(self.a.shape[0], y1)
        if x1 > x0 and y1 > y0:
            self.a[y0:y1, x0:x1] = c

    def outline(self):
        a = self.a[:, :, 3] > 0
        n = np.zeros_like(a)
        n[1:] |= a[:-1]; n[:-1] |= a[1:]; n[:, 1:] |= a[:, :-1]; n[:, :-1] |= a[:, 1:]
        self.a[n & ~a] = INK

    def over(self, other):
        m = other.a[:, :, 3] > 0
        self.a[m] = other.a[m]


def diamond(cx, cy, hw, hh):
    """Footprint mask test for art-grid point (x, y)."""
    return lambda x, y: abs(x - cx) / hw + abs(y - cy) / hh <= 1


def plot(w, h, cx, cy, hw, hh, rng, col=DIRT):
    """Dug earth on the footprint, speckled, outlined."""
    g = Art(w, h)
    inside = diamond(cx, cy, hw, hh)
    for y in range(int(cy - hh), int(cy + hh) + 1):
        for x in range(int(cx - hw), int(cx + hw) + 1):
            if inside(x, y):
                r = rng.random()
                g.px(x, y, DIRT_D if r < 0.12 else DIRT_L if r < 0.18 else col)
    g.outline()
    return g


def stake(g, x, y, hgt=6):
    g.rect(x, y - hgt, x + 2, y + 1, WOOD)
    g.px(x, y - hgt, WOOD_L)


def beam(g, x, y, length, rng):
    for i in range(length):
        g.px(x + i, y - i // 2, WOOD); g.px(x + i, y - i // 2 + 1, WOOD_D)


def stones(g, x, y, n, rng):
    for _ in range(n):
        sx, sy = x + rng.randint(-5, 5), y + rng.randint(-3, 3)
        g.rect(sx, sy, sx + 3, sy + 2, STONE); g.px(sx, sy, STONE_L)


def scaffold(g, mask_top, x0, x1, base, step, rng, poles=True):
    """Poles in front of the walls, planks along the current wall top and half way down."""
    xs = [x for x in range(max(0, x0), min(len(mask_top), x1)) if mask_top[x] is not None]
    if not xs:
        return
    n = max(2, step)
    picks = [xs[min(len(xs) - 1, int(i * (len(xs) - 1) / (n - 1)))] for i in range(n)]
    for x in picks:
        top = max(0, mask_top[x] - 4)
        if poles:
            g.rect(x, top, x + 2, base(x), WOOD)
            g.px(x, top, WOOD_L)
    # Planks follow the wall top, a few rows below it.
    for k, x in enumerate(xs):
        for y in (mask_top[x] + 3, (mask_top[x] + base(x)) // 2):
            g.px(x, y, WOOD_L if k % 7 else WOOD_D); g.px(x, y + 1, WOOD_D)


def build(fac, typ):
    full, m = load(SPRITES[fac][typ])
    # Art grid: the sprites are stored 2x.
    art = np.array(full.resize((full.width // 2, full.height // 2), Image.NEAREST))
    h, w = art.shape[:2]
    alpha = art[:, :, 3] > 0
    ys, xs = np.nonzero(alpha)
    bx0, bx1, by0, by1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    bw = bx1 - bx0
    fw, fb = FIT[typ]
    # Footprint diamond in art pixels, as render.js fitDraw places it.
    hw = bw / fw / 2
    hh = hw / 2
    cx = (bx0 + bx1) / 2
    front = by1 - fb * 2 * hh
    cy = front - hh
    rng = random.Random(f'{fac}-{typ}')

    def front_y(x):  # ground row of the footprint's front edges at column x
        return cy + hh * (1 - min(1, abs(x - cx) / hw))

    yy, xx = np.mgrid[0:h, 0:w]
    k = np.minimum(1, np.abs(xx - cx) / hw)
    gf = cy + hh * (1 - k)  # front edges of the footprint
    gb = cy - hh * (1 - k)  # back edges
    H = max(1, cy + hh - by0)
    hf = (gf - yy) / H

    def rising(level, jag=0):
        """The front of the building up to a level (0..1) above its front footprint edges;
        jag gives a broken, blocky top for ruins."""
        cut = np.full(w, float(level))
        if jag:
            for x0 in range(0, w, 5):
                cut[x0:x0 + 5] += rng.uniform(-jag, jag)
        if typ == 'tower':
            # Narrow enough to rise in level courses; the front-edge cut would leave a hollow shell.
            keep = alpha & (yy >= by1 - cut[None, :] * (by1 - by0))
        else:
            keep = alpha & (hf <= cut[None, :])
        g = Art(w, h)
        g.a[keep] = art[keep]
        tops = [None] * w
        for x in range(w):
            col = np.nonzero(keep[:, x])[0]
            if col.size:
                tops[x] = int(col.min())
        return g, keep, tops

    # Wall colour: the building's own base course.
    low = art[alpha & (hf >= 0) & (hf <= 0.12)][:, :3].astype(float)
    mx, mn = low.max(axis=1), low.min(axis=1)
    plain = low[((mx - mn) / np.maximum(1, mx) < 0.45) & (mx > 70)]  # no banners, no ink
    wall = np.median(plain, axis=0) if len(plain) else np.array(STONE[:3], float)

    def back_walls(level, keep):
        """The back walls are hidden behind the facade in the finished art, so they are laid in
        plain courses of the building's wall colour along the back footprint edges."""
        g = Art(w, h)
        inside = (k < 0.97) & (yy <= gb) & (yy >= gb - min(level, 0.1) * H) & ~keep
        row = (gb - yy).astype(int)
        course = row % 4 == 0
        joint = (xx + (row // 4) * 3) % 7 == 0
        g.a[inside] = tuple(int(v) for v in wall) + (255,)
        g.a[inside & (course | joint)] = tuple(int(v) for v in wall * 0.78) + (255,)
        top = inside & ~np.roll(inside, 1, axis=0)
        g.a[top] = tuple(int(min(255, v * 1.15)) for v in wall) + (255,)
        return g

    def base_y(x):
        return int(front_y(x))

    # Foundation colour: the building's own base, a bit darker.
    low = alpha & (hf >= 0) & (hf <= 0.08)
    base = np.median(art[low][:, :3], axis=0) if low.any() else np.array(STONE[:3])
    floor = tuple(int(v) for v in (base * 0.5 + np.array(STONE[:3]) * 0.5) * 0.7) + (255,)

    out = {}
    # 0: staked plot with a timber pile.
    g = plot(w, h, cx, cy, hw * 0.96, hh * 0.96, rng)
    for (px, py) in ((cx - hw * 0.9, cy), (cx + hw * 0.9 - 2, cy), (cx, cy - hh * 0.9), (cx, cy + hh * 0.9)):
        stake(g, int(px), int(py))
    for i in range(3):
        beam(g, int(cx - hw * 0.35), int(cy + hh * 0.25) - i * 2, int(hw * 0.5), rng)
    stones(g, int(cx + hw * 0.3), int(cy + hh * 0.2), 5, rng)
    g.outline()
    out[0] = g
    # 1: foundation and the lowest walls. 2: walls half up. 3: upper floors, roof still open.
    n_poles = 2 if typ == 'tower' else 4 if typ == 'farm' else 6
    levels = ((1, 0.2), (2, 0.48), (3, 0.76)) if typ == 'tower' else ((1, 0.08), (2, 0.3), (3, 0.6))
    for st, level in levels:
        # A tower is much narrower than its footprint: no floor slab, it would show as a lid.
        g = plot(w, h, cx, cy, hw * 0.96, hh * 0.96, rng, col=floor) if typ != 'tower' else Art(w, h)
        b, keep, tops = rising(level)
        if typ != 'tower':  # a tower is narrower than its footprint; no walls round the plot
            g.over(back_walls(level, keep))
        g.over(b)
        if st > 1:
            sc = Art(w, h)
            scaffold(sc, tops, int(cx - hw), int(cx + hw), base_y, n_poles, rng)
            sc.outline()
            g.over(sc)
        else:
            stones(g, int(cx - hw * 0.5), int(cy + hh * 0.5), 4, rng)
            for i in range(2):
                beam(g, int(cx + hw * 0.1), int(cy + hh * 0.55) - i * 2, int(hw * 0.4), rng)
        g.outline()
        out[st] = g
    # Damaged: soot, cracks and knocked-out bits of the top; fire and smoke are drawn live.
    g = Art(w, h)
    g.a[alpha] = art[alpha]
    ys_, xs_ = np.nonzero(alpha & (yy < by0 + (by1 - by0) * 0.7))
    for _ in range(6):
        i = rng.randrange(len(ys_))
        r = bw * rng.uniform(0.07, 0.12)
        d = ((xx - xs_[i]) ** 2 + ((yy - ys_[i]) * 1.4) ** 2) ** 0.5
        blob = alpha & (d < r * (0.8 + 0.4 * np.sin(xx * 1.7 + yy * 2.3) ** 2))
        g.a[blob, :3] = (g.a[blob, :3] * 0.42).astype(np.uint8)
    bright = alpha & (art[:, :, :3].mean(axis=2) > 120)
    by_, bx_ = np.nonzero(bright)
    for _ in range(max(6, int(bw / 20))):
        i = rng.randrange(len(by_))
        x, y = int(bx_[i]), int(by_[i])
        for _ in range(rng.randint(8, 18)):
            for dx in (0, 1):
                if 0 <= y < h and 0 <= x + dx < w and alpha[y, x + dx]:
                    g.a[y, x + dx] = INK
            x += rng.choice((-1, 0, 1)); y += 1
    tops = [int(np.nonzero(alpha[:, x])[0].min()) if alpha[:, x].any() else None for x in range(w)]
    for _ in range(5):
        x0 = rng.randrange(bx0 + 4, max(bx0 + 5, bx1 - 10))
        depth = rng.randint(5, 9)
        for x in range(x0, min(w, x0 + rng.randint(4, 8))):
            if tops[x] is not None:
                g.a[tops[x]:tops[x] + depth + rng.randint(-1, 1), x] = 0
    for _ in range(3):
        stones(g, int(rng.uniform(cx - hw * 0.6, cx + hw * 0.6)), int(cy + hh * rng.uniform(0.4, 0.8)), 2, rng)
    g.outline()
    out['dmg'] = g
    # Ruin: broken walls, charred, rubble.
    g = plot(w, h, cx, cy, hw * 0.96, hh * 0.96, rng, col=DIRT_D) if typ != 'tower' else Art(w, h)
    b, keep, _ = rising(0.2 if typ != 'tower' else 0.25, jag=0.04)
    if typ != 'tower':
        bw_ = back_walls(0.07, keep)
        # Knock gaps into the back walls.
        for x0 in range(0, w, 6):
            if rng.random() < 0.4:
                bw_.a[:, x0:x0 + 6] = 0
        g.over(bw_)
    for layer in (g, b):
        m_ = layer.a[:, :, 3] > 0
        px = layer.a[m_].astype(np.float32)
        grey = px[:, :3].mean(axis=1, keepdims=True)
        px[:, :3] = (px[:, :3] * 0.45 + grey * 0.35) * 0.75
        layer.a[m_] = px.astype(np.uint8)
    g.over(b)
    for _ in range(int(hw * 0.5)):
        x = rng.uniform(cx - hw * 0.8, cx + hw * 0.8)
        y = rng.uniform(cy - hh * 0.2, cy + hh * 0.8)
        if diamond(cx, cy, hw, hh)(x, y):
            stones(g, int(x), int(y), 1, rng)
    for _ in range(3):
        beam(g, int(rng.uniform(cx - hw * 0.6, cx)), int(rng.uniform(cy, cy + hh * 0.6)), int(hw * 0.35), rng)
    g.outline()
    out['ruin'] = g
    return out, m


def save(g, key, m, man):
    im = Image.fromarray(g.a, 'RGBA')
    big = im.resize((im.width * 2, im.height * 2), Image.NEAREST)
    big.quantize(64, method=Image.Quantize.FASTOCTREE).save(os.path.join(OUT, key + '.png'), optimize=True)
    man[key] = {'w': big.width, 'h': big.height, 'ax': m['ax'], 'ay': m['ay'], 'left': False, 'ss': 2, 'ss0': 2}


def main():
    mpath = os.path.join(OUT, 'manifest.json')
    man = json.load(open(mpath))
    for fac in SPRITES:
        # Hand-painted stages and ruins (sheet-import.py sites) win over derived ones.
        painted = os.path.exists(os.path.join(SHEETS, f'sites_{fac}.png'))
        for typ in SPRITES[fac]:
            out, m = build(fac, typ)
            if not painted:
                for st in range(4):
                    save(out[st], f'site_{fac}_{typ}_{st}', m, man)
            if (fac, typ) not in PAINTED_STATES:
                save(out['dmg'], f'dmg_{fac}_{typ}', m, man)
                if not painted:
                    save(out['ruin'], f'ruin_{fac}_{typ}', m, man)
    json.dump(man, open(mpath, 'w'), indent=1)
    print('ok', len([k for k in man if k.startswith(('site_', 'ruin_', 'dmg_'))]), 'site/damage/ruin sprites')


if __name__ == '__main__':
    main()
