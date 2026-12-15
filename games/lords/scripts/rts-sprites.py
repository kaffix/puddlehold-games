#!/usr/bin/env python3
"""Generates the RTS sprite set (Kingdom extras, the oriental "Sultanate" and the Japanese
"Shogunate" faction).

    python3 scripts/rts-sprites.py            # writes client/assets/rts/*.png + manifest.json

Everything is derived from client/assets/herpderp/*.png.  Those sheets are drawn at 2x
(each art pixel is a 2x2 block), so all work happens on the half-resolution art grid and
is scaled back with nearest-neighbour only: no blur, the pixel grid and the dark outline
survive.  Sultanate recolours are done by luminance ramps on colour-range masks (skin and
outline are never touched); head-gear is rebuilt per frame from the colour-detected hat.

Units get <key>_idle (portrait) plus idle1..4, walk1..8, attack1..6, hit1..2 and dead1..5/6;
in-between frames are posed (feet stepped, body bobbed/leaned/rotated), never blended.  Frames
missing from the trimmed local HerpDerp copy (hit*) are read from ../siege (HERPDERP_FULL).
"""
import json, os, sys, math
from collections import deque
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'client/assets/herpderp')
OUT = os.path.join(ROOT, 'client/assets/rts')
SRC_MAN = json.load(open(os.path.join(SRC, 'manifest.json')))
# The shipped HerpDerp copy is trimmed to what the client loads; hit frames and other extras
# come from the full Siege set (override with HERPDERP_FULL).
FULL = os.environ.get('HERPDERP_FULL', os.path.join(os.path.dirname(ROOT), 'siege/client/assets/herpderp'))
FULL_MAN = json.load(open(os.path.join(FULL, 'manifest.json'))) if os.path.exists(os.path.join(FULL, 'manifest.json')) else {}

OUTLINE = (24, 14, 16)

# ---------------------------------------------------------------- basics
class Spr:
    """Half-resolution sprite: rgb uint8 HxWx3, a bool HxW, anchor in art pixels."""
    def __init__(self, rgb, a, ax, ay):
        self.rgb, self.a, self.ax, self.ay = rgb, a, ax, ay
    def copy(self):
        return Spr(self.rgb.copy(), self.a.copy(), self.ax, self.ay)
    @property
    def h(self): return self.a.shape[0]
    @property
    def w(self): return self.a.shape[1]

def load(key, pad=0):
    """Half-res sprite; `pad` art pixels of empty room on every side (for overlays that stick out)."""
    if key in SRC_MAN: d, m = SRC, SRC_MAN[key]
    elif key in FULL_MAN: d, m = FULL, FULL_MAN[key]
    else: sys.exit('missing HerpDerp source %s (set HERPDERP_FULL to the siege herpderp folder)' % key)
    im = Image.open(os.path.join(d, key + '.png')).convert('RGBA')
    arr = np.array(im)[::2, ::2]
    if pad: arr = np.pad(arr, ((pad, pad), (pad, pad), (0, 0)))
    return Spr(arr[..., :3].copy(), arr[..., 3] > 127, m['ax'] // 2 + pad, m['ay'] // 2 + pad)

def to_rgba(s):
    out = np.zeros((s.h, s.w, 4), np.uint8)
    out[..., :3] = s.rgb
    out[..., 3] = np.where(s.a, 255, 0)
    out[~s.a, :3] = 0
    return out

def hsv(rgb):
    f = rgb.astype(np.float32) / 255
    mx, mn = f.max(2), f.min(2)
    d = mx - mn
    r, g, b = f[..., 0], f[..., 1], f[..., 2]
    h = np.zeros_like(mx)
    nz = d > 1e-6
    m = nz & (mx == r); h[m] = ((g - b)[m] / d[m]) % 6
    m = nz & (mx == g); h[m] = (b - r)[m] / d[m] + 2
    m = nz & (mx == b); h[m] = (r - g)[m] / d[m] + 4
    s = np.where(mx > 0, d / np.maximum(mx, 1e-6), 0)
    return h * 60, s, mx

def lum(rgb):
    f = rgb.astype(np.float32)
    return (0.3 * f[..., 0] + 0.59 * f[..., 1] + 0.11 * f[..., 2]) / 255

def shift(m, dx, dy):
    o = np.zeros_like(m)
    H, W = m.shape
    ys, yd = (slice(max(-dy, 0), H - max(dy, 0)), slice(max(dy, 0), H - max(-dy, 0)))
    xs, xd = (slice(max(-dx, 0), W - max(dx, 0)), slice(max(dx, 0), W - max(-dx, 0)))
    o[yd, xd] = m[ys, xs]
    return o

N4 = [(1, 0), (-1, 0), (0, 1), (0, -1)]
N8 = N4 + [(1, 1), (1, -1), (-1, 1), (-1, -1)]

def dilate(m, n=1, nb=N4):
    for _ in range(n):
        o = m.copy()
        for dx, dy in nb: o |= shift(m, dx, dy)
        m = o
    return m

def erode(m, n=1):
    return ~dilate(~m, n)

def comps(mask, conn=8):
    """Connected components -> (labels, count)."""
    nb = N8 if conn == 8 else N4
    lab = np.zeros(mask.shape, np.int32)
    H, W = mask.shape
    n = 0
    for y, x in zip(*np.nonzero(mask)):
        if lab[y, x]: continue
        n += 1
        lab[y, x] = n
        q = deque([(y, x)])
        while q:
            cy, cx = q.popleft()
            for dx, dy in nb:
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < H and 0 <= nx < W and mask[ny, nx] and not lab[ny, nx]:
                    lab[ny, nx] = n
                    q.append((ny, nx))
    return lab, n

def bbox(m):
    ys, xs = np.nonzero(m)
    if len(ys) == 0: return None
    return xs.min(), ys.min(), xs.max(), ys.max()

def hexc(c):
    return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) if isinstance(c, str) else tuple(c)

def ramp_map(s, mask, stops, lo=None, hi=None, src=None):
    """Recolour masked pixels through a colour ramp indexed by their luminance
    (lo/hi default to the 4th/96th percentile of the masked pixels so shading is kept)."""
    stops = [hexc(c) for c in stops]
    if not mask.any(): return
    L = lum((s if src is None else src).rgb)
    if lo is None: lo = np.percentile(L[mask], 4)
    if hi is None: hi = np.percentile(L[mask], 96)
    if hi - lo < 0.08: hi = lo + 0.08
    t = np.clip((L - lo) / (hi - lo), 0, 1) * (len(stops) - 1)
    i = np.minimum(t.astype(int), len(stops) - 2)
    f = (t - i)[..., None]
    st = np.array(stops, np.float32)
    col = st[i] * (1 - f) + st[i + 1] * f
    s.rgb[mask] = np.clip(col[mask], 0, 255).astype(np.uint8)

def is_dark(rgb, thr=0.2):
    return lum(rgb) < thr

def outline_pass(s, color=OUTLINE, protect=None, only=None):
    """Transparent pixels touching the sprite (4-neighbour) become outline
    (`only`: restrict to the neighbourhood of that mask, so repeated calls don't thicken old edges)."""
    ring = dilate(s.a) & ~s.a
    if only is not None: ring &= dilate(only, 1)
    if protect is not None: ring &= ~protect
    s.rgb[ring] = color
    s.a = s.a | ring

def save_png(im, path, palette):
    """Unit frames go out as indexed PNG when they have <= 255 colours (lossless, ~half the bytes)."""
    if palette:
        a = np.array(im)
        flat = a.reshape(-1, 4).copy()
        flat[flat[:, 3] == 0] = 0
        cols, idx = np.unique(flat, axis=0, return_inverse=True)
        if len(cols) <= 256:
            if not (cols[0] == 0).all():
                cols = np.vstack([np.zeros((1, 4), np.uint8), cols]); idx = idx + 1
            p = Image.fromarray(idx.reshape(a.shape[:2]).astype(np.uint8), 'P')
            p.putpalette(cols[:, :3].astype(np.uint8).tobytes())
            p.save(path, optimize=True, transparency=bytes(cols[:, 3].astype(np.uint8)))
            return
    im.save(path, optimize=True)

def save(s, key, man, ax=None, ay=None, palette=False):
    """Crop to content (+1px margin), scale 2x nearest, register in manifest."""
    a = s.a
    x0, y0, x1, y1 = bbox(a)
    x0, y0 = max(x0 - 1, 0), max(y0 - 1, 0)
    x1, y1 = min(x1 + 1, s.w - 1), min(y1 + 1, s.h - 1)
    ax = s.ax if ax is None else ax
    ay = s.ay if ay is None else ay
    rgba = to_rgba(s)[y0:y1 + 1, x0:x1 + 1]
    im = Image.fromarray(rgba, 'RGBA').resize((rgba.shape[1] * 2, rgba.shape[0] * 2), Image.NEAREST)
    save_png(im, os.path.join(OUT, key + '.png'), palette)
    man[key] = {'w': im.width, 'h': im.height, 'ax': int((ax - x0) * 2), 'ay': int((ay - y0) * 2),
                'left': False, 'ss': 2.0, 'ss0': 2}


# ---------------------------------------------------------------- masks / morphology
def open_oct(m, r):
    """Morphological opening with an octagon-ish element (alternating N4/N8)."""
    x = m
    for i in range(r): x = ~dilate(~x, 1, N4 if i % 2 == 0 else N8)
    for i in range(r): x = dilate(x, 1, N4 if i % 2 == 0 else N8)
    return x & m

def big_comps(mask, minsize, conn=4):
    lab, n = comps(mask, conn)
    out = np.zeros_like(mask)
    for i in range(1, n + 1):
        c = lab == i
        if c.sum() >= minsize: out |= c
    return out

def skin_mask(s):
    h, sa, v = hsv(s.rgb)
    return s.a & (h >= 10) & (h <= 32) & (sa >= 0.2) & (sa <= 0.7) & (v >= 0.6)

def face_center(s, near):
    """Centre of the skin blob (>=30px) closest to point `near` (face, not hands)."""
    lab, n = comps(skin_mask(s), 8)
    best, bd = None, 1e9
    for i in range(1, n + 1):
        ys, xs = np.nonzero(lab == i)
        if len(ys) < 30: continue
        c = (xs.mean(), ys.mean())
        d = math.hypot(c[0] - near[0], c[1] - near[1])
        if d < bd: bd, best = d, c
    return best

def disc(m, cx, cy, r):
    yy, xx = np.mgrid[:m.shape[0], :m.shape[1]]
    return (xx - cx) ** 2 + (yy - cy) ** 2 <= r * r + 0.5

def replace_headgear(s, hat, r_open, stops, band=None, band_w=3, fold=True, finial=None, bump=3, bump_stops=None, fringe=False, synth=None):
    """Swap the detected hat for a turban: keep the thick part of the hat (opening drops
    brims/feathers), recolour it, add fold lines, a band and a small top knot."""
    if hat.sum() < 20: return
    if fringe:      # chroma-key leftovers (pink/violet) hugging the hat
        h_, s_, v_ = hsv(s.rgb)
        hat = hat | (dilate(hat, 3) & s.a & ((h_ >= 270) | (h_ < 10)) & (s_ > 0.2))
    if synth:   # build the turban as an ellipse resting on the visible skin of the face
        hy, hx = np.nonzero(hat)
        hc = (hx.mean(), hy.mean())
        fc0 = face_center(s, hc)
        sk = skin_mask(s)
        lab0, n0 = comps(sk, 8)
        fl = lab0[int(round(fc0[1])), int(round(fc0[0]))] if fc0 else 0
        if fl == 0 and fc0:
            d = [(math.hypot(x - fc0[0], y - fc0[1]), i) for i in range(1, n0 + 1) for y, x in [np.nonzero(lab0 == i)[0].mean() and (np.nonzero(lab0 == i)[0].mean(), np.nonzero(lab0 == i)[1].mean())]]
            fl = min(d)[1]
        face = lab0 == fl
        fy, fx = np.nonzero(face)
        up0 = np.array(hc) - np.array(fc0); up0 /= max(np.hypot(*up0), 1e-3)
        if abs(up0[1]) < 0.5: up0 = np.array([0.0, -1.0]) if up0[1] <= 0 else up0   # keep it roughly upright
        pr = (fx - fc0[0]) * up0[0] + (fy - fc0[1]) * up0[1]
        pu = (fx - fc0[0]) * -up0[1] + (fy - fc0[1]) * up0[0]
        Rr = synth * (pu.max() - pu.min() + 1) / 2
        ctr = np.array(fc0) + up0 * (pr.max() + Rr * 0.55)
        yy, xx = np.mgrid[:s.h, :s.w]
        tt = (xx - ctr[0]) * up0[0] + (yy - ctr[1]) * up0[1]
        uu = (xx - ctr[0]) * -up0[1] + (yy - ctr[1]) * up0[0]
        K = (uu / Rr) ** 2 + (tt / (Rr * 0.8)) ** 2 <= 1.0
        K &= ~(sk & (tt < -Rr * 0.1))      # never cover skin below the turban's lower third
        hat = hat | K
    else:
        K = open_oct(hat, r_open)
    if K.sum() < 20: K = hat
    lab, n = comps(K, 8)                       # keep the biggest blob only
    if n > 1:
        sizes = [(lab == i).sum() for i in range(1, n + 1)]
        K = lab == (1 + int(np.argmax(sizes)))
    E = hat & ~K
    src = s.copy()
    s.a[E] = False
    # drop outline fragments that lost the hat they belonged to
    near = dilate(E, 3)
    for _ in range(3):
        dark = s.a & is_dark(s.rgb) & near
        has_col = np.zeros_like(s.a)
        col = s.a & ~is_dark(s.rgb)
        for dx, dy in N8: has_col |= shift(col, dx, dy)
        s.a &= ~(dark & ~has_col)
    # stray scraps (hat shading the colour mask missed) near the cut
    lab, n = comps(s.a, 8)
    for i in range(1, n + 1):
        c = lab == i
        if c.sum() < 110 and not (c & K).any() and (c & dilate(E, 5)).any(): s.a &= ~c
    ys, xs = np.nonzero(K)
    cen = (xs.mean(), ys.mean())
    fc = face_center(s, cen)
    up = np.array([0.0, -1.0]) if fc is None else np.array(cen) - np.array(fc)
    nrm = np.hypot(*up)
    up = np.array([0.0, -1.0]) if nrm < 1e-3 else up / nrm
    yy, xx = np.mgrid[:s.h, :s.w]
    tproj = (xx - cen[0]) * up[0] + (yy - cen[1]) * up[1]
    uproj = (xx - cen[0]) * -up[1] + (yy - cen[1]) * up[0]
    tmin, tmax = tproj[K].min(), tproj[K].max()
    ramp_map(s, K, stops, src=src)
    if fold:
        ph = (uproj * 0.9 + tproj * 1.1)
        lines = K & ((np.floor(ph / 3.2) % 3) == 0) & (tproj > tmin + band_w)
        s.rgb[lines] = (s.rgb[lines].astype(np.float32) * 0.82).astype(np.uint8)
    if band is not None:
        B = K & (tproj < tmin + band_w)
        ramp_map(s, B, band, src=src)
    # top knot
    if bump:
        px, py = cen[0] + up[0] * (tmax - 0.5), cen[1] + up[1] * (tmax - 0.5)
        D = disc(s.a, px, py, bump) & ~K
        D &= ~skin_mask(s)
        s.rgb[D] = hexc((bump_stops or stops)[len(bump_stops or stops) // 2 + (0 if len(stops) < 3 else 0)])
        s.a |= D
        K = K | D
        if finial is not None:
            F = disc(s.a, px + up[0] * (bump + 0.5), py + up[1] * (bump + 0.5), 1.2) & ~K
            s.rgb[F] = hexc(finial); s.a |= F
    outline_pass(s)
    return K


# ---------------------------------------------------------------- Sultanate units
GREEN = ['#0b3a22', '#1a7a45', '#46bd78']
TEAL = ['#0a4a52', '#16a095', '#7fe6d6']
CREAM = ['#a39a78', '#e8dfbc', '#fffcec']
SAND = ['#8a6a3a', '#cfae6e', '#f2dfa4']
GOLD = ['#8a5a10', '#e8a820', '#ffe46a']
RED = ['#5a1018', '#b02a2a', '#e86a50']
TERRA = ['#6a2a14', '#b9552c', '#e58a52']

def hue_ranges(s):
    h, sa, v = hsv(s.rgb)
    return h, sa, v

def u_worker(s):
    h, sa, v = hsv(s.rgb)
    hat = big_comps(s.a & (h >= 35) & (h <= 65) & (sa > 0.45) & (v > 0.5), 12, 8)
    src = s.copy()
    # tunic: pale linen -> earthy sand with a teal-ish dye on the sleeves is overkill; warm it up
    tun = s.a & ~hat & (sa < 0.4) & (sa > 0.12) & (v > 0.55) & (h >= 25) & (h <= 60)
    ramp_map(s, tun, ['#8c6c44', '#cf9f62', '#f1d596'], src=src)
    replace_headgear(s, hat, 3, CREAM, band=['#6a4a20', '#b88a3a', '#e8c060'], fringe=True)
    return s

def lk_hat(s):
    h, sa, v = hsv(s.rgb)
    m = s.a & ((h >= 200) | (h < 14)) & (sa > 0.3) & (v > 0.2) & ~skin_mask(s)
    lab, n = comps(m, 4)
    sizes = [(lab == i).sum() for i in range(1, n + 1)]
    hat = lab == (1 + int(np.argmax(sizes)))
    white = s.a & (sa < 0.25) & (v > 0.45) & ~is_dark(s.rgb)
    skin = dilate(skin_mask(s), 2)
    wl, wn = comps(white, 8)
    near = dilate(hat, 5)
    for i in range(1, wn + 1):
        c = wl == i
        if c.sum() >= 60 and (c & near).any(): hat |= dilate(c, 2) & s.a & (sa < 0.35) & ~skin
    return hat, m

def u_footman(s):
    hat, m = lk_hat(s)
    h, sa, v = hsv(s.rgb)
    broad = m & ~hat
    blue = broad & (h >= 200) & (h < 290)
    red = broad & ~blue
    src = s.copy()
    ramp_map(s, red, GREEN, src=src)
    ramp_map(s, blue, CREAM, src=src)
    replace_headgear(s, hat, 3, ['#b9b49c', '#f2ecd8', '#ffffff'], band=GREEN, finial='#ffd23c')
    return s


def comp_containing(mask, probe, conn=4):
    lab, n = comps(mask, conn)
    ids = np.unique(lab[probe & (lab > 0)])
    if len(ids) == 0: return np.zeros_like(mask)
    cnt = [(lab == i).sum() for i in ids]
    return lab == ids[int(np.argmax(cnt))]

def u_archer(s):
    """Poacher: the brown hood becomes a sand keffiyeh with a dark agal ring; olive clothes -> turquoise."""
    h, sa, v = hsv(s.rgb)
    src = s.copy()
    brown = s.a & (h >= 12) & (h <= 40) & (sa > 0.35) & (v > 0.18) & (v < 0.62) & ~skin_mask(s)
    lab, n = comps(brown, 4)
    # the hood+cloak is the largest brown blob that is not a boot/bow: take the largest one
    sizes = [(lab == i).sum() for i in range(1, n + 1)]
    hood = lab == (1 + int(np.argmax(sizes)))
    ramp_map(s, hood, ['#8a7048', '#d6c08a', '#fff4cc'], src=src)
    # agal: dark double ring along the hood's outer top rim
    yy, xx = np.mgrid[:s.h, :s.w]
    ys, xs = np.nonzero(hood)
    cen = (xs.mean(), ys.mean())
    fc = face_center(s, cen)
    up = np.array([0.0, -1.0]) if fc is None else np.array(cen) - np.array(fc)
    nr = np.hypot(*up); up = np.array([0.0, -1.0]) if nr < 1e-3 else up / nr
    tp = (xx - cen[0]) * up[0] + (yy - cen[1]) * up[1]
    olive = s.a & ~hood & (h >= 45) & (h <= 120) & (sa > 0.15)
    ramp_map(s, olive, TEAL, src=src)
    return s

def u_healer(s):
    """Nostradamus: wizard hat -> white turban, blue robe + orb -> teal."""
    h, sa, v = hsv(s.rgb)
    src = s.copy()
    blue = s.a & (h >= 200) & (h <= 270) & (sa > 0.3) & (v > 0.18)
    lab, n = comps(blue, 4)
    sizes = [(lab == i).sum() for i in range(1, n + 1)]
    order = np.argsort(sizes)[::-1]
    # hat = blue blob that touches yellow stars/moons, else the second biggest
    yellow = s.a & (h >= 38) & (h <= 62) & (sa > 0.6) & (v > 0.7)
    hat = None
    for i in order[:3]:
        c = lab == (i + 1)
        if (dilate(c, 2) & yellow).sum() >= 3: hat = c; break
    if hat is None: hat = lab == (order[0] + 1)
    stars = dilate(hat, 1) & yellow
    hat = hat | stars | (dilate(hat, 2) & blue) | (dilate(stars, 1) & s.a & ~skin_mask(s) & (sa > 0.2) & ((h >= 190) | (h < 62)))
    robe = blue & ~hat
    orb = robe & (v > 0.7)
    ramp_map(s, robe, ['#0c3c4a', '#15877f', '#6fd6c8'], src=src)
    replace_headgear(s, hat, 3, ['#b9b49c', '#f4efe0', '#ffffff'], band=TEAL, finial='#ffd23c', synth=1.2)
    return s


def crescent(s, cx, cy, r, color=(255, 214, 60), edge=(176, 120, 20)):
    """Gold crescent (opening to the right) with a darker rim, painted on the art grid."""
    yy, xx = np.mgrid[:s.h, :s.w]
    outer = (xx - cx) ** 2 + (yy - cy) ** 2 <= r * r + 0.3
    inner = (xx - cx - r * 0.55) ** 2 + (yy - cy) ** 2 <= (r * 0.82) ** 2
    cr = outer & ~inner
    s.rgb[cr] = edge
    core = cr & ~dilate(~cr, 1)
    s.rgb[core] = color
    s.a |= cr
    return cr

def u_knight(s):
    """Raubritter -> Mamluk heavy cavalry: red cross shield -> green shield with gold crescent,
    red cape -> green, conical gold-banded helmet."""
    h, sa, v = hsv(s.rgb)
    src = s.copy()
    red = s.a & ((h < 16) | (h > 335)) & (sa > 0.45) & (v > 0.3)
    white = s.a & (sa < 0.25) & (v > 0.78)
    rl, rn = comps(red, 8)
    wl, wn = comps(white, 8)
    cross = np.zeros_like(red); shield = np.zeros_like(red)
    for i in range(1, rn + 1):
        c = rl == i
        if c.sum() < 12: continue
        ring = dilate(c, 3) & ~c & s.a
        if ring.sum() and (white & ring).sum() / ring.sum() > 0.5:
            cross |= c
    for i in range(1, wn + 1):
        c = wl == i
        if c.sum() >= 25 and (c & dilate(cross, 2)).any(): shield |= c
    cape = red & ~cross
    face = shield | cross
    if cross.any():
        ramp_map(s, shield, ['#0a4a2a', '#167a44', '#46b87a'], src=src, lo=0.55, hi=0.98)
        cross = cross | (dilate(cross, 1) & s.a & (sa > 0.15))
        s.rgb[cross] = np.median(s.rgb[shield & ~cross], axis=0).astype(np.uint8)
        ys, xs = np.nonzero(cross)
        # boss pattern: gold crescent at the cross centre
        cb = bbox(cross)
        r = max(3.0, min(cb[2] - cb[0], cb[3] - cb[1]) * 0.55)
        crescent(s, (cb[0] + cb[2]) / 2 - r * 0.25, (cb[1] + cb[3]) / 2, r)
    ramp_map(s, cape, ['#0a3a22', '#176f40', '#3fae70'], src=src)
    # helmet: biggest steel blob = helm; add a conical spike + gold band
    steel = s.a & (sa < 0.2) & (v > 0.3) & ~face
    lab, n = comps(steel, 4)
    best, bt = None, 1e9
    for i in range(1, n + 1):
        c = lab == i
        ys, xs = np.nonzero(c)
        fill = c.sum() / ((xs.max() - xs.min() + 1) * (ys.max() - ys.min() + 1))
        if c.sum() < 200 or fill < 0.5: continue      # the helm is a fat blob; swords/limbs are not
        if ys.min() < bt: bt, best = ys.min(), c
    if best is not None:
        add_spike(s, best)
    return s

def add_spike(s, helm):
    ys, xs = np.nonzero(helm)
    top = ys.min()
    row = xs[ys <= top + 1]
    cx = int(round(row.mean()))
    hw = (xs.max() - xs.min()) / 2
    # conical cap of the helm: triangle from the helm's top edge
    base_w = max(4, int(hw * 0.78))
    hgt = int(base_w * 1.35) + 2
    im = Image.new('L', (s.w, s.h), 0)
    d = ImageDraw.Draw(im)
    d.polygon([(cx - base_w, top + 1), (cx + base_w, top + 1), (cx, top - hgt)], fill=255)
    cone = np.array(im) > 0
    cone &= ~s.a | helm
    s.a |= cone
    # shade: left lighter, right darker steel, gold tip
    yy, xx = np.mgrid[:s.h, :s.w]
    s.rgb[cone & (xx <= cx - 1)] = (206, 214, 224)
    s.rgb[cone & (xx > cx - 1)] = (136, 146, 164)
    s.rgb[cone & (xx == cx - 1)] = (232, 238, 244)
    tip = cone & (yy < top - hgt + 3)
    s.rgb[tip] = (255, 210, 60)
    # gold band at the helm/cone seam
    band = helm & (yy >= top) & (yy <= top + 1)
    s.rgb[band] = (240, 184, 40)
    outline_pass(s)


def u_siege(s):
    """Ox ram: tan canopy -> green/white striped awning, a gold trim line, ox gets a teal saddle cloth."""
    h, sa, v = hsv(s.rgb)
    src = s.copy()
    can = s.a & (h >= 28) & (h <= 58) & (sa > 0.14) & (sa < 0.6) & (v > 0.5)
    lab, n = comps(can, 8)
    if n:
        sizes = [(lab == i).sum() for i in range(1, n + 1)]
        big = lab == (1 + int(np.argmax(sizes)))
        bx0, by0, bx1, by1 = bbox(big)
        can = np.zeros_like(can)
        for i in range(1, n + 1):          # the canopy and its scraps; horns / flash lie outside its box
            c = lab == i
            ys, xs = np.nonzero(c)
            if c.sum() >= 4 and bx0 - 1 <= xs.mean() <= bx1 + 1 and by0 - 1 <= ys.mean() <= by1 + 1: can |= c
    if can.any():
        x0 = bbox(can)[0]
        yy, xx = np.mgrid[:s.h, :s.w]
        stripe = (((xx - x0) // 4) % 2) == 0
        ramp_map(s, can & stripe, GREEN, src=src, lo=0.62, hi=0.98)
        ramp_map(s, can & ~stripe, ['#bdb38e', '#f2ead0', '#ffffff'], src=src, lo=0.62, hi=0.98)
    return s


# ---------------------------------------------------------------- buildings
SANDSTONE = ['#6e5236', '#c4a06c', '#f7e8c0']
WALLSAND = ['#8a6a46', '#d8bc8a', '#fff2d0']
GOLD_DOME = ['#7a4a0c', '#e0a01c', '#fff0a0']
TEAL_DOME = ['#06404a', '#14a898', '#b0fff0']

def stone_mask(s, h=None, sa=None, v=None):
    if h is None: h, sa, v = hsv(s.rgb)
    return s.a & (sa < 0.16) & (v > 0.3)

def sandstone(s, mask=None, stops=SANDSTONE, lo=0.3, hi=0.92):
    m = stone_mask(s) if mask is None else mask
    ramp_map(s, m, stops, src=s.copy(), lo=lo, hi=hi)

def paint_dome(s, cx, base_y, R, stops=GOLD_DOME, finial=True, flag=None, hgt=None, vs=1.0):
    """Onion dome with a neck: widest at ~30% height, ogee tip, shaded from the top-left,
    dark outline, gold spike with a crescent.  (cx, base_y) = centre of the dome's base rim."""
    yy, xx = np.mgrid[:s.h, :s.w]
    m = np.zeros((s.h, s.w), bool)
    yc = base_y - R * 0.8 * vs                  # bulb centre
    shoulder = 0.5 * R
    htop = (0.75 if hgt is None else hgt / R) * R
    H = int(round((0.8 * R + shoulder + htop) * vs))
    for y in range(int(base_y + R * 0.3 * vs), int(base_y - H) - 1, -1):
        dy = (yc - y) / vs                         # >0 above the centre (vs squashes vertically)
        if dy <= shoulder:
            hw = math.sqrt(max(R * R - dy * dy, 0))
        else:
            hw0 = math.sqrt(R * R - shoulder * shoulder)
            hw = hw0 * max(0.0, 1 - (dy - shoulder) / htop) ** 1.6
        if dy < -R * 0.55: continue
        if 0 <= y < s.h and hw >= 0.3:
            m[y, max(int(round(cx - hw)), 0):min(int(round(cx + hw)) + 1, s.w)] = True
    top_y = base_y - H
    # rim ellipse at the base
    rim = ((xx - cx) / (R * 0.6)) ** 2 + ((yy - base_y) / (R * 0.2 * max(vs, 0.5))) ** 2 <= 1
    m |= rim
    ys, xs = np.nonzero(m)
    # shading: left light, right dark, plus a soft highlight
    u = (xx - cx) / max(R, 1)
    tt = np.clip((base_y - yy) / H, 0, 1)
    L = 0.55 - 0.5 * u - 0.1 * tt
    L = np.where(np.abs(u + 0.42) < 0.09, L + 0.28, L)          # highlight stripe
    L = np.clip(L, 0, 1)
    stops_ = [hexc(c) for c in stops]
    idx = L * (len(stops_) - 1)
    i0 = np.minimum(idx.astype(int), len(stops_) - 2)
    f = (idx - i0)[..., None]
    st = np.array(stops_, np.float32)
    col = (st[i0] * (1 - f) + st[i0 + 1] * f)
    # quantise to 4 tones so it reads as pixel art
    q = np.round(L * 3) / 3
    idx = q * (len(stops_) - 1); i0 = np.minimum(idx.astype(int), len(stops_) - 2); f = (idx - i0)[..., None]
    col = st[i0] * (1 - f) + st[i0 + 1] * f
    s.rgb[m] = col[m].astype(np.uint8)
    s.a |= m
    # base band
    band = m & (yy >= base_y - 1) & (yy <= base_y + 1) & (np.abs(u) < 0.62)
    s.rgb[band] = (232, 168, 32)
    outline_pass(s, only=m)
    if finial:
        top = base_y - H
        for k in range(1, 5):
            if top - k >= 0:
                s.rgb[top - k, int(cx)] = (255, 210, 60); s.a[top - k, int(cx)] = True
        cr = crescent(s, cx - 0.5, top - 8, 3.2)
        outline_pass(s, only=cr)
    return base_y - H


def paint_flag(s, px, ty, w=22, h=11, stops=GREEN, moon=True):
    """Pole (gold) from (px, ty+h+10) up to ty and a swallow-tailed green flag with a crescent."""
    for y in range(ty - 1, ty + h + 10):
        if 0 <= y < s.h: s.rgb[y, px] = (240, 190, 40); s.a[y, px] = True
    im = Image.new('L', (s.w, s.h), 0)
    ImageDraw.Draw(im).polygon([(px + 1, ty), (px + w, ty + 1), (px + w - 6, ty + h // 2), (px + w, ty + h - 1), (px + 1, ty + h)], fill=255)
    fl = np.array(im) > 0
    yy, xx = np.mgrid[:s.h, :s.w]
    L = np.clip(0.75 - 0.35 * (xx - px) / w + 0.15 * (yy - ty < h / 2) * 0, 0, 1)
    st = [hexc(c) for c in stops]
    q = (np.round(L * 2) / 2) * (len(st) - 1)
    i0 = np.minimum(q.astype(int), len(st) - 2); f = (q - i0)[..., None]
    col = np.array(st, np.float32)[i0] * (1 - f) + np.array(st, np.float32)[i0 + 1] * f
    s.rgb[fl] = col[fl].astype(np.uint8); s.a |= fl
    if moon: crescent(s, px + w * 0.38, ty + h / 2 + 0.3, min(3.6, h * 0.36))
    ball = disc(s.a, px, ty - 2, 1.6)
    s.rgb[ball] = (255, 214, 60); s.a |= ball
    pole = np.zeros_like(fl); pole[max(ty - 1, 0):ty + h + 10, px] = True
    outline_pass(s, only=fl | ball | pole)

def banner_to_crescent(s, comp, stops=GREEN):
    """Recolour a banner (blue/red) green; the gold cross on it is overpainted by a gold crescent."""
    h, sa, v = hsv(s.rgb)
    filled = erode(dilate(comp, 3), 3) | comp
    gold = s.a & (h >= 36) & (h <= 62) & (sa > 0.5) & (v > 0.6)
    cross = dilate(filled & gold, 1) & filled
    body = filled & ~is_dark(s.rgb, 0.12)
    src = s.copy()
    ramp_map(s, body, stops, src=src, lo=np.percentile(lum(s.rgb)[comp], 4), hi=np.percentile(lum(s.rgb)[comp], 96))
    if cross.any():
        s.rgb[cross] = np.median(s.rgb[comp], axis=0).astype(np.uint8)
        cb = bbox(cross)
        cx, cy = (cb[0] + cb[2]) / 2, (cb[1] + cb[3]) / 2
        r = max(3.0, min(cb[2] - cb[0] + 1, cb[3] - cb[1] + 1) * 0.55)
        crescent(s, cx - r * 0.25, cy, r)
    return filled

def clear_region(s, mask):
    s.a &= ~mask

def remove_specks(s, minsize):
    lab, n = comps(s.a, 8)
    for i in range(1, n + 1):
        c = lab == i
        if c.sum() < minsize: s.a &= ~c

def clean_orphans(s, near, iters=5, minsize=0):
    """Remove outline fragments (dark pixels with no coloured neighbour) near a cut, and
    small detached specks."""
    for _ in range(iters):
        col = s.a & ~is_dark(s.rgb)
        has_col = np.zeros_like(s.a)
        for dx, dy in N8: has_col |= shift(col, dx, dy)
        s.a &= ~(s.a & is_dark(s.rgb) & near & ~has_col)
    if minsize:
        lab, n = comps(s.a, 8)
        for i in range(1, n + 1):
            c = lab == i
            if c.sum() < minsize and (c & near).any(): s.a &= ~c

def u_hall():
    s = load('keep', pad=8)
    h, sa, v = hsv(s.rgb)
    blue = s.a & (h >= 200) & (h <= 255) & (sa > 0.45) & (v > 0.3)
    lab, n = comps(blue, 8)
    roofs, small = [], []
    for i in range(1, n + 1):
        c = lab == i
        bb = bbox(c)
        (roofs if (c.sum() > 400 and bb[2] - bb[0] > 60) else small).append(c)
    # sandstone first (domes are painted afterwards)
    sm = stone_mask(s, h, sa, v) & ~dilate(blue, 0)
    sandstone(s, sm, SANDSTONE)
    # banners: the small blue comps that are *below* every roof apex
    apex = min(bbox(c)[1] for c in roofs)
    banners = [c for c in small if c.sum() > 60 and bbox(c)[1] > apex + 150]
    for b in banners: banner_to_crescent(s, b)
    # roofs -> clear roof + pole + flag, paint domes
    gold = s.a & (h >= 36) & (h <= 62) & (sa > 0.55) & (v > 0.6)
    flagpix = np.zeros_like(blue)
    for c in small:
        if bbox(c)[1] <= apex + 150: flagpix |= c
    plan = []
    for c in sorted(roofs, key=lambda c: bbox(c)[0]):
        x0, y0, x1, y1 = bbox(c)
        win = np.zeros_like(blue); win[max(y0 - 70, 0):y0 + 10, max(x0 - 4, 0):x1 + 44] = True
        pf = (flagpix | gold) & win
        clr = dilate(c, 2) | (dilate(pf, 2) & (is_dark(s.rgb, 0.22) | pf))
        clr &= s.a
        plan.append((c, (x0, y0, x1, y1), clr))
    for c, bb, clr in plan: clear_region(s, clr)
    cutzone = np.zeros_like(blue)
    for c, bb, clr in plan: cutzone |= dilate(clr, 5)
    clean_orphans(s, cutzone, minsize=60)
    remove_specks(s, 24)
    # repaint
    order = sorted(plan, key=lambda p: p[1][1])        # back to front
    for c, (x0, y0, x1, y1), clr in order:
        w = x1 - x0
        cx = (x0 + x1) // 2
        front = y0 > apex + 190
        R = w * (0.54 if front else 0.44)
        central = (y1 - y0) > 60 and w > 120
        stops = GOLD_DOME if central else TEAL_DOME
        if front:       # the roof hid part of the rafters behind it: restore them as timber
            gap = clr & ~s.a & dilate(s.a, 3)
            gap[y1 - 12:, :] = False
            yy_, xx_ = np.mgrid[:s.h, :s.w]
            s.rgb[gap] = np.where(((xx_ + yy_) % 5 == 0)[..., None], (112, 66, 34), (140, 84, 42))[gap].astype(np.uint8)
            s.a |= gap
        top = paint_dome(s, cx, y1 - 4, R, stops, finial=False, vs=0.82 if front else 0.7)
        if y0 < 220 or central:        # towers that carried a flag
            paint_flag(s, cx, top - 30, 30, 15)
        else:
            ball = disc(s.a, cx, top - 2, 2.2); s.rgb[ball] = (255, 214, 60); s.a |= ball; outline_pass(s)
    return s


def big_roof(s, mask_fn, minsize):
    lab, n = comps(mask_fn, 8)
    sizes = [(lab == i).sum() for i in range(1, n + 1)]
    return lab == (1 + int(np.argmax(sizes)))

def paint_palm(s, bx, by, h, lean=0, fronds=7):
    """Small date palm in the game's outlined style: ringed trunk, drooping fronds, coconuts."""
    im = Image.new('RGBA', (s.w, s.h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    pts = []
    for i in range(h + 1):
        tt = i / h
        pts.append((bx + lean * tt * tt, by - i))
    for i, (x, y) in enumerate(pts):
        w = 1 if i > h * 0.5 else 2
        col = (150, 96, 52) if (i // 3) % 2 == 0 else (118, 72, 38)
        d.rectangle([x - w + (0 if w == 1 else -0), y, x + w, y], fill=col)
    cx, cy = pts[-1]
    for k in range(fronds):
        a = math.radians(-170 + k * (160.0 / (fronds - 1)))
        L = 15 if abs(math.sin(a)) < 0.9 else 11
        poly = []
        for j in range(0, 11):
            q = j / 10
            poly.append((cx + math.cos(a) * L * q, cy + math.sin(a) * L * q * 0.55 + 7 * q * q))
        shade = [(52, 132, 60), (36, 108, 48), (78, 158, 76)][k % 3]
        d.line(poly, fill=shade, width=3)
        d.line([(x, y - 1) for x, y in poly[2:]], fill=(96, 176, 84), width=1)
    d.ellipse([cx - 2, cy + 1, cx + 1, cy + 4], fill=(120, 72, 32))
    d.ellipse([cx + 1, cy + 2, cx + 4, cy + 5], fill=(104, 60, 28))
    arr = np.array(im)
    m = arr[..., 3] > 0
    s.rgb[m] = arr[..., :3][m]; s.a |= m
    outline_pass(s, only=m)

def u_barracks():
    s = load('barracks', pad=6)
    h, sa, v = hsv(s.rgb)
    red = s.a & ((h < 16) | (h > 335)) & (sa > 0.45) & (v > 0.3)
    lab, n = comps(red, 8)
    comps_ = [(lab == i) for i in range(1, n + 1) if (lab == i).sum() > 15]
    comps_.sort(key=lambda c: -c.sum())
    roof, rest = comps_[0], comps_[1:]
    sandstone(s, stone_mask(s, h, sa, v))
    src = s.copy()
    for c in rest:
        bb = bbox(c)
        if c.sum() > 500: banner_to_crescent(s, c)               # hanging banners (cross -> crescent)
        else:                                                      # pennant / shield boss
            ramp_map(s, c, GREEN, src=src)
            if (bb[2] - bb[0]) > 9 and (bb[3] - bb[1]) > 9:
                crescent(s, (bb[0] + bb[2]) / 2 - 0.5, (bb[1] + bb[3]) / 2, 2.8)
    ramp_map(s, roof, TERRA, src=src)
    return s

def u_farm():
    s = load('house_c', pad=6)
    h, sa, v = hsv(s.rgb)
    roof = big_roof(s, s.a & (h >= 12) & (h <= 40) & (sa > 0.4) & (v > 0.25), 500)
    src = s.copy()
    sandstone(s, stone_mask(s, h, sa, v) & ~roof)
    ramp_map(s, roof, TERRA, src=src)
    paint_palm(s, 30, 50, 30, lean=-5)
    return s


def blit(dst, src, x, y):
    """Paste src (anchor-aligned: its (ax, ay) lands on (x, y)) onto dst, opaque pixels only."""
    ox, oy = int(x - src.ax), int(y - src.ay)
    for yy in range(src.h):
        for xx in range(src.w):
            if src.a[yy, xx]:
                Y, X = oy + yy, ox + xx
                if 0 <= Y < dst.h and 0 <= X < dst.w:
                    dst.rgb[Y, X] = src.rgb[yy, xx]; dst.a[Y, X] = True

# The gold mine is painted from scratch in scripts/lords-sprites.py.

def new_canvas(w, h, ax, ay):
    return Spr(np.zeros((h, w, 3), np.uint8), np.zeros((h, w), bool), ax, ay)

def u_eu_workshop():
    """Siege workshop: timber house with a cart, firewood, barrels and crates around it."""
    s = new_canvas(236, 176, 0, 0)
    house = load('house_b')
    hx, hy = 126, 138                                # where the house's own anchor lands
    blit(s, house, hx, hy)
    s.ax, s.ay = hx, hy
    items = [('cart_hay', 70, 150), ('crate', 96, 168), ('crate2', 100, 146), ('woodpile', 172, 164),
             ('barrels', 204, 150)]
    for k, x, y in sorted(items, key=lambda i: i[2]):
        blit(s, load(k), x, y)
    ys, xs = np.nonzero(s.a)
    outline_pass(s)
    return s

def u_or_workshop():
    s = u_eu_workshop()
    h, sa, v = hsv(s.rgb)
    red = s.a & ((h < 16) | (h > 335)) & (sa > 0.45) & (v > 0.3)
    roof = big_comps(red, 400, 8)
    src = s.copy()
    sandstone(s, stone_mask(s, h, sa, v) & ~roof)
    ramp_map(s, roof, TERRA, src=src)
    bb = bbox(roof)
    paint_flag(s, bb[0] + 24, bb[1] - 12, 18, 9)
    return s


def tower_crop(widen=False):
    """The keep's left corner tower (blue cone, flag, stone body), cut out of its walls."""
    k = load('keep')
    m = np.zeros_like(k.a)
    m[100:190, 0:112] = True
    m[190:257, 0:105] = True
    m[257:390, 0:80] = True
    k.a &= m
    k.a = big_comps(k.a, 500, 8)
    ys, xs = np.nonzero(k.a)
    y0, y1, x1 = ys.min(), ys.max(), xs.max()
    t = Spr(k.rgb[y0 - 2:y1 + 3, 0:x1 + 3].copy(), k.a[y0 - 2:y1 + 3, 0:x1 + 3].copy(), 0, 0)
    if widen:       # the cone overhangs to the right: widen the shaft (repeat plain columns) to sit under it
        r0 = 218 - (y0 - 2) + 40
        idx = np.concatenate([np.arange(0, 56), np.tile(np.arange(44, 56), 2), np.arange(56, t.rgb.shape[1])])
        top_rgb = np.pad(t.rgb[:r0], ((0, 0), (0, 24), (0, 0))); top_a = np.pad(t.a[:r0], ((0, 0), (0, 24)))
        t = Spr(np.concatenate([top_rgb, t.rgb[r0:][:, idx]]), np.concatenate([top_a, t.a[r0:][:, idx]]), 0, 0)
    pad = 24
    t = Spr(np.pad(t.rgb, ((pad, pad), (pad, pad), (0, 0))), np.pad(t.a, pad), 0, 0)
    t.ax = 42 + pad
    t.ay = t.h - pad - 10
    t.y_battle = 218 - (y0 - 2) + pad       # first row of the battlements (blue roof ends above)
    return t

def u_eu_tower():
    return tower_crop(widen=True)

def u_or_tower():
    t = tower_crop()
    yb = t.y_battle
    h, sa, v = hsv(t.rgb)
    sandstone(t, stone_mask(t, h, sa, v))
    # slim the shaft: drop 12 columns each side of the window / shade strip, then lengthen it
    cols = np.ones(t.w, bool)
    px = 24
    cols[px + 10:px + 22] = False
    cols[px + 62:px + 74] = False
    t.rgb, t.a = t.rgb[:, cols], t.a[:, cols]
    t.ax = int(t.ax - 12)
    rows = np.arange(t.h)
    dup = list(range(yb + 110, yb + 150))        # plain wall rows get repeated -> taller minaret
    order = np.concatenate([rows[:yb + 150], np.array(dup), rows[yb + 150:]])
    t.rgb, t.a = t.rgb[order], t.a[order]
    t.ay = t.h - 24 - 10
    # clear roof + flag above the battlements
    t.a[:yb - 2, :] = False
    hh, ss, vv = hsv(t.rgb)
    t.a &= ~((hh >= 200) & (hh <= 255) & (ss > 0.4))        # blue roof scraps under the cut
    t.a = big_comps(t.a, 300, 8)
    cx = int(np.nonzero(t.a[yb + 20])[0].mean())
    x0, x1 = np.nonzero(t.a[yb + 20])[0][[0, -1]]
    # balcony ledge under the battlements
    yy, xx = np.mgrid[:t.h, :t.w]
    led = (yy >= yb + 36) & (yy <= yb + 39) & (xx >= x0 - 3) & (xx <= x1 + 3)
    t.rgb[led] = (214, 178, 120); t.a |= led
    t.rgb[led & (yy == yb + 39)] = (150, 112, 70)
    outline_pass(t, only=led)
    R = (x1 - x0) / 2 + 2
    paint_dome(t, cx, yb + 4, R, TEAL_DOME, vs=0.95)
    return t

# ---------------------------------------------------------------- Shogunate (feudal Japan)
# Units keep the HerpDerp bodies; head-gear is stripped and repainted in a head-local frame
# (u = right, t = up, origin on the hat's brim line) so it follows tilted walk/death frames.
LACQ_RED = ['#5a0c10', '#b8221e', '#ec5a3c']
LACQ_BLACK = ['#121218', '#2a2c38', '#5a6074']
INDIGO = ['#141c34', '#2c4270', '#6684b4']
STRAW = ['#7a5a26', '#c49a4c', '#ecd08a']
PLASTER = ['#a8a296', '#e6e0d0', '#fffdf4']
CEDAR = ['#3a2010', '#7a4826', '#b07444']
KAWARA = ['#2a3444', '#4c5c74', '#8496b0']
JP_GOLD = (255, 210, 60)
JP_GOLD_D = (176, 120, 20)
SUN = (214, 36, 30)

def fill_holes(m):
    lab, n = comps(~m, 4)
    edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
    out = m.copy()
    for i in range(1, n + 1):
        if i not in edge: out |= lab == i
    return out

def poly_mask(shape, pts):
    im = Image.new('L', (shape[1], shape[0]), 0)
    ImageDraw.Draw(im).polygon([(float(x), float(y)) for x, y in pts], fill=255)
    return np.array(im) > 0

def line_mask(shape, pts, width=1):
    im = Image.new('L', (shape[1], shape[0]), 0)
    ImageDraw.Draw(im).line([(float(x), float(y)) for x, y in pts], fill=255, width=width)
    return np.array(im) > 0

def tones(m, L, stops, n=3):
    """Quantised ramp: L in [0, 1] -> one of n flat tones (pixel-art shading)."""
    st = np.array([hexc(c) for c in stops], np.float32)
    q = np.round(np.clip(L, 0, 1) * (n - 1)) / (n - 1) * (len(st) - 1)
    i0 = np.minimum(q.astype(int), len(st) - 2)
    f = (q - i0)[..., None]
    out = (st[i0] * (1 - f) + st[i0 + 1] * f).astype(np.uint8)
    return out if m is None else out[m]

class Head:
    """Head-local frame: origin o (screen), up vector, face mask, half width of the head."""
    def __init__(self, o, up, face, hw):
        self.o, self.up, self.face, self.hw = np.array(o, float), np.array(up, float), face, hw
        self.right = np.array([-self.up[1], self.up[0]])
    def pt(self, u, t):
        p = self.o + self.right * u + self.up * t
        return (p[0], p[1])
    def poly(self, s, pts):
        return poly_mask(s.a.shape, [self.pt(u, t) for u, t in pts])
    def coords(self, s):
        yy, xx = np.mgrid[:s.h, :s.w]
        dx, dy = xx - self.o[0], yy - self.o[1]
        return dx * self.right[0] + dy * self.right[1], dx * self.up[0] + dy * self.up[1]

def face_region(s, near):
    """Skin blob of the face (closest >=30px blob to `near`) with eyes/mouth holes filled."""
    lab, n = comps(skin_mask(s), 8)
    best, bd, big, bs = None, 1e9, None, 0
    for i in range(1, n + 1):
        c = lab == i
        cs = c.sum()
        if cs < 30: continue
        ys, xs = np.nonzero(c)
        d = math.hypot(xs.mean() - near[0], ys.mean() - near[1])
        if d < bd: bd, best = d, c
        if d < 26 and cs > bs: bs, big = cs, c      # a fist can sit closer to the hat than the face
    best = big if big is not None else best
    return np.zeros_like(s.a) if best is None else fill_holes(best)

def grow_hat(s, hat, extra, reach=4, above=-1.0):
    """Add the parts of `extra` (4-connected pieces) that touch the hat and sit above the
    brow line: shading pieces the colour masks split off, plumes, brims."""
    ys, xs = np.nonzero(hat)
    hc = np.array([xs.mean(), ys.mean()])
    face = face_region(s, hc)
    if not face.any(): return hat
    fy, fx = np.nonzero(face)
    fc = np.array([fx.mean(), fy.mean()])
    up = hc - fc; up = up / max(np.hypot(*up), 1e-3)
    if up[1] < -0.5: up = np.array([0.0, -1.0])
    yy, xx = np.mgrid[:s.h, :s.w]
    T = (xx - fc[0]) * up[0] + (yy - fc[1]) * up[1]
    top = T[face].max()
    hw = (fx.max() - fx.min() + 1) / 2
    R = np.hypot(xx - fc[0], yy - fc[1])
    lab, n = comps(extra & ~face, 4)
    near = dilate(hat, reach)
    out = hat.copy()
    for i in range(1, n + 1):
        c = lab == i
        if (c & near).any() and T[c].min() > top + above and R[c].max() < hw * 3.2: out |= c
    return out

def eye_mask(s, face):
    """Eye whites (+pupils, +their outline) poking out of the face blob: never painted over."""
    h, sa, v = hsv(s.rgb)
    wh = s.a & (sa < 0.18) & (v > 0.8) & dilate(face, 3)
    m = big_comps(wh, 5, 8)
    return dilate(fill_holes(m | face) & ~face | m, 1) if m.any() else m

def strip_hat(s, hat):
    """Remove the hat (and the outline that only bordered it); return the head frame."""
    ys, xs = np.nonzero(hat)
    hc = np.array([xs.mean(), ys.mean()])
    face = face_region(s, hc)
    if face.any():
        fy, fx = np.nonzero(face)
        fc = np.array([fx.mean(), fy.mean()])
    else:
        fc = hc + np.array([0, 10.0])
    up = hc - fc
    nr = np.hypot(*up)
    up = np.array([0.0, -1.0]) if nr < 1e-3 else up / nr
    if up[1] < -0.5: up = np.array([0.0, -1.0])        # upright frames: keep hats level
    if face.any():
        right = np.array([-up[1], up[0]])
        pu = (fx - fc[0]) * right[0] + (fy - fc[1]) * right[1]
        pt = (fx - fc[0]) * up[0] + (fy - fc[1]) * up[1]
        hw = (pu.max() - pu.min() + 1) / 2
        top = pt.max()
        eyes = eye_mask(s, face)
        if eyes.any():
            ey, ex = np.nonzero(eyes)
            top = max(top, ((ex - fc[0]) * up[0] + (ey - fc[1]) * up[1]).max() - 1)
        face = face | eyes
    else:
        hw, top = 8.0, 6.0
    hat = hat & ~face
    s.a &= ~hat
    near = dilate(hat, 3)
    for _ in range(3):
        dark = s.a & is_dark(s.rgb) & near
        col = s.a & ~is_dark(s.rgb)
        has_col = np.zeros_like(s.a)
        for dx, dy in N8: has_col |= shift(col, dx, dy)
        s.a &= ~(dark & ~has_col)
    lab, n = comps(s.a, 8)
    for i in range(1, n + 1):
        c = lab == i
        if c.sum() < 110 and (c & dilate(hat, 5)).any() and not (c & face).any(): s.a &= ~c
    return Head(fc + up * top, up, face, hw), fc

def paint(s, m, rgb):
    s.rgb[m] = rgb if not isinstance(rgb, np.ndarray) else rgb
    s.a |= m

def kasa(s, hd, w, h, stops=STRAW, lines=True, rim=None, mon=None, drop=1.5):
    """Conical hat (sugegasa / jingasa): shallow cone, light from the left, radial weave."""
    ang = math.atan2(hd.up[0], -hd.up[1])
    if abs(ang) > math.radians(40):         # a hat never tilts further than the head reads
        a = math.copysign(math.radians(40), ang)
        hd = Head(hd.o, (math.sin(a), -math.cos(a)), hd.face, hd.hw)
    base = -drop
    pts = [(-w, base)] + [(-w + 2 * w * k / 8, base - 1.2 * math.sin(math.pi * k / 8)) for k in range(1, 8)] + [(w, base), (w * 0.12, base + h), (-w * 0.12, base + h)]
    m = hd.poly(s, pts)
    U, T = hd.coords(s)
    L = 0.62 - 0.55 * U / w + 0.15 * (T - base) / h
    s.rgb[m] = tones(m, L, stops); s.a |= m
    if lines:
        for k in range(-3, 4):
            ln = line_mask(s.a.shape, [hd.pt(0, base + h * 0.9), hd.pt(w * k / 3.6, base)]) & m
            s.rgb[ln] = (s.rgb[ln].astype(np.float32) * 0.78).astype(np.uint8)
    edge = m & (T < base + 1.3)
    s.rgb[edge] = (s.rgb[edge].astype(np.float32) * (0.72 if rim is None else 0)).astype(np.uint8) + (0 if rim is None else np.array(rim, np.uint8))
    if mon is not None:
        d = disc(s.a, *hd.pt(w * 0.05, base + h * 0.4), max(1.5, w * 0.12)) & m
        s.rgb[d] = mon
    outline_pass(s, only=m)
    return m

def kabuto(s, hd, stops=LACQ_BLACK, crest=True):
    """Samurai helmet: lacquered bowl, flared neck guard (shikoro) with lacing, gold maedate."""
    w = hd.hw * 1.22
    U, T = hd.coords(s)
    face = dilate(hd.face, 1)
    # shikoro: flares out below the bowl, never over the face
    sh = hd.poly(s, [(-w - 1, 1), (w + 1, 1), (w + 4, -w * 0.7), (-w - 5, -w * 0.75)]) & ~face
    s.rgb[sh] = tones(sh, 0.55 - 0.5 * U / w, LACQ_RED if stops is LACQ_BLACK else LACQ_BLACK); s.a |= sh
    lace = sh & ((np.floor(-T) % 3) == 1)
    s.rgb[lace] = (s.rgb[lace].astype(np.float32) * 0.55).astype(np.uint8)
    bowl = (U / w) ** 2 + (np.maximum(T, 0) / (w * 0.85)) ** 2 <= 1.0
    bowl &= T >= -1
    s.rgb[bowl] = tones(bowl, 0.7 - 0.6 * U / w + 0.2 * T / w, stops); s.a |= bowl
    # gold rivet line (hachi ridges) and brim band
    band = bowl & (T < 1.2)
    s.rgb[band] = JP_GOLD_D
    rib = bowl & (np.abs(U - w * 0.15) < 0.6) & (T > 1)
    s.rgb[rib] = (s.rgb[rib].astype(np.float32) * 0.6 + 60).astype(np.uint8)
    # fukigaeshi: little turn-backs at both sides
    for sg in (-1, 1):
        fk = hd.poly(s, [(sg * (w - 1), 2.5), (sg * (w + 3.5), 3.5), (sg * (w + 3), -1.5), (sg * (w - 1), -1)]) & ~face
        s.rgb[fk] = (176, 30, 26) if stops is LACQ_BLACK else (40, 40, 52); s.a |= fk
    m = sh | bowl
    outline_pass(s, only=m)
    if crest:     # maedate: gold crescent horns standing on the brow
        cu = w * 0.1
        arc = [(-0.85, 1.55), (-0.62, 1.0), (-0.32, 0.62), (0, 0.5), (0.32, 0.62), (0.62, 1.0), (0.85, 1.55)]
        cr = line_mask(s.a.shape, [hd.pt(cu + a * w, b * w) for a, b in arc], 2)
        cr |= line_mask(s.a.shape, [hd.pt(cu + a * w, b * w - 0.6) for a, b in arc[1:-1]], 2)
        cr |= disc(s.a, *hd.pt(cu, w * 0.45), 1.8)
        s.rgb[cr] = JP_GOLD; s.a |= cr
        hi = cr & (U < cu)
        s.rgb[hi] = (255, 236, 130)
        outline_pass(s, only=cr)
    return m

def fallen_head(s, hd, w):
    """Head frame for a hat lying on the ground beside the head of a lying body."""
    ys, xs = np.nonzero(s.a)
    side = 1.0 if hd.o[0] >= xs.mean() else -1.0
    x = hd.o[0] + side * (hd.hw * 0.4 + w * 0.75)
    a = math.radians(14) * side
    return Head((x, s.ay - 1), (math.sin(a), -math.cos(a)), np.zeros_like(s.a), hd.hw)

def jp_archer(s):
    """Robin -> ashigaru archer with his long bow as the yumi: green cap and plume -> black
    jingasa with a red sun, green kit -> dark navy."""
    h, sa, v = hsv(s.rgb)
    green = s.a & (h >= 70) & (h <= 150) & (sa > 0.3) & (v > 0.08)
    red = s.a & ((h < 14) | (h > 340)) & (sa > 0.5) & (v > 0.5)
    lab, n = comps(green, 4)
    sizes = [(lab == i).sum() for i in range(1, n + 1)]
    # the cap: green blob that is not the body (the topmost of the two biggest)
    order = np.argsort(sizes)[::-1][:3]
    cand = [lab == (k + 1) for k in order]
    cap = min(cand, key=lambda c: (np.nonzero(c)[0].mean() - 0.002 * c.sum()))
    plume = big_comps(red, 12, 8)
    if plume.any():          # the cap is the green piece the red feather sits on (also when lying)
        touch = [c for c in cand if (dilate(c, 3) & plume).sum() >= 3]
        if touch: cap = max(touch, key=lambda c: (dilate(c, 3) & plume).sum())
    src = s.copy()
    body = green & ~cap
    ramp_map(s, body, ['#0c1018', '#222c44', '#4a5a7c'], src=src)
    hat = grow_hat(s, cap, green | red | (s.a & ~is_dark(s.rgb) & ~skin_mask(s) & (sa > 0.3)), 4)
    lab, n = comps(red, 8)
    for i in range(1, n + 1):     # the plume
        c = lab == i
        if c.sum() >= 12 and (c & dilate(hat, 6)).any(): hat |= c
    hd, fc = strip_hat(s, hat)
    w = hd.hw * 1.75
    if dead_level() == 2: hd = fallen_head(s, hd, w)
    kasa(s, hd, w, hd.hw * 0.66, ['#0c0c10', '#26262e', '#50505e'], lines=False, rim=JP_GOLD_D, mon=SUN, drop=0.5)
    return s

def naginata(s, base, d, L=18):
    """Curved glaive blade from `base` along unit direction `d`, black collar at the root."""
    n = np.array([d[1], -d[0]])
    if n[1] > 0: n = -n                                   # curve towards the sky
    spine, edge = [], []
    for k in range(11):
        a = L * k / 10
        ps = 0.14 * a * a / L
        wd = 3.2 if k < 7 else 3.2 * (10 - k) / 3
        spine.append(base + d * a + n * ps)
        edge.append(base + d * a + n * (ps - wd))
    m = poly_mask(s.a.shape, [tuple(p) for p in spine + edge[::-1]])
    hi = line_mask(s.a.shape, [tuple(p) for p in spine[1:-1]]) & m
    s.rgb[m] = (164, 174, 188); s.rgb[hi] = (236, 240, 246); s.a |= m
    col = poly_mask(s.a.shape, [tuple(base + n * 2.2 - d * 0.5), tuple(base + n * 2.2 + d * 2), tuple(base - n * 3.6 + d * 2), tuple(base - n * 3.6 - d * 0.5)])
    s.rgb[col] = (28, 26, 32); s.a |= col
    s.rgb[col & line_mask(s.a.shape, [tuple(base + n * 1.5 + d * 0.8), tuple(base - n * 3 + d * 0.8)])] = JP_GOLD_D
    outline_pass(s, only=m | col)

def sohei_hood(s, hd):
    """Katō zukin: white head wrap leaving only the face open."""
    U, T = hd.coords(s)
    w = hd.hw
    E = ((U - 0.05 * w) / (1.42 * w)) ** 2 + ((T + 0.35 * w) / (1.3 * w)) ** 2 <= 1
    m = E & ~hd.face & (T > -1.25 * w)
    tail = hd.poly(s, [(-1.1 * w, 0.2 * w), (-2.1 * w, -0.4 * w), (-1.9 * w, -0.9 * w), (-1.0 * w, -0.6 * w)]) & ~hd.face
    m |= tail
    L = 0.75 - 0.45 * U / (1.4 * w) + 0.15 * T / w
    # dyed hood (not white): at unit size a white wrap read as white hair
    s.rgb[m] = tones(m, L, ['#2c2240', '#5c4878', '#9a84b8']); s.a |= m
    fold = m & (np.abs(np.hypot(U + 0.3 * w, T + 0.2 * w) - 1.15 * w) < 0.5) & (T > -0.4 * w)
    s.rgb[fold] = (60, 46, 84)
    # inner seam against face and beard, so the wrap does not melt into the white beard
    seam = m & dilate(s.a & ~m & ~is_dark(s.rgb), 1)
    s.rgb[seam] = OUTLINE
    outline_pass(s, only=m)
    return m

def jp_healer(s):
    """Nostradamus -> sōhei warrior monk: white hood, black robe, the orb staff becomes a naginata."""
    h, sa, v = hsv(s.rgb)
    src = s.copy()
    blue = s.a & (h >= 200) & (h <= 270) & (sa > 0.3) & (v > 0.18)
    orbc = s.a & (h >= 180) & (h <= 225) & (sa > 0.5) & (v > 0.75)
    orb = big_comps(orbc, 12, 8)
    lab, n = comps(blue & ~orbc, 4)
    sizes = [(lab == i).sum() for i in range(1, n + 1)]
    order = np.argsort(sizes)[::-1]
    yellow = s.a & (h >= 38) & (h <= 62) & (sa > 0.6) & (v > 0.7)
    hat = None
    for i in order[:3]:
        c = lab == (i + 1)
        if (dilate(c, 2) & yellow).sum() >= 3: hat = c; break
    if hat is None: hat = lab == (order[0] + 1)
    stars = dilate(hat, 1) & yellow
    hat = hat | stars | (dilate(hat, 2) & blue & ~orbc) | (dilate(stars, 1) & s.a & ~skin_mask(s) & (sa > 0.2) & ((h >= 190) | (h < 62)))
    robe = blue & ~hat & ~orbc
    ramp_map(s, robe, ['#121216', '#2e2c34', '#5e5a66'], src=src)
    # magic swooshes -> plain white slash
    fx = s.a & (h >= 170) & (h <= 235) & (sa > 0.15) & (v > 0.7) & ~orb & ~robe
    ramp_map(s, fx, ['#b8c0cc', '#eef2f6', '#ffffff'], src=src)
    hd, fc = strip_hat(s, hat)
    hood = sohei_hood(s, hd)
    # the white beard turns dark so the white hood reads as cloth, not hair
    white = s.a & (sa < 0.25) & (v > 0.62) & ~hd.face & ~hood
    beard = np.zeros_like(white)
    lab, n = comps(white, 8)
    for i in range(1, n + 1):
        c = lab == i
        cy_, cx_ = np.nonzero(c)
        close = math.hypot(cx_.mean() - fc[0], cy_.mean() - fc[1]) < hd.hw * 4.5 and c.sum() >= 30 and cy_.mean() > fc[1]
        if c.sum() >= 4 and ((c & dilate(hd.face, 3)).any() or (c & dilate(hood, 2)).any() or close): beard |= c
    ramp_map(s, beard, ['#18141a', '#2e2a30', '#4e4a54'], src=src)
    if orb.any():
        brown = s.a & (h >= 15) & (h <= 40) & (sa > 0.4) & (v > 0.3) & (v < 0.85)
        staff = comp_containing(brown, dilate(orb, 4), 8)
        oy, ox = np.nonzero(orb)
        oc = np.array([ox.mean(), oy.mean()])
        hole = dilate(fill_holes(orb), 1)
        s.a &= ~hole
        clean_orphans(s, dilate(hole, 2), 2)
        if staff.sum() > 6:
            sy, sx = np.nonzero(staff)
            pts = np.stack([sx - sx.mean(), sy - sy.mean()], 1)
            ev = np.linalg.eigh(pts.T @ pts)[1][:, -1]
            if np.dot(ev, oc - np.array([sx.mean(), sy.mean()])) < 0: ev = -ev
        else:
            ev = np.array([0.3, -1.0]) / math.hypot(0.3, 1)
        prj = (ox - oc[0]) * ev[0] + (oy - oc[1]) * ev[1]
        naginata(s, oc - ev * (prj.max() * 0.6), ev)
    return s

SHAPE = (0, 0)
HORSE = ['#3a1c10', '#7e4424', '#c07a46']
HORSE_FAR = ['#2a140c', '#5a3018', '#8a5430']
MANE = ['#0e0a0c', '#24202a', '#4a4452']

class Layer:
    """Back-to-front painter: every new part gets a dark rim where it overlaps older parts."""
    def __init__(self, s): self.s = s
    def part(self, m, rgb, rim=True):
        s = self.s
        if rim:
            ring = dilate(m) & ~m & s.a
            s.rgb[ring] = OUTLINE
        s.rgb[m] = rgb[m] if isinstance(rgb, np.ndarray) and rgb.ndim == 3 else rgb
        s.a |= m

def ell(shape, cx, cy, rx, ry):
    yy, xx = np.mgrid[:shape[0], :shape[1]]
    return ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 <= 1

def shade_ell(m, cx, cy, rx, ry, stops, bias=0.0, shape=None):
    yy, xx = np.mgrid[:SHAPE[0], :SHAPE[1]]
    L = 0.62 + bias - 0.5 * (yy - cy) / ry - 0.18 * (xx - cx) / rx
    return tones(m, L, stops)

def leg(shape, x, y, a1, a2, l1=9, l2=9, w1=4, w2=3):
    """Two-segment leg from (x, y) down; angles in radians from vertical (+ = forward)."""
    kx, ky = x + math.sin(a1) * l1, y + math.cos(a1) * l1
    hx, hy = kx + math.sin(a2) * l2, ky + math.cos(a2) * l2
    up = line_mask(shape, [(x, y), (kx, ky)], w1) | disc(np.zeros(shape, bool), x, y, w1 / 2)
    lo = line_mask(shape, [(kx, ky), (hx, hy)], w2)
    hoof = poly_mask(shape, [(hx - 2, hy - 1), (hx + 2.5, hy - 1), (hx + 2.5, hy + 1.5), (hx - 2, hy + 1.5)])
    return up | lo, hoof

def horse(s, ox, gy, k=None, mode='stand', bob=0, S=1.3, n=6, pose=None):
    """Side-view bay war horse in the HerpDerp style, facing right; (ox, gy) = centre on the ground.
    k: walk phase 0..5, mode: stand | walk | dead (lying, legs stiff). S scales the design grid."""
    global SHAPE
    L = Layer(s)
    sh = SHAPE = s.a.shape
    lying = mode == 'dead'
    by = gy - (9 * S if lying else 25 * S) + bob
    P = lambda dx, dy: (ox + dx * S, by + dy * S)
    D = lambda x, y, r: disc(np.zeros(sh, bool), *P(x, y), r * S)
    legs = [(13, 0, False), (-12, math.pi, False), (15, math.pi, True), (-10, 0, True)]
    parts = []
    for li, (dx, ph, near) in enumerate(legs):
        if pose and li in pose:
            a1, a2 = pose[li]
        elif lying:
            a1 = a2 = 1.45 if dx > 0 else 1.3
        elif mode == 'walk':
            p = 2 * math.pi * k / n + ph
            a1 = 0.38 * math.sin(p)
            a2 = a1 - (0.7 * max(0.0, math.cos(p)) if dx > 0 else -0.5 * max(0.0, math.cos(p)))
        else:
            a1 = a2 = (0.06 if dx > 0 else -0.06)
        parts.append((dx, a1, a2, near))
    def mk_leg(dx, a1, a2, off=0):
        x, y = P(dx + off, 4)
        return leg(sh, x, y, a1, a2, 9 * S, 9.5 * S, round(4 * S), round(3 * S))
    for dx, a1, a2, near in parts:
        if near: continue
        lg, hf = mk_leg(dx, a1, a2, -1)
        L.part(lg, tones(None, np.full(sh, 0.4), HORSE_FAR)); L.part(hf, (34, 26, 24))
    if lying: tail = line_mask(sh, [P(-19, -4), P(-27, -1), P(-33, 3), P(-38, 6)], round(4 * S))
    else: tail = line_mask(sh, [P(-19, -6), P(-25, -1), P(-26, 8), P(-24, 15)], round(4 * S))
    L.part(tail, tones(None, np.full(sh, 0.5), MANE))
    body = ell(sh, *P(0, 0), 19 * S, 9.5 * S) | ell(sh, *P(13, -1), 9 * S, 9.5 * S) | ell(sh, *P(-13, -2), 9.5 * S, 9.5 * S)
    L.part(body, shade_ell(None, *P(0, -2), 20 * S, 10 * S, HORSE))
    belly = body & ell(sh, *P(0, 7), 15 * S, 3 * S)
    s.rgb[belly] = tones(belly, np.full(sh, 0.0), HORSE)
    if lying:
        nk = [P(15, -6), P(21, -6), P(30, -1), P(28, 6), P(18, 5)]
        hd = [P(27, -2), P(31, -6), P(44, -1), P(44, 4), P(39, 7), P(28, 6)]
        eye_c, nose_c, ear = P(33, -2), P(42, 2), [P(29, -4), P(27, -10), P(32, -6)]
    else:
        nk = [P(11, -7), P(20, -26), P(27, -27), P(26, -12), P(22, 3)]
        hd = [P(19, -28), P(25, -33), P(37, -22), P(38, -17), P(34, -15), P(22, -21)]
        eye_c, nose_c, ear = P(26, -27), P(35, -18), [P(20, -29), P(20, -37), P(24, -31)]
    neck = poly_mask(sh, nk)
    L.part(neck, shade_ell(None, *P(20, -12), 8 * S, 14 * S, HORSE, 0.05))
    earm = poly_mask(sh, ear)
    L.part(earm, tones(None, np.full(sh, 0.5), HORSE))
    head = poly_mask(sh, hd)
    L.part(head, shade_ell(None, *P(28, -26), 9 * S, 7 * S, HORSE, 0.1))
    muz = head & disc(np.zeros(sh, bool), nose_c[0], nose_c[1] + 0.5, 3.2 * S)
    s.rgb[muz] = (92, 52, 40)
    s.rgb[disc(np.zeros(sh, bool), nose_c[0] + 0.5, nose_c[1] - 0.5, 0.9) & head] = OUTLINE
    if lying:
        mane = line_mask(sh, [P(15, -6), P(22, -7), P(29, -4)], round(3 * S))
    else:
        mane = line_mask(sh, [P(12, -8), P(17, -21), P(22, -29)], round(4 * S))
        mane |= line_mask(sh, [P(23, -30), P(26, -28)], 2)
    L.part(mane & ~earm, tones(None, np.full(sh, 0.5), MANE))
    e = disc(np.zeros(sh, bool), eye_c[0], eye_c[1], 2.8)
    L.part(e, (250, 250, 248))
    if lying:
        x = line_mask(sh, [(eye_c[0] - 1.3, eye_c[1] - 1.3), (eye_c[0] + 1.3, eye_c[1] + 1.3)]) | line_mask(sh, [(eye_c[0] - 1.3, eye_c[1] + 1.3), (eye_c[0] + 1.3, eye_c[1] - 1.3)])
        s.rgb[x & e] = OUTLINE
    else:
        s.rgb[disc(np.zeros(sh, bool), eye_c[0] + 0.9, eye_c[1], 1.2) & e] = OUTLINE
    # red tack: bridle, breast strap with tassels, crupper
    red = np.zeros(sh, bool)
    if not lying:
        red |= line_mask(sh, [P(23, -30), P(33, -17)], 2) | line_mask(sh, [P(31, -22), P(27, -15)], 1)
        red |= line_mask(sh, [P(21, -5), P(24, 3)], 2)
        red |= line_mask(sh, [P(-20, -7), P(-9, -5)], 2)
        for tx, ty in [(24, 5), (-19, -3)]:
            red |= D(tx, ty, 1.5)
    L.part(red, (196, 34, 30), rim=False)
    for dx, a1, a2, near in parts:
        if not near: continue
        lg, hf = mk_leg(dx, a1, a2)
        L.part(lg & ~body, tones(None, np.full(sh, 0.62), HORSE)); L.part(hf, (40, 30, 28))
    outline_pass(s)
    return by

def saddle(s, ox, by):
    """Black-lacquer saddle with a red cloth and gold trim (drawn over the rider's hips)."""
    L = Layer(s)
    sh = s.a.shape
    cloth = poly_mask(sh, [(ox - 9, by - 10), (ox + 6, by - 10), (ox + 7, by + 2), (ox - 8, by + 3)])
    L.part(cloth, tones(None, np.full(sh, 0.6), LACQ_RED))
    trim = cloth & ~erode(cloth, 1)
    s.rgb[trim & ~(np.mgrid[:sh[0], :sh[1]][0] < by - 9)] = JP_GOLD_D
    seat = poly_mask(sh, [(ox - 10, by - 13), (ox - 7, by - 9), (ox + 5, by - 9), (ox + 8, by - 13), (ox + 6, by - 8), (ox - 8, by - 8)])
    L.part(seat, (36, 34, 44))

def rider_leg(s, ox, by):
    L = Layer(s)
    sh = s.a.shape
    th = line_mask(sh, [(ox - 2, by - 12), (ox + 3, by - 6)], 5)
    L.part(th, tones(None, np.full(sh, 0.6), LACQ_RED))
    sk = line_mask(sh, [(ox + 3, by - 6), (ox + 1, by + 2)], 4)
    L.part(sk, tones(None, np.full(sh, 0.5), LACQ_BLACK))
    bt = poly_mask(sh, [(ox - 1, by + 1), (ox + 4, by + 1), (ox + 5, by + 4), (ox - 1, by + 4)])
    L.part(bt, (90, 52, 30))
    st = line_mask(sh, [(ox - 2, by + 5), (ox + 5, by + 5)], 1)
    L.part(st, JP_GOLD_D, rim=False)

def sashimono(s, x, y_base, hgt=30):
    """Back banner: black pole, white flag with the red sun, gold finial."""
    L = Layer(s)
    sh = s.a.shape
    top = y_base - hgt
    pole = line_mask(sh, [(x, y_base), (x, top)], 1)
    L.part(pole, (40, 30, 26), rim=False)
    fl = poly_mask(sh, [(x - 8, top + 3), (x - 1, top + 3), (x - 1, top + 17), (x - 8, top + 17)])
    L.part(fl, (244, 240, 228))
    s.rgb[fl & (np.mgrid[:sh[0], :sh[1]][1] == x - 8)] = (196, 190, 176)
    sun = disc(np.zeros(sh, bool), x - 4.5, top + 10, 2.4) & fl
    s.rgb[sun] = SUN
    tip = disc(np.zeros(sh, bool), x, top, 1.2)
    L.part(tip, JP_GOLD, rim=False)
    outline_pass(s, only=fl | pole | tip)

def rider_frame(anim):
    """Samurai rider: the footman frame cut at the belt; returns (sprite, belt x, belt y)."""
    raw = load('landsknecht_%s' % anim, pad=14)
    h, sa, v = hsv(raw.rgb)
    g = raw.a & (h >= 36) & (h <= 62) & (sa > 0.45) & (v > 0.5)
    yy, xx = np.mgrid[:raw.h, :raw.w]
    band = g & (yy >= raw.ay - 15) & (yy <= raw.ay - 9) & (np.abs(xx - raw.ax) < 22)
    bx = xx[band].mean() if band.any() else raw.ax + 2
    r = jp_footman(raw)
    cut = raw.ay - 10
    r.a[cut:, :] = False
    r.a = big_comps(r.a, 6, 8)
    outline_pass(r, only=r.a & (yy >= cut - 2))
    return r, bx, cut

BRONZE = ['#120e0c', '#3a2e26', '#7a6650']

def wheel(s, cx, cy, r, rot, stops=CEDAR, spokes=8, flat=1.0):
    """Spoked wooden wheel with an iron tyre; `rot` turns the spokes; `flat` squashes it (fallen)."""
    L = Layer(s)
    sh = s.a.shape
    yy, xx = np.mgrid[:sh[0], :sh[1]]
    d = np.hypot(xx - cx, (yy - cy) / flat)
    disc_ = d <= r
    rim = disc_ & (d > r - 4)
    tyre = disc_ & (d > r - 1.5)
    L.part(disc_ & (d > r - 4), tones(None, 0.7 - 0.5 * (yy - cy) / r, stops))
    s.rgb[tyre] = (54, 50, 56)
    sp = np.zeros(sh, bool)
    for i in range(spokes):
        a = rot + math.pi * 2 * i / spokes
        sp |= line_mask(sh, [(cx, cy), (cx + math.cos(a) * (r - 2), cy + math.sin(a) * (r - 2) * flat)], 2)
    sp &= ~rim
    s.rgb[sp] = hexc(stops[1]); s.a |= sp
    hub = np.hypot(xx - cx, (yy - cy) / flat) <= 3.2
    s.rgb[hub] = (30, 28, 34); s.rgb[hub & (np.hypot(xx - cx, (yy - cy) / flat) <= 1)] = JP_GOLD
    s.a |= hub
    outline_pass(s, only=disc_)
    return disc_

def barrel(s, bx, by, ang, ln=58, r0=8.0, r1=6.0):
    """Bronze gun barrel from the breech (bx, by) at angle `ang` (radians, + = up)."""
    L = Layer(s)
    sh = s.a.shape
    d = np.array([math.cos(ang), -math.sin(ang)])
    n = np.array([-d[1], d[0]])            # points down-ish
    if n[1] < 0: n = -n
    B = np.array([bx, by], float)
    M = B + d * ln
    poly = [B - n * r0, M - n * r1, M + n * r1, B + n * r0]
    m = poly_mask(sh, [tuple(p) for p in poly])
    knob = disc(np.zeros(sh, bool), *(B - d * 3), 3.6)
    lip = poly_mask(sh, [tuple(M - n * (r1 + 1.5) - d * 3), tuple(M - n * (r1 + 1.5)), tuple(M + n * (r1 + 1.5)), tuple(M + n * (r1 + 1.5) - d * 3)])
    yy, xx = np.mgrid[:sh[0], :sh[1]]
    t = ((xx - B[0]) * n[0] + (yy - B[1]) * n[1])
    allm = m | knob | lip
    L.part(allm, tones(None, 0.78 - 0.55 * t / r0, BRONZE))
    along = (xx - B[0]) * d[0] + (yy - B[1]) * d[1]
    goldt = tones(None, 0.8 - 0.5 * t / r0, ['#6a4a10', '#c8962c', '#ffd860'])
    band = lip & (along > ln - 3)
    for a in (3, 14, ln * 0.62, ln * 0.62 + 3):
        band |= allm & (np.abs(along - a) < 1.0)
    s.rgb[band] = goldt[band]
    mouth = disc(np.zeros(sh, bool), *(M + d * 0.2), 2.4) & lip
    s.rgb[mouth] = OUTLINE
    outline_pass(s, only=allm)
    return M, d

def puff(s, cx, cy, r, seed):
    """Smoke cloud: overlapping grey balls, light from the top-left, outlined."""
    rng = np.random.RandomState(seed)
    L = Layer(s)
    sh = s.a.shape
    yy, xx = np.mgrid[:sh[0], :sh[1]]
    m = np.zeros(sh, bool)
    for i in range(5):
        a = rng.uniform(0, 2 * math.pi)
        rr = r * rng.uniform(0.45, 0.7)
        px, py = cx + math.cos(a) * r * 0.45, cy + math.sin(a) * r * 0.35
        m |= np.hypot(xx - px, yy - py) <= rr
    L.part(m, tones(None, 0.85 - 0.5 * (yy - cy) / r - 0.2 * (xx - cx) / r, ['#6a6a72', '#b4b4ba', '#f0f0f2']))
    outline_pass(s, only=m)

def flash(s, cx, cy, r, d):
    L = Layer(s)
    sh = s.a.shape
    pts = []
    for i in range(12):
        a = math.atan2(d[1], d[0]) + (i - 6) * math.pi / 6.5
        rr = r if i % 2 == 0 else r * 0.45
        pts.append((cx + math.cos(a) * rr * (1.4 if i == 6 else 1), cy + math.sin(a) * rr))
    m = poly_mask(sh, pts)
    yy, xx = np.mgrid[:sh[0], :sh[1]]
    L.part(m, tones(None, 1 - np.hypot(xx - cx, yy - cy) / r, ['#d83a10', '#ff9a20', '#fff6a0']))
    outline_pass(s, only=m)

def drop_fork(g):
    h, sa, v = hsv(g.rgb)
    st = g.a & (sa < 0.12) & (v > 0.5)
    steel = np.zeros_like(st)
    lab, n = comps(st, 8)
    near_skin = dilate(skin_mask(g), 2)
    for i in range(1, n + 1):        # tines: grey pieces that are not eyes (eyes touch skin)
        c = lab == i
        if c.sum() >= 2 and not (c & near_skin).any(): steel |= c
    shaft = g.a & (h >= 15) & (h <= 40) & (sa > 0.45) & (v > 0.45) & ~skin_mask(g)
    fork = steel | comp_containing(shaft, dilate(steel, 3), 8)
    lab, n = comps(shaft, 8)
    for i in range(1, n + 1):          # straight thin shaft pieces
        c = lab == i
        bb = bbox(c)
        if c.sum() >= 6 and max(bb[2] - bb[0], bb[3] - bb[1]) > 3 * min(bb[2] - bb[0] + 1, bb[3] - bb[1] + 1): fork |= c
    fork &= ~dilate(skin_mask(g), 1)
    g.a &= ~fork
    clean_orphans(g, dilate(fork, 5), 4, minsize=60)
    return g

def jp_worker(s):
    h, sa, v = hsv(s.rgb)
    hat = big_comps(s.a & (h >= 35) & (h <= 65) & (sa > 0.45) & (v > 0.5), 12, 8)
    hat = hat | (dilate(hat, 3) & s.a & ((h >= 270) | (h < 10)) & (sa > 0.2))
    src = s.copy()
    tun = s.a & ~hat & (sa < 0.4) & (sa > 0.12) & (v > 0.55) & (h >= 25) & (h <= 60)
    tun = big_comps(tun & ~dilate(skin_mask(s), 1), 40, 8)      # skin highlights stay skin
    ramp_map(s, tun, ['#2a3a56', '#5274a0', '#a4bcda'], src=src)
    if hat.sum() < 20: return s
    ys, xs = np.nonzero(hat)
    hd, _ = strip_hat(s, hat)
    # size from the straw hat itself: the face blob shrinks when the head turns
    U = (xs - hd.o[0]) * hd.right[0] + (ys - hd.o[1]) * hd.right[1]
    span = (U.max() - U.min() + 1) * 0.5
    w = hd.hw * 2.3
    if dead_level() == 2:
        hd = fallen_head(s, hd, w)
    elif span > hd.hw * 2.6:
        # the face blob shrank (head turned): put the cone where the straw hat was
        T = (xs - hd.o[0]) * hd.up[0] + (ys - hd.o[1]) * hd.up[1]
        w = span * 0.9
        hd = Head(hd.o + hd.right * ((U.max() + U.min()) / 2) + hd.up * (T.min() + 0.35 * (T.max() - T.min())), hd.up, hd.face, hd.hw)
    kasa(s, hd, w, w * 0.48)
    return s

def head_frame(s, near, guide=None):
    """Head frame from the face nearest `near`; `guide` (e.g. a hood) gives the up direction."""
    face = face_region(s, near)
    if not face.any(): return None
    fy, fx = np.nonzero(face)
    fc = np.array([fx.mean(), fy.mean()])
    up = np.array([0.0, -1.0])
    if guide is not None and guide.any():
        yy, xx = np.mgrid[:s.h, :s.w]
        hw0 = (fx.max() - fx.min() + 1) / 2
        g = guide & (np.hypot(xx - fc[0], yy - fc[1]) < hw0 * 2.2)
        if g.sum() > 10:
            gy, gx = np.nonzero(g)
            d = np.array([gx.mean(), gy.mean()]) - fc
            if np.hypot(*d) > 1:
                d = d / np.hypot(*d)
                if d[1] > -0.5: up = d
    right = np.array([-up[1], up[0]])
    eyes = eye_mask(s, face)
    allf = face | eyes
    ay, ax_ = np.nonzero(allf)
    pu = (ax_ - fc[0]) * right[0] + (ay - fc[1]) * right[1]
    pt = (ax_ - fc[0]) * up[0] + (ay - fc[1]) * up[1]
    pu0 = (fx - fc[0]) * right[0] + (fy - fc[1]) * right[1]
    return Head(fc + up * pt.max(), up, allf, (pu0.max() - pu0.min() + 1) / 2), fc

def jp_footman(s):
    hat, m = lk_hat(s)
    h, sa, v = hsv(s.rgb)
    feather = s.a & (sa < 0.2) & (v > 0.8)
    hat = grow_hat(s, hat, m | feather | (s.a & ~is_dark(s.rgb) & ((h > 300) | (h < 14)) & (sa > 0.3)), 6)
    hat = grow_hat(s, hat, feather, 3)
    # cross-guard -> dark tsuba, so the sword reads as a katana
    steel = s.a & (sa < 0.12) & (v > 0.55) & (v < 0.97)
    blade = big_comps(steel, 25, 4)
    gold = s.a & (h >= 36) & (h <= 62) & (sa > 0.45) & (v > 0.5)
    lab, n = comps(gold, 8)
    for i in range(1, n + 1):
        c = lab == i
        if (dilate(c, 2) & blade).sum() >= 3:
            ramp_map(s, c, ['#101014', '#2a2a34', '#7a6440'], src=s.copy())
    broad = m & ~hat
    blue = broad & (h >= 200) & (h < 290)
    red = broad & ~blue
    src = s.copy()
    ramp_map(s, red, LACQ_RED, src=src)
    ramp_map(s, blue, LACQ_BLACK, src=src)
    if hat.sum() < 20: return s
    hd, _ = strip_hat(s, hat)
    kabuto(s, hd)
    return s

# ---------------------------------------------------------------- Shogunate buildings
# Drawn from scratch in the 2:1 isometric projection of the HerpDerp buildings: light from the
# left (left faces bright, right faces dark), 1-px dark outlines on every face edge.
def hsh(*a):
    """Deterministic small hash -> [0, 1) for per-block shading jitter."""
    v = 0
    for x in a: v = (v * 1103515245 + int(x) * 2654435761 + 12345) & 0xffffffff
    return ((v >> 8) & 0xffff) / 65536.0

class Iso:
    def __init__(self, s, cx, cy):
        self.s, self.cx, self.cy = s, cx, cy
        self.yy, self.xx = np.mgrid[:s.h, :s.w]
    def P(self, x, y, z=0):
        return (self.cx + (x - y), self.cy + (x + y) / 2 - z)
    def poly(self, pts3):
        return poly_mask(self.s.a.shape, [self.P(*p) for p in pts3])
    def fill(self, m, rgb, edge=True):
        s = self.s
        s.rgb[m] = rgb[m] if isinstance(rgb, np.ndarray) and rgb.ndim == 3 else rgb
        s.a |= m
        if edge:
            e = m & ~erode(m, 1, ) if False else m & dilate(~m, 1)
            s.rgb[e] = OUTLINE
    def face_uv(self, kind, c):
        """Face coords: kind 'L' (plane y=c, u = x) or 'R' (plane x=c, u = y); returns (u, z)."""
        X, Y = self.xx - self.cx, self.yy - self.cy
        if kind == 'L':
            u = X + c
            return u, (u + c) / 2 - Y
        u = c - X
        return u, (c + u) / 2 - Y

def colimg(shape, rgb):
    a = np.zeros(shape + (3,), np.uint8); a[:] = rgb; return a

def tex_plaster(iso, m, kind, c=0):
    return colimg(m.shape, (242, 238, 226) if kind == 'L' else (196, 190, 176))

def tex_boards(iso, m, kind, c):
    u, z = iso.face_uv(kind, c)
    base = np.array((58, 56, 66) if kind == 'L' else (38, 38, 46), np.float32)
    img = np.zeros(m.shape + (3,), np.float32); img[:] = base
    img[(np.floor(z) % 4) == 0] = base * 0.6
    img[(np.floor(u) % 14) == 0] = base * 0.55
    return img.astype(np.uint8)

def tex_wood(iso, m, kind, c, stops=CEDAR):
    u, z = iso.face_uv(kind, c)
    L = (0.62 if kind == 'L' else 0.32) + 0.12 * (((np.floor(u / 3)) % 2) == 0)
    img = tones(None, L, stops)
    img[(np.floor(u) % 6) == 0] = hexc(stops[0])
    return img

def tex_stone(iso, m, kind, c, row=7, bw=12):
    u, z = iso.face_uv(kind, c)
    r = np.floor(z / row)
    off = (r % 2) * bw / 2
    col = np.floor((u + off) / bw)
    base = np.array((176, 170, 156) if kind == 'L' else (124, 118, 108), np.float32)
    ri, ci = r.astype(np.int64) & 1023, col.astype(np.int64) & 1023
    jit = (((ri * 73856093) ^ (ci * 19349663)) >> 4 & 0xff) / 255.0
    img = base[None, None, :] * (0.86 + 0.24 * jit[..., None])
    mort = ((z - r * row) < 1) | (((u + off) - col * bw) < 1)
    img[mort] = base * 0.45
    hi = ((z - r * row) >= row - 1.5) & ~mort
    img[hi] = np.minimum(img[hi] * 1.12, 255)
    return np.clip(img, 0, 255).astype(np.uint8)

def iso_box(iso, x0, y0, x1, y1, z0, z1, texL, texR, top=None, batter=0):
    """Box (optionally battered: the base is `batter` wider on every side). texL/texR(iso, m, kind, c)."""
    b = batter
    L = iso.poly([(x0 - b, y1 + b, z0), (x1 + b, y1 + b, z0), (x1, y1, z1), (x0, y1, z1)])
    R = iso.poly([(x1 + b, y0 - b, z0), (x1 + b, y1 + b, z0), (x1, y1, z1), (x1, y0, z1)])
    iso.fill(L, texL(iso, L, 'L', y1 + b * 0.5))
    iso.fill(R, texR(iso, R, 'R', x1 + b * 0.5))
    if top is not None:
        T = iso.poly([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)])
        iso.fill(T, colimg(T.shape, top) if not isinstance(top, np.ndarray) else top)
    return L, R

def window(iso, kind, c, u0, u1, z0, z1, frame=(30, 26, 30), lattice=True):
    if kind == 'L':
        m = iso.poly([(u0, c, z0), (u1, c, z0), (u1, c, z1), (u0, c, z1)])
    else:
        m = iso.poly([(c, u0, z0), (c, u1, z0), (c, u1, z1), (c, u0, z1)])
    u, z = iso.face_uv(kind, c)
    img = colimg(m.shape, (40, 34, 38))
    if lattice:
        bars = m & ((np.floor(u) % 3) == 0)
        img[bars] = (110, 84, 60)
    iso.fill(m, img)
    return m

def eave_curve(a, b, z, up, n=12):
    """Points from world (x, y) a to b at height z, corners lifted by `up` (upturned eaves)."""
    out = []
    for k in range(n + 1):
        t = k / n
        lift = up * (abs(2 * t - 1) ** 3)
        out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z + lift))
    return out

def iso_roof(iso, x0, y0, x1, y1, ze, rise, o=6, up=4, ridge_axis=None, stops=KAWARA, ridge=True, inset=0.9):
    """Hip roof with upturned eaves over [x0,x1]x[y0,y1], eaves at ze, ridge `rise` higher."""
    X0, Y0, X1, Y1 = x0 - o, y0 - o, x1 + o, y1 + o
    w, d = X1 - X0, Y1 - Y0
    if ridge_axis is None: ridge_axis = 'x' if w >= d else 'y'
    zr = ze + rise
    if ridge_axis == 'x':
        h = d / 2
        ra, rb = (X0 + h * inset, (Y0 + Y1) / 2, zr), (X1 - h * inset, (Y0 + Y1) / 2, zr)
        if ra[0] > rb[0]: ra = rb = ((X0 + X1) / 2, (Y0 + Y1) / 2, zr)
    else:
        h = w / 2
        ra, rb = ((X0 + X1) / 2, Y0 + h * inset, zr), ((X0 + X1) / 2, Y1 - h * inset, zr)
        if ra[1] > rb[1]: ra = rb = ((X0 + X1) / 2, (Y0 + Y1) / 2, zr)
    cBL, cFL, cFR, cBR = (X0, Y1), (X1, Y1), (X1, Y0), (X0, Y0)       # back-left.. in world
    # faces: left slope (towards +y), right slope (towards +x), back ones first
    if ridge_axis == 'x':
        back = [eave_curve((X0, Y0), (X1, Y0), ze, up) + [rb, ra], eave_curve((X0, Y1), (X0, Y0), ze, up) + [ra]]
        left = eave_curve((X0, Y1), (X1, Y1), ze, up) + [rb, ra]
        right = eave_curve((X1, Y1), (X1, Y0), ze, up) + [rb]
    else:
        back = [eave_curve((X1, Y0), (X0, Y0), ze, up) + [ra], eave_curve((X0, Y0), (X0, Y1), ze, up) + [rb, ra]]
        left = eave_curve((X0, Y1), (X1, Y1), ze, up) + [rb]
        right = eave_curve((X1, Y1), (X1, Y0), ze, up) + [ra, rb]
    st = [hexc(c) for c in stops]
    for b in back:
        m = iso.poly(b); iso.fill(m, st[0])
    ml = iso.poly(left)
    mr = iso.poly(right)
    # tile rows run down the slope: stripes along the eave direction
    X, Y = iso.xx - iso.cx, iso.yy - iso.cy
    imgL = colimg(ml.shape, st[2] if len(st) > 2 else st[1])
    imgL = tones(None, np.full(ml.shape, 0.78), stops)
    stripeL = (np.floor((X + 0.0) / 4) % 2) == 0
    imgL[stripeL] = tones(None, np.full(ml.shape, 0.62), stops)[stripeL]
    imgR = tones(None, np.full(mr.shape, 0.42), stops)
    stripeR = (np.floor((X) / 4) % 2) == 0
    imgR[stripeR] = tones(None, np.full(mr.shape, 0.3), stops)[stripeR]
    iso.fill(ml, imgL); iso.fill(mr, imgR)
    s = iso.s
    # eave lip: light tile ends along the front eaves
    for pts, m in ((left, ml), (right, mr)):
        ev = line_mask(s.a.shape, [iso.P(*p) for p in pts[:13]], 2) & m
        s.rgb[ev] = (196, 206, 220) if m is ml else (120, 132, 150)
        s.rgb[line_mask(s.a.shape, [iso.P(*p) for p in pts[:13]], 1) & m] = OUTLINE
    if ridge:
        rr = line_mask(s.a.shape, [iso.P(*ra), iso.P(*rb)], 3) if ra != rb else disc(np.zeros(s.a.shape, bool), *iso.P(*ra), 2)
        hips = np.zeros(s.a.shape, bool)
        for c, r_ in ((cFL, rb if ridge_axis == 'x' else rb), (cFR, rb if ridge_axis == 'x' else ra), (cBL, ra if ridge_axis == 'x' else rb)):
            hips |= line_mask(s.a.shape, [iso.P(c[0], c[1], ze + up), iso.P(*r_)], 2)
        cap = rr | hips
        s.rgb[cap] = (44, 52, 66); s.a |= cap
        hl = line_mask(s.a.shape, [(iso.P(*ra)[0], iso.P(*ra)[1] - 1), (iso.P(*rb)[0], iso.P(*rb)[1] - 1)], 1) if ra != rb else np.zeros_like(cap)
        s.rgb[hl] = (150, 162, 182)
        outline_pass(s, only=cap)
    return ra, rb, zr

def shachi(iso, p, side=1, size=1.0):
    """Gold shachihoko (ridge-end fish) curling up at screen point p."""
    s = iso.s
    x, y = p
    pts = [(x, y), (x + side * 1 * size, y - 4 * size), (x + side * 3.5 * size, y - 7 * size), (x + side * 2 * size, y - 9 * size), (x - side * 0.5 * size, y - 7 * size)]
    m = line_mask(s.a.shape, pts, max(2, int(2 * size)))
    m |= disc(np.zeros(s.a.shape, bool), x, y - 1, 1.8 * size)
    s.rgb[m] = JP_GOLD; s.a |= m
    s.rgb[m & (iso.xx > x + side * 1)] = JP_GOLD_D
    outline_pass(s, only=m)

def gable(iso, kind, c, u0, u1, zb, h, o=2):
    """Chidori-hafu: triangular plaster gable with flared tile verges, standing in a face plane."""
    um = (u0 + u1) / 2
    if kind == 'L':
        P = lambda u, z: iso.P(u, c, z)
    else:
        P = lambda u, z: iso.P(c, u, z)
    s = iso.s
    tri = poly_mask(s.a.shape, [P(u0, zb), P(u1, zb), P(um, zb + h)])
    iso.fill(tri, colimg(tri.shape, (238, 234, 220) if kind == 'L' else (194, 188, 174)))
    vg = line_mask(s.a.shape, [P(u0 - o, zb - 1 + 2), P(u0 - o + 1, zb - 1), P(um, zb + h + 1), P(u1 + o - 1, zb - 1), P(u1 + o, zb + 1)], 3)
    s.rgb[vg] = (60, 72, 92); s.a |= vg
    outline_pass(s, only=vg)
    gd = disc(np.zeros(s.a.shape, bool), *P(um, zb + h * 0.55), 1.6) & tri
    s.rgb[gd] = JP_GOLD

def plaster_tier(iso, x0, y0, x1, y1, z0, z1, boards=0.4, win=2):
    """White-plaster storey with black boards (shitamiyita) on the lower part and windows."""
    zb = z0 + (z1 - z0) * boards
    if boards > 0:
        iso_box(iso, x0, y0, x1, y1, z0, zb, lambda i, m, k, c: tex_boards(i, m, k, c), lambda i, m, k, c: tex_boards(i, m, k, c))
    iso_box(iso, x0, y0, x1, y1, zb, z1, tex_plaster, tex_plaster)
    # timber band under the eaves
    iso_box(iso, x0, y0, x1, y1, z1 - 3, z1, lambda i, m, k, c: tex_wood(i, m, k, c), lambda i, m, k, c: tex_wood(i, m, k, c))
    for kind, c, a, b in (('L', y1, x0, x1), ('R', x1, y0, y1)):
        n = win
        span = b - a
        ww = min(8, span / (2 * n + 1))
        for i in range(n):
            u = a + span * (i + 0.5) / n - ww / 2
            window(iso, kind, c, u, u + ww, zb + (z1 - zb) * 0.3, zb + (z1 - zb) * 0.72)

def stone_base(iso, x0, y0, x1, y1, z0, z1, batter):
    iso_box(iso, x0, y0, x1, y1, z0, z1, tex_stone, tex_stone, top=(206, 196, 170), batter=batter)

def nobori(iso, x, y, z, hgt=46, w=9):
    """Tall vertical banner on a black pole: white cloth with the red sun, cross-bar on top."""
    s = iso.s
    px, py = iso.P(x, y, z)
    pole = line_mask(s.a.shape, [(px, py), (px, py - hgt)], 2)
    s.rgb[pole] = (34, 30, 34); s.a |= pole
    top = py - hgt + 3
    fl = poly_mask(s.a.shape, [(px + 1, top), (px + w, top + w * 0.5 * 0), (px + w, top + hgt * 0.62), (px + 1, top + hgt * 0.62)])
    s.rgb[fl] = (246, 242, 230); s.a |= fl
    s.rgb[fl & (iso.xx >= px + w - 1)] = (200, 194, 180)
    sun = disc(s.a, px + w / 2 + 0.5, top + hgt * 0.2, w * 0.3) & fl
    s.rgb[sun] = SUN
    bar = line_mask(s.a.shape, [(px, top - 1), (px + w, top - 1)], 1)
    s.rgb[bar] = (34, 30, 34); s.a |= bar
    tip = disc(s.a, px, py - hgt - 1, 1.3); s.rgb[tip] = JP_GOLD; s.a |= tip
    outline_pass(s, only=fl | pole | bar | tip)

def gate(iso, x0, y0, x1, y1, z0, z1):
    """Black-timber gate house with heavy doors on both front faces and a tile roof."""
    iso_box(iso, x0, y0, x1, y1, z0, z1, lambda i, m, k, c: tex_boards(i, m, k, c), lambda i, m, k, c: tex_boards(i, m, k, c))
    s = iso.s
    for kind, c, a, b in (('L', y1, x0, x1), ('R', x1, y0, y1)):
        um = (a + b) / 2
        d = window(iso, kind, c, um - 6, um + 6, z0, z0 + (z1 - z0) * 0.72, lattice=False)
        u, z = iso.face_uv(kind, c)
        img = tex_wood(iso, d, kind, c, ['#2a140a', '#5a3018', '#8a5430'])
        s.rgb[d] = img[d]
        studs = d & ((np.floor(u) % 4) == 1) & ((np.floor(z) % 5) == 2)
        s.rgb[studs] = JP_GOLD_D
        s.rgb[d & dilate(~d, 1)] = OUTLINE
        s.rgb[d & (np.abs(u - um) < 0.6)] = OUTLINE

def grain(s, amt=0.06, seed=1):
    """Deterministic per-pixel brightness noise so flat faces get the hand-drawn grain of the
    HerpDerp buildings (outline pixels stay clean)."""
    rng = np.random.RandomState(seed)
    n = rng.uniform(-amt, amt, s.a.shape)
    m = s.a & ~is_dark(s.rgb, 0.12)
    f = s.rgb.astype(np.float32) * (1 + n[..., None])
    s.rgb[m] = np.clip(f[m], 0, 255).astype(np.uint8)

def b_hall():
    """Tenshu: stone platform with corner yagura, gate and walls; the keep rises on its own
    battered ishigaki in four white storeys under grey-blue upturned roofs, gold shachi on top."""
    F = 240
    s = new_canvas(560, 640, 0, 0)
    iso = Iso(s, 280, 340)
    stone_base(iso, 12, 12, 228, 228, 0, 22, 8)
    for (a, b) in ((18, 172), (172, 18)):
        stone_base(iso, a, b, a + 48, b + 48, 22, 36, 3)
        plaster_tier(iso, a + 2, b + 2, a + 46, b + 46, 36, 70, 0.45, 1)
        iso_roof(iso, a + 2, b + 2, a + 46, b + 46, 70, 16, o=9, up=7, ridge=False)
        plaster_tier(iso, a + 10, b + 10, a + 38, b + 38, 78, 98, 0.0, 1)
        ra, rb, _ = iso_roof(iso, a + 10, b + 12, a + 38, b + 36, 98, 18, o=8, up=6, ridge_axis='x')
    # tenshu
    stone_base(iso, 60, 60, 180, 180, 22, 62, 12)
    plaster_tier(iso, 64, 64, 176, 176, 62, 124, 0.42, 3)
    iso_roof(iso, 64, 64, 176, 176, 124, 26, o=16, up=10, ridge=False)
    gable(iso, 'L', 192, 98, 142, 128, 26)
    gable(iso, 'R', 192, 98, 142, 128, 26)
    plaster_tier(iso, 80, 80, 160, 160, 138, 188, 0.0, 2)
    iso_roof(iso, 80, 80, 160, 160, 188, 22, o=14, up=9, ridge=False)
    gable(iso, 'L', 174, 104, 136, 190, 20)
    plaster_tier(iso, 94, 94, 146, 146, 202, 244, 0.0, 2)
    iso_roof(iso, 94, 94, 146, 146, 244, 18, o=12, up=8, ridge=False)
    gable(iso, 'R', 158, 106, 134, 246, 16)
    plaster_tier(iso, 104, 104, 136, 136, 256, 292, 0.0, 1)
    ra, rb, zr = iso_roof(iso, 100, 108, 140, 132, 292, 30, o=12, up=9, ridge_axis='x')
    shachi(iso, iso.P(*ra), -1, 1.6); shachi(iso, iso.P(*rb), 1, 1.6)
    # front walls and the gate at the front corner
    iso_box(iso, 70, 216, 190, 222, 22, 38, tex_plaster, tex_plaster)
    iso_roof(iso, 70, 216, 190, 222, 38, 5, o=3, up=1)
    iso_box(iso, 216, 70, 222, 190, 22, 38, tex_plaster, tex_plaster)
    iso_roof(iso, 216, 70, 222, 190, 38, 5, o=3, up=1)
    gate(iso, 190, 190, 226, 226, 22, 56)
    ra, rb, _ = iso_roof(iso, 190, 192, 226, 224, 56, 16, o=7, up=6, ridge_axis='x')
    nobori(iso, 176, 232, 22, 72, 13); nobori(iso, 232, 176, 22, 72, 13)
    grain(s, 0.05, 1)
    outline_pass(s); outline_pass(s)
    s.ax, s.ay = 280, 340 + F
    return s

def post_wall(iso, x0, y0, x1, y1, z0, z1, step=14, low=0.3):
    """Cedar post-and-beam wall with white plaster infill and a board skirt."""
    zb = z0 + (z1 - z0) * low
    iso_box(iso, x0, y0, x1, y1, z0, zb, lambda i, m, k, c: tex_wood(i, m, k, c), lambda i, m, k, c: tex_wood(i, m, k, c))
    def tex(i, m, k, c):
        img = tex_plaster(i, m, k)
        u, z = i.face_uv(k, c)
        a = (x0 if k == 'L' else y0)
        post = (np.mod(u - a, step) < 2.2) | (z > z1 - 3) | (z < zb + 1.5)
        img[post] = (122, 74, 40) if k == 'L' else (84, 50, 28)
        return img
    iso_box(iso, x0, y0, x1, y1, zb, z1, tex, tex)

def thatch_roof(iso, x0, y0, x1, y1, ze, rise, o=6):
    """Thick straw roof (hip, steep) with a dark ridge cap; drawn with the roof helper, then straw."""
    ra, rb, zr = iso_roof(iso, x0, y0, x1, y1, ze, rise, o=o, up=0, stops=STRAW, ridge=False)
    s = iso.s
    # straw streaks: replace the tile stripes with irregular vertical strands
    X = iso.xx - iso.cx
    ys, xs = np.nonzero(s.a)
    return ra, rb, zr

def b_barracks():
    """Dōjō: raised cedar hall with plaster panels, irimoya tile roof, noren door, weapon rack."""
    s = new_canvas(320, 330, 0, 0)
    iso = Iso(s, 160, 130)
    F = 120
    stone_base(iso, 4, 4, 116, 116, 0, 6, 3)
    iso_box(iso, 10, 20, 112, 104, 6, 12, lambda i, m, k, c: tex_wood(i, m, k, c, ['#4a2a14', '#8a5a30', '#c08a50']), lambda i, m, k, c: tex_wood(i, m, k, c, ['#4a2a14', '#8a5a30', '#c08a50']), top=(176, 128, 80))
    post_wall(iso, 16, 26, 104, 96, 12, 66, 13, 0.2)
    # entrance on the long (left) face with a noren curtain and a sign board above
    d = window(iso, 'L', 96, 50, 70, 12, 44, lattice=False)
    s.rgb[d] = (40, 30, 26); s.rgb[d & dilate(~d, 1)] = OUTLINE
    nr = iso.poly([(50, 96.5, 44), (70, 96.5, 44), (70, 96.5, 32), (50, 96.5, 32)])
    u, z = iso.face_uv('L', 96.5)
    img = colimg(nr.shape, (40, 56, 104))
    img[(np.mod(u - 50, 5) < 0.8)] = (24, 32, 64)
    iso.fill(nr, img)
    mon = disc(s.a, *iso.P(60, 96.5, 38.5), 2.6) & nr
    s.rgb[mon] = (240, 236, 224)
    kb = iso.poly([(52, 96.6, 54), (68, 96.6, 54), (68, 96.6, 48), (52, 96.6, 48)])
    iso.fill(kb, colimg(kb.shape, (196, 150, 90)))
    for k in range(3):
        g = line_mask(s.a.shape, [iso.P(55 + k * 4.5, 96.6, 52.5), iso.P(56 + k * 4.5, 96.6, 49.5)]) & kb
        s.rgb[g] = OUTLINE
    rise, o, ze = 26, 9, 66
    ra, rb, zr = iso_roof(iso, 16, 26, 104, 96, ze, rise, o=o, up=8, ridge_axis='x', inset=0.45)
    # irimoya gable where the plane of the right hip end is cut
    zb = zr - rise * 0.6
    c = (104 + o) - (zb - ze) / rise * ((104 + o) - rb[0])
    hw = ((96 - 26) / 2 + o) * 0.5
    gable(iso, 'R', c, rb[1] - hw, rb[1] + hw, zb, zr - zb + 1)
    shachi(iso, iso.P(*ra), -1, 1.1); shachi(iso, iso.P(*rb), 1, 1.1)
    # weapon rack with spears and a nobori by the door
    rk = [(24, 112, 6), (44, 112, 6)]
    for x in range(26, 44, 4):
        sp = line_mask(s.a.shape, [iso.P(x, 110, 6), iso.P(x + 1, 110, 40)], 1)
        s.rgb[sp] = (110, 70, 40); s.a |= sp
        tip = line_mask(s.a.shape, [iso.P(x + 1, 110, 40), iso.P(x + 1.2, 110, 45)], 1)
        s.rgb[tip] = (220, 226, 236); s.a |= tip
    iso_box(iso, 22, 108, 46, 112, 6, 9, lambda i, m, k, c: tex_wood(i, m, k, c), lambda i, m, k, c: tex_wood(i, m, k, c))
    iso_box(iso, 22, 108, 46, 112, 26, 28, lambda i, m, k, c: tex_wood(i, m, k, c), lambda i, m, k, c: tex_wood(i, m, k, c))
    nobori(iso, 84, 112, 6, 58, 11)
    grain(s, 0.05, 2)
    outline_pass(s); outline_pass(s)
    s.ax, s.ay = 160, 130 + F
    return s

def b_farm():
    """Minka farmhouse: cedar walls, thick thatched roof, rice paddy and a straw stack."""
    s = new_canvas(170, 170, 0, 0)
    iso = Iso(s, 85, 50)
    F = 56
    # rice paddy in front: water with rows of green shoots, low earth bund
    iso_box(iso, 0, 30, 30, 58, 0, 2, lambda i, m, k, c: colimg(m.shape, (120, 88, 52)), lambda i, m, k, c: colimg(m.shape, (92, 66, 40)))
    w = iso.poly([(2, 32, 2), (28, 32, 2), (28, 56, 2), (2, 56, 2)])
    img = colimg(w.shape, (86, 140, 160))
    X, Y = iso.xx - iso.cx, iso.yy - iso.cy
    img[(np.mod(X + 2 * Y, 7) < 1.5)] = (124, 176, 196)
    iso.fill(w, img)
    for a in range(5, 28, 4):
        for b in range(35, 56, 4):
            px, py = iso.P(a, b, 2)
            sh = line_mask(s.a.shape, [(px, py), (px, py - 3)], 1) | line_mask(s.a.shape, [(px + 1, py), (px + 2, py - 2)], 1)
            s.rgb[sh] = (70, 160, 60); s.a |= sh
    # house
    stone_base(iso, 22, 4, 58, 34, 0, 3, 1)
    post_wall(iso, 24, 6, 56, 32, 3, 22, 8, 0.3)
    d = window(iso, 'L', 32, 34, 42, 3, 17, lattice=False)
    s.rgb[d] = (44, 34, 30); s.rgb[d & dilate(~d, 1)] = OUTLINE
    window(iso, 'R', 56, 12, 20, 10, 17)
    ra, rb, zr = iso_roof(iso, 24, 6, 56, 32, 22, 26, o=6, up=0, stops=['#6a4a1a', '#b88c44', '#e8c878'], ridge=False)
    # straw strands + dark ridge cap with crossed chigi
    rr = line_mask(s.a.shape, [iso.P(*ra), iso.P(*rb)], 4)
    s.rgb[rr] = (60, 44, 30); s.a |= rr
    for p in (ra, rb):
        x, y = iso.P(*p)
        ch = line_mask(s.a.shape, [(x - 3, y - 5), (x + 3, y + 1)], 2) | line_mask(s.a.shape, [(x + 3, y - 5), (x - 3, y + 1)], 2)
        s.rgb[ch] = (70, 46, 28); s.a |= ch
    outline_pass(s, only=rr)
    # straw stack (inaka-zuka) by the paddy
    sx, sy = iso.P(50, 46, 0)
    st = poly_mask(s.a.shape, [(sx - 7, sy), (sx + 7, sy), (sx + 5, sy - 10), (sx, sy - 16), (sx - 5, sy - 10)])
    s.rgb[st] = tones(st, 0.75 - 0.6 * (iso.xx[st] - sx) / 7 * 0 + 0 * 0, STRAW) if False else tones(None, 0.8 - 0.5 * (iso.xx - sx) / 7, STRAW)[st]
    s.a |= st
    s.rgb[st & (np.abs(iso.yy - (sy - 7)) < 0.6)] = (120, 80, 40)
    outline_pass(s, only=st)
    grain(s, 0.05, 3)
    outline_pass(s); outline_pass(s)
    s.ax, s.ay = 85, 50 + F
    return s

def b_workshop():
    """Forge: open-fronted smithy under a tile roof, glowing hearth, anvil, a cannon on trestles."""
    s = new_canvas(220, 220, 0, 0)
    iso = Iso(s, 110, 80)
    F = 76
    stone_base(iso, 4, 4, 72, 72, 0, 4, 2)
    post_wall(iso, 10, 10, 56, 48, 4, 40, 10, 0.25)
    # open front bay with the hearth glow
    d = window(iso, 'L', 48, 18, 44, 4, 30, lattice=False)
    u, z = iso.face_uv('L', 48)
    img = colimg(d.shape, (40, 28, 26))
    img[(z < 14)] = (70, 40, 26)
    glow = d & (np.hypot(u - 26, (z - 10) * 1.5) < 7)
    img[glow] = (255, 150, 40)
    img[d & (np.hypot(u - 26, (z - 10) * 1.5) < 3.5)] = (255, 236, 120)
    s.rgb[d] = img[d]; s.rgb[d & dilate(~d, 1)] = OUTLINE
    ra, rb, zr = iso_roof(iso, 10, 10, 56, 48, 40, 26, o=9, up=6, ridge_axis='x')
    # stone chimney with smoke
    iso_box(iso, 46, 16, 54, 24, zr - 18, zr + 12, tex_stone, tex_stone, top=(60, 50, 50))
    cx, cy = iso.P(50, 20, zr + 12)
    puff(s, cx + 2, cy - 7, 6, 11)
    puff(s, cx + 7, cy - 17, 5, 12)
    # anvil + cannon barrel on trestles
    iso_box(iso, 54, 56, 62, 62, 4, 10, lambda i, m, k, c: tex_wood(i, m, k, c), lambda i, m, k, c: tex_wood(i, m, k, c))
    iso_box(iso, 52, 56, 64, 62, 10, 14, lambda i, m, k, c: colimg(m.shape, (110, 112, 124) if k == 'L' else (70, 72, 84)), lambda i, m, k, c: colimg(m.shape, (110, 112, 124) if k == 'L' else (70, 72, 84)), top=(150, 152, 164))
    for x in (16, 36):
        iso_box(iso, x, 58, x + 3, 66, 4, 12, lambda i, m, k, c: tex_wood(i, m, k, c), lambda i, m, k, c: tex_wood(i, m, k, c))
    bx, by = iso.P(12, 62, 15)
    barrel(s, bx, by, -0.46, 40, 5.0, 4.0)
    for k, x, y in [('woodpile', 150, 112), ('barrels', 190, 104), ('crate', 176, 128)]:
        pass
    blit(s, load('woodpile'), *iso.P(68, 30, 4))
    blit(s, load('barrels'), *iso.P(74, 50, 2))
    grain(s, 0.05, 4)
    outline_pass(s); outline_pass(s)
    s.ax, s.ay = 110, 80 + F
    return s

def b_tower():
    """Yagura: battered stone base, two white storeys with black boards, upturned roofs, banner."""
    s = new_canvas(160, 360, 0, 0)
    iso = Iso(s, 80, 250)
    stone_base(iso, 12, 12, 48, 48, 0, 40, 7)
    plaster_tier(iso, 14, 14, 46, 46, 40, 118, 0.45, 1)
    iso_roof(iso, 14, 14, 46, 46, 118, 14, o=9, up=7, ridge=False)
    plaster_tier(iso, 18, 18, 42, 42, 128, 178, 0.0, 1)
    ra, rb, zr = iso_roof(iso, 16, 20, 44, 40, 178, 24, o=9, up=8, ridge_axis='x')
    shachi(iso, iso.P(*ra), -1, 1.2); shachi(iso, iso.P(*rb), 1, 1.2)
    grain(s, 0.05, 5)
    outline_pass(s); outline_pass(s)
    nobori(iso, 50, 8, 40, 0, 0) if False else None
    s.ax, s.ay = 80, 250 + 60
    return s

# ---------------------------------------------------------------- animation
# Every unit gets idle1..4 (breathing), walk1..8, attack1..6, hit1..2 and dead1..6.  New
# in-betweens are posed, never blended: the feet are cut out of the idle frame and stepped
# (shifted, sheared from the hip, lifted), the upper body bobs, leans and rotates as one part.
CUR_ANIM = 'idle'
WALK_N = 8

def close_outline(s, thr=0.2):
    """Outline only where a colour pixel touches transparency (never thickens an existing rim)."""
    col = s.a & ~is_dark(s.rgb, thr)
    ring = dilate(col) & ~s.a
    s.rgb[ring] = OUTLINE
    s.a |= ring

def move(s, mask, dx, dy):
    """Masked pixels moved by (dx, dy) and drawn over the rest."""
    m = mask & s.a
    o = s.copy()
    o.a &= ~m
    mm = shift(m, dx, dy)
    for c in range(3): o.rgb[..., c][mm] = shift(s.rgb[..., c], dx, dy)[mm]
    o.a |= mm
    return o

def heal(s, region):
    """Close the 1-px pinholes nearest-neighbour rotation leaves inside a part."""
    cnt = sum(shift(s.a, dx, dy).astype(np.int32) for dx, dy in N4)
    hole = region & ~s.a & (cnt >= 3)
    for dx, dy in N4:
        src = hole & shift(s.a, dx, dy)
        for c in range(3): s.rgb[..., c][src] = shift(s.rgb[..., c], dx, dy)[src]
        s.a |= src
        hole &= ~src

def rotate(s, ang, px, py, mask=None):
    """Rotate the masked part (default: everything) by `ang` degrees (+ = clockwise on screen)
    around (px, py), nearest neighbour on the art grid, then re-close its outline."""
    m = s.a if mask is None else (mask & s.a)
    o = s.copy()
    o.a &= ~m
    a = math.radians(ang)
    c, si = math.cos(a), math.sin(a)
    yy, xx = np.mgrid[:s.h, :s.w]
    dx, dy = xx - px, yy - py
    sx = np.round(c * dx + si * dy + px).astype(int)
    sy = np.round(-si * dx + c * dy + py).astype(int)
    ok = (sx >= 0) & (sx < s.w) & (sy >= 0) & (sy < s.h)
    sx, sy = np.where(ok, sx, 0), np.where(ok, sy, 0)
    v = ok & m[sy, sx]
    o.rgb[v] = s.rgb[sy[v], sx[v]]
    o.a |= v
    heal(o, dilate(v, 1))
    close_outline(o)
    return o

class Rig:
    """Feet of a unit: rows >= ay+zy inside [x0, x1] (relative to the anchor) are the feet,
    split at `split` into the back and the front foot."""
    def __init__(self, zy, x0, x1, split, amp=3.5, lift=3, shear=0.35, bob=(0, 0, -1, -1, 0, 0, -1, -1)):
        self.zy, self.x0, self.x1, self.split = zy, x0, x1, split
        self.amp, self.lift, self.shear, self.bob = amp, lift, shear, bob
    def zone(self, s):
        z = np.zeros_like(s.a)
        z[s.ay + self.zy:, max(s.ax + self.x0, 0):s.ax + self.x1 + 1] = True
        return z & s.a
    def pivot(self, s):
        return s.ax + (self.x0 + self.x1) / 2.0, s.ay + self.zy

def step_feet(s, rig, k, n=WALK_N, body=None):
    """Walk frame k of n: feet from `s` step (back foot phase 0, front foot phase pi), the body
    (default: everything else of `s`) bobs and is drawn over them."""
    zone = rig.zone(s)
    xx = np.mgrid[:s.h, :s.w][1]
    out = new_canvas(s.w, s.h, s.ax, s.ay)
    top = s.ay + rig.zy
    hgt = max(-rig.zy, 1)
    feet = []
    for ph, side in ((0.0, xx < s.ax + rig.split), (math.pi, xx >= s.ax + rig.split)):
        p = 2 * math.pi * k / n + ph
        dx = -rig.amp * math.cos(p)
        lf = int(round(rig.lift * max(0.0, math.sin(p))))
        ys, xs = np.nonzero(zone & side)
        t = np.clip((ys - top) / hgt, 0, 1)
        nx = np.floor(xs + dx * (rig.shear + (1 - rig.shear) * t) + 0.5).astype(int)
        feet.append((ys - lf, nx, s.rgb[ys, xs], lf))
    def stamp(f):
        ny, nx, col, _ = f
        out.rgb[ny, nx] = col
        out.a[ny, nx] = True
    stamp(feet[0])                        # back foot: behind the body
    if not feet[1][3]: stamp(feet[1])
    b = s if body is None else body
    bm = b.a & ~rig.zone(b)
    bob = rig.bob[k % len(rig.bob)]
    mm = shift(bm, 0, bob)
    for c in range(3): out.rgb[..., c][mm] = shift(b.rgb[..., c], 0, bob)[mm]
    out.a |= mm
    if feet[1][3]: stamp(feet[1])         # a raised front foot swings in front of the hem
    close_outline(out)
    return out

def breathe(s, rig):
    """idle1..4: chest compresses by one art pixel, then the whole upper body sinks."""
    yy = np.mgrid[:s.h, :s.w][0]
    up = s.a & ~rig.zone(s)
    top = bbox(s.a)[1]
    hem = s.ay + rig.zy
    chest = int(top + 0.6 * (hem - top))
    i2 = move(s, up & (yy < chest), 0, 1)
    i3 = move(s, up & (yy < hem - 1), 0, 1)
    for f in (i2, i3): close_outline(f)
    return [s, i2, i3, i2.copy()]

def lean(s, rig, ang):
    px, py = rig.pivot(s)
    return rotate(s, ang, px, py, s.a & ~rig.zone(s))

def humanoid(src, conv, rig, post=None, back=-1):
    """All frames of a foot unit built from the HerpDerp frames of `src` through `conv`."""
    global CUR_ANIM
    cache = {}
    def C(a):
        global CUR_ANIM
        if a not in cache:
            CUR_ANIM = a
            s = conv(load('%s_%s' % (src, a), pad=32))
            cache[a] = post(s) if post else s
        return cache[a].copy()
    I = C('idle')
    fr = {}
    for i, f in enumerate(breathe(I, rig)): fr['idle%d' % (i + 1)] = f
    for k in range(WALK_N): fr['walk%d' % (k + 1)] = step_feet(I, rig, k)
    a1 = C('attack1')
    fr['attack1'] = a1
    fr['attack2'] = lean(a1, rig, -7 * (1 if back < 0 else -1))
    fr['attack3'], fr['attack4'], fr['attack5'] = C('attack2'), C('attack3'), C('attack4')
    fr['attack6'] = lean(fr['idle3'], rig, 4)
    fr['hit1'], fr['hit2'] = C('hit1'), C('hit2')
    h2 = C('hit2')
    fr['dead1'] = rotate(h2, -15, h2.ax + rig.x0 + 4, h2.ay)
    for i in range(1, 5): fr['dead%d' % (i + 1)] = C('dead%d' % i)
    CUR_ANIM = 'idle'
    return fr

def dead_level():
    """0 standing/hit, 1 falling, 2 lying (HerpDerp dead2..4)."""
    if not CUR_ANIM.startswith('dead'): return 0
    return 1 if CUR_ANIM == 'dead1' else 2

# ---------------------------------------------------------------- cavalry / siege animation
def jp_knight_frames():
    """Mounted samurai: procedural horse (8-phase walk, rearing fall) + the footman as rider."""
    S = 1.3
    ox, gy = 85, 114
    riders = {a: rider_frame(a) for a in ('idle', 'attack1', 'attack2', 'attack3', 'attack4', 'hit1', 'hit2')}
    def rider_pose(a, ang=0.0, sink=0, chest=False):
        r, bx, cut = riders[a]
        r = Spr(r.rgb.copy(), r.a.copy(), r.ax, r.ay)
        yy = np.mgrid[:r.h, :r.w][0]
        if chest:
            top = bbox(r.a)[1]
            r = move(r, yy < top + 0.55 * (cut - top), 0, 1)
        if sink: r = move(r, yy < cut - 1, 0, sink)
        if ang: r = rotate(r, ang, bx, cut - 2)
        close_outline(r)
        return r, bx, cut
    def mounted(rp, k=None, mode='stand', bob=0, pose=None):
        s = new_canvas(170, 130, ox, gy)
        by = horse(s, ox, gy, k, mode, bob, S, n=WALK_N, pose=pose)
        r, bx, cut = rp
        sx, sy = ox - 4, by - 10
        ys, xs = np.nonzero(r.a)
        band = (ys > cut - 16) & (ys < cut - 4)
        back = xs[band].min() if band.any() else bx - 10
        sashimono(s, int(round(sx + (back - bx) + 3)), int(sy - 4))
        blit(s, Spr(r.rgb, r.a, int(round(bx)), cut), sx, sy)
        saddle(s, sx - 1, by)
        rider_leg(s, sx + 1, by)
        outline_pass(s)
        return s
    fr = {}
    for i, (ch, sk) in enumerate(((False, 0), (True, 0), (False, 1), (True, 0))):
        fr['idle%d' % (i + 1)] = mounted(rider_pose('idle', chest=ch, sink=sk))
    bob = [0, -1, -1, 0, 0, -1, -1, 0]
    ground = bbox(fr['idle1'].a)[3]
    for k in range(WALK_N):
        f = mounted(rider_pose('idle'), k, 'walk', bob[k])
        gap = ground - bbox(f.a)[3]      # plant the lowest hoof: a walking horse never floats
        fr['walk%d' % (k + 1)] = move(f, f.a, 0, gap) if gap else f
    fr['attack1'] = mounted(rider_pose('attack1'))
    fr['attack2'] = mounted(rider_pose('attack1', -8))
    fr['attack3'] = mounted(rider_pose('attack2'))
    fr['attack4'] = mounted(rider_pose('attack3'))
    fr['attack5'] = mounted(rider_pose('attack4'))
    fr['attack6'] = mounted(rider_pose('idle', 5, sink=1))
    fr['hit1'] = move(mounted(rider_pose('hit1')), np.ones((130, 170), bool), -1, 0)
    fr['hit2'] = mounted(rider_pose('hit2'), bob=1)
    # fall: rears, buckles onto its knees, rolls on its side; the rider is thrown off backwards
    rear = mounted(rider_pose('hit2'), pose={0: (1.5, 0.3), 2: (1.2, 0.1)})
    fr['dead1'] = rotate(rear, -14, ox - 12 * S, gy)
    kneel = new_canvas(170, 130, ox, gy)
    horse(kneel, ox, gy, mode='stand', pose={0: (0.6, -1.9), 2: (0.5, -1.9), 1: (0.3, 0.0), 3: (0.2, 0.0)})
    kneel = rotate(kneel, 13, ox - 12 * S, gy)
    def rider_down(n):
        r = jp_footman(load('landsknecht_dead%d' % n, pad=14))
        return r
    blit(kneel, rider_down(1), ox - 30, gy - 8)
    fr['dead2'] = kneel
    for i, (lift, rd, dx) in enumerate(((4, 2, -34), (0, 2, -36), (0, 3, -36), (0, 4, -36))):
        s = new_canvas(170, 130, ox, gy)
        horse(s, ox + 8, gy - lift, mode='dead')
        blit(s, rider_down(rd), ox + dx, gy + 2)
        fr['dead%d' % (i + 3)] = s
    return fr

def jp_siege_frames():
    """Ozutsu cannon: rolling wheel (8 frames = one spoke period), recoil + smoke, collapse."""
    # fork removed before the faction pass, so the straw kasa is never taken for the shaft
    g = humanoid('peasant', lambda s: jp_worker(drop_fork(s)), RIGS['peasant'])
    ox, gy = 120, 104
    def gun(gf, rot=0.0, rec=0, bob=0, ang=0.15, fx=None, collapse=0.0, puffs=0):
        s = new_canvas(220, 120, ox, gy)
        L = Layer(s)
        sh = s.a.shape
        yy = np.mgrid[:sh[0], :sh[1]][0]
        x0 = ox + rec + 8
        if collapse:
            c = collapse
            blit(s, gf, ox - 44 - 6 * c, gy)
            tr = poly_mask(sh, [(x0 - 52, gy - 2 - 2 * (1 - c)), (x0 - 6, gy - 10 - 8 * (1 - c)), (x0 - 3, gy - 4 - 8 * (1 - c)), (x0 - 50, gy + 2)])
            L.part(tr, tones(None, np.full(sh, 0.55), CEDAR))
            barrel(s, x0 - 26 + 6 * (1 - c), gy - 10 - 14 * (1 - c), 0.15 - 0.19 * c)
            wheel(s, x0 + 2 + 32 * c, gy - 16 + 12 * c, 17, 0.3 * c, flat=1.0 - 0.68 * c)
            for i in range(puffs):
                puff(s, x0 - 2 + i * 6, gy - 26 - i * 11, 7 + i * 2, 30 + i)
            outline_pass(s)
            return s
        blit(s, gf, x0 - 50, gy)
        wy = gy - 16 + bob
        tr = poly_mask(sh, [(x0 - 58, gy - 4), (x0 + 8, wy - 12), (x0 + 10, wy - 4), (x0 - 56, gy + 1)])
        L.part(tr, tones(None, 0.75 - 0.4 * (yy - (wy - 12)) / 18, CEDAR))
        cheek = poly_mask(sh, [(x0 - 24, wy - 18), (x0 + 13, wy - 21), (x0 + 15, wy - 5), (x0 - 21, wy - 2)])
        L.part(cheek, tones(None, 0.62 - 0.4 * (yy - (wy - 21)) / 18, CEDAR))
        mon = disc(np.zeros(sh, bool), x0 - 13, wy - 10, 3.4)
        L.part(mon, JP_GOLD); s.rgb[disc(np.zeros(sh, bool), x0 - 13, wy - 10, 1.6)] = SUN
        for bx_ in (x0 - 46, x0 - 34):
            s.rgb[disc(np.zeros(sh, bool), bx_, gy - 3 - (bx_ - x0 + 58) * 0.12, 1.0) & tr] = (40, 36, 40)
        M, d = barrel(s, x0 - 20, wy - 24, ang)
        wheel(s, x0 + 2, wy, 17, rot)
        if fx: fx(s, M, d, x0, wy)
        outline_pass(s)
        return s
    fr = {}
    for i in range(4): fr['idle%d' % (i + 1)] = gun(g['idle%d' % (i + 1)])
    for k in range(WALK_N):
        fr['walk%d' % (k + 1)] = gun(g['walk%d' % (k + 1)], rot=k * math.pi / 32)
    fxs = [
        (0, lambda s, M, d, x0, wy: puff(s, x0 - 17, wy - 35, 3.5, 3), 'idle1', 0.15),
        (0, lambda s, M, d, x0, wy: puff(s, x0 - 17, wy - 37, 5, 4), 'idle2', 0.15),
        (-4, lambda s, M, d, x0, wy: flash(s, M[0] + d[0] * 11, M[1] + d[1] * 11, 14, d), 'idle3', 0.19),
        (-3, lambda s, M, d, x0, wy: puff(s, M[0] + d[0] * 12, M[1] + d[1] * 12 - 2, 13, 5), 'idle3', 0.17),
        (-2, lambda s, M, d, x0, wy: puff(s, M[0] + d[0] * 18, M[1] + d[1] * 18 - 7, 10, 6), 'idle2', 0.16),
        (-1, lambda s, M, d, x0, wy: puff(s, M[0] + d[0] * 24, M[1] + d[1] * 24 - 13, 6, 7), 'idle1', 0.15),
    ]
    for i, (rec, fx, gi, ang) in enumerate(fxs):
        fr['attack%d' % (i + 1)] = gun(g[gi], rec=rec, fx=fx, ang=ang)
    fr['hit1'] = gun(g['hit1'], rec=1)
    fr['hit2'] = gun(g['hit2'], rec=-1)
    deads = [(g['dead2'], 0.25, 0), (g['dead3'], 0.6, 1), (g['dead4'], 1.0, 1), (g['dead5'], 1.0, 2), (g['dead5'], 1.0, 3), (g['dead5'], 1.0, 4)]
    for i, (gf, c, n) in enumerate(deads):
        fr['dead%d' % (i + 1)] = gun(gf, collapse=c, puffs=n)
    return fr

OX_RIG = Rig(-10, 2, 36, 18, amp=2.5, lift=2, shear=0.0, bob=(0,) * 8)

def or_siege_frames():
    """Ox ram: the ox steps (both visible legs, opposite phase), nods, the disc wheel rolls."""
    C = lambda a: u_siege(load('oxram_%s' % a, pad=24))
    I = C('idle')
    yy, xx = np.mgrid[:I.h, :I.w]
    def region(s, x, y):
        sy, sx = np.mgrid[:s.h, :s.w]
        return s.a & (sx > s.ax + x) & (sy < s.ay + y)
    ox_part = lambda s: region(s, 4, -10)
    head = lambda s: region(s, 22, -12)
    wc = (I.ax - 33.5, I.ay - 12.5)
    rim = (np.hypot(xx - wc[0], yy - wc[1]) <= 10.0) & (np.hypot(xx - wc[0], yy - wc[1]) > 4.2)
    fr = {}
    i2 = move(I, head(I), 0, 1)
    i3 = move(move(I, ox_part(I), 0, 1), head(I) & ~ox_part(I), 0, 1)
    for f in (i2, i3): close_outline(f)
    fr['idle1'], fr['idle2'], fr['idle3'], fr['idle4'] = I, i2, i3, i2.copy()
    nod = [0, 0, 1, 1, 0, 0, 1, 1]
    for k in range(WALK_N):
        f = step_feet(I, OX_RIG, k)
        if nod[k]:
            f = move(f, head(f), 0, 1)
        f = rotate(f, k * 45.0 / WALK_N, wc[0], wc[1], rim)
        close_outline(f)
        fr['walk%d' % (k + 1)] = f
    every = lambda s: np.ones_like(s.a)
    a1 = C('attack1')
    fr['attack1'] = move(I, every(I), -3, 0)
    fr['attack2'] = a1
    fr['attack3'] = move(a1, every(a1), 5, 0)
    fr['attack4'] = C('attack3')
    fr['attack5'] = C('attack4')
    fr['attack6'] = move(I, every(I), -2, 0)
    fr['hit1'], fr['hit2'] = C('hit1'), C('hit2')
    h2 = C('hit2')
    fr['dead1'] = move(h2, head(h2), 0, 3)
    close_outline(fr['dead1'])
    for i in range(1, 5): fr['dead%d' % (i + 1)] = C('dead%d' % i)
    return fr

# Feet rigs of the HerpDerp bodies (art pixels relative to the feet anchor), measured on idle.
RIGS = {
    'peasant': Rig(-5, -24, 5, -6),
    'landsknecht': Rig(-4, -20, 13, -4),
    'poacher': Rig(-5, -23, 18, -3),
    'raubritter': Rig(-5, -26, 15, -6),
    'nostradamus': Rig(-3, -26, 9, -8, amp=2.0, lift=1, shear=0.0),
    'robin': Rig(-5, -19, 19, 0),
}

def hum(src, conv, post=None):
    return lambda: humanoid(src, conv, RIGS[src], post)

UNIT_BUILDERS = {
    'or_worker': hum('peasant', u_worker), 'or_footman': hum('landsknecht', u_footman),
    'or_archer': hum('poacher', u_archer), 'or_healer': hum('nostradamus', u_healer),
    'or_knight': hum('raubritter', u_knight),
    'jp_worker': hum('peasant', jp_worker), 'jp_footman': hum('landsknecht', jp_footman),
    'jp_archer': hum('robin', jp_archer), 'jp_healer': hum('nostradamus', jp_healer),
    'jp_knight': jp_knight_frames, 'jp_siege': jp_siege_frames, 'or_siege': or_siege_frames,
}

def build():
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith('.png'): os.remove(os.path.join(OUT, f))
    man = {}
    singles = {'eu_workshop': u_eu_workshop, 'eu_tower': u_eu_tower}
    # Sultanate and Shogunate buildings now come from the ChatGPT sheets (scripts/sheet-import.py);
    # --buildings still builds the derived ones for comparison.
    if '--buildings' in sys.argv:
        singles.update({'or_hall': u_hall, 'or_farm': u_farm, 'or_barracks': u_barracks,
                        'or_workshop': u_or_workshop, 'or_tower': u_or_tower})
    for key, fn in singles.items():
        s = fn()
        save(s, key, man)
        print('built', key)
    # Shogunate
    for key, fn in ({'jp_hall': b_hall, 'jp_farm': b_farm, 'jp_barracks': b_barracks,
                     'jp_workshop': b_workshop, 'jp_tower': b_tower} if '--buildings' in sys.argv else {}).items():
        save(fn(), key, man)
        print('built', key)
    # units: <key>_idle (portrait) + idle1..4, walk1..8, attack1..6, hit1..2, dead1..N.
    # The shipped Sultanate/Shogunate units come from the ChatGPT sheets (scripts/sheet-import.py);
    # --units still builds these derived ones for comparison.
    for role in sorted(UNIT_BUILDERS) if '--units' in sys.argv else []:
        fr = UNIT_BUILDERS[role]()
        save(fr['idle1'], '%s_idle' % role, man, palette=True)
        for name, spr in fr.items(): save(spr, '%s_%s' % (role, name), man, palette=True)
        print('built', role, len(fr) + 1)
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
        json.dump(man, f, indent=1)
    print('wrote', len(man), 'sprites to', OUT)

if __name__ == '__main__':
    build()
