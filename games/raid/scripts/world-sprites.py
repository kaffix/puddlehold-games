#!/usr/bin/env python3
"""World pieces of Raid as HerpDerp pixel art (ink outline #2b1a0e, light from the top left,
1x art grid, doubled with nearest neighbour). They replace everything engine/props.ts,
decor.ts, weapons.ts, thunderfx.ts and the effect code of render.ts used to draw with canvas
paths ("alle Grafik nur als Sprites, nichts per Code gezeichnet").

    python3 scripts/world-sprites.py        # writes src/assets/world/<key>.png + manifest.json

Reuses the Art helpers of pixel-sprites.py (same file in every Puddlehold game, not changed here).
Every sprite is anchored (manifest ax/ay, in sheet px) where the engine puts it: a prop on the
centre of its tile, the weapon on the grip, the bolt on the point of impact.
"""
import importlib.util
import json
import math
import os
import random

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('pixel_sprites', os.path.join(HERE, 'pixel-sprites.py'))
ps = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ps)
Art, mix, rgba, ramp, T, INK = ps.Art, ps.mix, ps.rgba, ps.ramp, ps.T, ps.INK
SS = ps.SS

OUT = os.path.join(HERE, '..', 'src', 'assets', 'world')
SPRITES = {}  # key -> (Art, ax, ay) in art px


def emit(key, art, ax, ay):
    SPRITES[key] = (art, ax, ay)


def pad(a, n=1):
    """Room for the outline on the grid edge; returns the padded art and its offset."""
    b = Art(a.w + 2 * n, a.h + 2 * n)
    b.im.paste(a.im, (n, n))
    return b


def finish(a, key, ax, ay, diag=True, outline=True):
    """Pads, outlines and emits; (ax, ay) are in the unpadded art."""
    b = pad(a)
    if outline:
        b.outline(diag=diag)
    emit(key, b, ax + 1, ay + 1)
    return b


# ---------------------------------------------------------------- iso geometry
# Tile iso: 64 px wide, 32 tall. N corner of the top diamond at (cx, ty); a block of height H
# stands with its south corner at the tile's south corner.

def face_at(u, v, H):
    """Which face the point (u, v) (relative to the N corner) is on: 'top', 'left', 'right' or None.
    Returns (face, s, t): s along the face (0..32), t down the face (0..H) or the top's depth."""
    # top diamond lifted by H
    vt = v + H
    if abs(u) / 32 + abs(vt - 16) / 16 <= 1:
        return 'top', u, vt
    if -32 <= u < 0:
        top = 16 + (u + 32) / 2 - H
        if top <= v < top + H:
            return 'left', u + 32, v - top
    if 0 <= u < 32:
        top = 32 - u / 2 - H
        if top <= v < top + H:
            return 'right', u, v - top
    return None, 0, 0


def block(H, pal, face_fn, top_fn=None, w=66):
    """Iso block: pal = {top, left, right (ramps)}; face_fn(face, s, t, rng) -> ramp key or colour."""
    cx = w // 2
    ty = 1
    h = ty + H + 32 + 1
    a = Art(w, h)
    for y in range(h):
        for x in range(w):
            f, s, t = face_at(x + 0.5 - cx, y + 0.5 - ty - H, H)
            if f is None:
                continue
            a.set(x, y, face_fn(f, s, t, x, y))
    return a, cx, ty + H + 16  # anchor: tile centre at the block's foot


# ---------------------------------------------------------------- soft glows (puzzle pieces, shrines)

def dither_disc(rx, ry, col, alphas):
    """Stepped glow: concentric bands with a checker dither on the band edges. No outline."""
    a = Art(int(rx * 2) + 2, int(ry * 2) + 2)
    cx, cy = a.w / 2, a.h / 2
    n = len(alphas)
    for y in range(a.h):
        for x in range(a.w):
            d = math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry)
            if d >= 1:
                continue
            band = min(n - 1, int(d * n))
            al = alphas[band]
            edge = (d * n) - band
            if edge > 0.7 and band + 1 < n and (x + y) % 2 == 0:
                al = alphas[band + 1]
            if al:
                a.set(x, y, (*col, al))
    return a


GLOWS = {
    'gold': (255, 220, 100), 'blue': (110, 200, 255), 'amber': (255, 200, 90), 'violet': (200, 120, 255),
    'green': (120, 255, 170), 'red': (255, 60, 60), 'purple': (180, 90, 255),
}


def glows():
    for name, col in GLOWS.items():
        a = dither_disc(26, 26, col, [90, 70, 52, 34, 18, 8])
        emit(f'glow_{name}', a, a.w / 2, a.h / 2)


# ---------------------------------------------------------------- thunderstorm (engine/thunderfx.ts)

BOLT_OUT = (36, 26, 60)
BOLT_GLOW = (159, 212, 255)
BOLT_CORE = (255, 251, 232)
SPARK = (255, 242, 122)


def jag(r, x0, y0, x1, y1, step, wander):
    n = max(2, round(abs(y1 - y0) / step))
    pts = [(x0, y0)]
    x = x0
    for i in range(1, n):
        k = i / n
        aim = x0 + (x1 - x0) * k
        x += (r.random() - 0.5) * wander * 2
        x += (aim - x) * 0.35
        pts.append((round(x), round(y0 + (y1 - y0) * k)))
    pts.append((x1, y1))
    return pts


def cells(pts):
    out = []
    for (xa, ya), (xb, yb) in zip(pts, pts[1:]):
        n = int(max(abs(xb - xa), abs(yb - ya))) + 1
        for i in range(n + 1):
            k = i / n
            out.append((round(xa + (xb - xa) * k), round(ya + (yb - ya) * k)))
    return out


BOLT_H, BOLT_HALF = 480, 40


def bolt(seed, thin):
    r = random.Random(seed)
    main = jag(r, round((r.random() - 0.5) * BOLT_H * 0.35 * 0.5), -BOLT_H, 0, 0, 5, 4)
    forks = []
    for _ in range(1 + int(r.random() * 2)):
        at = main[1 + int(r.random() * (len(main) * 0.75))]
        side = -1 if r.random() < 0.5 else 1
        ln = 10 + r.random() * 22
        end = (round(at[0] + side * ln * (0.6 + r.random() * 0.6)), round(at[1] + ln))
        forks.append(jag(r, at[0], at[1], end[0], end[1], 4, 2.5))
    a = Art(BOLT_HALF * 2 + 1, BOLT_H + 3)
    ox, oy = BOLT_HALF, BOLT_H

    def put(c, col, grow):
        for x, y in c:
            for dx in range(-grow, grow + 1):
                for dy in range(-grow, grow + 1):
                    a.set(ox + x + dx, oy + y + dy, col)

    fc = [cells(f) for f in forks]
    mc = cells(main)
    for f in fc:
        put(f, BOLT_OUT, 1)
    put(mc, BOLT_OUT, 1)
    for f in fc:
        put(f, BOLT_GLOW, 0)
    put(mc, BOLT_GLOW if thin else BOLT_CORE, 0)
    return a, ox, oy


def thunder():
    for v in range(4):
        for thin in (0, 1):
            a, ox, oy = bolt(v * 7919 + 11, thin)
            emit(f'bolt_{v}{"t" if thin else ""}', a, ox + 0.5, oy + 0.5)
    a = dither_disc(26, 13, (220, 240, 255), [70, 52, 36, 20, 9])
    emit('glow_strike', a, a.w / 2, a.h / 2)
    # sparks: ink square with a coloured 2x2 inside
    for name, col in (('spark_y', SPARK), ('spark_w', BOLT_CORE)):
        a = Art(4, 4)
        a.rect(0, 0, 3, 3, BOLT_OUT)
        a.rect(1, 1, 2, 2, col)
        emit(name, a, 2, 2)
    # scorch: blotchy iso ellipse of dark pixels, four shapes
    for v in range(4):
        r = random.Random(v * 31 + 5)
        a = Art(23, 11)
        for y in range(-5, 6):
            for x in range(-11, 12):
                d = (x / 11) ** 2 + (y / 5) ** 2
                if d > 1 or (d > 0.55 and r.random() < 0.5):
                    continue
                a.set(x + 11, y + 5, (26, 20, 32, 255))
        emit(f"scorch_{v}", a, 11, 5)
    for name, col in (('ember_a', (255, 154, 58)), ('ember_b', SPARK)):
        a = Art(1, 1)
        a.set(0, 0, col)
        emit(name, a, 0.5, 0.5)
    a = Art(2, 2)
    a.rect(0, 0, 1, 1, (108, 104, 120))
    emit('smoke_puff', a, 1, 1)


# ---------------------------------------------------------------- loot (engine/render.ts)

RARITY = {'common': (207, 211, 200), 'rare': (95, 179, 255), 'epic': (196, 123, 255), 'relic': (255, 179, 71)}


def loot():
    for name, col in RARITY.items():
        a = dither_disc(24, 12, col, [150, 130, 105, 80, 50, 24])
        emit(f'lootglow_{name}', a, a.w / 2, a.h / 2)
        if name == 'common':
            continue
        # beam: 12 wide, 140 tall, solid at the foot and fading upwards in steps
        a = Art(12, 140)
        for y in range(140):
            k = y / 139
            al = int(210 * k) // 30 * 30
            for x in range(12):
                edge = x in (0, 11)
                if al and not (edge and y % 2):
                    a.set(x, y, (*col, al if not edge else al // 2))
        emit(f'lootbeam_{name}', a, 6, 139.5)


# ---------------------------------------------------------------- fists and interface bits

FISTS = ['#b8642c', '#aab2bd', '#f1c39c', '#f4b09e', '#e9b38b', '#f0c7a0', '#7a5233', '#3c3a3d']


def fists():
    for hx in FISTS:
        base = tuple(int(hx[i:i + 2], 16) for i in (1, 3, 5))
        p = ramp(base)
        a = Art(7, 7)
        a.ellipse(3.5, 3.5, 3.4, 3.4, None, p)
        a.rect(2, 5, 4, 5, p['sh'])  # the curled fingers
        b = finish(a, f'fist_{hx[1:]}', 3.5, 3.5)


def twinkle():
    """Glint at the tip of a fully drawn arrow: a four-point star turning through four frames."""
    gold, white = (255, 246, 176), (255, 255, 255)
    for f, r in enumerate((4, 6, 5, 3)):
        a = Art(15, 15)
        c = 7
        for i in range(-r, r + 1):
            col = white if abs(i) <= 1 else gold
            a.set(c + i, c, col)
            a.set(c, c + i, col)
        a.rect(c - 1, c - 1, c + 1, c + 1, white)
        if f % 2:
            for d in (-2, 2):
                a.set(c + d, c + d, gold)
                a.set(c + d, c - d, gold)
        finish(a, f'twinkle_{f}', c, c)


TRAILS = ['5fb3ff', 'c47bff', 'ffb347', 'ff7a1e', '78c8ff', 'fff05a', 'ffffff']


def trails():
    """Arrow trail (head on the right, fades to the tail in steps), the air puff of a released
    bow and the ball of light at the tip of an upgraded strike."""
    for hx in TRAILS:
        col = tuple(int(hx[i:i + 2], 16) for i in (0, 2, 4))
        a = Art(40, 8)
        for x in range(40):
            al = int(230 * (x + 1) / 40) // 40 * 40 + 20
            for y in range(1, 7):
                if (x + y) % 2 == 0 and x < 12 and al < 100:
                    continue
                a.set(x, y, (*col, al))
            for y in (3, 4):
                if x > 8:
                    a.set(x, y, (255, 255, 255, min(255, al + 40)))
        emit(f'trail_{hx}', a, 39, 4)
    # air puff: two diverging strokes along +x, drawn rotated to the aim
    a = Art(40, 20)
    for sgn in (-1, 1):
        for x in range(4, 36):
            y = 10 + sgn * (3 + (x - 4) // 6)
            a.set(x, y, (255, 246, 220, 220))
            a.set(x, y + 1, (255, 246, 220, 140))
    emit('airpuff', a, 0, 10)
    # ball of light: ink rim, white core, 9 px
    a = Art(9, 9)
    a.ellipse(4.5, 4.5, 4.2, 4.2, (255, 255, 255, 255))
    b = pad(a)
    b.outline()
    emit('lightball', b, b.w / 2, b.h / 2)


def interface():
    # name tag of the world map: ink frame, brown board, gold top edge; 6 + 4 + 6 px, the middle
    # is stretched by the engine
    a = Art(16, 28)
    a.rect(0, 0, 15, 27, (20, 12, 6))
    a.rect(2, 2, 13, 25, (58, 34, 16))
    a.rect(2, 2, 13, 3, (242, 194, 48))
    a.rect(2, 24, 13, 25, (42, 24, 10))
    emit('nametag', a, 0, 0)
    for name, col in (('sel', (255, 243, 196)), ('open', (242, 194, 48))):
        g = dither_disc(26, 13, col, [150, 120, 80, 40])
        emit(f'stationglow_{name}', g, g.w / 2, g.h / 2)


# ---------------------------------------------------------------- floor and block pieces
# Stand-ins for the painted tile pictures (plate, spikes, fire jets, ice, arrow slits) while
# those load. Anchored on the tile centre like everything the engine places by tile.

def diamond(a, cx, cy, rx, ry, col):
    for y in range(a.h):
        for x in range(a.w):
            if abs(x + 0.5 - cx) / rx + abs(y + 0.5 - cy) / ry <= 1:
                a.set(x, y, col)


def slab(h, k, top, left, right):
    """Low iso slab on the tile centre, k of the tile wide, h px tall."""
    cx, cy = 33, 16 + 12
    a = Art(66, 40)
    for y in range(a.h):
        for x in range(a.w):
            u, v = (x + 0.5 - cx) / (32 * k), (y + 0.5 - cy) / (16 * k)
            if abs(u) + abs(v + h / (16 * k)) <= 1:
                a.set(x, y, top)
            elif abs(u) + abs(v) <= 1:
                a.set(x, y, left if u < 0 else right)
    return a, cx, cy


STONE = dict(top=(181, 173, 156), left=(143, 135, 120), right=(111, 104, 92), line=(78, 72, 63),
             hi=(214, 207, 190))


def stone_face(H, slit=None):
    def fn(face, s, t, x, y):
        if face == 'top':
            c = STONE['top']
            return STONE['hi'] if (s < -20 and t < 18) or (abs(s) + abs(t - 16) * 2 > 56) else c
        base = STONE['left'] if face == 'left' else STONE['right']
        row = int(t // 11)
        off = 8 if row % 2 else 0
        if int(t) % 11 == 0:
            return STONE['line']
        if int(s + off) % 16 == 0:
            return STONE['line']
        if t < 2:
            return STONE['hi'] if face == 'left' else STONE['top']
        if slit == face and 12 <= s <= 15 and H * 0.25 <= t <= H * 0.78:
            return (26, 18, 11)
        return base
    return fn


def floor_pieces():
    # pressure plate: grey slab, gold when pressed
    a, cx, cy = slab(4, 0.62, (163, 155, 138), (111, 104, 92), (90, 84, 74))
    for x, y in ((33, 24), (32, 24), (34, 24), (33, 23), (33, 25), (31, 24), (35, 24)):
        a.set(x, y, (143, 135, 120))
    finish(a, 'fb_plate_up', cx, cy)
    a, cx, cy = slab(1, 0.62, (216, 192, 112), (111, 104, 92), (90, 84, 74))
    for x, y in ((33, 27), (32, 27), (34, 27), (33, 26), (33, 28), (31, 27), (35, 27)):
        a.set(x, y, (255, 230, 128))
    finish(a, 'fb_plate_down', cx, cy)
    # spike plates (^) and fire-jet plates (*)
    for kind, base in (('spikes', (90, 84, 74)), ('fire', (58, 53, 48))):
        for on in (0, 1):
            a = Art(66, 56)
            cx, cy = 33, 40
            diamond(a, cx, cy, 24, 12, base)
            diamond(a, cx, cy, 24, 12, mix(base, (255, 250, 230), 0.12)) if False else None
            for i in (-1, 0, 1):
                for j in (-1, 0, 1):
                    x = int(cx + (i - j) * 9)
                    y = int(cy + (i + j) * 4.5)
                    if kind == 'spikes':
                        if on:
                            for dy in range(14):
                                w = 1 + (13 - dy) // 5 if dy > 3 else 0
                                a.set(x - w // 2, y - dy, (208, 214, 224))
                                if w:
                                    a.set(x - w // 2 + 1, y - dy, (160, 168, 184))
                            a.set(x, y - 13, (255, 255, 255))
                        else:
                            a.rect(x - 1, y, x + 1, y, (26, 18, 11))
                    else:
                        for d in range(-3, 4):
                            a.set(x + d, y + d // 2, (26, 18, 11))
            if kind == 'fire' and on:
                for y in range(a.h):
                    for x in range(a.w):
                        if abs(x + 0.5 - cx) / 17 + abs(y + 0.5 - cy) / 8.5 <= 1 and (x + y) % 2 == 0:
                            a.set(x, y, (255, 150, 40))
                for x, y in ((cx, cy - 6), (cx - 6, cy - 2), (cx + 6, cy - 3)):
                    for k in range(8):
                        a.set(x + (k % 2) - 1, y - k, (255, 112, 28))
                        a.set(x, y - k, (255, 216, 90))
            finish(a, f'fb_{kind}_{"on" if on else "off"}', cx, cy)
    # ice block
    def ice(face, s, t, x, y):
        if face == 'top':
            return (222, 246, 255)
        if t < 2:
            return (232, 250, 255)
        if face == 'left':
            return (255, 255, 255) if 4 <= (s + t) % 22 <= 5 else (140, 210, 255)
        return (255, 255, 255) if 4 <= (s - t) % 26 <= 5 else (100, 170, 230)
    a, ax, ay = block(40, None, ice)
    finish(a, 'fb_ice', ax, ay)
    # arrow slit blocks
    for key, side in (('slit_0', 'left'), ('slit_1', 'right')):
        a, ax, ay = block(44, None, stone_face(44, side))
        finish(a, f'fb_{key}', ax, ay)


# ---------------------------------------------------------------- write

def main():
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith('.png'):
            os.remove(os.path.join(OUT, f))
    glows()
    thunder()
    loot()
    fists()
    twinkle()
    trails()
    interface()
    floor_pieces()
    manifest = {}
    for key, (art, ax, ay) in SPRITES.items():
        big = art.im.resize((art.w * SS, art.h * SS), ps.Image.NEAREST)
        big.save(os.path.join(OUT, f'{key}.png'), optimize=True)
        manifest[key] = {'w': big.width, 'h': big.height, 'ax': round(ax * SS), 'ay': round(ay * SS), 'ss': SS}
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=1)
        f.write('\n')
    print(f'{len(SPRITES)} sprites -> {OUT}')


if __name__ == '__main__':
    main()
